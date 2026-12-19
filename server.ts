import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { db, dayOf, getAllSettings, setSetting } from './server/db.ts';
import {
  extractAdminToken,
  getClientIp,
  hasClaimedAdminPassword,
  hasEnvAdminPassword,
  hashPassword,
  isSafePublicUrl,
  issueAdminSession,
  randomCode,
  rateOk,
  requireAdmin,
  signStreamProxyToken,
  verifyAdminPassword,
  verifyAdminSession,
  verifyStreamProxyToken,
} from './server/security.ts';
import {
  VERSION,
  getCachedServerRecords,
  getCategoryCatalog,
  getHomeCatalog,
  getTvChannels,
  logServerError,
  prewarmEngineCaches,
  probeAllServers,
  recordApiUsage,
  resolveUniversalEpisode,
  resolveUniversalMedia,
  fromS6,
  s1Detail,
  s2Detail,
  s2Qualities,
  s3Detail,
  s4Detail,
  s5Detail,
  s6Detail,
  resolveS6InstantFile,
  resolveS4DirectTarget,
  searchAllServers,
  twinsFor,
  rtPost,
} from './server/cinedorEngine.ts';
import {
  extendGeneratedLink,
  generateDownloadLink,
  listGeneratedLinks,
  makeLinkUnlimited,
  recordDownloadClick,
  revokeGeneratedLink,
  verifyAndResolveLink,
  verifyLinkTokenOnly,
} from './server/linkService.ts';
import {
  getEffectiveRemoteConfig,
  getStoredRemoteConfig,
  resetRemoteConfig,
  sanitizeCustomConfigPath,
  saveRemoteConfig,
} from './server/remoteConfig.ts';
import type { ServerId } from './src/types/cinedor.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  // Fast built-in Gzip + Weak ETag/304 middleware for JSON responses (no external deps)
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path === '/api/u/stream' || req.path === '/api/d/file') {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: any) => {
      try {
        if (res.headersSent) return origJson(body);
        const payload = JSON.stringify(body);
        const buf = Buffer.from(payload, 'utf8');
        const isPublicCacheable =
          req.path.startsWith('/api/u/home') ||
          req.path.startsWith('/api/u/list') ||
          req.path.startsWith('/api/u/search') ||
          req.path.startsWith('/api/u/servers') ||
          req.path.startsWith('/api/u/config') ||
          req.path === '/config' ||
          req.path.endsWith('.json');
        if (isPublicCacheable && res.statusCode === 200) {
          const etag = `W/"${createHash('sha1').update(buf).digest('base64url').slice(0, 16)}"`;
          res.setHeader('ETag', etag);
          if (req.headers['if-none-match'] === etag) {
            res.status(304).end();
            return res;
          }
        }
        const acceptEncoding = String(req.headers['accept-encoding'] || '');
        if (buf.length > 1024 && acceptEncoding.includes('gzip')) {
          const gz = gzipSync(buf, { level: 4 });
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(gz.length));
          res.setHeader('Vary', 'Accept-Encoding, Origin');
          res.send(gz);
          return res;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(buf.length));
        res.send(buf);
        return res;
      } catch {
        return origJson(body);
      }
    }) as typeof res.json;
    next();
  });

  // ==================================================================================
  // Public API CORS, Key/Origin Enforcement & Rate Limit Middleware
  // (Never applied to /api/admin/* routes)
  // ==================================================================================
  const PUBLIC_API_PATHS = [
    '/health',
    '/config',
    '/home',
    '/list',
    '/search',
    '/detail',
    '/play',
    '/tv',
    '/sports',
    '/rating',
    '/api/u',
    '/api/links',
    '/api/d',
  ];

  function applyPublicCors(req: express.Request, res: express.Response, allowedOrigins: string[] = []): void {
    const origin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    const allowOrigin =
      allowedOrigins.length > 0
        ? origin && allowedOrigins.includes(origin)
          ? origin
          : 'null'
        : '*';
    res.setHeader('Access-Control-Allow-Origin', allowOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'X-Api-Key, X-Token, Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Vary', 'Origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }

  app.use(PUBLIC_API_PATHS, (req, res, next) => {
    applyPublicCors(req, res);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  function validateApiKeyIfRequired(
    req: express.Request,
    opts?: { allowSameOriginPortal?: boolean }
  ): { ok: boolean; id: string; rate?: number; origins?: string[]; status?: number; error?: string } {
    const settings = getAllSettings();
    const apiKey = String(req.headers['x-api-key'] || '').trim();
    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    const reqHost = String(req.get('host') || '').trim();
    const isSameOriginPortal = Boolean(
      opts?.allowSameOriginPortal &&
        (!reqOrigin || (reqHost && reqOrigin.replace(/^https?:\/\//i, '') === reqHost))
    );

    if (settings.api_off === '1') {
      return { ok: false, id: '-', status: 503, error: 'The API is paused' };
    }
    if (!apiKey) {
      if (settings.require_key === '1' && !isSameOriginPortal && !verifyAdminSession(extractAdminToken(req))) {
        return { ok: false, id: '-', status: 401, error: 'API key needed (X-Api-Key header)' };
      }
      return { ok: true, id: isSameOriginPortal ? 'portal' : 'open' };
    }
    const row = db.prepare('SELECT * FROM keys WHERE key = ?').get(apiKey) as
      | { id: string; enabled: number; expires: number; origins: string; rate: number }
      | undefined;
    if (!row) {
      return settings.require_key === '1'
        ? { ok: false, id: '-', status: 401, error: 'Wrong API key' }
        : { ok: true, id: 'open' };
    }
    const origins = String(row.origins || '')
      .split(',')
      .map((x) => x.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    if (!row.enabled) return { ok: false, id: row.id, origins, status: 403, error: 'This key is turned off' };
    if (row.expires && row.expires < Date.now()) return { ok: false, id: row.id, origins, status: 403, error: 'This key has expired' };
    if (origins.length && reqOrigin && !origins.includes(reqOrigin)) {
      return { ok: false, id: row.id, origins, status: 403, error: 'This website is not allowed for this key' };
    }
    return { ok: true, id: row.id, rate: row.rate || 0, origins };
  }

  const apiRateLimit: express.RequestHandler = (req, res, next) => {
    const ip = getClientIp(req);
    const key = String(req.headers['x-api-key'] || 'open');
    let keyRate = 0;
    if (key !== 'open') {
      const row = db.prepare('SELECT rate FROM keys WHERE key = ?').get(key) as { rate?: number } | undefined;
      keyRate = row?.rate || 0;
    }
    if (!rateOk(`${ip}|${key}`, keyRate)) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ ok: false, error: 'Too many requests, please wait a minute' });
      return;
    }
    next();
  };

  // ==================================================================================
  // Legacy Android App-Compatible Routes (Preserved 100%)
  // ==================================================================================
  app.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'Cinedor API', version: VERSION });
  });

  app.get('/home', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req);
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      recordApiUsage(auth.id, '/home', '', auth.status || 401, Date.now() - t0);
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const src = req.query.src ? String(req.query.src) : undefined;
    const data = await getHomeCatalog(src);
    recordApiUsage(auth.id, '/home', src ? `src=${src}` : '', 200, Date.now() - t0);
    res.json({
      ...data,
      app: { moviebox: { ask: 'home', note: "The app adds MovieBox's home rows itself." } },
    });
  });

  app.get('/list', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req);
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const cat = String(req.query.cat || 'new');
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const src = req.query.src ? String(req.query.src) : undefined;
    const data = await getCategoryCatalog(cat, page, src);
    recordApiUsage(auth.id, '/list', `cat=${cat}&page=${page}${src ? `&src=${src}` : ''}`, data.ok ? 200 : 400, Date.now() - t0);
    res.status(data.ok ? 200 : 400).json(data);
  });

  app.get('/search', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req);
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const q = String(req.query.q || '').trim();
    const src = req.query.src ? String(req.query.src) : undefined;
    const items = await searchAllServers(q, src);
    recordApiUsage(auth.id, '/search', `q=${q}${src ? `&src=${src}` : ''}`, 200, Date.now() - t0);
    res.json({
      ok: true,
      q,
      items,
      app: { moviebox: { ask: 'search', keyword: q, note: "The app adds MovieBox's results itself." } },
    });
  });

  app.get('/detail', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const src = String(req.query.src || '') as ServerId;
    const id = String(req.query.id || '');
    if (!id) {
      res.status(400).json({ ok: false, error: 'id is needed' });
      return;
    }
    if (src === 's2') {
      const d = await s2Detail(id);
      recordApiUsage(auth.id, '/detail', `src=s2&id=${id}`, d ? 200 : 404, Date.now() - t0);
      if (!d) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      res.json({
        ok: true,
        src,
        item: { src: 's2', id, path: id, title: d.title || '', poster: d.poster || '' },
        synopsis: d.synopsis || '',
        play: { type: 'file', streams: d.streams || [], episodes: d.episodes || [], more: `/play?id=${encodeURIComponent(id)}` },
        download: { type: 'file', note: "The same files: save with the app's own downloader." },
      });
      return;
    }
    if (src === 's3') {
      const it = await s3Detail(id);
      recordApiUsage(auth.id, '/detail', `src=s3&id=${id}`, it ? 200 : 404, Date.now() - t0);
      if (!it) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      const { files, ...rest } = it;
      res.json({ ok: true, src, item: rest, download: { type: 'file', files } });
      return;
    }
    if (src === 's4') {
      const d = await s4Detail(id);
      recordApiUsage(auth.id, '/detail', `src=s4&id=${id}`, d?.item ? 200 : 404, Date.now() - t0);
      if (!d?.item) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      const item = {
        src: 's4' as const,
        id,
        path: id,
        title: d.item.title || '',
        name: d.item.title || '',
        year: d.item.year || '',
        poster: d.item.poster || '',
        kind: (d.item.type === 'series' ? 'series' : 'movie') as 'movie' | 'series',
        lang: '',
        dub: false,
      };
      const twins = await twinsFor(item);
      res.json({
        ok: true,
        src,
        item,
        synopsis: d.synopsis || '',
        audio: d.audio || [],
        seasons: d.seasons || [],
        other_seasons: d.other_seasons || [],
        play: { type: 'app', provider: 'movienestbd', path: id, note: "Open with the app's own Cinedor 4 code." },
        twins,
      });
      return;
    }
    if (src === 's1') {
      const d = await s1Detail(id);
      if (d) {
        const twins = await twinsFor(d.item);
        recordApiUsage(auth.id, '/detail', `src=s1&id=${id}`, 200, Date.now() - t0);
        res.json({
          ok: true,
          src,
          id,
          item: d.item,
          synopsis: d.synopsis,
          subtitles: d.subtitles,
          play: {
            type: 'file',
            streams: d.files.map((f) => ({ quality: f.quality, format: f.format, size: f.size, url: f.url })),
            episodes: d.episodes,
          },
          download: {
            type: 'file',
            files: d.files,
          },
          twins,
        });
        return;
      }
      const name = String(req.query.name || '').trim();
      const fallbackItem = name
        ? {
            src: 's1' as const,
            id,
            path: id,
            title: name,
            name,
            year: String(req.query.year || ''),
            poster: '',
            kind: (['movie', 'series', 'anime'].includes(String(req.query.kind)) ? String(req.query.kind) : 'movie') as
              | 'movie'
              | 'series'
              | 'anime',
            lang: '',
            dub: false,
          }
        : null;
      const twins = fallbackItem ? await twinsFor(fallbackItem) : [];
      recordApiUsage(auth.id, '/detail', `src=s1&id=${id}`, fallbackItem ? 200 : 404, Date.now() - t0);
      if (!fallbackItem) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      res.json({ ok: true, src, id, item: fallbackItem, play: { type: 'file', streams: [], episodes: [] }, download: { type: 'file', files: [] }, twins });
      return;
    }
    if (src === 's5') {
      const d = await s5Detail(id);
      recordApiUsage(auth.id, '/detail', `src=s5&id=${id}`, d ? 200 : 404, Date.now() - t0);
      if (!d) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      const twins = await twinsFor(d.item);
      res.json({
        ok: true,
        src,
        item: d.item,
        synopsis: d.synopsis || '',
        play: {
          type: 'embed',
          url: d.playerUrl,
          streams: d.sources.map((s) => ({ quality: s.q || 'HD', url: s.url || '', type: s.t || 'mkv' })),
          episodes: d.episodes,
        },
        download: {
          type: 'file',
          files: d.sources
            .filter((s) => s.url && !/\.m3u8(\?|$)/i.test(s.url))
            .map((s) => ({ quality: s.q || 'HD', format: (s.t || 'MKV').toUpperCase(), url: s.url || '' })),
        },
        twins,
      });
      return;
    }
    if (src === 's6') {
      const d = await s6Detail(id);
      recordApiUsage(auth.id, '/detail', `src=s6&id=${id}`, d ? 200 : 404, Date.now() - t0);
      if (!d) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      const item = fromS6(d);
      const rawDls = (d.downloadLinks || []).filter((dl) => dl && !dl.is_uploading && dl.url && isSafePublicUrl(String(dl.url), false));
      const files = await Promise.all(
        rawDls.slice(0, 8).map(async (dl) => {
          const rawUrl = String(dl.url || '').trim();
          const inst = await resolveS6InstantFile(rawUrl);
          return {
            quality: dl.quality || 'HD',
            size: String(dl.size || '').trim(),
            language: String(dl.language || item.lang || '').trim(),
            format: inst.directUrl ? 'MKV' : 'PAGE',
            url: inst.directUrl || inst.mirrors[0]?.url || inst.pageUrl || rawUrl,
            mirrors: inst.mirrors,
          };
        })
      );
      const episodes = (d.seasons || []).flatMap((se) =>
        (se.episodes || []).map((ep) => ({
          season: Number(se.seasonNumber) || 1,
          episode: Number(ep.episodeNumber) || 1,
          title: ep.title || `Episode ${ep.episodeNumber || 1}`,
          streams: (ep.servers || [])
            .filter((sv) => sv?.url && isSafePublicUrl(String(sv.url), false))
            .map((sv) => ({ name: sv.name || 'Web Player', url: String(sv.url) })),
          downloads: (ep.downloadLinks || [])
            .filter((dl) => dl && !dl.is_uploading && dl.url && isSafePublicUrl(String(dl.url), false))
            .map((dl) => ({ quality: dl.quality || 'HD', size: dl.size || '', url: String(dl.url) })),
        }))
      );
      const twins = await twinsFor(item);
      res.json({
        ok: true,
        src,
        item,
        synopsis: String(d.overview || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 650),
        play: {
          type: 'embed',
          streams: (d.servers || [])
            .filter((sv) => sv?.url && isSafePublicUrl(String(sv.url), false))
            .map((sv) => ({ quality: 'HD', name: sv.name || 'Web Player', url: String(sv.url) })),
          episodes,
        },
        download: {
          type: 'file',
          files,
        },
        twins,
      });
      return;
    }
    if (src === 'rt') {
      const o = await rtPost(id);
      recordApiUsage(auth.id, '/detail', `src=rt&id=${id}`, o ? 200 : 404, Date.now() - t0);
      if (!o) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      res.json({ ok: true, src, item: { src: 'rt', id, path: id, title: o.title || id }, synopsis: o.description || '' });
      return;
    }
    res.status(400).json({ ok: false, error: 'src must be s1, s2, s3, s4, s5, s6 or rt' });
  });

  app.get('/play', apiRateLimit, async (req, res) => {
    const id = String(req.query.id || '');
    if (!/^\/(movie|series|anime|drama)\//.test(id)) {
      res.status(400).json({ ok: false, error: 'id must be a Cinedor 2 path' });
      return;
    }
    const se = Math.max(1, parseInt(String(req.query.season || '1'), 10) || 1);
    const ep = req.query.ep ? Math.max(1, parseInt(String(req.query.ep), 10) || 1) : 0;
    const streams = await s2Qualities(id, se, ep);
    res.json({ ok: true, id, season: ep ? se : 0, ep, streams });
  });

  app.get('/tv', apiRateLimit, async (_req, res) => {
    res.json(await getTvChannels());
  });

  app.get('/sports', (_req, res) => {
    res.json({
      ok: true,
      matches: [],
      app: {
        moviebox: {
          ask: 'sports',
          host: 'h5-sport.aoneroom.com',
          path: '/wefeed-h5api-bff/live/match-list-v5',
          keep: 'live, or starting within 7 days; drop statusLive 3 (MatchEnded)',
          note: 'The app reads the match list from MovieBox itself.',
        },
      },
    });
  });

  app.get('/rating', (req, res) => {
    const name = String(req.query.name || '').trim();
    if (!name) {
      res.status(400).json({ ok: false, error: 'name is needed' });
      return;
    }
    res.json({
      ok: true,
      name,
      rating: '',
      app: { moviebox: { ask: 'search', keyword: name, field: 'imdbRatingValue' } },
    });
  });

  // ==================================================================================
  // Universal Download Management API Routes (/api/u/* and /api/links/*)
  // ==================================================================================
  const getOriginBase = (req: express.Request) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`).split(',')[0].trim();
    return `${proto}://${host}`;
  };

  const STREAM_TOKEN_TTL_MS = 3 * 3600 * 1000;
  const buildSignedStreamProxyUrl = (rawUrl: string, src: string, forDownload = false): string => {
    const cleanSrc = String(src || '').trim().toLowerCase();
    const expMs = Date.now() + STREAM_TOKEN_TTL_MS;
    const pt = signStreamProxyToken(rawUrl, cleanSrc, expMs);
    const qs = new URLSearchParams({ url: rawUrl });
    if (cleanSrc) qs.set('src', cleanSrc);
    qs.set('pe', String(expMs));
    qs.set('pt', pt);
    if (forDownload) qs.set('dl', '1');
    return `/api/u/stream?${qs.toString()}`;
  };

  const lockStreamOption = (st: any, originBase: string, watchUrl: string, lockEnabled: boolean) => {
    if (!st || !st.url) return st;
    const out = { ...st, playerUrl: watchUrl };
    if (st.type === 'mp4' || st.type === 'hls') {
      const signedPath = buildSignedStreamProxyUrl(String(st.url), String(st.src || ''));
      out.proxyUrl = `${originBase}${signedPath}`;
      if (lockEnabled) {
        out.url = signedPath;
      }
    }
    return out;
  };

  const applyPlayerLockToMedia = (payload: any, originBase: string) => {
    if (!payload || !payload.ok) return payload;
    const cfg = getEffectiveRemoteConfig(originBase);
    const lockEnabled = Boolean(cfg.player.lockToMyPlayer);
    const srcId = payload.resolvedSrc || payload.primarySrc || payload.item?.src || '';
    const itemId = payload.item?.id || '';
    const title = payload.item?.name || payload.item?.title || '';
    const watchQs = new URLSearchParams({ src: String(srcId), id: String(itemId) });
    if (title) watchQs.set('name', String(title));
    const watchUrl = `${originBase}/watch?${watchQs.toString()}`;

    const lockList = (arr: any[]) =>
      Array.isArray(arr) ? arr.map((s) => lockStreamOption(s, originBase, watchUrl, lockEnabled)) : [];

    return {
      ...payload,
      playerUrl: watchUrl,
      playerLocked: lockEnabled,
      bestStream: payload.bestStream ? lockStreamOption(payload.bestStream, originBase, watchUrl, lockEnabled) : null,
      streamOptions: lockList(payload.streamOptions),
      episodes: Array.isArray(payload.episodes)
        ? payload.episodes.map((ep: any) => ({
            ...ep,
            bestStream: ep.bestStream ? lockStreamOption(ep.bestStream, originBase, watchUrl, lockEnabled) : null,
            streams: lockList(ep.streams),
          }))
        : payload.episodes,
    };
  };

  const handlePublicConfig: express.RequestHandler = (req, res) => {
    const cfg = getEffectiveRemoteConfig(getOriginBase(req));
    res.setHeader('Cache-Control', req.query.fresh === '1' ? 'no-store' : 'public, max-age=60');
    res.json({ ok: true, ...cfg });
  };
  app.get('/config', apiRateLimit, handlePublicConfig);
  app.get('/api/u/config', apiRateLimit, handlePublicConfig);

  // Enforce frame-ancestors policy on /watch according to Admin Remote Config
  app.get('/watch', (req, res, next) => {
    const cfg = getEffectiveRemoteConfig(getOriginBase(req));
    if (!cfg.player.allowIframeEmbed) {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    } else if (cfg.player.allowedEmbedOrigins) {
      const origins = cfg.player.allowedEmbedOrigins
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(s));
      if (origins.length > 0) {
        res.setHeader('Content-Security-Policy', `frame-ancestors 'self' ${origins.join(' ')}`);
      }
    }
    next();
  });

  // Safe SSRF-protected MP4 & HLS stream proxy (locked to CINEDOR Player via HMAC token when lockToMyPlayer is enabled)
  app.all('/api/u/stream', apiRateLimit, async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ ok: false, error: 'Method not allowed' });
      return;
    }
    const targetUrl = String(req.query.url || '').trim();
    const src = String(req.query.src || '').trim().toLowerCase();
    const pe = String(req.query.pe || '').trim();
    const pt = String(req.query.pt || '').trim();
    const isDl = req.query.dl === '1';

    if (!targetUrl || !isSafePublicUrl(targetUrl, false)) {
      res.status(400).json({ ok: false, error: 'Invalid or unsafe stream URL' });
      return;
    }

    const cfg = getEffectiveRemoteConfig(getOriginBase(req));
    if (cfg.player.lockToMyPlayer) {
      const validTok = verifyStreamProxyToken(targetUrl, src, pe, pt);
      if (!validTok) {
        res.status(403).json({
          ok: false,
          error: 'Playback is locked to CINEDOR Player only. Use /watch?src=...&id=... to play.',
          playerUrl: `${getOriginBase(req)}/watch`,
        });
        return;
      }
      if (isDl && !cfg.player.allowDownloadButton) {
        res.status(403).json({ ok: false, error: 'Direct downloads are disabled by administrator.' });
        return;
      }
      const fetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
      if (fetchDest === 'document' && !isDl) {
        res.status(403).json({
          ok: false,
          error: 'Direct browser playback is blocked. Open this video inside CINEDOR Player.',
          playerUrl: `${getOriginBase(req)}/watch`,
        });
        return;
      }
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    const onClose = () => {
      if (!res.writableEnded) ctl.abort();
    };
    res.on('close', onClose);

    try {
      const upHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      };
      if (typeof req.headers.range === 'string' && req.headers.range) {
        upHeaders.Range = req.headers.range;
      }
      if (src === 's1' || /hakunaymatata\.com/i.test(targetUrl)) {
        upHeaders.Referer = 'https://moviebox01.com/';
      } else if (src === 's5' || /filmsoo\.vip/i.test(targetUrl)) {
        upHeaders.Referer = 'https://filmsoo.vip/';
      } else if (src === 's2' || /movielinkbd/i.test(targetUrl)) {
        upHeaders.Referer = 'https://movielinkbd.work/';
      }

      const upRes = await fetch(targetUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upHeaders,
        redirect: 'follow',
        signal: ctl.signal,
      });
      clearTimeout(timer);

      const finalUrl = upRes.url || targetUrl;
      if (!isSafePublicUrl(finalUrl, false)) {
        await upRes.body?.cancel().catch(() => {});
        res.status(400).json({ ok: false, error: 'Blocked redirect target' });
        return;
      }

      const ct = String(upRes.headers.get('content-type') || '').toLowerCase();
      if (!upRes.ok && upRes.status !== 206) {
        await upRes.body?.cancel().catch(() => {});
        res.status(upRes.status >= 400 && upRes.status < 600 ? upRes.status : 502).json({
          ok: false,
          error: `Upstream returned HTTP ${upRes.status}`,
        });
        return;
      }

      const mightBeM3u8 =
        ct.includes('mpegurl') ||
        ct.includes('x-mpegurl') ||
        /\.m3u8(\?|$)/i.test(targetUrl) ||
        /\.m3u8(\?|$)/i.test(finalUrl);

      const isKnownVideoBinary =
        ct.startsWith('video/mp4') ||
        ct.startsWith('video/webm') ||
        ct.startsWith('video/x-matroska') ||
        ct.startsWith('video/mp2t') ||
        ct.startsWith('audio/');

      const clNum = Number(upRes.headers.get('content-length') || '0');
      const shouldPeekForM3u8 =
        !mightBeM3u8 &&
        !isKnownVideoBinary &&
        req.method === 'GET' &&
        (ct.startsWith('image/') || clNum === 0 || clNum < 2 * 1024 * 1024);

      let isM3u8 = mightBeM3u8;
      let peekedText: string | null = null;
      let peekedBuffer: Buffer | null = null;

      if (shouldPeekForM3u8 && upRes.body) {
        const reader = upRes.body.getReader();
        const firstChunk = await reader.read();
        if (!firstChunk.done && firstChunk.value) {
          const headStr = Buffer.from(firstChunk.value.slice(0, 64)).toString('utf8').trimStart();
          if (headStr.startsWith('#EXTM3U') && (clNum === 0 || clNum < 2 * 1024 * 1024)) {
            isM3u8 = true;
            const chunks: Uint8Array[] = [firstChunk.value];
            while (true) {
              const next = await reader.read();
              if (next.done) break;
              if (next.value) chunks.push(next.value);
            }
            peekedText = Buffer.concat(chunks).toString('utf8');
          } else {
            // Not a playlist — stream first chunk + remainder straight through
            const restStream = new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(firstChunk.value!);
              },
              async pull(controller) {
                const next = await reader.read();
                if (next.done) controller.close();
                else if (next.value) controller.enqueue(next.value);
              },
              cancel(reason) {
                return reader.cancel(reason);
              },
            });
            // Handle disguised MPEG-TS (0x47) and fMP4/CMAF (ftyp/moof/styp/sidx) segments
            const firstByte = firstChunk.value[0];
            const boxType =
              firstChunk.value.length >= 8
                ? Buffer.from(firstChunk.value.slice(4, 8)).toString('ascii')
                : '';
            const isFmp4 =
              boxType === 'ftyp' ||
              boxType === 'moof' ||
              boxType === 'styp' ||
              boxType === 'sidx' ||
              boxType === 'moov' ||
              boxType === 'mdat';
            const outCt = ct.startsWith('image/')
              ? isFmp4
                ? 'video/mp4'
                : firstByte === 0x47
                  ? 'video/mp2t'
                  : ct || 'application/octet-stream'
              : ct || 'application/octet-stream';
            res.status(upRes.status);
            res.setHeader('Content-Type', outCt);
            if (req.query.dl === '1') {
              const dlNames = buildBrandedDownloadFilename({
                title: String(req.query.title || req.query.name || 'Video'),
                quality: String(req.query.q || ''),
                format: String(req.query.fmt || ''),
                season: Number(req.query.se || 0) || undefined,
                episode: Number(req.query.ep || 0) || undefined,
                contentType: outCt,
                url: finalUrl,
                brand: cfg.player.brandName || 'Cinedor',
              });
              res.setHeader('Content-Disposition', `attachment; filename="${dlNames.ascii}"; filename*=UTF-8''${encodeURIComponent(dlNames.utf8)}`);
            }
            res.setHeader('Accept-Ranges', upRes.headers.get('accept-ranges') || 'bytes');
            res.setHeader('Cache-Control', 'private, max-age=60');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, Content-Range, Accept-Ranges');
            const cl = upRes.headers.get('content-length');
            const cr = upRes.headers.get('content-range');
            if (cl) res.setHeader('Content-Length', cl);
            if (cr) res.setHeader('Content-Range', cr);
            const peekNodeStream = Readable.fromWeb(
              restStream as unknown as NodeWebReadableStream
            );
            peekNodeStream.on('error', () => {
              if (!res.headersSent) res.status(502).end();
              else res.destroy();
            });
            await new Promise<void>((resolve) => {
              const done = () => {
                peekNodeStream.destroy();
                resolve();
              };
              res.once('finish', done);
              res.once('close', done);
              peekNodeStream.pipe(res);
            });
            return;
          }
        } else {
          peekedBuffer = Buffer.alloc(0);
        }
      }

      if (isM3u8 && req.method === 'GET') {
        const text = peekedText !== null ? peekedText : await upRes.text();
        const baseObj = new URL(finalUrl);
        const proxyLine = (rawRef: string) => {
          const trimmed = rawRef.trim();
          if (!trimmed) return trimmed;
          try {
            const abs = new URL(trimmed, baseObj).toString();
            if (!isSafePublicUrl(abs, false)) return '';
            return cfg.player.lockToMyPlayer
              ? buildSignedStreamProxyUrl(abs, src)
              : `/api/u/stream?url=${encodeURIComponent(abs)}${src ? `&src=${encodeURIComponent(src)}` : ''}`;
          } catch {
            return trimmed;
          }
        };
        const rewritten = text
          .split(/\r?\n/)
          .map((line) => {
            const t = line.trim();
            if (!t) return line;
            if (t.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/gi, (_m, uri) => {
                const proxied = proxyLine(uri);
                return proxied ? `URI="${proxied}"` : _m;
              });
            }
            return proxyLine(t) || line;
          })
          .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.status(200).send(rewritten);
        return;
      }

      if (peekedBuffer !== null) {
        res.status(upRes.status).end(peekedBuffer);
        return;
      }

      res.status(upRes.status);
      res.setHeader('Content-Type', ct || 'video/mp4');
      if (req.query.dl === '1') {
        const dlNames = buildBrandedDownloadFilename({
          title: String(req.query.title || req.query.name || 'Video'),
          quality: String(req.query.q || ''),
          format: String(req.query.fmt || ''),
          season: Number(req.query.se || 0) || undefined,
          episode: Number(req.query.ep || 0) || undefined,
          contentType: ct,
          url: finalUrl,
          brand: cfg.player.brandName || 'Cinedor',
        });
        res.setHeader('Content-Disposition', `attachment; filename="${dlNames.ascii}"; filename*=UTF-8''${encodeURIComponent(dlNames.utf8)}`);
      }
      res.setHeader('Accept-Ranges', upRes.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, Content-Range, Accept-Ranges');
      const cl = upRes.headers.get('content-length');
      const cr = upRes.headers.get('content-range');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);

      if (req.method === 'HEAD' || !upRes.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upRes.body as unknown as NodeWebReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.destroy();
      });
      await new Promise<void>((resolve) => {
        const done = () => {
          nodeStream.destroy();
          resolve();
        };
        res.once('finish', done);
        res.once('close', done);
        nodeStream.pipe(res);
      });
    } catch {
      clearTimeout(timer);
      if (!res.headersSent) {
        res.status(502).json({ ok: false, error: 'Stream proxy error' });
      }
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
    }
  });

  app.get('/api/u/home', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const src = req.query.src ? String(req.query.src) : undefined;
    const data = await getHomeCatalog(src);
    recordApiUsage(auth.id, '/api/u/home', src ? `src=${src}` : '', 200, Date.now() - t0);
    res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
    res.json(data);
  });

  app.get('/api/u/list', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const cat = String(req.query.cat || 'new');
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const src = req.query.src ? String(req.query.src) : undefined;
    const data = await getCategoryCatalog(cat, page, src);
    recordApiUsage(auth.id, '/api/u/list', `cat=${cat}&page=${page}`, data.ok ? 200 : 400, Date.now() - t0);
    res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
    res.json(data);
  });

  app.get('/api/u/search', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const q = String(req.query.q || '').trim();
    const src = req.query.src ? String(req.query.src) : undefined;
    const items = await searchAllServers(q, src);
    recordApiUsage(auth.id, '/api/u/search', `q=${q}`, 200, Date.now() - t0);
    res.setHeader('Cache-Control', 'public, max-age=90, stale-while-revalidate=300');
    res.json({ ok: true, q, items });
  });

  const resolveFastCache = new Map<string, { at: number; data: any }>();
  const resolveInflight = new Map<string, Promise<any>>();
  const RESOLVE_FRESH_TTL = 5 * 60 * 1000;
  const RESOLVE_STALE_TTL = 25 * 60 * 1000;

  // Detect signed MovieBox (S1) URLs whose ?t= timestamp is older than 20 minutes
  const hasStaleS1Signature = (payload: any): boolean => {
    const cutoffSec = Math.floor(Date.now() / 1000) - 20 * 60;
    const lists = [
      payload?.streamOptions,
      payload?.streams,
      payload?.episode?.streams,
      payload?.downloadOptions,
    ];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        const raw = String(entry?.url || '');
        if (!raw || entry?.src !== 's1') continue;
        let checkUrl = raw;
        try {
          if (raw.includes('/stream?')) {
            const parsed = new URL(raw, 'http://localhost');
            checkUrl = parsed.searchParams.get('url') || raw;
          }
        } catch {
          // ignore
        }
        const m = checkUrl.match(/[?&]t=(\d{9,11})/);
        if (m && Number(m[1]) < cutoffSec) return true;
      }
    }
    return false;
  };

  const getCachedResolve = async (params: {
    src: ServerId;
    id: string;
    name: string;
    year: string;
    kind: 'movie' | 'series' | 'anime';
    preferSrc?: ServerId;
    fresh?: boolean;
  }): Promise<any> => {
    const rKey = `${params.src}|${params.id}|${params.preferSrc || ''}|${params.name.toLowerCase()}`;
    const now = Date.now();
    const hit = !params.fresh ? resolveFastCache.get(rKey) : undefined;
    if (hit && !hasStaleS1Signature(hit.data)) {
      const age = now - hit.at;
      if (age < RESOLVE_FRESH_TTL) return hit.data;
      if (age < RESOLVE_STALE_TTL) {
        if (!resolveInflight.has(rKey)) {
          const bg = resolveUniversalMedia(params)
            .then((val) => {
              if (val?.ok) resolveFastCache.set(rKey, { at: Date.now(), data: val });
              return val;
            })
            .catch(() => hit.data)
            .finally(() => resolveInflight.delete(rKey));
          resolveInflight.set(rKey, bg);
        }
        return hit.data;
      }
    }
    const existing = resolveInflight.get(rKey);
    if (existing) return existing;
    const p = resolveUniversalMedia(params)
      .then((val) => {
        if (val?.ok) {
          resolveFastCache.set(rKey, { at: Date.now(), data: val });
          if (resolveFastCache.size > 400) {
            for (const k of [...resolveFastCache.keys()].slice(0, 100)) resolveFastCache.delete(k);
          }
        }
        return val;
      })
      .finally(() => resolveInflight.delete(rKey));
    resolveInflight.set(rKey, p);
    return p;
  };

  app.get('/api/u/resolve', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const src = String(req.query.src || '') as ServerId;
    const id = String(req.query.id || '');
    const name = String(req.query.name || '');
    const year = String(req.query.year || '');
    const kind = String(req.query.kind || 'movie') as 'movie' | 'series' | 'anime';
    const preferSrc = req.query.preferSrc ? (String(req.query.preferSrc) as ServerId) : undefined;
    const fresh = req.query.fresh === '1';
    const result = await getCachedResolve({ src, id, name, year, kind, preferSrc, fresh });
    recordApiUsage(auth.id, '/api/u/resolve', `src=${src}&id=${id}`, result.ok ? 200 : 404, Date.now() - t0);
    res.setHeader('Cache-Control', 'private, max-age=90, stale-while-revalidate=600');
    res.status(result.ok ? 200 : 404).json(applyPlayerLockToMedia(result, getOriginBase(req)));
  });

  const episodeFastCache = new Map<string, { at: number; data: any }>();
  const episodeInflight = new Map<string, Promise<any>>();
  app.get('/api/u/episode', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const src = String(req.query.src || '') as ServerId;
    const id = String(req.query.id || '');
    const se = Math.max(1, parseInt(String(req.query.se || '1'), 10) || 1);
    const ep = Math.max(1, parseInt(String(req.query.ep || '1'), 10) || 1);
    const name = String(req.query.name || '');
    const year = String(req.query.year || '');
    const kind = String(req.query.kind || 'series') as 'movie' | 'series' | 'anime';
    const fresh = req.query.fresh === '1';
    const eKey = `${src}|${id}|${se}|${ep}|${name.toLowerCase()}`;
    const now = Date.now();
    const hit = !fresh ? episodeFastCache.get(eKey) : undefined;
    const hitValid = hit && !hasStaleS1Signature(hit.data);
    let result: any;
    if (hitValid && now - hit.at < RESOLVE_FRESH_TTL) {
      result = hit.data;
    } else if (hitValid && now - hit.at < RESOLVE_STALE_TTL) {
      result = hit.data;
      if (!episodeInflight.has(eKey)) {
        const bg = resolveUniversalEpisode({ src, id, se, ep, name, year, kind })
          .then((val) => {
            if (val?.ok) episodeFastCache.set(eKey, { at: Date.now(), data: val });
            return val;
          })
          .catch(() => hit.data)
          .finally(() => episodeInflight.delete(eKey));
        episodeInflight.set(eKey, bg);
      }
    } else {
      const existing = episodeInflight.get(eKey);
      if (existing) {
        result = await existing;
      } else {
        const p = resolveUniversalEpisode({ src, id, se, ep, name, year, kind })
          .then((val) => {
            if (val?.ok) {
              episodeFastCache.set(eKey, { at: Date.now(), data: val });
              if (episodeFastCache.size > 500) {
                for (const k of [...episodeFastCache.keys()].slice(0, 120)) episodeFastCache.delete(k);
              }
            }
            return val;
          })
          .finally(() => episodeInflight.delete(eKey));
        episodeInflight.set(eKey, p);
        result = await p;
      }
    }
    recordApiUsage(auth.id, '/api/u/episode', `src=${src}&id=${id}&se=${se}&ep=${ep}`, result.ok ? 200 : 400, Date.now() - t0);
    const originBase = getOriginBase(req);
    const cfg = getEffectiveRemoteConfig(originBase);
    const watchQs = new URLSearchParams({ src, id, se: String(se), ep: String(ep) });
    if (name) watchQs.set('name', name);
    const watchUrl = `${originBase}/watch?${watchQs.toString()}`;
    const locked = result.ok
      ? (() => {
          const lockEnabled = Boolean(cfg.player.lockToMyPlayer);
          const lockedStreams = (result.episode?.streams || []).map((s: any) =>
            lockStreamOption(s, originBase, watchUrl, lockEnabled)
          );
          const lockedBest = result.episode?.bestStream
            ? lockStreamOption(result.episode.bestStream, originBase, watchUrl, lockEnabled)
            : null;
          return {
            ...result,
            playerUrl: watchUrl,
            playerLocked: lockEnabled,
            episode: {
              ...result.episode,
              bestStream: lockedBest,
              streams: lockedStreams,
            },
          };
        })()
      : result;
    res.setHeader('Cache-Control', 'private, max-age=90, stale-while-revalidate=600');
    res.status(result.ok ? 200 : 400).json(locked);
  });

  app.get('/api/u/servers', apiRateLimit, async (req, res) => {
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    let records = getCachedServerRecords();
    if (req.query.probe === '1' || !records.length || records.every((r) => r.last_checked_at === 0)) {
      records = await probeAllServers();
    }
    res.json({ ok: true, servers: records });
  });

  app.post('/api/links/generate', apiRateLimit, (req, res) => {
    const t0 = Date.now();
    const auth = validateApiKeyIfRequired(req, { allowSameOriginPortal: true });
    if (auth.origins?.length) applyPublicCors(req, res, auth.origins);
    if (!auth.ok) {
      res.status(auth.status || 401).json({ ok: false, error: auth.error });
      return;
    }
    const body = req.body || {};
    const out = generateDownloadLink({
      src: body.src,
      externalId: body.externalId || body.id,
      title: body.title,
      poster: body.poster,
      year: body.year,
      kind: body.kind,
      ttlSeconds: body.ttlSeconds,
      allowShare: body.allowShare,
      maxClicks: body.maxClicks,
      createdBy: verifyAdminSession(extractAdminToken(req)) ? 'admin' : auth.id || 'portal',
    });
    recordApiUsage(auth.id, '/api/links/generate', `src=${body.src || ''}`, out.ok ? 200 : 400, Date.now() - t0);
    res.status(out.ok ? 200 : 400).json(out);
  });

  app.get('/api/d/:linkId', apiRateLimit, async (req, res) => {
    const t0 = Date.now();
    const linkId = String(req.params.linkId || '');
    const token = String(req.query.token || '');
    const preferSrc = req.query.preferSrc ? (String(req.query.preferSrc) as ServerId) : undefined;
    const result = await verifyAndResolveLink(linkId, token, preferSrc);
    recordApiUsage('page', '/api/d/:linkId', `id=${linkId}`, result.ok ? 200 : 403, Date.now() - t0);
    if (!result.ok) {
      res.status(result.code === 'NOT_FOUND' ? 404 : 403).json(result);
      return;
    }
    const originBase = getOriginBase(req);
    res.json({
      ...result,
      media: result.media ? applyPlayerLockToMedia(result.media, originBase) : result.media,
    });
  });

  function buildBrandedDownloadFilename(params: {
    title: string;
    quality?: string;
    format?: string;
    season?: number;
    episode?: number;
    contentType?: string;
    url: string;
    brand?: string;
  }): { ascii: string; utf8: string } {
    const rawBrand = String(params.brand || getStoredRemoteConfig().player?.brandName || 'Cinedor')
      .replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 32) || 'Cinedor';
    const rawTitle =
      String(params.title || 'Media')
        .replace(/\|.*$/g, '')
        .replace(/\b(download|watch\s+online|full\s+movie|full\s+series)\b/gi, ' ')
        .replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 96) || 'Media';

    const se = Number(params.season) || 0;
    const ep = Number(params.episode) || 0;
    const epTag =
      se > 0 && ep > 0
        ? ` S${String(se).padStart(2, '0')}E${String(ep).padStart(2, '0')}`
        : ep > 0
        ? ` E${String(ep).padStart(2, '0')}`
        : '';

    const qClean = String(params.quality || '')
      .replace(/[^A-Za-z0-9._ -]/g, '')
      .trim()
      .slice(0, 24);
    const qTag = qClean && !/^hd$/i.test(qClean) ? ` (${qClean})` : '';

    const ct = String(params.contentType || '').toLowerCase();
    const fmt = String(params.format || '').toLowerCase();
    const urlLow = String(params.url || '').toLowerCase();
    const ext =
      ct.includes('matroska') || ct.includes('mkv') || fmt === 'mkv' || /\.mkv(\?|$)/.test(urlLow)
        ? 'mkv'
        : ct.includes('webm') || fmt === 'webm' || /\.webm(\?|$)/.test(urlLow)
        ? 'webm'
        : 'mp4';

    const utf8 = `${rawBrand} - ${rawTitle}${epTag}${qTag}.${ext}`
      .replace(/[\x00-\x1f\r\n"/\\<>:*?|;]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const asciiBrand = rawBrand.replace(/[^\x20-\x7E]/g, '').trim() || 'Cinedor';
    const asciiBase = utf8
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const ascii =
      asciiBase.startsWith(`${asciiBrand} - .`) || asciiBase.length < asciiBrand.length + 7
        ? `${asciiBrand} - Video${epTag}${qTag}.${ext}`.replace(/[^\x20-\x7E]/g, '')
        : asciiBase;
    return { ascii, utf8 };
  }

  app.all('/api/links/go', apiRateLimit, async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ ok: false, error: 'Method not allowed' });
      return;
    }

    const linkId = String(req.query.id || '');
    const token = String(req.query.token || '');
    const target = String(req.query.target || '');
    const fileId = String(req.query.fileId || '').trim();
    const src = String(req.query.src || 's2');
    const qHint = String(req.query.q || '');
    let fmtHint = String(req.query.fmt || '');
    const seHint = parseInt(String(req.query.se || '0'), 10) || 0;
    const epHint = parseInt(String(req.query.ep || '0'), 10) || 0;

    const check = verifyLinkTokenOnly(linkId, token);
    if (!check.ok) {
      res.status(403).json(check);
      return;
    }

    let finalTarget = target;
    if (src === 's6') {
      const safeFileId = /^[A-Za-z0-9]{4,32}$/.test(fileId)
        ? fileId
        : (target.match(/^https:\/\/(?:mhbcloud\.xyz|new\.driveshare\.top)\/(?:file|instant)\/([A-Za-z0-9]{4,32})/i) || [])[1] || '';
      if (safeFileId) {
        const inst = await resolveS6InstantFile(safeFileId).catch(() => null);
        if (inst?.directUrl && isSafePublicUrl(inst.directUrl, false)) {
          finalTarget = inst.directUrl;
          fmtHint = '';
        } else if (inst?.mirrors[0]?.url && isSafePublicUrl(inst.mirrors[0].url, false)) {
          finalTarget = inst.mirrors[0].url;
        } else if (inst?.pageUrl && isSafePublicUrl(inst.pageUrl, false)) {
          finalTarget = inst.pageUrl;
        }
      }
    } else if (src === 's4' && /^https:\/\/(?:[a-z0-9-]+\.)*movienestbd\.[a-z]{2,}\/file\/[^/]+$/i.test(target)) {
      const s4Res = await resolveS4DirectTarget(target).catch(() => null);
      if (s4Res?.directUrl && isSafePublicUrl(s4Res.directUrl, false)) {
        finalTarget = s4Res.directUrl;
        fmtHint = '';
      } else if (s4Res?.pageUrl && isSafePublicUrl(s4Res.pageUrl, false)) {
        finalTarget = s4Res.pageUrl;
      }
    }

    if (!isSafePublicUrl(finalTarget, false) || /\.m3u8(\?|$)/i.test(finalTarget)) {
      recordDownloadClick(linkId, src, false);
      logServerError({ src, route: '/api/links/go', itemId: linkId, errorCode: 'BLOCKED_URL', message: 'Blocked invalid or HLS download target' });
      res.status(400).json({ ok: false, error: 'Target URL is not a valid direct download file' });
      return;
    }

    if (fmtHint.toUpperCase() === 'PAGE') {
      if (req.method === 'GET') recordDownloadClick(linkId, src, true);
      res.redirect(302, finalTarget);
      return;
    }

    const ctl = new AbortController();
    const connectTimer = setTimeout(() => ctl.abort(), 15000);
    const onResClose = () => {
      if (!res.writableEnded) ctl.abort();
    };
    res.on('close', onResClose);

    try {
      const upHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      };
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
      if (rangeHeader) upHeaders.Range = rangeHeader;
      if (src === 's5') upHeaders.Referer = 'https://filmsoo.vip/';
      else if (src === 's1' || /hakunaymatata\.com/i.test(finalTarget)) upHeaders.Referer = 'https://moviebox01.com/';

      const upRes = await fetch(finalTarget, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upHeaders,
        redirect: 'follow',
        signal: ctl.signal,
      });
      clearTimeout(connectTimer);

      const contentType = String(upRes.headers.get('content-type') || '').toLowerCase();
      if (!upRes.ok || contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        await upRes.body?.cancel().catch(() => {});
        if (req.method === 'GET') recordDownloadClick(linkId, src, true);
        res.redirect(302, finalTarget);
        return;
      }

      if (req.method === 'GET' && (!rangeHeader || /^bytes=0-/i.test(rangeHeader))) {
        recordDownloadClick(linkId, src, true);
      }

      const names = buildBrandedDownloadFilename({
        title: check.link.title,
        quality: qHint,
        format: fmtHint,
        season: seHint,
        episode: epHint,
        contentType,
        url: finalTarget,
      });

      res.status(upRes.status);
      res.setHeader('Content-Disposition', `attachment; filename="${names.ascii}"; filename*=UTF-8''${encodeURIComponent(names.utf8)}`);
      res.setHeader('Content-Type', contentType || 'application/octet-stream');
      res.setHeader('Accept-Ranges', upRes.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, Content-Range, Accept-Ranges');

      const len = upRes.headers.get('content-length');
      const cr = upRes.headers.get('content-range');
      if (len) res.setHeader('Content-Length', len);
      if (cr) res.setHeader('Content-Range', cr);

      if (req.method === 'HEAD' || !upRes.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upRes.body as unknown as NodeWebReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.destroy();
      });
      await new Promise<void>((resolve) => {
        res.on('finish', resolve);
        res.on('close', resolve);
        nodeStream.pipe(res);
      });
    } catch {
      clearTimeout(connectTimer);
      if (!res.headersSent) {
        if (req.method === 'GET') recordDownloadClick(linkId, src, true);
        res.redirect(302, finalTarget);
      }
    } finally {
      clearTimeout(connectTimer);
      res.off('close', onResClose);
    }
  });

  // ==================================================================================
  // Admin Authentication & Protected Admin Console API (/api/admin/*)
  // ==================================================================================
  app.get('/api/admin/auth/status', (req, res) => {
    const hasEnv = hasEnvAdminPassword();
    const hasClaimed = hasClaimedAdminPassword();
    const token = extractAdminToken(req);
    const authenticated = verifyAdminSession(token);
    res.json({
      ok: true,
      authenticated,
      needsClaim: !hasEnv && !hasClaimed,
      mode: hasEnv ? 'env' : 'claimed',
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    if (hasEnvAdminPassword() || hasClaimedAdminPassword()) {
      res.status(409).json({ ok: false, error: 'Admin password is already configured' });
      return;
    }
    const password = String(req.body?.password || '').trim();
    if (password.length < 6) {
      res.status(400).json({ ok: false, error: 'Password must be at least 6 characters' });
      return;
    }
    db.prepare('INSERT INTO admin_auth (id, password_hash, created_at) VALUES (?, ?, ?)').run(
      'primary',
      hashPassword(password),
      Date.now()
    );
    const session = issueAdminSession();
    res.cookie('cd_admin', session.token, {
      httpOnly: true,
      secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
      sameSite: 'none',
      partitioned: true,
      maxAge: 7 * 86400 * 1000,
    });
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  const loginAttempts = new Map<string, { n: number; at: number }>();

  app.post('/api/admin/auth/login', (req, res) => {
    const ip = getClientIp(req);
    const rec = loginAttempts.get(ip) || { n: 0, at: Date.now() };
    if (Date.now() - rec.at > 15 * 60000) {
      rec.n = 0;
      rec.at = Date.now();
    }
    if (rec.n >= 8) {
      res.status(429).json({ ok: false, error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }
    const password = String(req.body?.password || '');
    if (!verifyAdminPassword(password)) {
      rec.n += 1;
      loginAttempts.set(ip, rec);
      res.status(401).json({ ok: false, error: 'Incorrect password' });
      return;
    }
    loginAttempts.delete(ip);
    const session = issueAdminSession();
    res.cookie('cd_admin', session.token, {
      httpOnly: true,
      secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
      sameSite: 'none',
      partitioned: true,
      maxAge: 7 * 86400 * 1000,
    });
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/auth/logout', (_req, res) => {
    res.clearCookie('cd_admin');
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const now = Date.now();
    const today = dayOf(now);
    const days = Array.from({ length: 14 }, (_, i) => dayOf(now - (13 - i) * 864e5));

    const dailyRows = db
      .prepare('SELECT day, SUM(n) AS n, SUM(err) AS err FROM daily WHERE day >= ? GROUP BY day')
      .all(days[0]) as Array<{ day: string; n: number; err: number }>;
    const byDay = Object.fromEntries(dailyRows.map((r) => [r.day, r]));

    const dlStatRows = db
      .prepare('SELECT day, SUM(clicks) AS clicks, SUM(success_count) AS ok, SUM(fail_count) AS fail FROM download_stats WHERE day >= ? GROUP BY day')
      .all(days[0]) as Array<{ day: string; clicks: number; ok: number; fail: number }>;
    const dlByDay = Object.fromEntries(dlStatRows.map((r) => [r.day, r]));

    const keys = db.prepare('SELECT enabled, expires FROM keys').all() as Array<{ enabled: number; expires: number }>;
    const links = db.prepare('SELECT status, expires_at, click_count FROM link_tokens').all() as Array<{
      status: string;
      expires_at: number;
      click_count: number;
    }>;
    const servers = getCachedServerRecords();
    const brokenCount = (
      db.prepare("SELECT COUNT(*) AS c FROM download_records WHERE media_role = 'download' AND verified_ok = 0").get() as { c: number }
    ).c;
    const errCount24h = (
      db.prepare('SELECT COUNT(*) AS c FROM error_logs WHERE at >= ?').get(now - 864e5) as { c: number }
    ).c;

    const totalClicks = links.reduce((sum, l) => sum + (l.click_count || 0), 0);
    const activeLinks = links.filter((l) => l.status === 'active' && l.expires_at >= now).length;

    res.json({
      ok: true,
      today: {
        requests: byDay[today]?.n || 0,
        errors: byDay[today]?.err || 0,
        clicks: dlByDay[today]?.clicks || 0,
      },
      keys: {
        active: keys.filter((k) => k.enabled && !(k.expires && k.expires < now)).length,
        total: keys.length,
      },
      links: {
        active: activeLinks,
        total: links.length,
        totalClicks,
      },
      servers: {
        online: servers.filter((s) => s.status === 'online' || s.status === 'app_delegated').length,
        total: servers.length,
        list: servers,
      },
      brokenDownloadsCount: brokenCount,
      errCount24h,
      days: days.map((d) => ({
        day: d,
        requests: byDay[d]?.n || 0,
        errors: byDay[d]?.err || 0,
        clicks: dlByDay[d]?.clicks || 0,
        success: dlByDay[d]?.ok || 0,
        fail: dlByDay[d]?.fail || 0,
      })),
      settings: getAllSettings(),
    });
  });

  app.get('/api/admin/servers', requireAdmin, (_req, res) => {
    res.json({ ok: true, servers: getCachedServerRecords() });
  });

  app.post('/api/admin/servers/probe', requireAdmin, async (_req, res) => {
    const servers = await probeAllServers();
    res.json({ ok: true, servers });
  });

  app.post('/api/admin/servers/toggle', requireAdmin, (req, res) => {
    const id = String(req.body?.id || '');
    const off = Boolean(req.body?.off);
    if (!['s1', 's2', 's3', 's4', 's5', 's6', 'rt', 'tv'].includes(id)) {
      res.status(400).json({ ok: false, error: 'Invalid server ID' });
      return;
    }
    setSetting(`off_${id}`, off ? '1' : '0');
    db.prepare(`UPDATE server_records SET status = ? WHERE id = ?`).run(off ? 'offline' : 'unknown', id);
    res.json({ ok: true, servers: getCachedServerRecords() });
  });

  app.get('/api/admin/broken-downloads', requireAdmin, (_req, res) => {
    const rows = db.prepare(`
      SELECT d.id, d.source_key, d.src, COALESCE(s.title, d.source_key) AS title, d.quality, d.format, d.target_url, d.verify_status, d.content_type, d.last_verified_at
      FROM download_records d
      LEFT JOIN source_records s ON s.source_key = d.source_key
      WHERE d.media_role = 'download' AND d.verified_ok = 0
      ORDER BY d.last_verified_at DESC
      LIMIT 150
    `).all();
    res.json({ ok: true, items: rows });
  });

  app.get('/api/admin/links', requireAdmin, (req, res) => {
    const status = req.query.status ? String(req.query.status) : undefined;
    res.json({ ok: true, links: listGeneratedLinks(status) });
  });

  app.post('/api/admin/links/revoke', requireAdmin, (req, res) => {
    const linkId = String(req.body?.linkId || '');
    const ok = revokeGeneratedLink(linkId);
    res.json({ ok });
  });

  app.post('/api/admin/links/extend', requireAdmin, (req, res) => {
    const linkId = String(req.body?.linkId || '');
    const addSeconds = req.body?.permanent ? 0 : Math.max(60, Number(req.body?.addSeconds) || 86400);
    const updated = extendGeneratedLink(linkId, addSeconds);
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Link not found' });
      return;
    }
    res.json({ ok: true, link: updated });
  });

  app.post('/api/admin/links/unlimited', requireAdmin, (req, res) => {
    const linkId = String(req.body?.linkId || '');
    const updated = makeLinkUnlimited(linkId);
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Link not found' });
      return;
    }
    res.json({ ok: true, link: updated });
  });

  app.get('/api/admin/keys', requireAdmin, (_req, res) => {
    const now = Date.now();
    const rows = db.prepare('SELECT * FROM keys ORDER BY created DESC').all() as Array<{
      id: string;
      key: string;
      name: string;
      created: number;
      expires: number;
      enabled: number;
      origins: string;
      rate: number;
    }>;
    const keys = rows.map((k) => ({
      ...k,
      enabled: Boolean(k.enabled),
      today: 0,
      total: 0,
      last: 0,
      state: !k.enabled ? 'off' : k.expires && k.expires < now ? 'expired' : 'active',
    }));
    res.json({ ok: true, keys });
  });

  app.post('/api/admin/keys/create', requireAdmin, (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) {
      res.status(400).json({ ok: false, error: 'Key name is required' });
      return;
    }
    const days = Math.max(0, Math.min(36500, Number(req.body?.days) || 0));
    const id = randomCode(7).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
    const key = 'cd_' + randomCode(24).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
    const now = Date.now();
    const expires = days ? now + days * 864e5 : 0;
    const rate = Math.max(0, Math.min(100000, Number(req.body?.rate) || 0));
    db.prepare('INSERT INTO keys (id, key, name, created, expires, enabled, origins, rate) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(
      id,
      key,
      name,
      now,
      expires,
      String(req.body?.origins || '').trim(),
      rate
    );
    res.json({ ok: true, id, key });
  });

  app.post('/api/admin/keys/toggle', requireAdmin, (req, res) => {
    const id = String(req.body?.id || '');
    const enabled = req.body?.enabled ? 1 : 0;
    db.prepare('UPDATE keys SET enabled = ? WHERE id = ?').run(enabled, id);
    res.json({ ok: true });
  });

  app.post('/api/admin/keys/delete', requireAdmin, (req, res) => {
    const id = String(req.body?.id || '');
    db.prepare('DELETE FROM keys WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.get('/api/admin/logs', requireAdmin, (_req, res) => {
    const errorLogs = db.prepare('SELECT * FROM error_logs ORDER BY id DESC LIMIT 120').all();
    const requestLogs = db.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 120').all();
    res.json({ ok: true, errorLogs, requestLogs });
  });

  app.get('/api/admin/config', requireAdmin, (req, res) => {
    const stored = getStoredRemoteConfig();
    const effective = getEffectiveRemoteConfig(getOriginBase(req));
    res.json({ ok: true, config: stored, effective });
  });

  app.post('/api/admin/config', requireAdmin, (req, res) => {
    const raw = req.body?.config ?? req.body;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      res.status(400).json({ ok: false, error: 'Config payload must be a JSON object' });
      return;
    }
    const saved = saveRemoteConfig(raw);
    const effective = getEffectiveRemoteConfig(getOriginBase(req));
    res.json({ ok: true, config: saved, effective });
  });

  app.post('/api/admin/config/reset', requireAdmin, (req, res) => {
    const saved = resetRemoteConfig();
    const effective = getEffectiveRemoteConfig(getOriginBase(req));
    res.json({ ok: true, config: saved, effective });
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const allowed = ['require_key', 'require_token', 'api_off', 'rate', 'default_link_ttl_sec'];
    const body = req.body || {};
    for (const k of allowed) {
      if (body[k] === undefined) continue;
      if (k === 'rate') {
        setSetting(k, String(Math.max(1, Number(body[k]) || 300)));
      } else if (k === 'default_link_ttl_sec') {
        const val = Number(body[k]);
        setSetting(k, String(Number.isFinite(val) && val === 0 ? 0 : Math.max(60, Math.min(30 * 86400, val || 3600))));
      } else {
        setSetting(k, body[k] ? '1' : '0');
      }
    }
    res.json({ ok: true, settings: getAllSettings() });
  });

  app.get('/api/admin/export', requireAdmin, (_req, res) => {
    const readSafe = (rel: string) => {
      try {
        return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      } catch {
        return '';
      }
    };
    res.json({
      ok: true,
      files: [
        { name: 'cloudflare/worker.js', description: 'Upgraded single-file Cloudflare Worker (v2.1.0)', content: readSafe('cloudflare/worker.js') },
        {
          name: 'cloudflare/migrations/0001_universal_downloads.sql',
          description: 'Non-destructive additive D1 schema migration',
          content: readSafe('cloudflare/migrations/0001_universal_downloads.sql'),
        },
        {
          name: 'cloudflare/wrangler.toml.example',
          description: 'Wrangler configuration template',
          content: readSafe('cloudflare/wrangler.toml.example'),
        },
      ],
    });
  });

  // Dynamic Custom Remote Config JSON Path (e.g. /cinedor.json, /my-app.json)
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'OPTIONS') {
      next();
      return;
    }
    const reqPath = (req.path || '/').replace(/\/+$/, '') || '/';
    if (
      reqPath === '/' ||
      reqPath.startsWith('/api/') ||
      reqPath.startsWith('/admin') ||
      reqPath.startsWith('/d/') ||
      reqPath.startsWith('/watch') ||
      reqPath.startsWith('/src/') ||
      reqPath.startsWith('/assets/') ||
      reqPath.startsWith('/@')
    ) {
      next();
      return;
    }
    const stored = getStoredRemoteConfig();
    const customPath = sanitizeCustomConfigPath(stored.customConfigPath, '/cinedor.json');
    if (customPath && reqPath === customPath) {
      applyPublicCors(req, res);
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      const cfg = getEffectiveRemoteConfig(getOriginBase(req));
      res.setHeader('Cache-Control', req.query.fresh === '1' ? 'no-store' : 'public, max-age=60, stale-while-revalidate=300');
      res.json({ ok: true, ...cfg });
      return;
    }
    next();
  });

  // ==================================================================================
  // Vite Middleware (Dev) or Static Assets (Prod) + SPA Fallback
  // ==================================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CINEDOR Universal Download Management System running on http://0.0.0.0:${PORT}`);

    // Background cache pre-warmer: zero cold start for home, top categories, server health, and spotlight titles
    const runWarm = async () => {
      try {
        const { homeItems } = await prewarmEngineCaches();
        const topItems = homeItems.slice(0, 3);
        for (const it of topItems) {
          if (it?.src && it?.id) {
            getCachedResolve({
              src: it.src as ServerId,
              id: it.id,
              name: it.name || it.title || '',
              year: it.year || '',
              kind: (it.kind || 'movie') as 'movie' | 'series' | 'anime',
            }).catch(() => {});
          }
        }
        const recs = getCachedServerRecords();
        if (!recs.length || recs.every((r) => r.last_checked_at === 0)) {
          probeAllServers().catch(() => {});
        }
      } catch {
        // non-blocking warm-up
      }
    };
    setTimeout(runWarm, 2500);
    setInterval(runWarm, 8 * 60 * 1000).unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
