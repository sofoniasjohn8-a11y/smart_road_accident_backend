import { pool } from '../db/pool.js';
import { HttpError } from '../lib/http-error.js';
import { notifyWorkers } from '../services/notifications.js';

export async function health(_request, response) {
  try {
    await pool.query('SELECT 1');
    return response.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('Health check database query failed:', error);
    return response.status(503).json({ status: 'error', database: 'unavailable' });
  }
}

export async function createIncident(request, response) {
  const incidentInput = request.validatedBody;
  const { rows } = await pool.query(
    `INSERT INTO incidents
      (device_id, event_type, latitude, longitude, status, source, notes)
     VALUES ($1, $2, $3, $4, 'PENDING', $5, $6)
     RETURNING id, device_id, event_type, latitude, longitude, status, source,
               created_at, notes, updated_at`,
    [
      incidentInput.deviceId,
      incidentInput.eventType,
      incidentInput.latitude,
      incidentInput.longitude,
      incidentInput.source,
      incidentInput.notes ?? null
    ]
  );
  const incident = rows[0];
  const notification = await notifyWorkers(incident);
  return response.status(201).json({ incident, notification });
}

export async function listIncidents(request, response) {
  const { status } = request.validatedQuery;
  const { role, team_id } = request.worker;

  // TEAM members only see incidents assigned to their team.
  // INSTRUCTOR sees everything, optionally filtered by status.
  if (role === 'TEAM') {
    const params = [team_id];
    const statusClause = status ? ' AND i.status = $2' : '';
    if (status) params.push(status);

    const { rows } = await pool.query(
      `SELECT i.id, i.device_id, i.event_type, i.latitude, i.longitude,
              i.status, i.source, i.created_at, i.notes, i.updated_at,
              ia.team_id AS assigned_team_id, t.name AS assigned_team_name
       FROM incidents i
       INNER JOIN incident_assignments ia ON ia.incident_id = i.id AND ia.team_id = $1
       LEFT JOIN standby_teams t ON t.id = ia.team_id
       WHERE 1=1${statusClause}
       ORDER BY i.created_at DESC`,
      params
    );
    return response.json({ incidents: rows });
  }

  // INSTRUCTOR path
  const params = [];
  const statusClause = status ? ' WHERE i.status = $1' : '';
  if (status) params.push(status);

  const { rows } = await pool.query(
    `SELECT i.id, i.device_id, i.event_type, i.latitude, i.longitude,
            i.status, i.source, i.created_at, i.notes, i.updated_at,
            i.assigned_team_id, t.name AS assigned_team_name
     FROM incidents i
     LEFT JOIN standby_teams t ON t.id = i.assigned_team_id
     ${statusClause}
     ORDER BY i.created_at DESC`,
    params
  );
  return response.json({ incidents: rows });
}

