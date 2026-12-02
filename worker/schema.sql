CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  app TEXT NOT NULL,
  ip TEXT,
  status TEXT NOT NULL,          -- queued | running | done | failed
  events TEXT NOT NULL DEFAULT '[]',
  slug TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_ip_created ON jobs (ip, created_at);

CREATE TABLE IF NOT EXISTS guides (
  slug TEXT PRIMARY KEY,
  app_name TEXT NOT NULL,
  requested_as TEXT,
  category TEXT,
  difficulty INTEGER,
  difficulty_label TEXT,
  headline TEXT,
  json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
