import { db, dayOf, getAllSettings } from './db.ts';
import {
  isSafePublicUrl,
  randomCode,
  sha256Hex,
  signDownloadLinkToken,
  verifyDownloadLinkToken,
} from './security.ts';
import { logServerError, resolveUniversalMedia } from './cinedorEngine.ts';
import type { GeneratedLinkRecord, ServerId } from '../src/types/cinedor.ts';

export interface GenerateLinkInput {
  src: ServerId;
  externalId: string;
  title: string;
  poster?: string;
  year?: string;
  kind?: 'movie' | 'series' | 'anime';
  ttlSeconds?: number;
  allowShare?: boolean;
  maxClicks?: number;
  createdBy?: string;
}

export function generateDownloadLink(input: GenerateLinkInput): { ok: true; link: GeneratedLinkRecord } | { ok: false; error: string } {
  const src = input.src;
  const externalId = String(input.externalId || '').trim();
  const title = String(input.title || '').trim().slice(0, 180);
  if (!['s1', 's2', 's3', 's4', 's5', 's6', 'rt'].includes(src) || !externalId || !title) {
    return { ok: false, error: 'src, externalId, and title are required' };
  }

  const settings = getAllSettings();
  const hasExplicitTtl = input.ttlSeconds !== undefined && input.ttlSeconds !== null && String(input.ttlSeconds) !== '';
  const requestedTtl = hasExplicitTtl ? Number(input.ttlSeconds) : Number(settings.default_link_ttl_sec);
  const isUnlimited = Number.isFinite(requestedTtl) && requestedTtl === 0;
  const ttlSec = isUnlimited ? 0 : Math.max(60, Math.min(30 * 86400, Number.isFinite(requestedTtl) && requestedTtl > 0 ? requestedTtl : 3600));
  const now = Date.now();
  const expiresAt = isUnlimited ? 0 : now + ttlSec * 1000;
  const linkId = 'cd_' + randomCode(8).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);

  const token = signDownloadLinkToken({
    linkId,
    expiresAt,
    src,
    externalId,
  });
  const tokenHash = sha256Hex(token);
  const sourceKey = `${src}:${externalId}`;
  const poster = input.poster && isSafePublicUrl(input.poster, true) ? input.poster : '';

  db.prepare(`
    INSERT INTO link_tokens (
      link_id, source_key, src, external_id, title, poster, year, kind,
      token_hash, created_at, expires_at, status, created_by, allow_share, max_clicks, click_count, last_clicked_at, meta_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 0, 0, '{}')
  `).run(
    linkId,
    sourceKey,
    src,
    externalId,
    title,
    poster,
    String(input.year || '').slice(0, 8),
    input.kind || 'movie',
    tokenHash,
    now,
    expiresAt,
    input.createdBy || 'portal',
    input.allowShare === false ? 0 : 1,
    Math.max(0, Number(input.maxClicks) || 0)
  );

  return {
    ok: true,
    link: {
      link_id: linkId,
      source_key: sourceKey,
      src,
      external_id: externalId,
      title,
      poster,
      year: String(input.year || ''),
      kind: input.kind || 'movie',
      created_at: now,
      expires_at: expiresAt,
      status: 'active',
      created_by: input.createdBy || 'portal',
      allow_share: input.allowShare === false ? 0 : 1,
      max_clicks: Math.max(0, Number(input.maxClicks) || 0),
      click_count: 0,
      last_clicked_at: 0,
      token,
      url: `/d/${linkId}?token=${encodeURIComponent(token)}`,
    },
  };
}

export type VerifyLinkResult =
  | {
      ok: true;
      link: GeneratedLinkRecord;
      media: Awaited<ReturnType<typeof resolveUniversalMedia>>;
    }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'INVALID_TOKEN' | 'EXPIRED' | 'REVOKED' | 'LIMIT_REACHED';
      error: string;
      link?: GeneratedLinkRecord;
    };

export async function verifyAndResolveLink(linkId: string, token: string, preferSrc?: ServerId): Promise<VerifyLinkResult> {
  const cleanId = String(linkId || '').trim();
  const cleanToken = String(token || '').trim();
  if (!cleanId) {
    return { ok: false, code: 'NOT_FOUND', error: 'Missing link ID' };
  }

  const row = db.prepare('SELECT * FROM link_tokens WHERE link_id = ?').get(cleanId) as
    | (GeneratedLinkRecord & { token_hash: string })
    | undefined;

  if (!row) {
    return { ok: false, code: 'NOT_FOUND', error: 'Download link not found' };
  }

  // Always check signature first
  const sigValid =
    cleanToken.length > 0 &&
    verifyDownloadLinkToken({
      linkId: row.link_id,
      expiresAt: row.expires_at,
      src: row.src,
      externalId: row.external_id,
      token: cleanToken,
    }) &&
    sha256Hex(cleanToken) === row.token_hash;

  if (!sigValid) {
    logServerError({
      src: row.src,
      route: '/d/:linkId',
      itemId: row.external_id,
      errorCode: 'INVALID_TOKEN',
      message: `Invalid token presented for link ${cleanId}`,
    });
    return { ok: false, code: 'INVALID_TOKEN', error: 'Invalid or tampered token' };
  }

  if (row.status === 'revoked') {
    return { ok: false, code: 'REVOKED', error: 'This link was revoked by administrator', link: row };
  }

  if (row.expires_at > 0 && (row.expires_at < Date.now() || row.status === 'expired')) {
    if (row.status !== 'expired') {
      db.prepare("UPDATE link_tokens SET status = 'expired' WHERE link_id = ?").run(cleanId);
    }
    return { ok: false, code: 'EXPIRED', error: 'This download link has expired', link: { ...row, status: 'expired' } };
  }

  if (row.max_clicks > 0 && row.click_count >= row.max_clicks) {
    return { ok: false, code: 'LIMIT_REACHED', error: 'Maximum download limit reached for this link', link: row };
  }

  const media = await resolveUniversalMedia({
    src: row.src,
    id: row.external_id,
    name: row.title,
    year: row.year,
    kind: (row.kind as 'movie' | 'series' | 'anime') || 'movie',
    preferSrc,
  });

  return { ok: true, link: row, media };
}

