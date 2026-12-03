-- Standby teams (Ambulance Unit A, Fire Team B, etc.)
CREATE TABLE IF NOT EXISTS standby_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  role TEXT NOT NULL DEFAULT 'INSTRUCTOR'
    CHECK (role IN ('INSTRUCTOR', 'TEAM')),
  -- Non-null only when role = 'TEAM'; links the worker to their standby team
  team_id UUID REFERENCES standby_teams(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACKNOWLEDGED', 'ASSIGNED', 'RESOLVED')),
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  acknowledged_by UUID REFERENCES workers(id),
  resolved_by UUID REFERENCES workers(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS incidents_created_at_idx ON incidents (created_at DESC);
CREATE INDEX IF NOT EXISTS incidents_status_created_at_idx ON incidents (status, created_at DESC);

-- Junction table for many-to-many between incidents and teams
CREATE TABLE IF NOT EXISTS incident_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES standby_teams(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES workers(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(incident_id, team_id)
);

CREATE INDEX IF NOT EXISTS incident_assignments_incident_id_idx ON incident_assignments (incident_id);
CREATE INDEX IF NOT EXISTS incident_assignments_team_id_idx ON incident_assignments (team_id);

-- Resolution reports submitted by team workers
CREATE TABLE IF NOT EXISTS resolution_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES standby_teams(id) ON DELETE CASCADE,
  submitted_by UUID NOT NULL REFERENCES workers(id),
  report_text TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(incident_id, team_id)
);

CREATE INDEX IF NOT EXISTS resolution_reports_incident_id_idx ON resolution_reports (incident_id);
CREATE INDEX IF NOT EXISTS resolution_reports_team_id_idx ON resolution_reports (team_id);

CREATE TABLE IF NOT EXISTS worker_device_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  token_encrypted TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS worker_device_tokens_worker_id_idx ON worker_device_tokens (worker_id);
