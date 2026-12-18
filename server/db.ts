import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), '.data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'cinedor.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    -- Preserved original Cinedor D1 tables
    CREATE TABLE IF NOT EXISTS settings (
      k TEXT PRIMARY KEY,
      v TEXT
    );
    CREATE TABLE IF NOT EXISTS keys (
      id TEXT PRIMARY KEY,
      key TEXT UNIQUE,
      name TEXT,
      created INTEGER,
      expires INTEGER,
      enabled INTEGER,
      origins TEXT,
      rate INTEGER
    );
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER,
      kid TEXT,
      route TEXT,
      q TEXT,
      status INTEGER,
      ms INTEGER,
      country TEXT
    );
    CREATE TABLE IF NOT EXISTS daily (
      day TEXT,
      kid TEXT,
      n INTEGER,
      err INTEGER,
      PRIMARY KEY (day, kid)
    );
    CREATE INDEX IF NOT EXISTS logs_at ON logs (at);

    -- New Universal Download Management System tables (non-destructive, additive)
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

    CREATE TABLE IF NOT EXISTS admin_auth (
      id TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const defaults: Array<[string, string]> = [
    ['require_key', '0'],
    ['require_token', '0'],
    ['api_off', '0'],
    ['rate', '300'],
    ['ver', '0'],
    ['default_link_ttl_sec', '3600'],
  ];
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (k, v) VALUES (?, ?)');
  for (const [k, v] of defaults) {
    insertSetting.run(k, v);
  }

  const servers: Array<[string, string, string, string, string]> = [
    ['s1', 'Cinedor 1 (MovieBox)', 'https://h5-api.aoneroom.com', 'stream_download', 'Direct MovieBox MP4 streams, downloads, subtitles & catalog'],
    ['s2', 'Cinedor 2', process.env.S2_URL || 'https://cinedor-server2.khanbhai19u.workers.dev', 'stream_download', 'Primary MP4 & HLS server'],
    ['s3', 'Cinedor 3 (BDHD)', 'https://bdhdmusic23.hair', 'direct_download', 'Direct 1-Click file downloads'],
    ['s4', 'Cinedor 4 (MovieNestBD)', process.env.S4_URL || 'https://serverofficial3.cinedor.workers.dev', 'app_catalog', 'Catalog + app-handled video; API resolves twins'],
    ['s5', 'Cinedor 5 (FilmSoo)', process.env.S5_URL || 'https://filmsoo.vip', 'stream_download', 'Direct Cloudflare R2 multi-quality downloads + Bangla catalog'],
    ['s6', 'Cinedor 6 (MovieHubBD)', process.env.S6_URL || 'https://moviehubbd.net', 'stream_download', 'Auto-failover (.net/.one/.org) instant CDN downloads, series & Live TV'],
    ['rt', 'Embed Server (RT)', 'https://rtally.site', 'embed_only', 'Web embed players per episode (Stream only)'],
    ['tv', 'Live TV Lists', process.env.TV_BASE || 'https://cinedor.netlify.app/tv/', 'live_tv', 'M3U live TV playlists'],
  ];
  const upsertServer = db.prepare(`
    INSERT OR IGNORE INTO server_records (id, name, base_url, role, status, note)
    VALUES (?, ?, ?, ?, 'unknown', ?)
  `);
  for (const [id, name, baseUrl, role, note] of servers) {
    upsertServer.run(id, name, baseUrl, role, note);
  }
  db.prepare(`UPDATE server_records SET role = 'stream_download', note = ? WHERE id = 's1' AND role = 'app_catalog'`).run(
    'Direct MovieBox MP4 streams, downloads, subtitles & catalog'
  );
}

initSchema();

export const dayOf = (ms: number): string => new Date(ms + 6 * 3600000).toISOString().slice(0, 10);

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare('SELECT k, v FROM settings').all() as Array<{ k: string; v: string }>;
  const out: Record<string, string> = {
    require_key: '0',
    require_token: '0',
    api_off: '0',
    rate: '300',
    ver: '0',
    default_link_ttl_sec: '3600',
  };
  for (const r of rows) {
    out[r.k] = String(r.v);
  }
  return out;
}

export function setSetting(k: string, v: string): void {
  db.prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v').run(k, v);
}