export function verifyLinkTokenOnly(linkId: string, token: string) {
  const row = db.prepare('SELECT * FROM link_tokens WHERE link_id = ?').get(String(linkId || '').trim()) as
    | (GeneratedLinkRecord & { token_hash: string })
    | undefined;
  if (!row) return { ok: false as const, code: 'NOT_FOUND' as const, error: 'Link not found' };
  const sigValid =
    Boolean(token) &&
    verifyDownloadLinkToken({
      linkId: row.link_id,
      expiresAt: row.expires_at,
      src: row.src,
      externalId: row.external_id,
      token,
    }) &&
    sha256Hex(token) === row.token_hash;
  if (!sigValid) return { ok: false as const, code: 'INVALID_TOKEN' as const, error: 'Invalid token' };
  if (row.status === 'revoked') return { ok: false as const, code: 'REVOKED' as const, error: 'Link revoked', link: row };
  if (row.expires_at > 0 && (row.expires_at < Date.now() || row.status === 'expired')) {
    db.prepare("UPDATE link_tokens SET status = 'expired' WHERE link_id = ?").run(row.link_id);
    return { ok: false as const, code: 'EXPIRED' as const, error: 'Link expired', link: { ...row, status: 'expired' as const } };
  }
  return { ok: true as const, link: row };
}

export function recordDownloadClick(linkId: string, src: string, success: boolean): void {
  const now = Date.now();
  const day = dayOf(now);
  db.prepare('UPDATE link_tokens SET click_count = click_count + 1, last_clicked_at = ? WHERE link_id = ?').run(now, linkId);
  db.prepare(`
    INSERT INTO download_stats (day, link_id, src, clicks, success_count, fail_count)
    VALUES (?, ?, ?, 1, ?, ?)
    ON CONFLICT (day, link_id, src) DO UPDATE SET
      clicks = clicks + 1,
      success_count = success_count + excluded.success_count,
      fail_count = fail_count + excluded.fail_count
  `).run(day, linkId, src, success ? 1 : 0, success ? 0 : 1);
}

export function listGeneratedLinks(statusFilter?: string): GeneratedLinkRecord[] {
  const now = Date.now();
  db.prepare("UPDATE link_tokens SET status = 'expired' WHERE status = 'active' AND expires_at > 0 AND expires_at < ?").run(now);
  const rows = statusFilter
    ? (db.prepare('SELECT * FROM link_tokens WHERE status = ? ORDER BY created_at DESC LIMIT 200').all(statusFilter) as unknown as GeneratedLinkRecord[])
    : (db.prepare('SELECT * FROM link_tokens ORDER BY created_at DESC LIMIT 200').all() as unknown as GeneratedLinkRecord[]);
  return rows.map((r) => {
    const token = signDownloadLinkToken({
      linkId: r.link_id,
      expiresAt: r.expires_at,
      src: r.src,
      externalId: r.external_id,
    });
    return {
      ...r,
      url: `/d/${r.link_id}?token=${encodeURIComponent(token)}`,
    };
  });
}

export function revokeGeneratedLink(linkId: string): boolean {
  const res = db.prepare("UPDATE link_tokens SET status = 'revoked' WHERE link_id = ?").run(linkId);
  return res.changes > 0;
}

export function makeLinkUnlimited(linkId: string): GeneratedLinkRecord | null {
  const row = db.prepare('SELECT * FROM link_tokens WHERE link_id = ?').get(linkId) as GeneratedLinkRecord | undefined;
  if (!row) return null;
  const newExp = 0;
  const newToken = signDownloadLinkToken({
    linkId: row.link_id,
    expiresAt: newExp,
    src: row.src,
    externalId: row.external_id,
  });
  db.prepare(`
    UPDATE link_tokens
    SET expires_at = 0, status = 'active', token_hash = ?
    WHERE link_id = ?
  `).run(sha256Hex(newToken), linkId);
  return {
    ...row,
    expires_at: 0,
    status: 'active',
    token: newToken,
    url: `/d/${row.link_id}?token=${encodeURIComponent(newToken)}`,
  };
}

export function extendGeneratedLink(linkId: string, addSeconds: number): GeneratedLinkRecord | null {
  if (addSeconds === 0) {
    return makeLinkUnlimited(linkId);
  }
  const row = db.prepare('SELECT * FROM link_tokens WHERE link_id = ?').get(linkId) as GeneratedLinkRecord | undefined;
  if (!row) return null;
  const base = row.expires_at > 0 ? Math.max(Date.now(), row.expires_at) : Date.now();
  const newExp = base + Math.max(60, addSeconds) * 1000;
  const newToken = signDownloadLinkToken({
    linkId: row.link_id,
    expiresAt: newExp,
    src: row.src,
    externalId: row.external_id,
  });
  db.prepare(`
    UPDATE link_tokens
    SET expires_at = ?, status = 'active', token_hash = ?
    WHERE link_id = ?
  `).run(newExp, sha256Hex(newToken), linkId);
  return {
    ...row,
    expires_at: newExp,
    status: 'active',
    token: newToken,
    url: `/d/${row.link_id}?token=${encodeURIComponent(newToken)}`,
  };
}
