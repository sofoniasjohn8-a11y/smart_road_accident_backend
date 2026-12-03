import { pool } from '../src/db/pool.js';

async function migrate() {
  const client = await pool.connect();
  try {
    console.log('Starting migration: team assignments and reports...');

    // 1. Add ASSIGNED status to incidents if not exists
    await client.query(`
      ALTER TABLE incidents
      DROP CONSTRAINT IF EXISTS incidents_status_check
    `);
    await client.query(`
      ALTER TABLE incidents
      ADD CONSTRAINT incidents_status_check
      CHECK (status IN ('PENDING', 'ACKNOWLEDGED', 'ASSIGNED', 'RESOLVED'))
    `);

    // 2. Create incident_assignments table
    await client.query(`
      CREATE TABLE IF NOT EXISTS incident_assignments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
        team_id UUID NOT NULL REFERENCES standby_teams(id) ON DELETE CASCADE,
        assigned_by UUID NOT NULL REFERENCES workers(id),
        assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(incident_id, team_id)
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS incident_assignments_incident_id_idx ON incident_assignments (incident_id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS incident_assignments_team_id_idx ON incident_assignments (team_id)
    `);

    // 3. Create resolution_reports table
    await client.query(`
      CREATE TABLE IF NOT EXISTS resolution_reports (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
        team_id UUID NOT NULL REFERENCES standby_teams(id) ON DELETE CASCADE,
        submitted_by UUID NOT NULL REFERENCES workers(id),
        report_text TEXT NOT NULL,
        resolved BOOLEAN NOT NULL DEFAULT FALSE,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(incident_id, team_id)
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS resolution_reports_incident_id_idx ON resolution_reports (incident_id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS resolution_reports_team_id_idx ON resolution_reports (team_id)
    `);

    // 4. Migrate existing assigned_team_id to incident_assignments (if any)
    const { rows } = await client.query(`
      SELECT id, assigned_team_id, acknowledged_by
      FROM incidents
      WHERE assigned_team_id IS NOT NULL
    `);
    for (const row of rows) {
      await client.query(`
        INSERT INTO incident_assignments (incident_id, team_id, assigned_by)
        VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING
      `, [row.id, row.assigned_team_id, row.acknowledged_by]);
    }

    console.log('Migration complete.');
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('Migration failed:', error);
    await pool.end();
    process.exit(1);
  }
}

migrate();
