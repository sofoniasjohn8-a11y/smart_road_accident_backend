/**
 * Idempotent migration: adds role-based columns to an existing database.
 * Safe to run against a database already migrated via schema.sql (uses
 * ADD COLUMN IF NOT EXISTS and CREATE TABLE IF NOT EXISTS).
 */
import { pool } from '../src/db/pool.js';

const migration = `
-- 1. Create the standby_teams table if it doesn't exist yet
CREATE TABLE IF NOT EXISTS standby_teams (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Add role column to workers (default keeps existing rows valid)
ALTER TABLE workers
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'INSTRUCTOR'
    CHECK (role IN ('INSTRUCTOR', 'TEAM'));

-- 3. Add team_id FK to workers
ALTER TABLE workers
  ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES standby_teams(id) ON DELETE SET NULL;

-- 4. Add assigned_team_id FK to incidents
ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS assigned_team_id UUID REFERENCES standby_teams(id) ON DELETE SET NULL;

-- 5. Index for the new FK
CREATE INDEX IF NOT EXISTS incidents_assigned_team_id_idx ON incidents (assigned_team_id);
`;

try {
  await pool.query(migration);
  console.log('Role migration applied successfully.');
} catch (error) {
  console.error('Role migration failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
