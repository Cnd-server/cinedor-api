import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, getAllSettings } from './db.ts';

let storedSecret = '';

/**
 * Secret used to sign stream-proxy and session tokens.
 * Never derived from data that can leak (such as the admin password hash): with no TOKEN_SECRET or
 * ADMIN_PASSWORD set, a random secret is created once and kept in its own table, outside the
 * settings that the admin API returns, so it survives restarts.
 */
export function getSigningSecret(): string {
  const configured = process.env.TOKEN_SECRET || process.env.ADMIN_PASSWORD;
  if (configured && configured.trim()) return configured.trim();
  if (storedSecret) return storedSecret;
  try {
    db.exec('CREATE TABLE IF NOT EXISTS app_secrets (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    db.prepare('INSERT OR IGNORE INTO app_secrets (k, v) VALUES (?, ?)').run('signing', crypto.randomBytes(32).toString('hex'));
    const row = db.prepare('SELECT v FROM app_secrets WHERE k = ?').get('signing') as { v: string } | undefined;
    if (row?.v) storedSecret = row.v;
  } catch {
    // fall back to a process-only secret below
  }
  if (!storedSecret) storedSecret = crypto.randomBytes(32).toString('hex');
  return storedSecret;
}

export function hmacSign(payload: string, scope = 'link'): string {
  return crypto
    .createHmac('sha256', `${scope}:${getSigningSecret()}`)
    .update(payload)
    .digest('base64url');
}

export function sameText(a: string, b: string): boolean {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function randomCode(bytes = 12): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

// ---------- Password hashing & first-run claim ----------
export function hasEnvAdminPassword(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

export function hasClaimedAdminPassword(): boolean {
  const row = db.prepare('SELECT id FROM admin_auth WHERE id = ?').get('primary');
  return Boolean(row);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyScryptPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hashHex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export function verifyAdminPassword(candidate: string): boolean {
  if (!candidate) return false;
  const envPw = process.env.ADMIN_PASSWORD?.trim();
  if (envPw) {
    return sameText(candidate, envPw);
  }
  const row = db.prepare('SELECT password_hash FROM admin_auth WHERE id = ?').get('primary') as { password_hash: string } | undefined;
  if (!row) return false;
  return verifyScryptPassword(candidate, row.password_hash);
}

export function issueAdminSession(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + 7 * 86400 * 1000;
  const payload = String(expiresAt);
  const sig = hmacSign(payload, 'admin');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyAdminSession(token: string): boolean {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Date.now()) return false;
  return sameText(hmacSign(exp, 'admin'), sig);
}

export function extractAdminToken(req: Request): string {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie || '';
  const match = cookieHeader.match(/(?:^|;\s*)cd_admin=([^;]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return '';
    }
  }
  return '';
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractAdminToken(req);
  if (!verifyAdminSession(token)) {
    res.status(401).json({ ok: false, error: 'login' });
    return;
  }
  next();
}

// ---------- Rate Limiting ----------
const rateBuckets = new Map<string, { at: number; count: number }>();

export function rateOk(bucketKey: string, maxPerMin?: number): boolean {
  const settings = getAllSettings();
  const limit = maxPerMin && maxPerMin > 0 ? maxPerMin : Number(settings.rate) || 300;
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);
  if (!entry || now - entry.at > 60000) {
    rateBuckets.set(bucketKey, { at: now, count: 1 });
    if (rateBuckets.size > 5000) rateBuckets.clear();
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

export function getClientIp(req: Request): string {
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.trim()) return cf.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.ip || '127.0.0.1';
}

// ---------- SSRF & URL Validation ----------
const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\]|::1|fc00:|fe80:)/i;

export function isSafePublicUrl(rawUrl: string, allowHttpForStreams = false): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && !(allowHttpForStreams && parsed.protocol === 'http:')) {
      return false;
    }
    if (!parsed.hostname || PRIVATE_HOST_RE.test(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ---------- Download Link Token Sign & Verify ----------
export function signDownloadLinkToken(params: {
  linkId: string;
  expiresAt: number;
  src: string;
  externalId: string;
}): string {
  const payload = `${params.linkId}.${params.expiresAt}.${params.src}.${params.externalId}`;
  return hmacSign(payload, 'download_link');
}

export function verifyDownloadLinkToken(params: {
  linkId: string;
  expiresAt: number;
  src: string;
  externalId: string;
  token: string;
}): boolean {
  if (!params.token) return false;
  const expected = signDownloadLinkToken({
    linkId: params.linkId,
    expiresAt: params.expiresAt,
    src: params.src,
    externalId: params.externalId,
  });
  return sameText(params.token, expected);
}

// ---------- Stream Player Token Sign & Verify (Player-Only Lock) ----------
export function signStreamProxyToken(rawUrl: string, src: string, expMs: number): string {
  const payload = `${expMs}.${String(src || '').toLowerCase()}.${rawUrl}`;
  return hmacSign(payload, 'stream_player');
}

export function verifyStreamProxyToken(
  rawUrl: string,
  src: string,
  expRaw: string,
  sig: string
): boolean {
  if (!expRaw || !sig) return false;
  const expMs = Number(expRaw);
  if (!Number.isFinite(expMs) || expMs < Date.now()) return false;
  const expected = signStreamProxyToken(rawUrl, src, expMs);
  return sameText(sig, expected);
}

