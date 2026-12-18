-- CINEDOR Universal Server Download Management System
-- Migration 0001: Additive tables only (preserves existing settings, keys, logs, daily)

CREATE TABLE IF NOT EXISTS server_records (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unknown',
  ms INTEGER NOT NULL DEFAULT 0,
  avg_ms INTEGER NOT NULL DEFAULT 0,
  total_checks INTEGER NOT NULL DEFAULT 0,
  failed_checks INTEGER NOT NULL DEFAULT 0,
  last_checked_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS source_records (
  source_key TEXT PRIMARY KEY,
  src TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  clean_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  year TEXT NOT NULL DEFAULT '',
  poster TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT '',
  dub INTEGER NOT NULL DEFAULT 0,
  subtitles_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  last_synced_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS download_records (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  src TEXT NOT NULL,
  media_role TEXT NOT NULL,
  format TEXT NOT NULL,
  quality TEXT NOT NULL DEFAULT '',
  size_label TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL,
  verified_ok INTEGER NOT NULL DEFAULT 0,
  verify_status INTEGER NOT NULL DEFAULT 0,
  content_type TEXT NOT NULL DEFAULT '',
  last_verified_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS download_records_source ON download_records (source_key);
CREATE INDEX IF NOT EXISTS download_records_broken ON download_records (media_role, verified_ok);

CREATE TABLE IF NOT EXISTS link_tokens (
  link_id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  src TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  poster TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'movie',
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT NOT NULL DEFAULT 'admin',
  allow_share INTEGER NOT NULL DEFAULT 1,
  max_clicks INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  last_clicked_at INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS link_tokens_status ON link_tokens (status, expires_at);

CREATE TABLE IF NOT EXISTS download_stats (
  day TEXT NOT NULL,
  link_id TEXT NOT NULL,
  src TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, link_id, src)
);

CREATE TABLE IF NOT EXISTS error_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  src TEXT NOT NULL,
  route TEXT NOT NULL,
  item_id TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  resolved_by_src TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS error_logs_at ON error_logs (at);
