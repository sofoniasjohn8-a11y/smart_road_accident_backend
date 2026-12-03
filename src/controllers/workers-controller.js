import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { HttpError } from '../lib/http-error.js';

// List all team workers
export async function listWorkers(_request, response) {
  const { rows } = await pool.query(
    `SELECT w.id, w.email, w.role, w.active, w.team_id, w.created_at,
            t.name AS team_name
     FROM workers w
     LEFT JOIN standby_teams t ON t.id = w.team_id
     WHERE w.role = 'TEAM'
     ORDER BY w.created_at DESC`
  );
  return response.json({ workers: rows });
}

// Register a new team worker account
export async function registerWorker(request, response) {
  const { email, password, teamId } = request.validatedBody;
  const passwordHash = await bcrypt.hash(password, 12);

  // Verify the team exists
  const { rows: teamRows } = await pool.query(
    'SELECT id FROM standby_teams WHERE id = $1',
    [teamId]
  );
  if (!teamRows[0]) throw new HttpError(404, 'Team not found.');

  try {
    const { rows } = await pool.query(
      `INSERT INTO workers (email, password_hash, role, team_id)
       VALUES ($1, $2, 'TEAM', $3)
       RETURNING id, email, role, team_id, active, created_at`,
      [email, passwordHash, teamId]
    );
    return response.status(201).json({ worker: rows[0] });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'workers_email_key') {
      throw new HttpError(409, 'An account with this email already exists.');
    }
    throw error;
  }
}

// Update a team worker (email, password, teamId, active)
export async function updateWorker(request, response) {
  const { id } = request.validatedParams;
  const { email, password, teamId, active } = request.validatedBody;

  // Verify worker exists and is a TEAM member
  const { rows: workerRows } = await pool.query(
    'SELECT id, role FROM workers WHERE id = $1',
    [id]
  );
  if (!workerRows[0]) throw new HttpError(404, 'Worker not found.');
  if (workerRows[0].role !== 'TEAM') {
    throw new HttpError(400, 'Only TEAM workers can be updated through this endpoint.');
  }

  // If teamId provided, verify it exists
  if (teamId) {
    const { rows: teamRows } = await pool.query(
      'SELECT id FROM standby_teams WHERE id = $1',
      [teamId]
    );
    if (!teamRows[0]) throw new HttpError(404, 'Team not found.');
  }

  const passwordHash = password ? await bcrypt.hash(password, 12) : null;

  try {
    const { rows } = await pool.query(
      `UPDATE workers
       SET email         = COALESCE($1, email),
           password_hash = COALESCE($2, password_hash),
           team_id       = COALESCE($3::uuid, team_id),
           active        = COALESCE($4, active)
       WHERE id = $5
       RETURNING id, email, role, team_id, active, created_at`,
      [email ?? null, passwordHash, teamId ?? null, active ?? null, id]
    );
    return response.json({ worker: rows[0] });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'workers_email_key') {
      throw new HttpError(409, 'An account with this email already exists.');
    }
    throw error;
  }
}

// Delete a team worker account
export async function deleteWorker(request, response) {
  const { id } = request.validatedParams;

  const { rows } = await pool.query(
    'SELECT id, role FROM workers WHERE id = $1',
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Worker not found.');
  if (rows[0].role !== 'TEAM') {
    throw new HttpError(400, 'Only TEAM worker accounts can be deleted through this endpoint.');
  }

  await pool.query('DELETE FROM workers WHERE id = $1', [id]);
  return response.status(204).send();
}