export async function getIncident(request, response) {
  const { id } = request.validatedParams;
  const { role, team_id } = request.worker;

  const { rows } = await pool.query(
    `SELECT i.id, i.device_id, i.event_type, i.latitude, i.longitude,
            i.status, i.source, i.created_at, i.notes, i.updated_at,
            i.assigned_team_id, t.name AS assigned_team_name,
            COALESCE(
              json_agg(
                json_build_object('team_id', a.team_id, 'assigned_at', a.assigned_at, 'team_name', st.name)
              ) FILTER (WHERE a.id IS NOT NULL),
              '[]'
            ) AS assignments
     FROM incidents i
     LEFT JOIN standby_teams t ON t.id = i.assigned_team_id
     LEFT JOIN incident_assignments a ON a.incident_id = i.id
     LEFT JOIN standby_teams st ON st.id = a.team_id
     WHERE i.id = $1
     GROUP BY i.id, t.name`,
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Incident not found.');

  // TEAM members may only view incidents assigned to their team.
  if (role === 'TEAM') {
    const assignments = rows[0].assignments ?? [];
    const isAssigned = assignments.some((a) => a.team_id === team_id);
    if (!isAssigned) {
      throw new HttpError(403, 'This incident is not assigned to your team.');
    }
  }

  return response.json({ incident: rows[0] });
}

export async function updateIncidentStatus(request, response) {
  const { id } = request.validatedParams;
  const { status, notes, assignedTeamId } = request.validatedBody;
  const { role, team_id } = request.worker;

  // TEAM members may only submit field-report notes; they cannot change the status.
  if (role === 'TEAM') {
    return handleTeamUpdate(request, response, { id, notes, team_id });
  }

  // INSTRUCTOR path: status transitions + optional team assignment.
  return handleInstructorUpdate(request, response, { id, status, notes, assignedTeamId });
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

async function handleTeamUpdate(request, response, { id, notes, team_id }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      'SELECT id, status, assigned_team_id FROM incidents WHERE id = $1 FOR UPDATE',
      [id]
    );
    const current = result.rows[0];
    if (!current) throw new HttpError(404, 'Incident not found.');
    if (current.assigned_team_id !== team_id) {
      throw new HttpError(403, 'This incident is not assigned to your team.');
    }
    if (current.status === 'RESOLVED') {
      throw new HttpError(409, 'Cannot update a resolved incident.');
    }
    if (!notes) {
      throw new HttpError(400, 'notes is required for a team field report.');
    }

    const { rows } = await client.query(
      `UPDATE incidents
       SET notes      = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, device_id, event_type, latitude, longitude, status, source,
                 created_at, notes, updated_at, assigned_team_id`,
      [notes, id]
    );
    await client.query('COMMIT');
    return response.json({ incident: rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function handleInstructorUpdate(request, response, { id, status, notes, assignedTeamId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      'SELECT id, status FROM incidents WHERE id = $1 FOR UPDATE',
      [id]
    );
    const current = result.rows[0];
    if (!current) throw new HttpError(404, 'Incident not found.');

    const allowedNextStatus = {
      PENDING: 'ACKNOWLEDGED',
      ACKNOWLEDGED: 'ASSIGNED',
      ASSIGNED: 'RESOLVED'
    }[current.status];
    if (status !== allowedNextStatus) {
      throw new HttpError(409, `Cannot change incident from ${current.status} to ${status}.`);
    }

    // assignedTeamId may only be supplied when acknowledging (PENDING → ACKNOWLEDGED).
    if (assignedTeamId && status !== 'ACKNOWLEDGED') {
      throw new HttpError(400, 'assignedTeamId can only be set when acknowledging an incident.');
    }

    const { rows } = await client.query(
      `UPDATE incidents
       SET status           = $1,
           notes            = COALESCE($2, notes),
           assigned_team_id = CASE
                                WHEN $5::uuid IS NOT NULL THEN $5::uuid
                                ELSE assigned_team_id
                              END,
           acknowledged_by  = CASE WHEN $1 = 'ACKNOWLEDGED' THEN $3 ELSE acknowledged_by END,
           resolved_by      = CASE WHEN $1 = 'RESOLVED'     THEN $3 ELSE resolved_by     END,
           updated_at       = NOW()
       WHERE id = $4
       RETURNING id, device_id, event_type, latitude, longitude, status, source,
                 created_at, notes, updated_at, acknowledged_by, resolved_by,
                 assigned_team_id`,
      [status, notes ?? null, request.worker.id, id, assignedTeamId ?? null]
    );
    await client.query('COMMIT');
    return response.json({ incident: rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// New endpoints: multi-team assignment and reports
// ---------------------------------------------------------------------------

export async function assignTeams(request, response) {
  const { id } = request.validatedParams;
  const { teamIds } = request.validatedBody;

  if (request.worker.role !== 'INSTRUCTOR') {
    throw new HttpError(403, 'Only instructors can assign teams.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: incidentRows } = await client.query(
      'SELECT id, status FROM incidents WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (!incidentRows[0]) throw new HttpError(404, 'Incident not found.');
    if (incidentRows[0].status !== 'ACKNOWLEDGED') {
      throw new HttpError(409, 'Incident must be ACKNOWLEDGED before assigning teams.');
    }

    const { rows: teamRows } = await client.query(
      'SELECT id FROM standby_teams WHERE id = ANY($1::uuid[])',
      [teamIds]
    );
    if (teamRows.length !== teamIds.length) {
      throw new HttpError(400, 'One or more team IDs are invalid.');
    }

    for (const teamId of teamIds) {
      await client.query(
        `INSERT INTO incident_assignments (incident_id, team_id, assigned_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (incident_id, team_id) DO NOTHING`,
        [id, teamId, request.worker.id]
      );
    }

    await client.query(
      'UPDATE incidents SET status = $1, updated_at = NOW() WHERE id = $2',
      ['ASSIGNED', id]
    );

    await client.query('COMMIT');

    const { rows } = await client.query(
      `SELECT i.id, i.device_id, i.event_type, i.latitude, i.longitude, i.status, i.source,
              i.created_at, i.notes, i.updated_at, i.acknowledged_by, i.resolved_by,
              COALESCE(
                json_agg(
                  json_build_object('team_id', a.team_id, 'assigned_at', a.assigned_at, 'team_name', t.name)
                ) FILTER (WHERE a.id IS NOT NULL),
                '[]'
              ) AS assignments
       FROM incidents i
       LEFT JOIN incident_assignments a ON a.incident_id = i.id
       LEFT JOIN standby_teams t ON t.id = a.team_id
       WHERE i.id = $1
       GROUP BY i.id`,
      [id]
    );

    return response.json({ incident: rows[0] });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {}
    throw error;
  } finally {
    client.release();
  }
}

export async function submitReport(request, response) {
  const { id } = request.validatedParams;
  const { reportText, resolved } = request.validatedBody;

  if (request.worker.role !== 'TEAM' || !request.worker.team_id) {
    throw new HttpError(403, 'Only team workers can submit reports.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: incidentRows } = await client.query(
      'SELECT id, status FROM incidents WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (!incidentRows[0]) throw new HttpError(404, 'Incident not found.');
    if (incidentRows[0].status !== 'ASSIGNED') {
      throw new HttpError(409, 'Incident must be ASSIGNED to submit a report.');
    }

    const { rows: assignmentRows } = await client.query(
      'SELECT id FROM incident_assignments WHERE incident_id = $1 AND team_id = $2',
      [id, request.worker.team_id]
    );
    if (!assignmentRows[0]) {
      throw new HttpError(403, 'Your team is not assigned to this incident.');
    }

    const { rows } = await client.query(
      `INSERT INTO resolution_reports (incident_id, team_id, submitted_by, report_text, resolved)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (incident_id, team_id)
       DO UPDATE SET report_text = $4, resolved = $5, submitted_at = NOW(), submitted_by = $3
       RETURNING id, incident_id, team_id, submitted_by, report_text, resolved, submitted_at`,
      [id, request.worker.team_id, request.worker.id, reportText, resolved]
    );

    await client.query('COMMIT');
    return response.status(201).json({ report: rows[0] });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {}
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteIncident(request, response) {
  const { id } = request.validatedParams;

  if (request.worker.role !== 'INSTRUCTOR') {
    throw new HttpError(403, 'Only instructors can delete incidents.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Delete related rows first to avoid foreign key constraint errors
    await client.query('DELETE FROM resolution_reports WHERE incident_id = $1', [id]);
    await client.query('DELETE FROM incident_assignments WHERE incident_id = $1', [id]);

    const { rows } = await client.query(
      'DELETE FROM incidents WHERE id = $1 RETURNING id',
      [id]
    );

    if (!rows[0]) {
      await client.query('ROLLBACK');
      throw new HttpError(404, 'Incident not found.');
    }

    await client.query('COMMIT');
    return response.json({ message: 'Incident deleted successfully.', id: rows[0].id });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

export async function getReports(request, response) {
  const { id } = request.validatedParams;

  const { rows } = await pool.query(
    `SELECT r.id, r.incident_id, r.team_id, r.submitted_by, r.report_text, r.resolved, r.submitted_at,
            t.name AS team_name,
            w.email AS submitted_by_email
     FROM resolution_reports r
     JOIN standby_teams t ON t.id = r.team_id
     JOIN workers w ON w.id = r.submitted_by
     WHERE r.incident_id = $1
     ORDER BY r.submitted_at DESC`,
    [id]
  );

  return response.json({ reports: rows });
}
