import { db, dayOf, getAllSettings } from './db.ts';
import { isSafePublicUrl, sha256Hex } from './security.ts';
import type {
  DownloadOption,
  EpisodeGroup,
  MediaItem,
  SeasonSummary,
  ServerAlternative,
  ServerHealthRecord,
  ServerId,
  StreamOption,
  UniversalMediaPayload,
} from '../src/types/cinedor.ts';

export const ENV_CFG = {
  S2_URL: (process.env.S2_URL || 'https://cinedor-server2.khanbhai19u.workers.dev').replace(/\/+$/, ''),
  S4_URL: (process.env.S4_URL || 'https://serverofficial3.cinedor.workers.dev').replace(/\/+$/, ''),
  S5_URL: (process.env.S5_URL || 'https://filmsoo.vip').replace(/\/+$/, ''),
  S6_URL: (process.env.S6_URL || 'https://moviehubbd.net').replace(/\/+$/, ''),
  TV_BASE: (process.env.TV_BASE || 'https://cinedor.netlify.app/tv/').replace(/\/+$/, '') + '/',
};

export const RT_BASE = 'https://rtally.site';
export const MB_API_BASE = 'https://h5-api.aoneroom.com';
export const MB_WEB_ORIGIN = 'https://moviebox01.com';
export const MB_HOSTS = [MB_API_BASE, MB_WEB_ORIGIN];
export const BD_HOSTS = ['https://bdhdmusic23.hair', 'https://bdhdmusic23.casa'];
export const MH_HOSTS = [...new Set([ENV_CFG.S6_URL, 'https://moviehubbd.net', 'https://moviehubbd.one', 'https://moviehubbd.org'])];
export const TV_FALLBACK: Array<[string, string]> = [
  ['https://iptv-org.github.io/iptv/countries/bd.m3u', 'Bangladesh'],
  ['https://iptv-org.github.io/iptv/countries/in.m3u', 'International'],
];
export const VERSION = '2.4.0';
export const SERVER_META: Array<{ id: ServerId; name: string; role: string }> = [
  { id: 's1', name: 'Cinedor 1 (MovieBox)', role: 'stream_download' },
  { id: 's2', name: 'Cinedor 2', role: 'stream_download' },
  { id: 's3', name: 'Cinedor 3 (BDHD)', role: 'direct_download' },
  { id: 's4', name: 'Cinedor 4 (MovieNestBD)', role: 'app_catalog' },
  { id: 's5', name: 'Cinedor 5 (FilmSoo)', role: 'stream_download' },
  { id: 's6', name: 'Cinedor 6 (MovieHubBD)', role: 'stream_download' },
  { id: 'rt', name: 'Embed Server (RT)', role: 'embed_only' },
  { id: 'tv', name: 'Live TV Lists', role: 'live_tv' },
];

const SERVER_NAME_MAP: Record<string, string> = Object.fromEntries(SERVER_META.map((s) => [s.id, s.name]));
const UA = { 'User-Agent': 'CinedorAPI/2.1' };
const LAST_HOST_ERR = new Map<string, string>();
const enc = encodeURIComponent;

function isOff(src: string): boolean {
  const settings = getAllSettings();
  return settings[`off_${src}`] === '1';
}

function hostKey(u: string): string {
  const m = String(u).match(/^https?:\/\/([^/]+)/);
  return m ? m[1] : String(u);
}

function noteHost(u: string, why: string): void {
  if (why) LAST_HOST_ERR.set(hostKey(u), why);
  else LAST_HOST_ERR.delete(hostKey(u));
}

export function logServerError(params: {
  src: string;
  route: string;
  itemId?: string;
  errorCode: string;
  message: string;
  retryCount?: number;
  resolvedBySrc?: string;
}): void {
  try {
    db.prepare(`
      INSERT INTO error_logs (at, src, route, item_id, error_code, message, retry_count, resolved_by_src)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      Date.now(),
      params.src,
      params.route,
      params.itemId || '',
      params.errorCode,
      params.message.slice(0, 300),
      params.retryCount || 0,
      params.resolvedBySrc || ''
    );
  } catch {
    // Non-blocking error telemetry
  }
}

async function fetchWithRetry(
  url: string,
  opts: { ms?: number; retries?: number; headers?: Record<string, string>; src?: string; route?: string; itemId?: string } = {}
): Promise<Response | null> {
  if (!isSafePublicUrl(url, false)) {
    noteHost(url, 'Blocked unsafe URL');
    return null;
  }
  const ms = opts.ms ?? 12000;
  const retries = opts.retries ?? 1;
  let lastErr = '';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(url, {
        headers: { ...UA, ...(opts.headers || {}) },
        signal: ctl.signal,
      });
      if (res.ok) {
        noteHost(url, '');
        return res;
      }
      lastErr = `HTTP ${res.status}`;
      noteHost(url, lastErr);
      if (res.status < 500 && res.status !== 429) {
        break;
      }
    } catch (e: unknown) {
      const errObj = e as { name?: string; message?: string };
      lastErr = errObj?.name === 'AbortError' ? 'Timed out' : 'Could not connect';
      noteHost(url, lastErr);
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  if (opts.src && lastErr) {
    logServerError({
      src: opts.src,
      route: opts.route || 'fetch',
      itemId: opts.itemId,
      errorCode: lastErr.startsWith('HTTP') ? lastErr : 'NETWORK',
      message: `${url} -> ${lastErr}`,
      retryCount: retries,
    });
  }
  return null;
}

export async function getJson<T = unknown>(
  url: string,
  ms = 12000,
  src?: string,
  route?: string,
  itemId?: string
): Promise<T | null> {
  const res = await fetchWithRetry(url, {
    ms,
    retries: 1,
    headers: { Accept: 'application/json' },
    src,
    route,
    itemId,
  });
  if (!res) return null;
  try {
    return (await res.json()) as T;
  } catch {
    noteHost(url, 'Invalid JSON');
    return null;
  }
}

export async function getText(
  url: string,
  ms = 12000,
  src?: string,
  route?: string,
  itemId?: string
): Promise<string | null> {
  const res = await fetchWithRetry(url, {
    ms,
    retries: 1,
    headers: { Accept: 'text/html,*/*' },
    src,
    route,
    itemId,
  });
  if (!res) return null;
  try {
    return await res.text();
  } catch {
    return null;
  }
}

// MovieBox (S1) CDN URLs are signed with a ?t=<unix seconds> timestamp and stop working after a while.
// Anything cached that still carries such a URL older than this must not be served again.
const SIGNED_URL_MAX_AGE_SEC = 20 * 60;
const SIGNED_HOST_RE = /hakunaymatata\.com|aoneroom\.com/i;

/** True when the value (any JSON-able payload or string) holds an expired signed MovieBox URL, also inside proxy URLs. */
export function hasStaleSignedUrl(value: unknown, maxAgeSec = SIGNED_URL_MAX_AGE_SEC): boolean {
  if (value == null) return false;
  let text = '';
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    return false;
  }
  if (!text || !SIGNED_HOST_RE.test(text)) return false;
  const plain = text
    .replace(/%3A/gi, ':')
    .replace(/%2F/gi, '/')
    .replace(/%3F/gi, '?')
    .replace(/%26/gi, '&')
    .replace(/%3D/gi, '=');
  const cutoff = Math.floor(Date.now() / 1000) - maxAgeSec;
  for (const m of plain.matchAll(/https?:\/\/[^"'\s\\<>]+/gi)) {
    const u = m[0];
    if (!SIGNED_HOST_RE.test(u)) continue;
    const t = u.match(/[?&]t=(\d{9,11})(?!\d)/);
    if (t && Number(t[1]) < cutoff) return true;
  }
  return false;
}

const memCache = new Map<string, { at: number; value: unknown }>();
const inflightCache = new Map<string, Promise<unknown>>();
async function cached<T>(key: string, minutes: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const ttlMs = minutes * 60000;
  let hit = memCache.get(key);
  // Never serve (or fall back to) a cached value whose signed S1 links have expired
  if (hit && now - hit.at > 60000 && hasStaleSignedUrl(hit.value)) {
    memCache.delete(key);
    hit = undefined;
  }
  if (hit) {
    const age = now - hit.at;
    if (age < ttlMs) return hit.value as T;
    // Stale-while-revalidate: return stale data instantly while refreshing in background
    if (age < ttlMs * 12) {
      if (!inflightCache.has(key)) {
        const bg = fn()
          .then((val) => {
            if (val != null && (!Array.isArray(val) || val.length > 0)) {
              memCache.set(key, { at: Date.now(), value: val });
            }
            return val;
          })
          .catch(() => hit.value as T)
          .finally(() => inflightCache.delete(key));
        inflightCache.set(key, bg);
      }
      return hit.value as T;
    }
  }
  const existing = inflightCache.get(key);
  if (existing) return existing as Promise<T>;
  const promise = fn()
    .then((value) => {
      if (value != null && (!Array.isArray(value) || value.length > 0)) {
        memCache.set(key, { at: Date.now(), value });
        if (memCache.size > 1500) {
          for (const k of [...memCache.keys()].slice(0, 350)) memCache.delete(k);
        }
      }
      return value;
    })
    .catch(() => (hit ? (hit.value as T) : (null as T)))
    .finally(() => inflightCache.delete(key));
  inflightCache.set(key, promise);
  return promise;
}

const within = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

// ---------- String & Name Normalization ----------
const LANG_WORDS: Array<[string, RegExp]> = [
  ['Bangla', /\b(bangla|bengali)\b/i],
  ['Hindi', /\bhindi\b/i],
  ['Tamil', /\btamil\b/i],
  ['Telugu', /\btelugu\b/i],
  ['English', /\benglish\b/i],
  ['Korean', /\bkorean\b/i],
];
const ENT: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  nbsp: ' ',
  '#039': "'",
};
const unEntity = (t: string): string =>
  String(t || '').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, c: string) =>
    c[0] === '#'
      ? String.fromCodePoint(c[1].toLowerCase() === 'x' ? parseInt(c.slice(2), 16) : Number(c.slice(1)))
      : ENT[c.toLowerCase()] || m
  );

export function cleanName(t: string): string {
  return unEntity(t)
    .replace(/\|.*$/g, ' ')
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/[\s–-]+(hindi|bangla|tamil|telugu|english)\s+not\s+available\b/gi, ' ')
    .replace(/\b(org\s+)?(bangla|bengali|hindi|tamil|telugu|english|korean)\s+(dubbed|dub)\b.*$/i, ' ')
    .replace(/\((19|20)\d{2}\)/g, ' ')
    .replace(
      /\b(full\s*hd|hdtc|hdts|hdcam|hdrip|pre-?dvd|cam-?rip|dvdscr|tsrip|telesync|telecine|hq-?rip|web-?dl|web-?rip|bluray|brrip|dvdrip|hevc|x26[45]|10bit|1080p|720p|480p|4k|uhd|org|dual audio|multi audio|esub|ddp?5\.?1|dd5\.?1|aac|atmos|hdr10\+?|a special look|best quality.*|new)\b/gi,
      ' '
    )
    .replace(/\[[^\]]*$/, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[\s,&+|:–-]+$/, '')
    .replace(/(\S)\s+(bangla|bengali|hindi|english|tamil|telugu)$/i, '$1')
    .replace(/[\s,&+|:–-]+$/, '');
}

const yearOf = (t: string): string => (String(t || '').match(/\b(19|20)\d{2}\b/) || [''])[0];
const seasonOf = (t: string): number => {
  const m = String(t || '').match(/\bS(?:eason)?\s?0*(\d{1,2})\b/i);
  return m ? Number(m[1]) : 0;
};
const langOf = (t: string): string => {
  for (const [n, re] of LANG_WORDS) if (re.test(t)) return n;
  return '';
};
const isDub = (t: string): boolean => /dubbed|\bdub\b|dual audio/i.test(t);
const keyOf = (t: string): string =>
  String(t || '')
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[^a-z0-9ঀ-৿]+/g, ' ')
    .trim();
const matchKey = (it: MediaItem): string => keyOf(cleanName(it.title)) + '|' + (it.year || '') + '|' + seasonOf(it.title);
const nameKey = (it: MediaItem): string =>
  keyOf(cleanName(String(it.name || it.title || '').replace(/\bS(?:eason)?\s?\d{1,2}\b/gi, '')));
const noSeason = (t: string): string => String(t || '').replace(/\s*\b(S(?:eason)?\s?\d{1,2}|Season\s*\d+)\b.*$/i, '').trim();
const seasonWanted = (it: MediaItem): number =>
  seasonOf(it.title || '') ||
  seasonOf(it.name || '') ||
  Number((String(it.path || it.id || '').match(/-s(\d{1,2})$/) || [])[1]) ||
  0;
const isShow = (t: string): boolean => /\bWWE\b|smackdown|night raw\b|\bAEW\b|wrestlemania|royal rumble/i.test(String(t || ''));
const GOOGLE_THUMB = /encrypted-tbn|gstatic\.com\/images/i;
const byNewest = <T extends { year?: string }>(list: T[]): T[] =>
  list
    .map((it, i) => [it, i] as const)
    .sort((a, b) => (Number(b[0].year) || 0) - (Number(a[0].year) || 0) || a[1] - b[1])
    .map((x) => x[0]);

// ---------- 18+ safety filtering (preserved from original Worker) ----------
const ADULT_WORDS =
  /\b(18\+|adults?|sex|sexy|sexual|bdsm|fetish|milf|nsfw|jav|r-?18|softcore|hardcore|lust|hentai|ecchi|xxx|porn\w*|erotic\w*|short\s*films?|uncut|hot\s+(web|short)|ullu|kooku|primeplay|xprime|hunters|rabbit\s+movies|bindastimes|nueflicks|nuefliks|besharams|fugi|moodx|navarasa)\b/i;
const ADULT_POSTER = /hentai|\.xxx\b|porn|xvideo|xnxx/i;
const NEVER = /hentai|\.xxx\b|porn|xvideo|xnxx|\bjav\b|loli|shota/i;
const NOT_OK =
  /\brap(e|ed|ist)\b|forced|\bforce\b|abuse|drugged|sleeping|\bteen|\byoung|school|student|college|campus|innocent|virgin|\bstep|sister|brother|daughter|\bniece|\bminor|\bkid|\bchild|\bbaby|\blittle\b|\bpetite\b|incest|family|teacher|tutor|schoolgirl/i;
const DRAWN = /animation|anime|\bova\b|\bona\b|hentai|cartoon|3d\s*cg|\bcg\b|manga|doujin/i;

let adultIds: Set<string> | null = null;
let adultAt = 0;
let adultLoading: Promise<Set<string>> | null = null;

async function adultSet(): Promise<Set<string>> {
  if (adultIds && Date.now() - adultAt < 6 * 3600000) return adultIds;
  if (adultLoading) return adultLoading;
  const load = getJson<{ items?: Array<{ id?: string; path?: string }> }>(
    `${ENV_CFG.S4_URL}/all?path=${enc('/adult')}&pages=20`,
    15000,
    's4',
    '/adult'
  ).then((j) => {
    const ids = (j?.items || []).map((x) => x.id || x.path).filter((x): x is string => Boolean(x));
    if (ids.length) {
      adultIds = new Set(ids);
      adultAt = Date.now();
    }
    return adultIds || new Set<string>();
  });
  adultLoading = within(load, adultIds ? 1000 : 5000, adultIds || new Set<string>()).finally(() => {
    adultLoading = null;
  });
  return adultLoading;
}

const isAdult = (it: MediaItem): boolean =>
  ADULT_WORDS.test(it.title || '') ||
  ADULT_POSTER.test(it.poster || '') ||
  (it.src === 's4' && !!adultIds && adultIds.has(it.id));
const never = (it: MediaItem): boolean => NEVER.test(`${it.title || ''} ${it.poster || ''} ${it.path || ''}`);

export function cleanItems<T extends MediaItem>(list: T[]): T[] {
  return (list || [])
    .filter((it) => it && !never(it))
    .map((it) => (isAdult(it) ? { ...it, adult: true } : it))
    .filter(
      (it) =>
        !it.adult ||
        (!NOT_OK.test(`${it.title || ''} ${it.path || ''}`) &&
          !DRAWN.test(`${it.title || ''} ${it.path || ''} ${it.poster || ''}`))
    );
}

// ====================================================================================
// S2 (Cinedor 2)
// ====================================================================================
interface RawS2Item {
  title?: string;
  path?: string;
  poster?: string;
}
interface RawS2Stream {
  quality?: string;
  label?: string;
  url?: string;
  size?: string;
  lang?: string;
  language?: string;
  type?: string;
  format?: string;
  subtitles?: unknown[];
}
interface RawS2Detail {
  title?: string;
  poster?: string;
  synopsis?: string;
  streams?: RawS2Stream[];
  episodes?: Array<{ season?: number; episode?: number; title?: string; streams?: RawS2Stream[] }>;
}

function fromS2(x: RawS2Item): MediaItem {
  const p = String(x.path || '');
  const title = x.title || '';
  const kind = /^\/anime\//.test(p) ? 'anime' : /^\/(series|drama)\//.test(p) ? 'series' : 'movie';
  return {
    src: 's2',
    id: p,
    path: p,
    title,
    name: cleanName(title) || title,
    year: yearOf(title),
    poster: x.poster || '',
    kind: kind !== 'anime' && (/\bS\d{1,2}\b|season/i.test(title) || isShow(title)) ? 'series' : kind,
    lang: langOf(title),
    dub: isDub(title),
  };
}

export const s2Home = (): Promise<MediaItem[]> =>
  isOff('s2')
    ? Promise.resolve([])
    : cached('s2home', 15, async () => {
        const j = await getJson<{ items?: RawS2Item[] }>(`${ENV_CFG.S2_URL}/home`, 12000, 's2', '/home');
        return (j?.items || []).map(fromS2);
      }).then(cleanItems);

export async function s2List(page = 1): Promise<{ items: MediaItem[]; maxPage: number }> {
  if (isOff('s2')) return { items: [], maxPage: 0 };
  const r = await cached(`s2list_${page}`, 15, async () => {
    const j = await getJson<{ items?: RawS2Item[]; maxPage?: number }>(`${ENV_CFG.S2_URL}/list?page=${page}`, 12000, 's2', '/list');
    return j ? { items: (j.items || []).map(fromS2), maxPage: j.maxPage || 0 } : null;
  });
  return r ? { items: cleanItems(r.items), maxPage: r.maxPage } : { items: [], maxPage: 0 };
}

export const s2Search = (q: string): Promise<MediaItem[]> =>
  isOff('s2')
    ? Promise.resolve([])
    : cached(`s2q_${q}`, 10, async () => {
        const j = await getJson<{ items?: RawS2Item[] }>(`${ENV_CFG.S2_URL}/search?q=${enc(q)}`, 12000, 's2', '/search');
        return (j?.items || []).map(fromS2);
      }).then(cleanItems);

export const s2Detail = (path: string): Promise<RawS2Detail | null> =>
  isOff('s2')
    ? Promise.resolve(null)
    : cached(`s2d_${path}`, 20, () => getJson<RawS2Detail>(`${ENV_CFG.S2_URL}/detail?path=${enc(path)}`, 18000, 's2', '/detail', path));

export async function s2Qualities(path: string, se: number, ep: number): Promise<RawS2Stream[]> {
  if (isOff('s2')) return [];
  const res = await cached(`s2q_${path}_${se || 0}_${ep || 0}`, 5, async () => {
    const j = await getJson<{ streams?: RawS2Stream[] }>(
      `${ENV_CFG.S2_URL}/qualities?path=${enc(path)}${ep ? `&season=${se}&ep=${ep}` : ''}`,
      15000,
      's2',
      '/qualities',
      path
    );
    return j?.streams || [];
  });
  return res || [];
}

// ====================================================================================
// S1 (Cinedor 1 - MovieBox Live Auth, Catalog, Search & Direct MP4 Resolver)
// ====================================================================================
interface MbDubRaw {
  subjectId?: string;
  detailPath?: string;
  lanName?: string;
  lanCode?: string;
  original?: boolean;
  type?: number;
}

interface MbSubjectRaw {
  subjectId?: string;
  detailPath?: string;
  title?: string;
  subjectType?: number;
  description?: string;
  releaseDate?: string;
  genre?: string;
  countryName?: string;
  imdbRatingValue?: string;
  hasResource?: boolean;
  cover?: { url?: string };
  dubs?: MbDubRaw[];
}

interface MbSeasonRaw {
  se?: number;
  maxEp?: number;
}

interface MbStreamRaw {
  id?: string;
  format?: string;
  url?: string;
  resolutions?: string | number;
  resolution?: number | string;
  size?: string | number;
  vipLocked?: boolean;
}

interface MbCaptionRaw {
  lan?: string;
  lanName?: string;
  url?: string;
}

export interface S1FileEntry {
  quality: string;
  format: string;
  size: string;
  url: string;
  language?: string;
  dub?: boolean;
}

export interface S1EpisodeEntry {
  season: number;
  episode: number;
  title: string;
  files: S1FileEntry[];
  subtitles: string[];
}

export interface S1DetailResult {
  item: MediaItem;
  subjectId: string;
  detailPath: string;
  synopsis: string;
  seasons: MbSeasonRaw[];
  dubLanguages: string[];
  files: S1FileEntry[];
  subtitles: string[];
  episodes: S1EpisodeEntry[];
}

let mbSession: { token: string; cookie: string; at: number } | null = null;
let mbSessionPending: Promise<{ token: string; cookie: string } | null> | null = null;

function formatByteSize(bytesVal: string | number | undefined): string {
  const n = Number(bytesVal || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  return '';
}

async function mbGetSession(forceRefresh = false): Promise<{ token: string; cookie: string } | null> {
  if (!forceRefresh && mbSession && Date.now() - mbSession.at < 5 * 3600000) {
    return { token: mbSession.token, cookie: mbSession.cookie };
  }
  if (mbSessionPending) return mbSessionPending;

  mbSessionPending = (async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const res = await fetch(`${MB_API_BASE}/wefeed-h5api-bff/home`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/json',
          Origin: MB_WEB_ORIGIN,
          Referer: `${MB_WEB_ORIGIN}/`,
          'X-Client-Info': JSON.stringify({ timezone: 'Asia/Dhaka' }),
          'X-Request-Lang': 'en',
        },
        signal: ctl.signal,
      });
      if (!res.ok) {
        noteHost(MB_API_BASE, `HTTP ${res.status}`);
        return null;
      }
      const xUser = res.headers.get('x-user') || '';
      let token = '';
      try {
        token = String((JSON.parse(xUser) as { token?: string })?.token || '').trim();
      } catch {
        // ignore header parse error
      }
      if (!token) {
        const setCookie = res.headers.get('set-cookie') || '';
        const m = setCookie.match(/(?:^|,\s*|;\s*)token=([^;\s]+)/i);
        if (m) token = m[1];
      }
      await res.body?.cancel().catch(() => {});
      if (!token) {
        noteHost(MB_API_BASE, 'Missing MovieBox session token');
        return null;
      }
      noteHost(MB_API_BASE, '');
      mbSession = { token, cookie: `token=${token}`, at: Date.now() };
      return { token, cookie: mbSession.cookie };
    } catch (e: unknown) {
      const errObj = e as { name?: string };
      noteHost(MB_API_BASE, errObj?.name === 'AbortError' ? 'Timed out' : 'Could not connect');
      return null;
    } finally {
      clearTimeout(timer);
      mbSessionPending = null;
    }
  })();

  return mbSessionPending;
}

async function mbFetch<T = unknown>(
  apiPath: string,
  opts: { method?: 'GET' | 'POST'; body?: unknown; refererPath?: string; ms?: number; route?: string; itemId?: string } = {}
): Promise<T | null> {
  const url = `${MB_API_BASE}${apiPath}`;
  if (!isSafePublicUrl(url, false)) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const sess = await mbGetSession(attempt > 0);
    if (!sess) return null;

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.ms ?? 10000);
    try {
      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json',
        Authorization: `Bearer ${sess.token}`,
        Cookie: sess.cookie,
        Origin: MB_WEB_ORIGIN,
        Referer: `${MB_WEB_ORIGIN}${opts.refererPath || '/'}`,
        'X-Client-Info': JSON.stringify({ timezone: 'Asia/Dhaka' }),
        'X-Request-Lang': 'en',
        'X-Source': 'hola',
        'X-Vip-Restrict': '0',
        'X-No-High-Risk-Restrict': '1',
      };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

      const res = await fetch(url, {
        method: opts.method || 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctl.signal,
      });

      if ((res.status === 400 || res.status === 401) && attempt === 0) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (!res.ok) {
        noteHost(MB_API_BASE, `HTTP ${res.status}`);
        logServerError({
          src: 's1',
          route: opts.route || apiPath.split('?')[0],
          itemId: opts.itemId,
          errorCode: `HTTP ${res.status}`,
          message: `${apiPath} -> HTTP ${res.status}`,
        });
        return null;
      }

      const json = (await res.json()) as { code?: number; message?: string; data?: T };
      if (json && (json.code === 401 || /invalid token/i.test(String(json.message || ''))) && attempt === 0) {
        continue;
      }
      if (!json || json.code !== 0) {
        noteHost(MB_API_BASE, json?.message || 'MovieBox API error');
        return null;
      }
      noteHost(MB_API_BASE, '');
      return (json.data ?? null) as T | null;
    } catch (e: unknown) {
      const errObj = e as { name?: string };
      const msg = errObj?.name === 'AbortError' ? 'Timed out' : 'Could not connect';
      noteHost(MB_API_BASE, msg);
      if (attempt === 1) {
        logServerError({ src: 's1', route: opts.route || apiPath.split('?')[0], itemId: opts.itemId, errorCode: 'NETWORK', message: msg });
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function fromMbSubject(raw: MbSubjectRaw): MediaItem | null {
  const detailPath = String(raw?.detailPath || '').trim();
  const title = unEntity(String(raw?.title || '')).trim();
  if (!detailPath || !title || raw?.subjectType === 6 || ADULT_WORDS.test(title)) return null;
  const genre = String(raw?.genre || '');
  const country = String(raw?.countryName || '');
  const coverUrl = String(raw?.cover?.url || '').trim();
  const poster = coverUrl && isSafePublicUrl(coverUrl, true) ? coverUrl : '';
  const year = String(raw?.releaseDate || '').match(/\b(19|20)\d{2}\b/)?.[0] || yearOf(title);
  const anime = /\banime\b|\banimation\b/i.test(`${genre} ${title}`);
  const series = raw.subjectType === 2 || /\b(s\d{1,2}|season\s*\d+)\b/i.test(title);
  const countryLang =
    country === 'Bangladesh'
      ? 'Bangla'
      : /korea/i.test(country)
      ? 'Korean'
      : country === 'India'
      ? 'Hindi'
      : /united states|united kingdom|canada|australia/i.test(country)
      ? 'English'
      : '';
  return {
    src: 's1',
    id: detailPath,
    path: detailPath,
    title,
    name: cleanName(title) || title,
    year,
    poster,
    kind: anime ? 'anime' : series ? 'series' : 'movie',
    lang: langOf(`${title} ${genre}`) || countryLang,
    dub: isDub(title),
    rating: raw.imdbRatingValue ? String(raw.imdbRatingValue) : '',
  };
}

export async function s1Home(): Promise<MediaItem[]> {
  if (isOff('s1')) return [];
  return cached('s1home', 15, async () => {
    const data = await mbFetch<{ subjectList?: MbSubjectRaw[] }>('/wefeed-h5api-bff/subject/trending?page=1&perPage=18', {
      route: '/home',
    });
    return (data?.subjectList || []).map(fromMbSubject).filter((x): x is MediaItem => Boolean(x));
  }).then(cleanItems);
}

export async function s1List(cat = 'new', page = 1): Promise<{ items: MediaItem[]; more: boolean }> {
  if (isOff('s1')) return { items: [], more: false };
  const r = await cached(`s1_${cat}_${page}`, 15, async () => {
    if (cat === 'new') {
      const data = await mbFetch<{ subjectList?: MbSubjectRaw[] }>(`/wefeed-h5api-bff/subject/trending?page=${page}&perPage=18`, {
        route: '/list',
      });
      const items = (data?.subjectList || []).map(fromMbSubject).filter((x): x is MediaItem => Boolean(x));
      return { items, more: items.length >= 16 };
    }
    if (cat === 'south') {
      if (page > 1) return { items: [], more: false };
      const items = await s1Search('Tamil');
      return { items, more: false };
    }
    const filterMap: Record<string, Record<string, unknown>> = {
      movies: { channelId: 1 },
      series: { channelId: 2 },
      anime: { channelId: 1006 },
      bangla: { channelId: 1, country: 'Bangladesh' },
      korean: { country: 'Korea' },
      hindi: { channelId: 1, country: 'India' },
      hollywood: { channelId: 1, country: 'United States' },
    };
    const body = filterMap[cat] || { channelId: 1 };
    const data = await mbFetch<{ items?: MbSubjectRaw[]; pager?: { hasMore?: boolean } }>('/wefeed-h5api-bff/subject/filter', {
      method: 'POST',
      body: { page, perPage: 18, ...body },
      route: `/list/${cat}`,
    });
    let items = (data?.items || []).map(fromMbSubject).filter((x): x is MediaItem => Boolean(x));
    if (cat === 'korean' && page === 1 && items.length === 0) {
      items = await s1Search('Korean');
    }
    return { items, more: Boolean(data?.pager?.hasMore ?? items.length >= 16) };
  });
  return r ? { items: cleanItems(r.items), more: r.more } : { items: [], more: false };
}

export async function s1Search(q: string): Promise<MediaItem[]> {
  if (isOff('s1') || !q) return [];
  return cached(`s1q_${keyOf(q)}`, 10, async () => {
    const data = await mbFetch<{ items?: MbSubjectRaw[] }>('/wefeed-h5api-bff/subject/search', {
      method: 'POST',
      body: { keyword: q, page: 1, perPage: 18, subjectType: 0 },
      route: '/search',
    });
    return (data?.items || []).map(fromMbSubject).filter((x): x is MediaItem => Boolean(x));
  }).then(cleanItems);
}

function normalizeMbLangLabel(raw: string): string {
  const clean = String(raw || '').replace(/\s*dub(bed)?\s*$/i, '').trim();
  if (!clean) return '';
  if (/bangla|bengali/i.test(clean)) return 'Bangla';
  if (/hindi/i.test(clean)) return 'Hindi';
  if (/english/i.test(clean)) return 'English';
  if (/tamil/i.test(clean)) return 'Tamil';
  if (/telugu/i.test(clean)) return 'Telugu';
  if (/korean/i.test(clean)) return 'Korean';
  return clean;
}

async function mbEpisodeStreams(
  subjectId: string,
  detailPath: string,
  se: number,
  ep: number,
  langLabel = '',
  isDubFlag = false
): Promise<{ files: S1FileEntry[]; subtitles: string[] }> {
  const refPath = `/detail/${detailPath}`;
  const [playData, dlData] = await Promise.all([
    mbFetch<{ streams?: MbStreamRaw[] }>(
      `/wefeed-h5api-bff/subject/play?subjectId=${enc(subjectId)}&se=${se}&ep=${ep}&detailPath=${enc(detailPath)}&streamSignType=1`,
      { refererPath: refPath, ms: 9000, route: '/subject/play', itemId: detailPath }
    ),
    mbFetch<{ downloads?: MbStreamRaw[]; captions?: MbCaptionRaw[] }>(
      `/wefeed-h5api-bff/subject/download?subjectId=${enc(subjectId)}&se=${se}&ep=${ep}&detailPath=${enc(detailPath)}`,
      { refererPath: refPath, ms: 9000, route: '/subject/download', itemId: detailPath }
    ),
  ]);

  const byRes = new Map<string, S1FileEntry>();
  const combined: MbStreamRaw[] = [...(playData?.streams || []), ...(dlData?.downloads || [])];
  for (const row of combined) {
    const rawRes = String(row?.resolutions || row?.resolution || '').replace(/p$/i, '').trim();
    const quality = /^\d{3,4}$/.test(rawRes) ? `${rawRes}p` : rawRes || 'HD';
    const size = formatByteSize(row?.size);
    const u = String(row?.url || '').trim();
    const existing = byRes.get(quality);
    if (!u || !isSafePublicUrl(u, false) || HLS_RE.test(u)) {
      if (existing && !existing.size && size) {
        byRes.set(quality, { ...existing, size });
      }
      continue;
    }
    const fmt = String(row.format || 'MP4').toUpperCase();
    if (!existing) {
      byRes.set(quality, { quality, format: fmt, size, url: u, language: langLabel, dub: isDubFlag });
    } else if (!existing.size && size) {
      byRes.set(quality, { ...existing, size });
    }
  }

  const files = [...byRes.values()].sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
  const subtitles = [
    ...new Set(
      (dlData?.captions || [])
        .map((c) => String(c?.lanName || c?.lan || '').trim())
        .filter(Boolean)
    ),
  ];
  return { files, subtitles };
}

export async function s1Detail(rawId: string, targetSeason = 0, targetEp = 0): Promise<S1DetailResult | null> {
  if (isOff('s1') || !rawId) return null;
  const detailPath = String(rawId)
    .trim()
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/^\/+/, '')
    .replace(/^detail\//i, '')
    .replace(/\/+$/, '');
  if (!detailPath) return null;

  return cached(`s1d_${detailPath}_${targetSeason}_${targetEp}`, 6, async () => {
    const data = await mbFetch<{ subject?: MbSubjectRaw; resource?: { seasons?: MbSeasonRaw[] } }>(
      `/wefeed-h5api-bff/detail?detailPath=${enc(detailPath)}`,
      { refererPath: `/detail/${detailPath}`, ms: 10000, route: '/detail', itemId: detailPath }
    );
    const subj = data?.subject;
    const item = subj ? fromMbSubject(subj) : null;
    const subjectId = String(subj?.subjectId || '').trim();
    if (!item || !subjectId) return null;

    const synopsis = stripTags(subj?.description || '').slice(0, 650);
    const seasons = (data?.resource?.seasons || []).filter((s) => Number(s?.se) > 0);
    const isSeries = subj?.subjectType === 2 || seasons.some((s) => Number(s.maxEp) > 0);

    const audioDubs = (subj?.dubs || []).filter((d) => d && (d.type === 0 || d.type === undefined) && d.subjectId && d.detailPath);
    const origDub = audioDubs.find((d) => d.original) || audioDubs.find((d) => d.detailPath === detailPath);
    const origLang = normalizeMbLangLabel(origDub?.lanName || item.lang || '');
    const altDubs = audioDubs.filter((d) => !d.original && d.detailPath !== detailPath);
    const banglaDub = altDubs.find((d) => /bangla|bengali/i.test(String(d.lanName || '')));
    const hindiDub = altDubs.find((d) => /hindi/i.test(String(d.lanName || '')) && d.detailPath !== banglaDub?.detailPath);
    const selectedDubs: MbDubRaw[] = [];
    if (banglaDub) selectedDubs.push(banglaDub);
    if (hindiDub) selectedDubs.push(hindiDub);
    if (selectedDubs.length === 0 && altDubs[0]) selectedDubs.push(altDubs[0]);

    const dubLanguages = [
      ...new Set(
        [origLang, ...audioDubs.map((d) => normalizeMbLangLabel(d.lanName || ''))].filter(Boolean)
      ),
    ];
    if (selectedDubs.length > 0) {
      item.dub = true;
    }
    if (!item.lang && origLang) {
      item.lang = origLang;
    }

    const fetchCombined = async (seNum: number, epNum: number) => {
      const [origRes, ...dubResults] = await Promise.all([
        mbEpisodeStreams(subjectId, detailPath, seNum, epNum, origLang || item.lang || '', false),
        ...selectedDubs.map((dub) =>
          mbEpisodeStreams(
            String(dub.subjectId),
            String(dub.detailPath),
            seNum,
            epNum,
            normalizeMbLangLabel(dub.lanName || '') || 'Dub',
            true
          )
        ),
      ]);
      const seenUrls = new Set<string>();
      const files: S1FileEntry[] = [];
      for (const f of [...dubResults.flatMap((r) => r.files), ...origRes.files]) {
        if (!f.url || seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        files.push(f);
      }
      files.sort((a, b) => parseResNumber(b.quality) - parseResNumber(a.quality));
      const subtitles = [...new Set([...origRes.subtitles, ...dubResults.flatMap((r) => r.subtitles)])];
      return { files, subtitles };
    };

    if (!isSeries) {
      const top = await fetchCombined(0, 0);
      return {
        item,
        subjectId,
        detailPath,
        synopsis,
        seasons,
        dubLanguages,
        files: top.files,
        subtitles: top.subtitles,
        episodes: [],
      };
    }

    const pickedSeason = (targetSeason > 0 ? seasons.find((s) => Number(s.se) === targetSeason) : null) || seasons[0] || { se: 1, maxEp: 1 };
    const seNum = Number(pickedSeason.se) || 1;
    const maxEp = Number(pickedSeason.maxEp) || 1;
    const epNums = targetEp > 0 ? [targetEp] : Array.from({ length: Math.min(maxEp, 6) }, (_, idx) => idx + 1);
    const subSet = new Set<string>();

    const resBatch = await Promise.all(
      epNums.map(async (epNum) => {
        const media = await fetchCombined(seNum, epNum);
        media.subtitles.forEach((s) => subSet.add(s));
        return {
          season: seNum,
          episode: epNum,
          title: `Season ${seNum} Episode ${epNum}`,
          files: media.files,
          subtitles: media.subtitles,
        };
      })
    );

    return {
      item,
      subjectId,
      detailPath,
      synopsis,
      seasons,
      dubLanguages,
      files: [],
      subtitles: [...subSet],
      episodes: resBatch.filter((e) => e.files.length > 0),
    };
  });
}

async function findOnS1(it: MediaItem): Promise<MediaItem | null> {
  if (isOff('s1') || !it || !it.name) return null;
  const base = noSeason(it.name || cleanName(it.title));
  const found = await s1Search(base);
  const k = matchKey(it);
  const exact = found.find((h) => matchKey(h) === k);
  if (exact) return exact;
  const want = keyOf(base);
  const same = found.filter((h) => keyOf(noSeason(h.name)) === want);
  const series = it.kind !== 'movie' || seasonWanted(it) > 0;
  if (series) {
    return same.find((h) => h.kind !== 'movie') || same[0] || null;
  }
  const y = Number(it.year) || 0;
  return same.find((h) => h.kind === 'movie' && (!y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1)) || null;
}

// ====================================================================================
// S4 (Cinedor 4 - MovieNestBD)
// ====================================================================================
interface RawS4Item {
  id?: string;
  path?: string;
  title?: string;
  type?: string;
  year?: string;
  poster?: string;
}
interface RawS4Stream {
  url?: string;
  quality?: string;
  type?: string;
  language?: string;
  size?: string;
  download?: string;
}
interface RawS4Download {
  name?: string;
  quality?: string;
  language?: string;
  size?: string;
  page_url?: string;
  url?: string;
}
interface RawS4Episode {
  season?: number;
  episode?: number;
  title?: string;
  player?: string;
  streams?: RawS4Stream[];
}
interface RawS4Detail {
  item?: RawS4Item;
  synopsis?: string;
  audio?: string[];
  audio_label?: string;
  subtitle_languages?: string[];
  subtitles?: string[];
  qualities?: string[];
  player?: string;
  streams?: RawS4Stream[];
  downloads?: RawS4Download[];
  episodes?: RawS4Episode[];
  seasons?: unknown[];
  other_seasons?: unknown[];
}

function fromS4(x: RawS4Item): MediaItem {
  const sm = String(x.path || x.id || '').match(/-s(\d{1,2})$/);
  const t0 = x.title || '';
  const t =
    sm && !seasonOf(t0) && (x.type === 'series' || x.type === 'tv' || x.type === 'anime')
      ? `${t0} S${sm[1].padStart(2, '0')}`
      : t0;
  return {
    src: 's4',
    id: x.id || x.path || '',
    path: x.path || x.id || '',
    title: t,
    name: cleanName(t) || t,
    year: x.year || yearOf(t),
    poster: x.poster || '',
    kind: x.type === 'series' || x.type === 'tv' || isShow(t) ? 'series' : x.type === 'anime' ? 'anime' : 'movie',
    lang: langOf(t),
    dub: isDub(t),
  };
}

export async function s4List(path: string, page = 1): Promise<{ items: MediaItem[]; more: boolean }> {
  if (isOff('s4')) return { items: [], more: false };
  await adultSet();
  const r = await cached(`s4_${path}_${page}`, 15, async () => {
    const url = path === '/home' ? `${ENV_CFG.S4_URL}/home?page=${page}` : `${ENV_CFG.S4_URL}/list?path=${enc(path)}&page=${page}`;
    const j = await getJson<{ items?: RawS4Item[]; hasMore?: boolean }>(url, 15000, 's4', path);
    return j ? { items: (j.items || []).map(fromS4), more: Boolean(j.hasMore) } : null;
  });
  return r ? { items: cleanItems(r.items), more: r.more } : { items: [], more: false };
}

export async function s4Search(q: string): Promise<MediaItem[]> {
  if (isOff('s4')) return [];
  await adultSet();
  return cached(`s4q_${q}`, 10, async () => {
    const j = await getJson<{ items?: RawS4Item[] }>(`${ENV_CFG.S4_URL}/search?q=${enc(q)}`, 15000, 's4', '/search');
    return (j?.items || []).map(fromS4);
  }).then(cleanItems);
}

export const s4Detail = (path: string): Promise<RawS4Detail | null> =>
  isOff('s4')
    ? Promise.resolve(null)
    : cached(`s4d_${path}`, 20, () => getJson<RawS4Detail>(`${ENV_CFG.S4_URL}/detail?path=${enc(path)}`, 18000, 's4', '/detail', path));

// ====================================================================================
// S5 (Cinedor 5 - FilmSoo)
// ====================================================================================
const S5_BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://filmsoo.vip/',
  Accept: 'text/html,application/xhtml+xml,*/*',
};

interface S5Source {
  q?: string;
  url?: string;
  t?: string;
}

export interface S5Detail {
  item: MediaItem;
  synopsis: string;
  playerUrl: string;
  sources: S5Source[];
  episodes: Array<{ episode: number; title: string; playerUrl: string; sources: S5Source[] }>;
}

async function getTextS5(url: string, ms = 12000, route = 's5', itemId?: string): Promise<string | null> {
  const res = await fetchWithRetry(url, {
    ms,
    retries: 1,
    headers: S5_BROWSER_HEADERS,
    src: 's5',
    route,
    itemId,
  });
  if (!res) return null;
  try {
    return await res.text();
  } catch {
    return null;
  }
}

function normalizeS5Path(rawId: string): string {
  let clean = String(rawId || '').trim();
  if (/^https?:\/\//i.test(clean)) {
    try {
      clean = new URL(clean).pathname;
    } catch {
      // keep raw
    }
  }
  clean = clean.replace(/^\/+|\/+$/g, '');
  return clean;
}

function parseS5Cards(html: string | null): MediaItem[] {
  if (!html) return [];
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const blk = m[1];
    const hrefMatch = blk.match(/href\s*=\s*["']https?:\/\/[^/"']+\/(movies|tvshows)\/([^/"'?#]+)\/?["']/i);
    if (!hrefMatch) continue;
    const typeSeg = hrefMatch[1].toLowerCase();
    const slug = hrefMatch[2];
    if (!slug || /^(page|feed|wp-)/i.test(slug)) continue;
    const normId = `${typeSeg}/${slug}`;
    if (seen.has(normId)) continue;
    seen.add(normId);

    const titleFromH3 = (blk.match(/<div\s+class="title"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) ||
      blk.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) ||
      [])[1];
    const imgMatch = blk.match(/<img\b[^>]*>/i)?.[0] || '';
    const imgAlt = (imgMatch.match(/\balt\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    const title = stripTags(titleFromH3 || imgAlt || slug.replace(/-/g, ' '));
    if (!title || ADULT_WORDS.test(title)) continue;

    const posterRaw =
      (imgMatch.match(/\bdata-src\s*=\s*["']([^"']+)["']/i) ||
        imgMatch.match(/\bsrc\s*=\s*["']([^"']+)["']/i) ||
        [])[1] || '';
    const poster = posterRaw && /^https?:\/\//i.test(posterRaw) && !posterRaw.startsWith('data:') ? unEntity(posterRaw) : '';

    const yearSpan = (blk.match(/<span\s+class="year"[^>]*>(\d{4})<\/span>/i) || [])[1] || '';
    const year = yearSpan || yearOf(title);
    const series = typeSeg === 'tvshows' || /\b(s\d{1,2}|season\s*\d+)\b/i.test(title);
    const anime = /\banime\b|\banimation\b/i.test(title);

    items.push({
      src: 's5',
      id: normId,
      path: normId,
      title,
      name: cleanName(title) || title,
      year,
      poster,
      kind: anime ? 'anime' : series ? 'series' : 'movie',
      lang: langOf(title),
      dub: isDub(title),
    });
  }
  return cleanItems(items);
}

export async function s5List(path = '/movies/', page = 1): Promise<{ items: MediaItem[]; more: boolean }> {
  if (isOff('s5')) return { items: [], more: false };
  const cleanPath = '/' + String(path || '/movies/').replace(/^\/+|\/+$/g, '') + '/';
  const r = await cached(`s5_${cleanPath}_${page}`, 15, async () => {
    const url = `${ENV_CFG.S5_URL}${cleanPath}${page > 1 ? `page/${page}/` : ''}`;
    const html = await getTextS5(url, 12000, cleanPath);
    if (!html) return null;
    const items = parseS5Cards(html);
    const hasNext = new RegExp(`/page/${page + 1}/`, 'i').test(html) || items.length >= 20;
    return { items, more: hasNext };
  });
  return r || { items: [], more: false };
}

export async function s5Search(q: string): Promise<MediaItem[]> {
  if (isOff('s5') || !q) return [];
  return cached(`s5q_${keyOf(q)}`, 10, async () => {
    const html = await getTextS5(`${ENV_CFG.S5_URL}/?s=${enc(q)}`, 12000, '/?s=');
    return parseS5Cards(html);
  });
}

async function fetchS5PlayerSources(playerUrl: string, itemId?: string): Promise<S5Source[]> {
  const cleanUrl = unEntity(playerUrl);
  if (!isSafePublicUrl(cleanUrl, false)) return [];
  const html = await getTextS5(cleanUrl, 12000, '/dldokan_play', itemId);
  if (!html) return [];
  const out: S5Source[] = [];
  const seen = new Set<string>();
  const hlsMatch = html.match(/window\.__HLS_SOURCES\s*=\s*(\[[\s\S]*?\]);/);
  if (hlsMatch) {
    try {
      const parsed = JSON.parse(hlsMatch[1]) as S5Source[];
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          const u = String(s?.url || '').trim();
          if (u && isSafePublicUrl(u, false) && !seen.has(u)) {
            seen.add(u);
            out.push({ q: String(s.q || 'HD'), url: u, t: String(s.t || '') });
          }
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }
  if (!out.length) {
    for (const m of html.matchAll(/"url"\s*:\s*"(https:[^"]+\.(?:mkv|mp4|m3u8|webm)[^"]*)"/gi)) {
      const u = m[1].replace(/\\\//g, '/');
      if (isSafePublicUrl(u, false) && !seen.has(u)) {
        seen.add(u);
        const qm = u.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
        out.push({ q: qm ? qm[1] : 'HD', url: u, t: inferFormat(u).toLowerCase() });
      }
    }
  }
  return out;
}

export async function s5Detail(rawId: string): Promise<S5Detail | null> {
  if (isOff('s5') || !rawId) return null;
  const norm = normalizeS5Path(rawId);
  if (!norm) return null;
  return cached(`s5d_${norm}`, 20, async () => {
    const candidates = /^(movies|tvshows)\//i.test(norm) ? [norm] : [`movies/${norm}`, `tvshows/${norm}`];
    let html: string | null = null;
    let resolvedPath = norm;
    for (const cand of candidates) {
      const body = await getTextS5(`${ENV_CFG.S5_URL}/${cand}/`, 12000, '/detail', cand);
      if (body && /<h1[^>]*>/i.test(body) && !/page not found|404/i.test((body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '')) {
        html = body;
        resolvedPath = cand;
        break;
      }
    }
    if (!html) return null;

    const title = stripTags((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '') || resolvedPath;
    if (ADULT_WORDS.test(title)) return null;

    const posterMatch = html.match(/<div\s+class="poster"[^>]*>[\s\S]*?<img\b[^>]*>/i)?.[0] || '';
    const posterRaw =
      (posterMatch.match(/\bdata-src\s*=\s*["']([^"']+)["']/i) ||
        posterMatch.match(/\bsrc\s*=\s*["']([^"']+)["']/i) ||
        [])[1] || '';
    const poster = posterRaw && /^https?:\/\//i.test(posterRaw) && !posterRaw.startsWith('data:') ? unEntity(posterRaw) : '';

    const rawDescHtml =
      (html.match(/itemprop=["']description["'][^>]*>([\s\S]*?)<\/div>/i) ||
        html.match(/class=["'][^"']*wp-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
        [])[1] || '';
    const cleanDescHtml = rawDescHtml.replace(/<style\b[\s\S]*?<\/style>|<script\b[\s\S]*?<\/script>/gi, ' ');
    const synopsis = stripTags(cleanDescHtml).slice(0, 650);

    const dldMatches = [...html.matchAll(/https?:\/\/[^"'\s<>]+\/\?dldokan_play=[^"'\s<>]+/gi)].map((x) => unEntity(x[0]));
    const playerUrls: string[] = [];
    for (const u of dldMatches) {
      if (!playerUrls.includes(u)) playerUrls.push(u);
    }

    const typeSeg = resolvedPath.split('/')[0].toLowerCase();
    const series = typeSeg === 'tvshows' || /\b(s\d{1,2}|season\s*\d+)\b/i.test(title);
    const anime = /\banime\b|\banimation\b/i.test(title);
    const item: MediaItem = {
      src: 's5',
      id: resolvedPath,
      path: resolvedPath,
      title,
      name: cleanName(title) || title,
      year: yearOf(title),
      poster,
      kind: anime ? 'anime' : series ? 'series' : 'movie',
      lang: langOf(title),
      dub: isDub(title),
    };

    const primaryPlayer = playerUrls[0] || '';
    const sources = primaryPlayer ? await fetchS5PlayerSources(primaryPlayer, resolvedPath) : [];
    const episodes: Array<{ episode: number; title: string; playerUrl: string; sources: S5Source[] }> = [];

    if (playerUrls.length > 1) {
      const epFetches = await Promise.all(
        playerUrls.slice(0, 12).map(async (pu, idx) => {
          const epM = pu.match(/[?&]ep=(\d+)/i);
          const epNum = epM && Number(epM[1]) > 0 ? Number(epM[1]) : idx + 1;
          const epSources = idx === 0 ? sources : await fetchS5PlayerSources(pu, resolvedPath);
          return { episode: epNum, title: `Episode ${epNum}`, playerUrl: pu, sources: epSources };
        })
      );
      episodes.push(...epFetches.filter((e) => e.sources.length > 0 || e.playerUrl));
    }

    return { item, synopsis, playerUrl: primaryPlayer, sources, episodes };
  });
}

async function findOnS5(it: MediaItem): Promise<MediaItem | null> {
  if (isOff('s5') || !it || !it.name) return null;
  const base = noSeason(it.name || cleanName(it.title));
  const found = await s5Search(base);
  const k = matchKey(it);
  const exact = found.find((h) => matchKey(h) === k);
  if (exact) return exact;
  const want = keyOf(base);
  const same = found.filter((h) => keyOf(noSeason(h.name)) === want);
  const series = it.kind !== 'movie' || seasonWanted(it) > 0;
  if (series) {
    const shows = same.filter((h) => h.kind !== 'movie' || seasonOf(h.title) > 0);
    const se = seasonWanted(it);
    return shows.find((h) => (seasonOf(h.title) || 1) === (se || 1)) || shows[0] || same[0] || null;
  }
  const y = Number(it.year) || 0;
  return same.find((h) => h.kind === 'movie' && (!y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1)) || null;
}

// ====================================================================================
// S6 (Cinedor 6 - MovieHubBD with automatic .net / .one / .org failover)
// ====================================================================================
let mhWorking = '';
const S6_BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://moviehubbd.net/',
  Accept: 'application/json,text/html,*/*',
};

interface RawS6Download {
  label?: string;
  url?: string;
  quality?: string;
  size?: string;
  language?: string;
  type?: string;
  is_uploading?: boolean;
}

interface RawS6Server {
  name?: string;
  url?: string;
}

interface RawS6Episode {
  id?: string;
  episodeNumber?: number;
  title?: string;
  servers?: RawS6Server[];
  downloadLinks?: RawS6Download[];
}

interface RawS6Season {
  seasonNumber?: number;
  episodes?: RawS6Episode[];
}

interface RawS6Item {
  id?: string;
  slug?: string;
  title?: string;
  posterPath?: string;
  overview?: string;
  releaseYear?: number | string;
  rating?: number | string;
  type?: string;
  quality?: string;
  language?: string[] | string;
  servers?: RawS6Server[];
  downloadLinks?: RawS6Download[];
  seasons?: RawS6Season[];
}

async function mhFetchJson<T = unknown>(pathAndQuery: string, ms = 12000, itemId?: string): Promise<T | null> {
  const hosts = [mhWorking, ...MH_HOSTS].filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i);
  for (const h of hosts) {
    const res = await fetchWithRetry(`${h}${pathAndQuery}`, {
      ms,
      retries: 1,
      headers: { ...S6_BROWSER_HEADERS, Accept: 'application/json', Referer: `${h}/` },
      src: 's6',
      route: pathAndQuery.split('?')[0],
      itemId,
    });
    if (!res) continue;
    try {
      const parsed = (await res.json()) as T;
      mhWorking = h;
      return parsed;
    } catch {
      noteHost(h, 'Invalid JSON');
    }
  }
  return null;
}

export function fromS6(raw: RawS6Item): MediaItem {
  const slug = String(raw.slug || raw.id || '').trim();
  const title = unEntity(String(raw.title || slug)).replace(/\s*\|\s*$/, '').trim();
  const langStr = Array.isArray(raw.language) ? raw.language.join(' ') : String(raw.language || '');
  const kindRaw = String(raw.type || '').toLowerCase();
  const anime = /\banime\b|\banimation\b/i.test(title);
  const series = kindRaw === 'series' || kindRaw === 'tv' || /\b(s\d{1,2}|season\s*\d+|ep\s*\d+)\b/i.test(title);
  const poster = raw.posterPath && /^https?:\/\//i.test(raw.posterPath) ? raw.posterPath : '';
  return {
    src: 's6',
    id: slug,
    path: slug,
    title,
    name: cleanName(title) || title,
    year: String(raw.releaseYear || yearOf(title) || ''),
    poster,
    kind: anime ? 'anime' : series ? 'series' : 'movie',
    lang: langOf(`${langStr} ${title}`),
    dub: isDub(`${langStr} ${title}`),
    rating: raw.rating ? String(raw.rating) : '',
  };
}

export async function s6List(apiPath = '/api/movies', page = 1): Promise<{ items: MediaItem[]; more: boolean }> {
  if (isOff('s6')) return { items: [], more: false };
  const sep = apiPath.includes('?') ? '&' : '?';
  const r = await cached(`s6_${apiPath}_${page}`, 15, async () => {
    const j = await mhFetchJson<{ data?: RawS6Item[] }>(`${apiPath}${sep}page=${page}`, 12000);
    if (!j || !Array.isArray(j.data)) return null;
    const items = j.data.map(fromS6).filter((it) => Boolean(it.id));
    return { items, more: items.length >= 20 };
  });
  return r ? { items: cleanItems(r.items), more: r.more } : { items: [], more: false };
}

export async function s6Search(q: string): Promise<MediaItem[]> {
  if (isOff('s6') || !q) return [];
  return cached(`s6q_${keyOf(q)}`, 10, async () => {
    const j = await mhFetchJson<{ data?: RawS6Item[] }>(`/api/search?q=${enc(q)}`, 12000);
    return (j?.data || []).map(fromS6).filter((it) => Boolean(it.id));
  }).then(cleanItems);
}

export async function s6Detail(rawId: string): Promise<RawS6Item | null> {
  if (isOff('s6') || !rawId) return null;
  let slug = String(rawId).trim();
  if (/^https?:\/\//i.test(slug)) {
    try {
      slug = new URL(slug).pathname;
    } catch {
      // keep raw
    }
  }
  slug = slug.replace(/^\/+|\/+$/g, '').replace(/^post\//i, '');
  if (!slug) return null;
  return cached(`s6d_${slug}`, 15, async () => {
    const j = await mhFetchJson<{ data?: RawS6Item }>(`/api/movies/${enc(slug)}`, 14000, slug);
    return j?.data || null;
  });
}

export async function resolveS6InstantFile(
  fileUrlOrId: string
): Promise<{ fileId: string; directUrl: string; pageUrl: string; mirrors: Array<{ name: string; url: string }> }> {
  const clean = String(fileUrlOrId || '').trim();
  const idMatch = clean.match(/\/(?:file|instant|stream)\/([A-Za-z0-9]{4,32})/) || clean.match(/^([A-Za-z0-9]{4,32})$/);
  if (!idMatch) {
    return { fileId: '', directUrl: '', pageUrl: isSafePublicUrl(clean, false) ? clean : '', mirrors: [] };
  }
  const fileId = idMatch[1];
  const pageUrl = `https://new.driveshare.top/file/${fileId}`;

  return cached(`s6_inst_${fileId}`, 8, async () => {
    let directUrl = '';
    const mirrors: Array<{ name: string; url: string }> = [];

    const instRes = await fetchWithRetry(`https://new.driveshare.top/instant/${fileId}`, {
      ms: 9000,
      retries: 1,
      headers: { ...S6_BROWSER_HEADERS, Referer: 'https://new.driveshare.top/' },
      src: 's6',
      route: '/instant',
      itemId: fileId,
    });
    if (instRes) {
      const html = await instRes.text().catch(() => '');
      const gMatch = html.match(/https:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>\\]+/i);
      if (gMatch && isSafePublicUrl(gMatch[0], false)) {
        directUrl = gMatch[0];
      }
    }

    if (!directUrl) {
      const pageRes = await fetchWithRetry(pageUrl, {
        ms: 9000,
        retries: 0,
        headers: { ...S6_BROWSER_HEADERS, Referer: 'https://moviehubbd.net/' },
        src: 's6',
        route: '/driveshare',
        itemId: fileId,
      });
      if (pageRes) {
        const html = await pageRes.text().catch(() => '');
        for (const [label, re] of [
          ['Gofile', /https:\/\/gofile\.io\/d\/[A-Za-z0-9]+/i],
          ['Vikingfile', /https:\/\/vikingfile\.com\/f\/[A-Za-z0-9]+/i],
          ['FilePress', /https:\/\/filebee\.live\/file\/[A-Za-z0-9]+/i],
        ] as Array<[string, RegExp]>) {
          const m = html.match(re);
          if (m && isSafePublicUrl(m[0], false)) {
            mirrors.push({ name: label, url: m[0] });
          }
        }
      }
    }

    return { fileId, directUrl, pageUrl, mirrors };
  });
}

export async function resolveS4DirectTarget(
  filePageUrl: string
): Promise<{ directUrl: string; pageUrl: string }> {
  const clean = String(filePageUrl || '').trim();
  if (!isSafePublicUrl(clean, false)) {
    return { directUrl: '', pageUrl: '' };
  }
  let origin = '';
  try {
    const parsed = new URL(clean);
    if (!/(?:^|\.)movienestbd\.[a-z]{2,}$/i.test(parsed.hostname) || !/^\/file\/[^/]+$/i.test(parsed.pathname)) {
      return { directUrl: '', pageUrl: clean };
    }
    origin = parsed.origin;
  } catch {
    return { directUrl: '', pageUrl: '' };
  }

  try {
    const pageCtl = new AbortController();
    const pageTimer = setTimeout(() => pageCtl.abort(), 9000);
    const pageRes = await fetch(clean, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: pageCtl.signal,
    }).finally(() => clearTimeout(pageTimer));

    if (!pageRes.ok) return { directUrl: '', pageUrl: clean };
    const html = await pageRes.text();
    const fid = (html.match(/FILE_ID\s*=\s*["']([A-Za-z0-9_-]{8,64})["']/) || [])[1] || '';
    const tok = (html.match(/DL_TOKEN\s*=\s*["']([A-Za-z0-9._-]{16,256})["']/) || [])[1] || '';
    if (!fid || !tok) return { directUrl: '', pageUrl: clean };

    const apiHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Referer: clean,
    };

    const taskCtl = new AbortController();
    const taskTimer = setTimeout(() => taskCtl.abort(), 4500);
    try {
      const taskRes = await fetch(
        `${origin}/file/${encodeURIComponent(fid)}/task?token=${encodeURIComponent(tok)}&_t=${Date.now()}`,
        { headers: apiHeaders, signal: taskCtl.signal }
      );
      if (taskRes.ok) {
        const taskJson = (await taskRes.json().catch(() => null)) as { status?: boolean; downloadLink?: string } | null;
        const dlLink = String(taskJson?.downloadLink || '').trim();
        if (taskJson?.status && dlLink && isSafePublicUrl(dlLink, false)) {
          return { directUrl: dlLink, pageUrl: dlLink };
        }
      }
    } catch {
      // Fall through to mode=direct unwrap
    } finally {
      clearTimeout(taskTimer);
    }

    const dirCtl = new AbortController();
    const dirTimer = setTimeout(() => dirCtl.abort(), 7000);
    try {
      const dirRes = await fetch(
        `${origin}/file/${encodeURIComponent(fid)}/download?token=${encodeURIComponent(tok)}&mode=direct&_t=${Date.now()}`,
        { headers: apiHeaders, redirect: 'manual', signal: dirCtl.signal }
      );
      const loc = String(dirRes.headers.get('location') || '').trim();
      await dirRes.body?.cancel().catch(() => {});
      if (loc && isSafePublicUrl(loc, false)) {
        return { directUrl: '', pageUrl: loc };
      }
    } catch {
      // Return original page URL on transient error
    } finally {
      clearTimeout(dirTimer);
    }

    return { directUrl: '', pageUrl: clean };
  } catch {
    return { directUrl: '', pageUrl: clean };
  }
}

async function findOnS6(it: MediaItem): Promise<MediaItem | null> {
  if (isOff('s6') || !it || !it.name) return null;
  const base = noSeason(it.name || cleanName(it.title));
  const found = await s6Search(base);
  const k = matchKey(it);
  const exact = found.find((h) => matchKey(h) === k);
  if (exact) return exact;
  const want = keyOf(base);
  const same = found.filter((h) => keyOf(noSeason(h.name)) === want);
  const series = it.kind !== 'movie' || seasonWanted(it) > 0;
  if (series) {
    const shows = same.filter((h) => h.kind !== 'movie' || seasonOf(h.title) > 0);
    const se = seasonWanted(it);
    return shows.find((h) => (seasonOf(h.title) || 1) === (se || 1)) || shows[0] || same[0] || null;
  }
  const y = Number(it.year) || 0;
  return same.find((h) => h.kind === 'movie' && (!y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1)) || null;
}

// ====================================================================================
// S3 (Cinedor 3 - bdhdmusic23)
// ====================================================================================
const BD_FIELDS = 'id,slug,title,date,categories,content';
let bdWorking = '';

interface RawBdPost {
  id: number;
  title?: { rendered?: string };
  content?: { rendered?: string };
  categories?: number[];
}

interface S3Item extends MediaItem {
  files: Array<{ quality: string; size: string; url: string }>;
}

async function bdFetch(query: string): Promise<RawBdPost[] | null> {
  for (const b of [bdWorking].concat(BD_HOSTS).filter((v, i, a) => v && a.indexOf(v) === i)) {
    const j = await getJson<RawBdPost[]>(`${b}/wp-json/wp/v2/posts?${query}`, 12000, 's3', '/wp-json');
    if (Array.isArray(j)) {
      bdWorking = b;
      return j;
    }
  }
  return null;
}

const stripTags = (h: string): string => unEntity(String(h || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function bdRead(o: RawBdPost): S3Item | null {
  const raw = stripTags(o.title?.rendered || '');
  if (!raw || /zip/i.test(raw)) return null;
  if ((o.categories || []).some((c) => c === 7 || c === 8 || c === 2163) || ADULT_WORDS.test(raw)) return null;
  const html = o.content?.rendered || '';
  const m = raw.match(/^(.*?)[\s(\[]*\b((?:19|20)\d\d)\b/);
  const name =
    ((m && m[1]) || raw.replace(/\b(full\s+)?(movie|web\s*series|\d{3,4}p|web-?dl|org|1\s*click|download)\b.*$/i, ''))
      .replace(/[\s\-–:|([]+$/, '')
      .trim() || raw;
  const dubM = raw.match(/\b(hindi|bengali|bangla|tamil|telugu|english)\s+dubbed\b/i);
  const lang = dubM
    ? /beng|bangla/i.test(dubM[1])
      ? 'Bangla'
      : dubM[1][0].toUpperCase() + dubM[1].slice(1).toLowerCase()
    : langOf(raw);
  const files: Array<{ quality: string; size: string; url: string }> = [];
  let quality = 'HD';
  let size = '';

  for (const blk of html.matchAll(/<(?:h[1-6]|p|div|li|strong)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|p|div|li|strong)>/gi)) {
    const inner = blk[1];
    const text = stripTags(inner);
    const qm = text.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
    if (qm && (/download|1\s*click|web-?dl|hevc|bluray|mb|gb/i.test(text) || inner.includes('<a'))) {
      quality = /4k/i.test(qm[1]) ? '2160p' : qm[1].toLowerCase();
      const sm = (text.split(qm[1])[1] || text).match(/(\d+(?:\.\d+)?)\s*(gb|mb)/i);
      if (sm) size = `${sm[1]} ${sm[2].toUpperCase()}`;
    }
    const links = [...inner.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)].map((x) => unEntity(x[1]));
    for (const u of links) {
      const low = String(u || '').toLowerCase();
      const isFile =
        low.startsWith('https://') &&
        !low.includes('.zip') &&
        (low.includes('instant.xdl.') || (/1\s*click/i.test(text) && !low.includes('new.xdl.')));
      if (isFile && !files.some((f) => f.url === u)) {
        files.push({ quality, size, url: u });
      }
    }
  }
  if (!files.length) {
    for (const lm of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["'](https:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const u = unEntity(lm[1]);
      const aText = stripTags(lm[2]);
      const low = u.toLowerCase();
      if (!low.includes('.zip') && (low.includes('instant.xdl.') || (/1\s*click|direct\s*download/i.test(aText) && !low.includes('new.xdl.')))) {
        if (!files.some((f) => f.url === u)) files.push({ quality, size, url: u });
      }
    }
  }
  if (!files.length) return null;
  const img = (html.match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  return {
    src: 's3',
    id: String(o.id),
    path: String(o.id),
    title: raw,
    name: cleanName(name) || name,
    year: m ? m[2] : '',
    poster: img,
    kind: /\b(web\s*series|season|s\d{1,2}\b)/i.test(raw) ? 'series' : 'movie',
    lang,
    dub: Boolean(dubM),
    files,
  };
}

export async function s3List(page = 1, extra = ''): Promise<S3Item[]> {
  if (isOff('s3')) return [];
  const l = await cached(`s3l_${page}_${extra}`, 15, async () =>
    ((await bdFetch(`per_page=24&page=${page}&categories_exclude=7,8,2163&_fields=${BD_FIELDS}${extra}`)) || [])
      .map(bdRead)
      .filter((x): x is S3Item => Boolean(x))
  );
  return cleanItems(l || []);
}

export const s3Search = (q: string): Promise<S3Item[]> => (q ? s3List(1, `&search=${enc(q)}`) : Promise.resolve([]));

export async function s3Detail(id: string): Promise<S3Item | null> {
  if (isOff('s3')) return null;
  if (!/^\d+$/.test(id)) return null;
  const j = await bdFetch(`include=${id}&_fields=${BD_FIELDS}`);
  const it = j && j[0] ? bdRead(j[0]) : null;
  return it && cleanItems([it]).length ? it : null;
}

async function findOnS3(it: MediaItem): Promise<S3Item | null> {
  if (!it || !it.name) return null;
  const name = keyOf(it.name);
  const words = name.split(' ').filter((w) => w.length > 2).join(' ') || name;
  const hits = await s3List(1, `&search=${enc(words)}`);
  const same = (h: S3Item) => (!h.year || !it.year || h.year === it.year) && seasonOf(h.title) === seasonOf(it.title || '');
  const k = (h: S3Item) => keyOf(h.name);
  return (
    hits.find((h) => same(h) && k(h) === name) ||
    hits.find(
      (h) =>
        same(h) &&
        h.year &&
        it.year &&
        name.length >= 6 &&
        k(h).length >= 6 &&
        (name.endsWith(' ' + k(h)) || k(h).endsWith(' ' + name))
    ) ||
    null
  );
}

// ====================================================================================
// RT (Embed server - rtally.site)
// ====================================================================================
const RT_PLAYERS: Array<[string, string, (id: string) => string]> = [
  ['vidaraUrl', 'vidaraMultiUrl', (id) => `https://vidara.to/e/${id}`],
  ['streamoriginUrl', 'streamoriginMultiUrl', (id) => `https://embedorigin.cc/e/${id}`],
  ['filemoonUrl', 'multiLinksDl', (id) => `https://bysewihe.com/e/${id}`],
  ['abyssUrl', 'abyssMultiUrl', (id) => `https://abyss.rtally.xyz/?v=${id}`],
  ['xUrl', 'xMultiUrl', (id) => (/^https?:/.test(id) ? id : `https://play.ghostnet.click/e/${id.replace(/^e\//, '')}`)],
  ['lulustreamUrl', 'lulustreamMultiUrl', (id) => `https://lulustream.com/e/${id}`],
  ['turboUrl', 'turboMultiUrl', (id) => `https://turbonewvid.com/t/${id}`],
  ['vidhideUrl', 'multiLinksSl', (id) => `https://vidhideplus.com/v/${id}`],
  ['streamwishUrl', 'streamwishMultiUrl', (id) => `https://hglink.to/e/${id}`],
  ['vidmolyUrl', 'vidmolyMultiUrl', (id) => `https://vidmoly.org/embed-${id}.html`],
];

interface RtPostRaw {
  slug?: { current?: string } | string;
  title?: string;
  description?: string;
  hasAvailableLink?: boolean;
  categories?: Array<{ slug?: { current?: string }; title?: string }>;
  genres?: Array<{ slug?: { current?: string }; title?: string }>;
  type?: Array<{ slug?: { current?: string }; title?: string }>;
  language?: Array<{ slug?: { current?: string }; title?: string }>;
  year?: Array<{ slug?: { current?: string }; title?: string }>;
  mainImage?: { asset?: { _ref?: string } };
  [k: string]: unknown;
}

const rtSlugs = (o: RtPostRaw, k: string): string[] =>
  ((o?.[k] as Array<{ slug?: { current?: string } }>) || []).map((x) => x?.slug?.current || '').filter(Boolean);
const rtTitles = (o: RtPostRaw, k: string): string[] =>
  ((o?.[k] as Array<{ title?: string }>) || []).map((x) => x?.title || '').filter(Boolean);
const rtAdult = (title: string, o?: RtPostRaw): boolean =>
  /^18\+/.test(title) ||
  ADULT_WORDS.test(title) ||
  (o?.categories || []).some((c) => c?.slug?.current && /adult/i.test(c.slug.current)) ||
  (o?.genres || []).some((g) => g?.slug?.current && /erotic/i.test(g.slug.current));
const rtIsSeries = (o: RtPostRaw): boolean =>
  rtSlugs(o, 'type').includes('web-series') ||
  rtTitles(o, 'type').some((t) => /web series/i.test(t)) ||
  /\bseason\s*\d/i.test(String(o.title || ''));

function rtImg(ref: string | undefined, w = 500): string {
  const m = String(ref || '').trim().match(/^image-([a-f0-9]+)-(\d+x\d+)-([a-z0-9]+)$/);
  return m ? `https://img.rtally.xyz/${m[1]}-${m[2]}.${m[3]}?w=${w}&q=70&auto=format` : '';
}

const RT_SEASON = /[\s:–-]*\(?\s*season\s*(\d{1,2})(?:\s*[-–&]\s*(\d{1,2}))?\s*\)?.*$/i;

function rtItem(o: RtPostRaw): (MediaItem & { story?: string }) | null {
  const slug = (typeof o.slug === 'object' ? o.slug?.current : o.slug) || '';
  const raw = String(o.title || '').trim();
  if (!slug || !raw || rtAdult(raw, o)) return null;
  const series = rtIsSeries(o);
  const show = series ? raw.replace(RT_SEASON, '').trim() || raw : raw;
  const langs = rtTitles(o, 'language').join(' ');
  const se = series ? Number((raw.match(/season\s*(\d{1,2})/i) || [])[1]) || 1 : 0;
  const year = rtTitles(o, 'year')[0] || '';
  return {
    src: 'rt',
    id: slug,
    path: slug,
    title: series ? `${show} S${String(se).padStart(2, '0')}${year ? ` (${year})` : ''}` : `${raw}${year ? ` (${year})` : ''}`,
    name: cleanName(show) || show,
    year,
    poster: rtImg(o.mainImage?.asset?._ref),
    kind: series || isShow(raw) ? 'series' : rtSlugs(o, 'genres').includes('animation') ? 'anime' : 'movie',
    lang: langOf(langs) || langOf(slug.replace(/-/g, ' ')),
    dub: /dubb/i.test(`${slug} ${langs}`),
    rating: '',
    story: o.description || '',
  };
}

function flight(h: string | null): string {
  let data = '';
  for (const m of String(h || '').matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      data += JSON.parse(`"${m[1]}"`);
    } catch {
      // ignore malformed chunk
    }
  }
  return data;
}

function balanced(data: string, start: number): number {
  let depth = 0;
  let inStr = false;
  let k = start;
  for (; k < data.length; k++) {
    const ch = data[k];
    if (inStr) {
      if (ch === '\\') k++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[' || ch === '{') depth++;
    else if ((ch === ']' || ch === '}') && --depth === 0) break;
  }
  return k;
}

export async function rtList(path: string, page = 1): Promise<{ items: MediaItem[]; pages: number }> {
  if (isOff('rt')) return { items: [], pages: 0 };
  const r = await cached(`rtl_${path}_${page}`, 20, async () => {
    const html = await getText(`${RT_BASE}${path}${page > 1 ? `?page=${page}` : ''}`, 12000, 'rt', path);
    const data = flight(html);
    const i = data.indexOf('"posts":[');
    if (i < 0) return null;
    const k = balanced(data, i + 8);
    let posts: RtPostRaw[] = [];
    try {
      posts = JSON.parse(data.slice(i + 8, k + 1));
    } catch {
      return null;
    }
    const tail = data.slice(k, k + 200);
    const total = Number((tail.match(/"total":(\d+)/) || [])[1]) || 0;
    const limit = Number((tail.match(/"limit":(\d+)/) || [])[1]) || 16;
    return { posts: posts.filter((o) => o && o.hasAvailableLink !== false), pages: total ? Math.ceil(total / limit) : 0 };
  });
  if (!r) return { items: [], pages: 0 };
  return {
    items: cleanItems(r.posts.map(rtItem).filter((x): x is MediaItem & { story?: string } => Boolean(x))),
    pages: r.pages,
  };
}

export async function rtPost(slug: string): Promise<RtPostRaw | null> {
  if (isOff('rt')) return null;
  return cached(`rtp_${slug}`, 30, async () => {
    const data = flight(await getText(`${RT_BASE}/post/${enc(slug)}`, 12000, 'rt', '/post', slug));
    let i = data.indexOf('"post":{');
    while (i >= 0) {
      const j = i + 7;
      const k = balanced(data, j);
      try {
        const o = JSON.parse(data.slice(j, k + 1)) as RtPostRaw;
        const oSlug = typeof o.slug === 'object' ? o.slug?.current : o.slug;
        if (oSlug === slug) return o;
      } catch {
        // continue
      }
      i = data.indexOf('"post":{', k);
    }
    return null;
  });
}

const rtIds = (v: unknown): string[] => String(v || '').split(',').map((x) => x.trim());

function rtLinks(o: RtPostRaw, ep: number): Array<{ label: string; type: 'embed'; url: string }> {
  const out: string[] = [];
  for (const [single, multi, urlFn] of RT_PLAYERS) {
    const multiArr = rtIds(o[multi]);
    const id =
      ep > 0
        ? multiArr[ep - 1] || (multiArr.filter(Boolean).length ? '' : ep === 1 ? String(o[single] || '') : '')
        : String(o[single] || '');
    if (id && id !== 'null') out.push(urlFn(id.trim()));
  }
  return out.map((u, i) => ({ label: `Embed Player ${i + 1}`, type: 'embed', url: u }));
}

function rtEpisodes(o: RtPostRaw): number {
  const counts = RT_PLAYERS.map(([, multi]) => rtIds(o[multi]).filter((x) => x && x !== 'null').length).filter((n) => n > 0);
  return counts.length ? Math.max(...counts) : 0;
}

export function rtPlay(o: RtPostRaw) {
  const series = rtIsSeries(o);
  if (!series) return { episodes: [], links: rtLinks(o, 0) };
  const n = Math.max(rtEpisodes(o), 1);
  return {
    episodes: Array.from({ length: n }, (_, i) => ({ episode: i + 1, links: rtLinks(o, i + 1) })).filter((e) => e.links.length),
    links: [],
  };
}

async function rtFor(it: MediaItem) {
  if (isOff('rt') || !it || !it.name) return null;
  const series = it.kind !== 'movie';
  const se = seasonOf(it.title || '') || (series ? 1 : 0);
  const base = noSeason(it.name) || it.name;
  const name = keyOf(base);
  const j = await cached(`rts_${name}`, 30, () =>
    getJson<{ results?: Array<{ slug?: string | { current?: string }; title?: string; type?: string; year?: string }> }>(
      `${RT_BASE}/api/search?q=${enc(base)}`,
      12000,
      'rt',
      '/api/search'
    )
  );
  const found = (j?.results || []).filter((h) => h && h.slug && !rtAdult(h.title || ''));
  const ok = (h: { title?: string; type?: string; year?: string }) => {
    const t = String(h.title || '');
    if (/series|tv|show/i.test(h.type || '') !== series) return false;
    if (keyOf(noSeason(cleanName(t))) !== name) return false;
    if (!series && it.year && h.year && String(h.year) !== String(it.year)) return false;
    return !series || (seasonOf(t) || 1) === se;
  };
  for (const h of found.filter(ok).slice(0, 3)) {
    const slug = typeof h.slug === 'string' ? h.slug : h.slug?.current || '';
    if (!slug) continue;
    const o = await rtPost(slug);
    if (!o || rtAdult(String(o.title || ''), o)) continue;
    const item = rtItem(o);
    const play = rtPlay(o);
    if (item && (play.links.length || play.episodes.length)) return { item, play };
  }
  return null;
}

export async function rtSearch(q: string): Promise<MediaItem[]> {
  if (isOff('rt') || !q) return [];
  const j = await cached(`rtsearch_${keyOf(q)}`, 10, () =>
    getJson<{ results?: Array<{ slug?: string | { current?: string }; title?: string; type?: string; year?: string; poster?: string }> }>(
      `${RT_BASE}/api/search?q=${enc(q)}`,
      10000,
      'rt',
      '/api/search'
    )
  );
  return cleanItems(
    (j?.results || [])
      .filter((h) => h && h.slug && h.title && !rtAdult(h.title))
      .map((h) => {
        const slug = typeof h.slug === 'string' ? h.slug : h.slug?.current || '';
        const title = String(h.title || '');
        return {
          src: 'rt' as const,
          id: slug,
          path: slug,
          title,
          name: cleanName(title) || title,
          year: String(h.year || yearOf(title)),
          poster: h.poster || '',
          kind: (/series|tv|show/i.test(h.type || '') ? 'series' : 'movie') as 'movie' | 'series',
          lang: langOf(title),
          dub: isDub(title),
        };
      })
  );
}

// ====================================================================================
// Merge & Cross-Server Matching
// ====================================================================================
export function mergeItems(...lists: MediaItem[][]): MediaItem[] {
  const out = new Map<string, MediaItem>();
  for (const list of lists) {
    for (const it of list || []) {
      const k = matchKey(it);
      const have = out.get(k);
      if (!have) {
        out.set(k, { ...it, also: [] });
        continue;
      }
      have.also = have.also || [];
      have.also.push({ src: it.src, id: it.id, path: it.path });
      if ((!have.poster || GOOGLE_THUMB.test(have.poster)) && it.poster && !GOOGLE_THUMB.test(it.poster)) have.poster = it.poster;
      if (!have.dub && it.dub) have.dub = true;
      if (it.adult) have.adult = true;
      if (!have.lang && it.lang) have.lang = it.lang;
      if (!have.rating && it.rating) have.rating = it.rating;
    }
  }
  return [...out.values()];
}

async function findOnS2(it: MediaItem): Promise<MediaItem | null> {
  const base = noSeason(it.name || cleanName(it.title));
  const found = await s2Search(base);
  const k = matchKey(it);
  const exact = found.find((h) => matchKey(h) === k);
  if (exact) return exact;
  const want = keyOf(base);
  const same = found.filter((h) => keyOf(noSeason(h.name)) === want);
  const series = it.kind !== 'movie' || seasonWanted(it) > 0;
  if (series) {
    const shows = same.filter((h) => h.kind !== 'movie' || seasonOf(h.title));
    const se = seasonWanted(it);
    return (
      shows.find((h) => (seasonOf(h.title) || 1) === (se || 1)) ||
      (se ? null : shows.sort((a, b) => (seasonOf(a.title) || 1) - (seasonOf(b.title) || 1))[0]) ||
      null
    );
  }
  const y = Number(it.year) || 0;
  return same.find((h) => h.kind === 'movie' && (!y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1)) || null;
}

async function findOnS4(it: MediaItem): Promise<MediaItem | null> {
  if (isOff('s4') || !it || !it.name) return null;
  const base = noSeason(it.name || cleanName(it.title));
  const found = await s4Search(base);
  const k = matchKey(it);
  const exact = found.find((h) => matchKey(h) === k);
  if (exact) return exact;
  const want = keyOf(base);
  const same = found.filter((h) => keyOf(noSeason(h.name)) === want);
  const series = it.kind !== 'movie' || seasonWanted(it) > 0;
  if (series) {
    const shows = same.filter((h) => h.kind !== 'movie' || seasonOf(h.title) > 0);
    const se = seasonWanted(it);
    return shows.find((h) => (seasonOf(h.title) || 1) === (se || 1)) || shows[0] || null;
  }
  const y = Number(it.year) || 0;
  return same.find((h) => h.kind === 'movie' && (!y || !Number(h.year) || Math.abs(Number(h.year) - y) <= 1)) || null;
}

export async function twinsFor(it: MediaItem) {
  const tKey = `twins_${it.src}_${it.kind}_${keyOf(it.name || it.title)}_${it.year || ''}`;
  return cached(tKey, 15, async () => {
    const [s1, s2, s4, s5, s6, rt, s3] = await Promise.all([
      it.src !== 's1' ? within(findOnS1(it), 5000, null) : Promise.resolve(null),
      within(findOnS2(it), 5000, null),
      within(findOnS4(it), 5000, null),
      within(findOnS5(it), 5000, null),
      within(findOnS6(it), 5000, null),
      within(rtFor(it), 5500, null),
      it.kind === 'movie' ? within(findOnS3(it), 5000, null) : Promise.resolve(null),
    ]);
    const out: Array<{ src: ServerId; id: string; title: string; detail: string }> = [];
    if (s1) out.push({ src: 's1', id: s1.path, title: s1.title, detail: `/detail?src=s1&id=${enc(s1.path)}` });
    if (s2) out.push({ src: 's2', id: s2.path, title: s2.title, detail: `/detail?src=s2&id=${enc(s2.path)}` });
    if (s4) out.push({ src: 's4', id: s4.path, title: s4.title, detail: `/detail?src=s4&id=${enc(s4.path)}` });
    if (s5) out.push({ src: 's5', id: s5.path, title: s5.title, detail: `/detail?src=s5&id=${enc(s5.path)}` });
    if (s6) out.push({ src: 's6', id: s6.path, title: s6.title, detail: `/detail?src=s6&id=${enc(s6.path)}` });
    if (rt) out.push({ src: 'rt', id: rt.item.path, title: rt.item.title, detail: `/detail?src=rt&id=${enc(rt.item.path)}` });
    if (s3) out.push({ src: 's3', id: s3.path, title: s3.title, detail: `/detail?src=s3&id=${enc(s3.path)}` });
    return out;
  });
}

function interleaveLists(...lists: MediaItem[][]): MediaItem[] {
  const out: MediaItem[] = [];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i++) {
    for (const l of lists) {
      if (i < l.length) out.push(l[i]);
    }
  }
  return out;
}

// ====================================================================================
// Categories & Search (preserves legacy /home, /list, /search, /tv)
// ====================================================================================
export const CATS: Record<string, { title: string; s2: (it: MediaItem) => boolean; s4: string; s5: string; s6: string; rt?: string }> = {
  new: { title: 'Latest Updates', s2: () => true, s4: '/home', s5: '/movies/', s6: '/api/movies', rt: '/' },
  movies: { title: 'Movies', s2: (it) => it.kind === 'movie', s4: '/movies', s5: '/movies/', s6: '/api/movies?type=movie', rt: '/categories/movies' },
  series: { title: 'Series', s2: (it) => it.kind === 'series', s4: '/series', s5: '/tvshows/', s6: '/api/movies?type=series', rt: '/categories/web-series' },
  anime: { title: 'Anime', s2: (it) => it.kind === 'anime', s4: '/anime', s5: '/genre/animation/', s6: '/api/movies?genre=anime', rt: '/categories/animation' },
  bangla: { title: 'Bangla & Dubbed', s2: (it) => it.lang === 'Bangla', s4: '/language/bengali', s5: '/genre/bangla/', s6: '/api/movies?genre=bengali-collection', rt: '/categories/bengali' },
  korean: { title: 'Korean', s2: (it) => it.lang === 'Korean', s4: '/category/korean', s5: '/genre/korean/', s6: '/api/movies?genre=kdrama', rt: '/categories/korean' },
  hindi: { title: 'Hindi', s2: (it) => it.lang === 'Hindi', s4: '/category/bollywood', s5: '/genre/hindi/', s6: '/api/movies?genre=hindi', rt: '/categories/bollywood' },
  south: { title: 'South Indian', s2: (it) => it.lang === 'Tamil' || it.lang === 'Telugu', s4: '/category/south-indian', s5: '/genre/tamil/', s6: '/api/movies?language=Tamil', rt: '/categories/tamil' },
  hollywood: { title: 'Hollywood', s2: (it) => it.lang === 'English', s4: '/category/hollywood', s5: '/genre/english/', s6: '/api/movies?genre=english', rt: '/categories/hollywood' },
};

export async function getHomeCatalog(srcFilter?: string) {
  const fKey = `home_all_${srcFilter || 'all'}`;
  return cached(fKey, 8, async () => {
    await adultSet();
    const [s1, latest, s6, s5, s4, s3, rt] = await Promise.all([
      !srcFilter || srcFilter === 'all' || srcFilter === 's1' ? within(s1Home(), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's2' ? within(s2Home(), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's6'
        ? within(s6List('/api/movies', 1), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's5'
        ? within(s5List('/movies/', 1), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's4'
        ? within(s4List('/home', 1), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's3' ? within(s3List(1), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 'rt'
        ? within(rtList('/', 1), 4500, { items: [], pages: 0 })
        : Promise.resolve({ items: [], pages: 0 }),
    ]);
    const interleaved = interleaveLists(latest, s1, s6.items, s5.items, s4.items, s3, rt.items);
    const merged = mergeItems(interleaved).filter((it) => !it.adult);
    const finalItems =
      srcFilter && srcFilter !== 'all'
        ? merged.filter((it) => it.src === srcFilter || (it.also || []).some((a) => a.src === srcFilter))
        : merged;
    return {
      ok: true,
      sections: [{ id: 'new', title: 'Latest Updates', items: finalItems.slice(0, 48) }],
      categories: Object.entries(CATS).map(([id, c]) => ({ id, title: c.title })),
    };
  });
}

export async function getCategoryCatalog(cat: string, page = 1, srcFilter?: string) {
  const c = CATS[cat];
  if (!c) return { ok: false, error: 'Unknown category', items: [] as MediaItem[], more: false };
  const cKey = `cat_all_${cat}_${page}_${srcFilter || 'all'}`;
  return cached(cKey, 8, async () => {
    await adultSet();
    const [s1, a, s6, s5, b, s3, r] = await Promise.all([
      !srcFilter || srcFilter === 'all' || srcFilter === 's1'
        ? within(s1List(cat, page), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's2'
        ? within(s2List(page), 4500, { items: [], maxPage: 0 })
        : Promise.resolve({ items: [], maxPage: 0 }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's6'
        ? within(s6List(c.s6, page), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's5'
        ? within(s5List(c.s5, page), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      !srcFilter || srcFilter === 'all' || srcFilter === 's4'
        ? within(s4List(c.s4, page), 4500, { items: [], more: false })
        : Promise.resolve({ items: [], more: false }),
      (!srcFilter || srcFilter === 'all' || srcFilter === 's3') && (cat === 'new' || cat === 'movies' || cat === 'hindi' || cat === 'bangla' || cat === 'south')
        ? within(s3List(page), 4500, [])
        : Promise.resolve([]),
      c.rt && (!srcFilter || srcFilter === 'all' || srcFilter === 'rt')
        ? within(rtList(c.rt, page), 4500, { items: [], pages: 0 })
        : Promise.resolve({ items: [], pages: 0 }),
    ]);
    const s2Filtered = a.items.filter(c.s2);
    const interleaved = interleaveLists(s2Filtered, s1.items, s6.items, s5.items, b.items, s3, r.items);
    const items = byNewest(mergeItems(interleaved)).filter((it) => !it.adult);
    return {
      ok: true,
      cat,
      title: c.title,
      page,
      more: Boolean(s1.more || b.more || s6.more || s5.more || (a.maxPage && page < a.maxPage) || (r.pages && page < r.pages)),
      items,
    };
  });
}

export async function searchAllServers(text: string, srcFilter?: string): Promise<MediaItem[]> {
  const q = text.trim().slice(0, 80);
  if (q.length < 2) return [];
  const sKey = `search_all_${srcFilter || 'all'}_${keyOf(q)}`;
  return cached(sKey, 5, async () => {
    await adultSet();
    const [s1Hits, a, s6Hits, s5Hits, b, d, r] = await Promise.all([
      !srcFilter || srcFilter === 'all' || srcFilter === 's1' ? within(s1Search(q), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's2' ? within(s2Search(q), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's6' ? within(s6Search(q), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's5' ? within(s5Search(q), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's4' ? within(s4Search(q), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 's3' ? within(s3Search(q), 4500, []) : Promise.resolve([]),
      !srcFilter || srcFilter === 'all' || srcFilter === 'rt' ? within(rtSearch(q), 4500, []) : Promise.resolve([]),
    ]);
    const all = mergeItems(interleaveLists(a, s1Hits, s6Hits, s5Hits, b, d, r)).filter((it) => !it.adult);
    const kq = keyOf(q);
    const words = kq.split(' ').filter(Boolean);
    const score = (it: MediaItem) => {
      const k = keyOf(it.name);
      return k === kq ? 0 : k.startsWith(kq) ? 1 : words.every((w) => k.includes(w)) ? 2 : 3;
    };
    return all.sort((x, y) => score(x) - score(y));
  });
}

// ====================================================================================
// Strict Stream vs Download Classifier + Lightweight File Verification
// ====================================================================================
const HLS_RE = /\.m3u8(\?|$)|mpegurl|hls/i;
const DIRECT_FILE_RE = /\.(mp4|mkv|webm|mov|avi)(\?|$)/i;

function inferFormat(url: string, explicitType?: string): string {
  const low = url.toLowerCase();
  const hint = String(explicitType || '').toLowerCase();
  if (HLS_RE.test(low) || /hls|m3u8/.test(hint)) return 'HLS';
  if (low.includes('.mkv') || /\bmkv\b|matroska/.test(hint)) return 'MKV';
  if (low.includes('.webm') || /\bwebm\b/.test(hint)) return 'WEBM';
  if (low.includes('.mp4') || /\bmp4\b/.test(hint)) return 'MP4';
  if (low.includes('instant.xdl.')) return 'MP4';
  return 'FILE';
}

async function verifyDirectDownloadUrl(
  url: string
): Promise<{ verified: boolean; status: number; contentType: string; sizeLabel: string; note: string }> {
  if (!isSafePublicUrl(url, false)) {
    return { verified: false, status: 0, contentType: '', sizeLabel: '', note: 'Blocked invalid or unsafe URL' };
  }
  const cacheKey = `head_${sha256Hex(url)}`;
  const hit = memCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 10 * 60000) {
    return hit.value as { verified: boolean; status: number; contentType: string; sizeLabel: string; note: string };
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4500);
  try {
    const reqHeaders: Record<string, string> = { ...UA };
    if (/hakunaymatata\.com/i.test(url)) reqHeaders.Referer = `${MB_WEB_ORIGIN}/`;
    else if (/filmsoo\.vip/i.test(url)) reqHeaders.Referer = 'https://filmsoo.vip/';
    const res = await fetch(url, { method: 'HEAD', headers: reqHeaders, redirect: 'follow', signal: ctl.signal });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const cl = Number(res.headers.get('content-length') || 0);
    const sizeLabel =
      cl > 1024 * 1024 * 1024
        ? `${(cl / (1024 * 1024 * 1024)).toFixed(2)} GB`
        : cl > 1024 * 1024
          ? `${(cl / (1024 * 1024)).toFixed(0)} MB`
          : '';
    const isHlsContent = ct.includes('mpegurl') || HLS_RE.test(res.url || url);
    const isHtmlPage = ct.includes('text/html');
    if (isHlsContent) {
      const out = { verified: false, status: res.status, contentType: ct, sizeLabel: '', note: 'HLS playlist (stream only)' };
      memCache.set(cacheKey, { at: Date.now(), value: out });
      return out;
    }
    if (res.ok && !isHtmlPage) {
      const out = { verified: true, status: res.status, contentType: ct || 'video/mp4', sizeLabel, note: 'Verified direct file' };
      memCache.set(cacheKey, { at: Date.now(), value: out });
      return out;
    }
    // Some file CDNs return 403/405 to HEAD while supporting GET range; check clearly without claiming verified if 404/5xx
    if (res.status === 405) {
      const out = {
        verified: DIRECT_FILE_RE.test(url) || url.includes('instant.xdl.'),
        status: res.status,
        contentType: ct,
        sizeLabel,
        note: 'HEAD unsupported; extension matched',
      };
      memCache.set(cacheKey, { at: Date.now(), value: out });
      return out;
    }
    const out = { verified: false, status: res.status, contentType: ct, sizeLabel: '', note: `HTTP ${res.status}${isHtmlPage ? ' (HTML page)' : ''}` };
    memCache.set(cacheKey, { at: Date.now(), value: out });
    return out;
  } catch (e: unknown) {
    const errObj = e as { name?: string };
    const out = {
      verified: false,
      status: 0,
      contentType: '',
      sizeLabel: '',
      note: errObj?.name === 'AbortError' ? 'Verification timed out' : 'Unreachable during check',
    };
    memCache.set(cacheKey, { at: Date.now(), value: out });
    return out;
  } finally {
    clearTimeout(timer);
  }
}

async function classifyS2Streams(
  streams: RawS2Stream[],
  item: MediaItem,
  se?: number,
  ep?: number,
  verify = true
): Promise<{ downloads: DownloadOption[]; streams: StreamOption[]; subtitles: string[] }> {
  const downloads: DownloadOption[] = [];
  const streamOpts: StreamOption[] = [];
  const subSet = new Set<string>();
  const seenUrls = new Set<string>();
  const directCandidates: Array<{
    idx: number;
    url: string;
    fmt: string;
    quality: string;
    lang: string;
    size: string;
    subs: string[];
  }> = [];

  for (let i = 0; i < (streams || []).length; i++) {
    const st = streams[i];
    const url = String(st.url || '').trim();
    if (!url || !isSafePublicUrl(url, false) || seenUrls.has(url)) continue;
    seenUrls.add(url);
    const quality = st.quality || st.label || 'HD';
    const lang = st.lang || st.language || item.lang || '';
    const subs = Array.isArray(st.subtitles)
      ? st.subtitles.map((s) => (typeof s === 'string' ? s : String((s as { lang?: string; label?: string })?.lang || (s as { label?: string })?.label || ''))).filter(Boolean)
      : [];
    subs.forEach((s) => subSet.add(s));

    const fmt = inferFormat(url, st.type || st.format);
    const isLikelyDownloadCdn = /fsl-cdn\.[^/]+\/d\//i.test(url) || /\/d\/[^/]+\.[A-Za-z0-9]{3,5}(\?|$)/.test(url);
    const looksLikeTrueHls = (fmt === 'HLS' || HLS_RE.test(url)) && !isLikelyDownloadCdn;
    if (looksLikeTrueHls) {
      streamOpts.push({
        id: `s2_st_${se || 0}_${ep || 0}_${i}`,
        src: 's2',
        serverName: SERVER_NAME_MAP.s2,
        label: `${quality} HLS Stream`,
        type: 'hls',
        quality,
        language: lang,
        url,
        season: se,
        episode: ep,
      });
      continue;
    }

    const finalFmt = fmt === 'FILE' || fmt === 'HLS' ? (isLikelyDownloadCdn ? 'MKV' : 'MP4') : fmt;
    directCandidates.push({
      idx: i,
      url,
      fmt: finalFmt,
      quality,
      lang,
      size: st.size || '',
      subs,
    });
  }

  const verifiedDirects = await Promise.all(
    directCandidates.map(async (c) => ({
      c,
      check: verify
        ? await verifyDirectDownloadUrl(c.url)
        : {
            verified: true,
            status: 200,
            contentType: /fsl-cdn\.[^/]+\/d\//i.test(c.url) ? 'video/x-matroska' : 'video/mp4',
            sizeLabel: '',
            note: 'Upstream CDN',
          },
    }))
  );

  for (const { c, check } of verifiedDirects) {
    const ctLow = String(check.contentType || '').toLowerCase();
    const isMatroskaCt = ctLow.includes('matroska') || ctLow.includes('x-mkv');
    const isDownloadCdnUrl = /fsl-cdn\.[^/]+\/d\//i.test(c.url) || /\/d\/[^/]+\.[A-Za-z0-9]{3,5}(\?|$)/.test(c.url);
    const isHls = !isMatroskaCt && !isDownloadCdnUrl && (ctLow.includes('mpegurl') || HLS_RE.test(c.url));
    if (isHls) {
      streamOpts.push({
        id: `s2_st_${se || 0}_${ep || 0}_${c.idx}`,
        src: 's2',
        serverName: SERVER_NAME_MAP.s2,
        label: `${c.quality} HLS Stream`,
        type: 'hls',
        quality: c.quality,
        language: c.lang,
        url: c.url,
        season: se,
        episode: ep,
      });
      continue;
    }
    if (ctLow.includes('text/html')) continue;

    const isMkv =
      ctLow.includes('matroska') ||
      ctLow.includes('x-mkv') ||
      c.fmt === 'MKV' ||
      /\.mkv(\?|$)/i.test(c.url);
    const detectedFmt = isMkv
      ? 'MKV'
      : ctLow.includes('webm')
        ? 'WEBM'
        : ctLow.includes('mp4')
          ? 'MP4'
          : c.fmt;

    // Only browser-playable MP4/WEBM go into streamOpts; MKV stays in downloadOptions so players never choke
    if (!isMkv && !ctLow.includes('avi') && !ctLow.includes('flv') && (check.status === 0 || check.status < 400)) {
      streamOpts.push({
        id: `s2_mp4_${se || 0}_${ep || 0}_${c.idx}`,
        src: 's2',
        serverName: SERVER_NAME_MAP.s2,
        label: `${c.quality} (${detectedFmt})`,
        type: 'mp4',
        quality: c.quality,
        language: c.lang,
        url: c.url,
        season: se,
        episode: ep,
      });
    }

    downloads.push({
      id: `s2_dl_${se || 0}_${ep || 0}_${c.idx}`,
      src: 's2',
      serverName: SERVER_NAME_MAP.s2,
      label: `${c.quality} ${detectedFmt}`,
      quality: c.quality,
      format: detectedFmt,
      size: c.size || check.sizeLabel || '',
      language: c.lang,
      dub: item.dub,
      subtitles: c.subs,
      url: c.url,
      verified: check.verified,
      verifyNote: check.note,
      season: se,
      episode: ep,
    });
  }

  return { downloads, streams: streamOpts, subtitles: [...subSet] };
}

async function loadS2MovieStreams(
  path: string,
  detailStreams: RawS2Stream[],
  item: MediaItem
): Promise<{ downloads: DownloadOption[]; streams: StreamOption[]; subtitles: string[] }> {
  const qStreams = await within(s2Qualities(path, 0, 0), 9000, []);
  const combined: RawS2Stream[] = [];
  const seen = new Set<string>();
  for (const st of [...(qStreams || []), ...(detailStreams || [])]) {
    const u = String(st?.url || '').trim();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    combined.push(st);
  }
  return classifyS2Streams(combined, item, undefined, undefined, true);
}

async function loadS2SeasonEpisodes(
  path: string,
  rawEps: NonNullable<RawS2Detail['episodes']>,
  item: MediaItem,
  wantedSe = 1,
  onlyEp = 0
): Promise<{ episodes: EpisodeGroup[]; subtitles: string[]; seasonCounts: Map<number, number> }> {
  const validEps = (rawEps || []).filter((e) => e && Number(e.episode) > 0);
  const seasonCounts = new Map<number, number>();
  for (const e of validEps) {
    const seNum = Number(e.season) || 1;
    seasonCounts.set(seNum, (seasonCounts.get(seNum) || 0) + 1);
  }

  const targetSe = wantedSe > 0 ? wantedSe : 1;
  const seMatches = validEps.filter((e) => (Number(e.season) || 1) === targetSe);
  const pool = seMatches.length ? seMatches : validEps;
  const picked = onlyEp > 0
    ? pool.filter((e) => Number(e.episode) === onlyEp)
    : pool.slice(0, 6);

  // If caller asked for a specific season/episode not in rawEps, still query s2Qualities directly if rawEps exists
  const targets: Array<{ season: number; episode: number; title: string; streams: RawS2Stream[] }> =
    picked.length > 0
      ? picked.map((e) => ({
          season: Number(e.season) || targetSe,
          episode: Number(e.episode) || onlyEp || 1,
          title: e.title || `Episode ${e.episode}`,
          streams: e.streams || [],
        }))
      : onlyEp > 0 && validEps.length > 0
      ? [{ season: targetSe, episode: onlyEp, title: `Episode ${onlyEp}`, streams: [] }]
      : [];

  const subSet = new Set<string>();
  const resolved = await Promise.all(
    targets.map(async (t) => {
      const qStreams = await within(s2Qualities(path, t.season, t.episode), onlyEp > 0 ? 13000 : 11000, []);
      const combined: RawS2Stream[] = [];
      const seenU = new Set<string>();
      for (const st of [...(qStreams || []), ...(t.streams || [])]) {
        const u = String(st?.url || '').trim();
        if (!u || seenU.has(u)) continue;
        seenU.add(u);
        combined.push(st);
      }
      const classified = await classifyS2Streams(combined, item, t.season, t.episode, true);
      classified.subtitles.forEach((s) => subSet.add(s));
      return {
        season: t.season,
        episode: t.episode,
        title: t.title,
        streams: classified.streams,
        downloads: classified.downloads,
      };
    })
  );

  return {
    episodes: resolved.filter((e) => e.streams.length > 0 || e.downloads.length > 0),
    subtitles: [...subSet],
    seasonCounts,
  };
}

async function classifyS3Files(item: S3Item): Promise<DownloadOption[]> {
  const out: DownloadOption[] = [];
  for (let i = 0; i < item.files.length; i++) {
    const f = item.files[i];
    if (!isSafePublicUrl(f.url, false)) continue;
    const check = await verifyDirectDownloadUrl(f.url);
    const fmt = inferFormat(f.url);
    if (fmt === 'HLS') continue;
    out.push({
      id: `s3_dl_${i}`,
      src: 's3',
      serverName: SERVER_NAME_MAP.s3,
      label: `${f.quality} ${fmt}`,
      quality: f.quality,
      format: fmt,
      size: f.size || check.sizeLabel || '',
      language: item.lang,
      dub: item.dub,
      subtitles: [],
      url: f.url,
      verified: check.verified,
      verifyNote: check.note,
    });
  }
  return out;
}

async function classifyS5Sources(
  sources: S5Source[],
  item: MediaItem,
  playerUrl: string,
  prefix: string,
  se?: number,
  ep?: number
): Promise<{ downloads: DownloadOption[]; streams: StreamOption[] }> {
  const downloads: DownloadOption[] = [];
  const streams: StreamOption[] = [];

  const valid = (sources || []).filter((s) => s?.url && isSafePublicUrl(String(s.url).trim(), false));
  const checks = await Promise.all(
    valid.map(async (s) => {
      const url = String(s.url || '').trim();
      const fmt = s.t ? String(s.t).toUpperCase() : inferFormat(url);
      if (fmt === 'HLS' || HLS_RE.test(url)) {
        return { s, url, fmt: 'HLS', check: null as null | Awaited<ReturnType<typeof verifyDirectDownloadUrl>> };
      }
      const check = await verifyDirectDownloadUrl(url);
      return { s, url, fmt, check };
    })
  );

  for (let i = 0; i < checks.length; i++) {
    const { s, url, fmt, check } = checks[i];
    const quality = String(s.q || 'HD');
    if (fmt === 'HLS' || check?.contentType.includes('mpegurl')) {
      streams.push({
        id: `${prefix}_hls_${i}`,
        src: 's5',
        serverName: SERVER_NAME_MAP.s5,
        label: `${quality} HLS Stream`,
        type: 'hls',
        quality,
        language: item.lang,
        url,
        season: se,
        episode: ep,
      });
      continue;
    }

    if (fmt === 'MP4' || fmt === 'WEBM') {
      streams.push({
        id: `${prefix}_mp4_${i}`,
        src: 's5',
        serverName: SERVER_NAME_MAP.s5,
        label: `${quality} (${fmt})`,
        type: 'mp4',
        quality,
        language: item.lang,
        url,
        season: se,
        episode: ep,
      });
    }

    if (check) {
      downloads.push({
        id: `${prefix}_dl_${i}`,
        src: 's5',
        serverName: SERVER_NAME_MAP.s5,
        label: `${quality} ${fmt}`,
        quality,
        format: fmt,
        size: check.sizeLabel || '',
        language: item.lang,
        dub: item.dub,
        subtitles: [],
        url,
        verified: check.verified,
        verifyNote: check.note,
        season: se,
        episode: ep,
      });
    }
  }

  if (playerUrl && isSafePublicUrl(playerUrl, false) && !streams.some((st) => st.url === unEntity(playerUrl))) {
    streams.push({
      id: `${prefix}_embed`,
      src: 's5',
      serverName: SERVER_NAME_MAP.s5,
      label: 'FilmSoo Web Player',
      type: 'embed',
      quality: 'HD Embed',
      language: item.lang,
      url: unEntity(playerUrl),
      season: se,
      episode: ep,
    });
  }

  return { downloads, streams };
}

async function classifyS1Files(
  files: S1FileEntry[],
  subtitles: string[],
  item: MediaItem,
  prefix: string,
  se?: number,
  ep?: number,
  verify = true
): Promise<{ downloads: DownloadOption[]; streams: StreamOption[] }> {
  const downloads: DownloadOption[] = [];
  const streams: StreamOption[] = [];
  const valid = (files || []).filter((f) => f?.url && isSafePublicUrl(f.url, false)).slice(0, 20);
  const checks = await Promise.all(
    valid.map(async (f) => ({
      f,
      check: verify
        ? await verifyDirectDownloadUrl(f.url)
        : { verified: true, status: 200, contentType: 'video/mp4', sizeLabel: '', note: 'Upstream CDN MP4' },
    }))
  );

  for (let i = 0; i < checks.length; i++) {
    const { f, check } = checks[i];
    const isRealHtmlPage = check.contentType.includes('text/html') && check.status >= 200 && check.status < 300;
    if (check.contentType.includes('mpegurl') || isRealHtmlPage || HLS_RE.test(f.url)) continue;
    const fmt = f.format === 'MKV' || f.format === 'WEBM' ? f.format : 'MP4';
    const quality = f.quality || 'HD';
    const lang = f.language || item.lang || '';
    const isDubFile = f.dub !== undefined ? f.dub : item.dub;
    const langSuffix = lang ? ` (${lang})` : '';
    downloads.push({
      id: `${prefix}_dl_${i}`,
      src: 's1',
      serverName: SERVER_NAME_MAP.s1,
      label: `${quality} ${fmt}${langSuffix}`,
      quality,
      format: fmt,
      size: f.size || check.sizeLabel || '',
      language: lang,
      dub: isDubFile,
      subtitles,
      url: f.url,
      verified: check.verified,
      verifyNote: check.note,
      season: se,
      episode: ep,
    });
    streams.push({
      id: `${prefix}_st_${i}`,
      src: 's1',
      serverName: SERVER_NAME_MAP.s1,
      label: `${quality} (${fmt})${langSuffix}`,
      type: 'mp4',
      quality,
      language: lang,
      url: f.url,
      season: se,
      episode: ep,
    });
  }

  return { downloads, streams };
}

async function classifyS6Media(
  servers: RawS6Server[],
  downloadLinks: RawS6Download[],
  item: MediaItem,
  prefix: string,
  se?: number,
  ep?: number
): Promise<{ downloads: DownloadOption[]; streams: StreamOption[] }> {
  const downloads: DownloadOption[] = [];
  const streams: StreamOption[] = [];
  const seenSt = new Set<string>();
  const seenDl = new Set<string>();

  for (let i = 0; i < (servers || []).length; i++) {
    const sv = servers[i];
    const u = String(sv?.url || '').trim();
    if (!u || !isSafePublicUrl(u, false) || seenSt.has(u)) continue;
    seenSt.add(u);
    const sType = HLS_RE.test(u) ? 'hls' : 'embed';
    const svName = String(sv?.name || '').trim();
    const resTag = svName.match(/\b(4k|2160p|2k|1440p|1080p|720p|480p|360p|fhd|hd)\b/i)?.[1];
    streams.push({
      id: `${prefix}_st_${i}`,
      src: 's6',
      serverName: SERVER_NAME_MAP.s6,
      label: svName ? `MovieHubBD (${svName})` : 'MovieHubBD Web Player',
      type: sType,
      quality: resTag ? resTag.toUpperCase().replace(/P$/i, 'p') : sType === 'hls' ? 'Auto' : 'HD Embed',
      language: item.lang,
      url: u,
      season: se,
      episode: ep,
    });
  }

  const validDls = (downloadLinks || [])
    .filter((d) => d && !d.is_uploading && d.url && isSafePublicUrl(String(d.url).trim(), false))
    .slice(0, 12);

  const resolvedDls = await Promise.all(
    validDls.map(async (dl) => {
      const rawUrl = String(dl.url || '').trim();
      const inst = await resolveS6InstantFile(rawUrl);
      if (inst.directUrl) {
        const check = await verifyDirectDownloadUrl(inst.directUrl);
        return { dl, rawUrl, inst, check };
      }
      return { dl, rawUrl, inst, check: null as null | Awaited<ReturnType<typeof verifyDirectDownloadUrl>> };
    })
  );

  for (let i = 0; i < resolvedDls.length; i++) {
    const { dl, rawUrl, inst, check } = resolvedDls[i];
    const quality = String(dl.quality || 'HD').trim();
    const lang = String(dl.language || item.lang || '').trim();
    const sizeText = String(dl.size || '').trim();
    const sizeClean = sizeText.replace(/\s*-\s*(MKV|MP4|WEBM)\s*$/i, '').trim();
    const isRealHtmlPage = Boolean(check && check.contentType.includes('text/html') && check.status >= 200 && check.status < 300);

    if (inst.directUrl && check && !check.contentType.includes('mpegurl') && !isRealHtmlPage && !HLS_RE.test(inst.directUrl)) {
      if (seenDl.has(inst.directUrl)) continue;
      seenDl.add(inst.directUrl);
      const fmt = inferFormat(inst.directUrl, `${sizeText} ${quality} ${check.contentType}`);
      const finalFmt = fmt === 'FILE' ? 'MKV' : fmt;
      downloads.push({
        id: `${prefix}_dl_${i}`,
        src: 's6',
        serverName: SERVER_NAME_MAP.s6,
        label: `${quality} ${finalFmt}`,
        quality,
        format: finalFmt,
        size: sizeClean || check.sizeLabel || '',
        language: lang,
        dub: item.dub,
        subtitles: [],
        url: inst.directUrl,
        verified: check.verified || !isRealHtmlPage,
        verifyNote: check.verified ? check.note : 'Direct Instant CDN',
        season: se,
        episode: ep,
      });
      if (finalFmt === 'MP4' || finalFmt === 'WEBM') {
        streams.push({
          id: `${prefix}_mp4_${i}`,
          src: 's6',
          serverName: SERVER_NAME_MAP.s6,
          label: `${quality} (${finalFmt})`,
          type: 'mp4',
          quality,
          language: lang,
          url: inst.directUrl,
          season: se,
          episode: ep,
        });
      }
      continue;
    }

    const fallbackUrl = inst.mirrors[0]?.url || inst.pageUrl || rawUrl;
    if (fallbackUrl && isSafePublicUrl(fallbackUrl, false) && !seenDl.has(fallbackUrl)) {
      seenDl.add(fallbackUrl);
      downloads.push({
        id: `${prefix}_page_${i}`,
        src: 's6',
        serverName: SERVER_NAME_MAP.s6,
        label: `${quality} ${inst.mirrors[0]?.name || 'DriveShare'}`,
        quality,
        format: 'PAGE',
        size: sizeClean,
        language: lang,
        dub: item.dub,
        subtitles: [],
        url: fallbackUrl,
        verified: false,
        verifyNote: inst.mirrors[0] ? `${inst.mirrors[0].name} Mirror` : 'DriveShare Page',
        season: se,
        episode: ep,
      });
    }
  }

  return { downloads, streams };
}

// ====================================================================================
// Universal Media Resolver (with Auto-Retry, Twin Resolution & Failover)
// ====================================================================================
function persistSourceAndDownloads(payload: UniversalMediaPayload): void {
  try {
    const sourceKey = `${payload.item.src}:${payload.item.id}`;
    const now = Date.now();
    db.prepare(`
      INSERT INTO source_records (source_key, src, external_id, title, clean_name, kind, year, poster, lang, dub, subtitles_json, metadata_json, last_synced_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (source_key) DO UPDATE SET
        title = excluded.title,
        poster = excluded.poster,
        lang = excluded.lang,
        dub = excluded.dub,
        subtitles_json = excluded.subtitles_json,
        metadata_json = excluded.metadata_json,
        last_synced_at = excluded.last_synced_at
    `).run(
      sourceKey,
      payload.item.src,
      payload.item.id,
      payload.item.title,
      payload.item.name,
      payload.item.kind,
      payload.item.year,
      payload.item.poster,
      payload.languages.join(', '),
      payload.item.dub ? 1 : 0,
      JSON.stringify(payload.subtitles),
      JSON.stringify({ qualities: payload.qualities, dubInfo: payload.dubInfo }),
      now
    );

    const upsertRec = db.prepare(`
      INSERT INTO download_records (id, source_key, src, media_role, format, quality, size_label, language, target_url, verified_ok, verify_status, content_type, last_verified_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        verified_ok = excluded.verified_ok,
        verify_status = excluded.verify_status,
        content_type = excluded.content_type,
        last_verified_at = excluded.last_verified_at
    `);

    for (const dl of payload.downloadOptions) {
      upsertRec.run(
        sha256Hex(`${sourceKey}|dl|${dl.url}`).slice(0, 24),
        sourceKey,
        dl.src,
        'download',
        dl.format,
        dl.quality,
        dl.size,
        dl.language,
        dl.url,
        dl.verified ? 1 : 0,
        dl.verified ? 200 : 0,
        dl.verifyNote,
        now
      );
    }
    for (const st of payload.streamOptions) {
      upsertRec.run(
        sha256Hex(`${sourceKey}|st|${st.url}`).slice(0, 24),
        sourceKey,
        st.src,
        'stream',
        st.type.toUpperCase(),
        st.quality,
        '',
        st.language,
        st.url,
        1,
        200,
        st.type,
        now
      );
    }
  } catch {
    // Non-blocking persistence
  }
}

function parseResNumber(q: string): number {
  const s = String(q || '').toLowerCase();
  if (/4k|2160|uhd/.test(s)) return 2160;
  if (/2k|1440|qhd/.test(s)) return 1440;
  if (/\b1080\b|fhd/.test(s)) return 1080;
  if (/\b720\b/.test(s)) return 720;
  if (/\bhd\b/.test(s) && !/embed/.test(s)) return 710;
  if (/auto/.test(s)) return 650;
  if (/embed/.test(s)) return 500;
  if (/\b480\b|\bsd\b/.test(s)) return 480;
  if (/\b360\b/.test(s)) return 360;
  if (/\b240\b/.test(s)) return 240;
  const m = s.match(/\d{3,4}/);
  return m ? parseInt(m[0], 10) : 0;
}

function langPriority(lang?: string): number {
  const l = String(lang || '').toLowerCase();
  if (/bangla|bengali/.test(l)) return 0;
  if (/dual/.test(l)) return 1;
  if (/hindi/.test(l)) return 2;
  if (/original|english/.test(l)) return 3;
  if (l) return 4;
  return 5;
}

function dedupeAndSortDownloads(list: DownloadOption[]): DownloadOption[] {
  const seen = new Set<string>();
  const out: DownloadOption[] = [];
  for (const d of list || []) {
    if (!d?.url) continue;
    const key = `${d.src}|${d.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  const tierScore = (d: DownloadOption) => (d.format === 'PAGE' ? 2 : d.verified ? 0 : 1);
  const fmtScore = (fmt: string) => (fmt === 'MP4' ? 0 : fmt === 'MKV' ? 1 : fmt === 'WEBM' ? 2 : fmt === 'FILE' ? 3 : 4);
  return out.sort((a, b) => {
    const tDiff = tierScore(a) - tierScore(b);
    if (tDiff !== 0) return tDiff;
    const rDiff = parseResNumber(b.quality) - parseResNumber(a.quality);
    if (rDiff !== 0) return rDiff;
    const fDiff = fmtScore(a.format) - fmtScore(b.format);
    if (fDiff !== 0) return fDiff;
    const lDiff = langPriority(a.language) - langPriority(b.language);
    if (lDiff !== 0) return lDiff;
    return (b.size ? 1 : 0) - (a.size ? 1 : 0);
  });
}

function dedupeAndSortStreams(list: StreamOption[]): StreamOption[] {
  const seen = new Set<string>();
  const out: StreamOption[] = [];
  for (const s of list || []) {
    if (!s?.url) continue;
    const key = `${s.src}|${s.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  const tierScore = (s: StreamOption) => (s.type === 'mp4' || s.type === 'hls' ? 0 : s.type === 'embed' ? 1 : 2);
  const typeScore = (s: StreamOption) => (s.type === 'mp4' ? 0 : s.type === 'hls' ? 1 : s.type === 'embed' ? 2 : 3);
  return out.sort((a, b) => {
    const tDiff = tierScore(a) - tierScore(b);
    if (tDiff !== 0) return tDiff;
    const rDiff = parseResNumber(b.quality) - parseResNumber(a.quality);
    if (rDiff !== 0) return rDiff;
    const tyDiff = typeScore(a) - typeScore(b);
    if (tyDiff !== 0) return tyDiff;
    return langPriority(a.language) - langPriority(b.language);
  });
}

function mergeEpisodeGroup(epMap: Map<string, EpisodeGroup>, entry: EpisodeGroup): void {
  const se = Number(entry.season) || 1;
  const ep = Number(entry.episode) || 1;
  const key = `${se}:${ep}`;
  let target = epMap.get(key);
  const genericRe = /^(?:season\s*\d+\s*)?episode\s*\d+$/i;
  if (!target) {
    target = {
      season: se,
      episode: ep,
      title: entry.title || `Episode ${ep}`,
      streams: [],
      downloads: [],
    };
    epMap.set(key, target);
  } else if (entry.title && !genericRe.test(entry.title.trim()) && genericRe.test(target.title.trim())) {
    target.title = entry.title;
  }

  target.downloads = dedupeAndSortDownloads([...target.downloads, ...(entry.downloads || [])]);
  target.streams = dedupeAndSortStreams([...target.streams, ...(entry.streams || [])]);
  target.bestDownload = target.downloads[0] || null;
  target.bestStream = target.streams[0] || null;
}

export async function resolveUniversalMedia(params: {
  src: ServerId;
  id: string;
  name?: string;
  year?: string;
  kind?: 'movie' | 'series' | 'anime';
  preferSrc?: ServerId;
}): Promise<UniversalMediaPayload | { ok: false; error: string }> {
  const { src, id } = params;
  if (!id || !['s1', 's2', 's3', 's4', 's5', 's6', 'rt'].includes(src)) {
    return { ok: false, error: 'Valid src (s1, s2, s3, s4, s5, s6, rt) and id are required' };
  }
  await adultSet();

  let primaryItem: MediaItem | null = null;
  let synopsis = '';
  const audioList: string[] = [];
  const downloadOptions: DownloadOption[] = [];
  const s4PageDownloads: DownloadOption[] = [];
  const streamOptions: StreamOption[] = [];
  const episodeMap = new Map<string, EpisodeGroup>();
  const seasonMap = new Map<number, number>();
  const alternatives: ServerAlternative[] = [];
  const subtitleSet = new Set<string>();
  let appHandoff: UniversalMediaPayload['appHandoff'] = null;
  let primaryFailed = false;
  let failoverReason = '';

  const targetSrc = params.preferSrc || src;
  const wantedSeHint = Number(params.name ? seasonOf(params.name) : 0) || 1;

  // 1. Load primary source details
  if (src === 's2') {
    const [d] = await Promise.all([
      within(s2Detail(id), 18000, null),
      !id.startsWith('/series/') ? within(s2Qualities(id, 0, 0), 14000, []) : Promise.resolve([]),
    ]);
    if (!d) {
      primaryFailed = true;
      failoverReason = isOff('s2') ? 'Cinedor 2 is switched off' : 'Cinedor 2 did not respond';
      logServerError({ src: 's2', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
    } else {
      primaryItem = cleanItems([fromS2({ title: d.title, path: id, poster: d.poster })])[0] || null;
      if (primaryItem) {
        synopsis = d.synopsis || '';
        const rawEps = (d.episodes || []).filter((e) => e && Number(e.episode) > 0);
        const isS2Movie =
          id.startsWith('/movie/') ||
          (rawEps.length === 1 && /^movie$/i.test(String(rawEps[0]?.title || '').trim()));
        if (isS2Movie || !rawEps.length || (d.streams || []).length > 0) {
          const mergedTopRaw = isS2Movie ? [...(d.streams || []), ...(rawEps[0]?.streams || [])] : d.streams || [];
          const top =
            !isS2Movie && rawEps.length
              ? await classifyS2Streams(mergedTopRaw, primaryItem, undefined, undefined, true)
              : await loadS2MovieStreams(id, mergedTopRaw, primaryItem);
          downloadOptions.push(...top.downloads);
          streamOptions.push(...top.streams);
          top.subtitles.forEach((s) => subtitleSet.add(s));
        }

        if (!isS2Movie && rawEps.length) {
          const s2Eps = await loadS2SeasonEpisodes(id, rawEps, primaryItem, wantedSeHint);
          s2Eps.subtitles.forEach((s) => subtitleSet.add(s));
          for (const [se, cnt] of s2Eps.seasonCounts) {
            seasonMap.set(se, Math.max(seasonMap.get(se) || 0, cnt));
          }
          for (const epGroup of s2Eps.episodes) {
            mergeEpisodeGroup(episodeMap, epGroup);
          }
        }
      }
    }
  } else if (src === 's3') {
    const it = await within(s3Detail(id), 15000, null);
    if (!it) {
      primaryFailed = true;
      failoverReason = isOff('s3') ? 'Cinedor 3 is switched off' : 'Cinedor 3 post not found or unreachable';
      logServerError({ src: 's3', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
    } else {
      primaryItem = it;
      const dls = await classifyS3Files(it);
      downloadOptions.push(...dls);
    }
  } else if (src === 's4') {
    const d = await within(s4Detail(id), 15000, null);
    if (!d || !d.item) {
      primaryFailed = true;
      failoverReason = isOff('s4') ? 'Cinedor 4 is switched off' : 'Cinedor 4 did not respond';
      logServerError({ src: 's4', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
    } else {
      primaryItem = cleanItems([fromS4(d.item)])[0] || null;
      synopsis = d.synopsis || '';
      if (Array.isArray(d.audio)) audioList.push(...d.audio.filter(Boolean));
      (d.subtitle_languages || d.subtitles || []).forEach((s) => {
        if (typeof s === 'string' && s.trim()) subtitleSet.add(s.trim());
      });

      const s4Item = primaryItem || fromS4(d.item);
      const seenSt = new Set<string>();
      const seenDl = new Set<string>();
      const rawStreams = [...(d.streams || [])];
      if (!rawStreams.length && d.player) {
        rawStreams.push({ url: d.player, quality: 'HD', type: 'embed', language: d.audio_label || s4Item.lang });
      }
      for (let i = 0; i < rawStreams.length; i++) {
        const st = rawStreams[i];
        const u = String(st.url || '').trim();
        if (u && isSafePublicUrl(u, false) && !seenSt.has(u)) {
          seenSt.add(u);
          const sType = st.type === 'hls' || HLS_RE.test(u) ? 'hls' : st.type === 'mp4' ? 'mp4' : 'embed';
          streamOptions.push({
            id: `s4_st_${i}`,
            src: 's4',
            serverName: SERVER_NAME_MAP.s4,
            label: `${st.quality || 'HD'} ${sType.toUpperCase()}`,
            type: sType,
            quality: st.quality || 'HD',
            language: st.language || d.audio_label || s4Item.lang || '',
            url: u,
          });
        }
        const dlUrl = String(st.download || '').trim();
        if (dlUrl && isSafePublicUrl(dlUrl, false) && !HLS_RE.test(dlUrl) && !seenDl.has(dlUrl)) {
          seenDl.add(dlUrl);
          const check = await verifyDirectDownloadUrl(dlUrl);
          const fmt = check.contentType.includes('text/html') ? 'PAGE' : inferFormat(dlUrl);
          const opt: DownloadOption = {
            id: `s4_stdl_${i}`,
            src: 's4',
            serverName: SERVER_NAME_MAP.s4,
            label: `${st.quality || 'HD'} ${fmt}`,
            quality: st.quality || 'HD',
            format: fmt,
            size: st.size || check.sizeLabel || '',
            language: st.language || d.audio_label || s4Item.lang || '',
            dub: s4Item.dub,
            subtitles: [...subtitleSet],
            url: dlUrl,
            verified: check.verified,
            verifyNote: check.contentType.includes('text/html') ? 'Source Download Page' : check.note,
          };
          if (fmt === 'PAGE') s4PageDownloads.push(opt);
          else downloadOptions.push(opt);
        }
      }

      for (let i = 0; i < (d.downloads || []).length; i++) {
        const dl = d.downloads![i];
        const dlUrl = String(dl.page_url || dl.url || '').trim();
        if (!dlUrl || !isSafePublicUrl(dlUrl, false) || HLS_RE.test(dlUrl) || seenDl.has(dlUrl)) continue;
        seenDl.add(dlUrl);
        const check = await verifyDirectDownloadUrl(dlUrl);
        const fmt = check.contentType.includes('text/html') ? 'PAGE' : inferFormat(dlUrl);
        const opt: DownloadOption = {
          id: `s4_dl_${i}`,
          src: 's4',
          serverName: SERVER_NAME_MAP.s4,
          label: `${dl.quality || 'HD'}${dl.name ? ` (${dl.name})` : ''} ${fmt}`,
          quality: dl.quality || 'HD',
          format: fmt,
          size: dl.size || check.sizeLabel || '',
          language: dl.language || d.audio_label || s4Item.lang || '',
          dub: s4Item.dub,
          subtitles: [...subtitleSet],
          url: dlUrl,
          verified: check.verified,
          verifyNote: check.contentType.includes('text/html') ? 'Source Download Page' : check.note,
        };
        if (fmt === 'PAGE') s4PageDownloads.push(opt);
        else downloadOptions.push(opt);
      }

      for (const ep of (d.episodes || []).slice(0, 24)) {
        const seNum = ep.season || 1;
        const epNum = ep.episode || 1;
        seasonMap.set(seNum, Math.max(seasonMap.get(seNum) || 0, epNum));
        const epStreams: StreamOption[] = [];
        const epDownloads: DownloadOption[] = [];
        const epRaw = [...(ep.streams || [])];
        if (!epRaw.length && ep.player) epRaw.push({ url: ep.player, quality: 'HD', type: 'embed' });
        epRaw.forEach((st, idx) => {
          const u = String(st.url || '').trim();
          if (u && isSafePublicUrl(u, false)) {
            const sType = st.type === 'hls' || HLS_RE.test(u) ? 'hls' : st.type === 'mp4' ? 'mp4' : 'embed';
            epStreams.push({
              id: `s4_ep_st_${seNum}_${epNum}_${idx}`,
              src: 's4',
              serverName: SERVER_NAME_MAP.s4,
              label: `${st.quality || 'HD'} ${sType.toUpperCase()}`,
              type: sType,
              quality: st.quality || 'HD',
              language: st.language || s4Item.lang || '',
              url: u,
              season: seNum,
              episode: epNum,
            });
          }
          const dlUrl = String(st.download || '').trim();
          if (dlUrl && isSafePublicUrl(dlUrl, false) && !HLS_RE.test(dlUrl)) {
            epDownloads.push({
              id: `s4_ep_dl_${seNum}_${epNum}_${idx}`,
              src: 's4',
              serverName: SERVER_NAME_MAP.s4,
              label: `${st.quality || 'HD'} Page`,
              quality: st.quality || 'HD',
              format: 'PAGE',
              size: st.size || '',
              language: st.language || s4Item.lang || '',
              dub: s4Item.dub,
              subtitles: [],
              url: dlUrl,
              verified: false,
              verifyNote: 'Source Download Page',
              season: seNum,
              episode: epNum,
            });
          }
        });
        mergeEpisodeGroup(episodeMap, {
          season: seNum,
          episode: epNum,
          title: ep.title || `Episode ${epNum}`,
          streams: epStreams,
          downloads: epDownloads,
        });
      }

      if (!streamOptions.length && !downloadOptions.length) {
        appHandoff = {
          provider: 'movienestbd',
          path: id,
          note: 'Native app playback available via CINEDOR Android App (Cinedor 4).',
        };
      }
    }
  } else if (src === 'rt') {
    const o = await within(rtPost(id), 15000, null);
    if (!o || rtAdult(String(o.title || ''), o)) {
      primaryFailed = true;
      failoverReason = isOff('rt') ? 'Embed server is switched off' : 'Embed server did not respond';
      logServerError({ src: 'rt', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
    } else {
      const item = rtItem(o);
      if (item && cleanItems([item]).length) {
        primaryItem = item;
        synopsis = item.story || '';
        const play = rtPlay(o);
        for (let i = 0; i < play.links.length; i++) {
          const l = play.links[i];
          streamOptions.push({
            id: `rt_st_${i}`,
            src: 'rt',
            serverName: SERVER_NAME_MAP.rt,
            label: l.label,
            type: 'embed',
            quality: 'Web Embed',
            language: item.lang,
            url: l.url,
          });
        }
        const rtSe = seasonOf(item.title) || 1;
        for (const ep of play.episodes) {
          seasonMap.set(rtSe, Math.max(seasonMap.get(rtSe) || 0, ep.episode));
          mergeEpisodeGroup(episodeMap, {
            season: rtSe,
            episode: ep.episode,
            title: `Episode ${ep.episode}`,
            streams: ep.links.map((l, idx) => ({
              id: `rt_ep_${ep.episode}_${idx}`,
              src: 'rt',
              serverName: SERVER_NAME_MAP.rt,
              label: l.label,
              type: 'embed',
              quality: 'Web Embed',
              language: item.lang,
              url: l.url,
              season: rtSe,
              episode: ep.episode,
            })),
            downloads: [],
          });
        }
      }
    }
  } else if (src === 's5') {
    const d = await within(s5Detail(id), 15000, null);
    if (!d) {
      primaryFailed = true;
      failoverReason = isOff('s5') ? 'Cinedor 5 (FilmSoo) is switched off' : 'Cinedor 5 (FilmSoo) did not respond';
      logServerError({ src: 's5', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
    } else {
      primaryItem = cleanItems([d.item])[0] || d.item;
      synopsis = d.synopsis || '';
      const top = await classifyS5Sources(d.sources, primaryItem, d.playerUrl, 's5_top');
      downloadOptions.push(...top.downloads);
      streamOptions.push(...top.streams);
      if (d.episodes.length) {
        seasonMap.set(1, Math.max(seasonMap.get(1) || 0, d.episodes.length));
      }
      const s5Eps = await Promise.all(
        d.episodes.slice(0, 8).map(async (ep) => {
          const classifiedEp = await classifyS5Sources(ep.sources, primaryItem!, ep.playerUrl, `s5_ep_${ep.episode}`, 1, ep.episode);
          return {
            season: 1,
            episode: ep.episode,
            title: ep.title,
            streams: classifiedEp.streams,
            downloads: classifiedEp.downloads,
          };
        })
      );
      for (const epGroup of s5Eps) mergeEpisodeGroup(episodeMap, epGroup);
    }
  } else if (src === 's6') {
    const d = await within(s6Detail(id), 15000, null);
    if (!d) {
      primaryFailed = true;
      failoverReason = isOff('s6') ? 'Cinedor 6 (MovieHubBD) is switched off' : 'Cinedor 6 (MovieHubBD) did not respond';
      logServerError({ src: 's6', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
    } else {
      primaryItem = cleanItems([fromS6(d)])[0] || fromS6(d);
      synopsis = stripTags(d.overview || '').slice(0, 650);
      if (Array.isArray(d.language)) audioList.push(...d.language.filter(Boolean));
      const top = await classifyS6Media(d.servers || [], d.downloadLinks || [], primaryItem, 's6_top');
      downloadOptions.push(...top.downloads);
      streamOptions.push(...top.streams);
      for (const se of d.seasons || []) {
        const seNum = Number(se.seasonNumber) || 1;
        seasonMap.set(seNum, Math.max(seasonMap.get(seNum) || 0, (se.episodes || []).length));
      }
      const s6FirstSe = (d.seasons || []).find((s) => (Number(s.seasonNumber) || 1) === wantedSeHint) || (d.seasons || [])[0];
      if (s6FirstSe) {
        const seNum = Number(s6FirstSe.seasonNumber) || 1;
        const s6Eps = await Promise.all(
          (s6FirstSe.episodes || []).slice(0, 6).map(async (ep) => {
            const epNum = Number(ep.episodeNumber) || 1;
            const classifiedEp = await classifyS6Media(
              ep.servers || [],
              ep.downloadLinks || [],
              primaryItem!,
              `s6_ep_${seNum}_${epNum}`,
              seNum,
              epNum
            );
            return {
              season: seNum,
              episode: epNum,
              title: ep.title || `Episode ${epNum}`,
              streams: classifiedEp.streams,
              downloads: classifiedEp.downloads,
            };
          })
        );
        for (const epGroup of s6Eps) {
          if (epGroup.downloads.length || epGroup.streams.length) mergeEpisodeGroup(episodeMap, epGroup);
        }
      }
    }
  } else if (src === 's1') {
    const wantedSe = Number(params.name ? seasonOf(params.name) : 0) || 0;
    const d = await within(s1Detail(id, wantedSe), 15000, null);
    if (!d) {
      primaryFailed = true;
      failoverReason = isOff('s1') ? 'Cinedor 1 (MovieBox) is switched off' : 'Cinedor 1 (MovieBox) did not respond';
      logServerError({ src: 's1', route: '/u/resolve', itemId: id, errorCode: 'UPSTREAM_FAIL', message: failoverReason });
      const derivedName = params.name || cleanName(id.replace(/-[A-Za-z0-9]{8,}$/, '').replace(/[-_]+/g, ' ').trim());
      if (derivedName) {
        primaryItem = {
          src: 's1',
          id,
          path: id,
          title: derivedName + (params.year ? ` (${params.year})` : ''),
          name: cleanName(derivedName) || derivedName,
          year: params.year || '',
          poster: '',
          kind: params.kind || 'movie',
          lang: '',
          dub: false,
        };
      }
    } else {
      primaryItem = cleanItems([d.item])[0] || d.item;
      synopsis = d.synopsis || '';
      d.subtitles.forEach((s) => subtitleSet.add(s));
      audioList.push(...d.dubLanguages);
      for (const s of d.seasons || []) {
        const seNum = Number(s.se) || 0;
        if (seNum > 0) seasonMap.set(seNum, Math.max(seasonMap.get(seNum) || 0, Number(s.maxEp) || 0));
      }
      if (d.files.length) {
        const top = await classifyS1Files(d.files, d.subtitles, primaryItem, 's1_top', undefined, undefined, true);
        downloadOptions.push(...top.downloads);
        streamOptions.push(...top.streams);
      }
      const epResults = await Promise.all(
        d.episodes.slice(0, 6).map(async (ep) => {
          const classifiedEp = await classifyS1Files(
            ep.files,
            ep.subtitles,
            primaryItem!,
            `s1_ep_${ep.season}_${ep.episode}`,
            ep.season,
            ep.episode,
            false
          );
          return {
            season: ep.season,
            episode: ep.episode,
            title: ep.title,
            streams: classifiedEp.streams,
            downloads: classifiedEp.downloads,
          };
        })
      );
      for (const epGroup of epResults) {
        if (epGroup.downloads.length || epGroup.streams.length) mergeEpisodeGroup(episodeMap, epGroup);
      }
    }
  }

  // Fallback synthetic item if primary failed but caller supplied name
  if (!primaryItem && params.name) {
    primaryItem = {
      src,
      id,
      path: id,
      title: params.name,
      name: cleanName(params.name) || params.name,
      year: params.year || '',
      poster: '',
      kind: params.kind || 'movie',
      lang: '',
      dub: false,
    };
  }

  if (!primaryItem) {
    return { ok: false, error: failoverReason || 'Media item could not be resolved from source' };
  }

  // If primary returned an empty shell (e.g., stale slug like /movie/borbaad-2025), allow twin discovery on the same server
  if (!downloadOptions.length && !streamOptions.length && !episodeMap.size) {
    primaryFailed = true;
    const isJunkTitle = /continue to your link|movielinkbd|just a moment|not found|404/i.test(
      `${primaryItem.title} ${primaryItem.name}`
    );
    if (isJunkTitle && params.name) {
      primaryItem = {
        ...primaryItem,
        title: params.name + (params.year ? ` (${params.year})` : ''),
        name: cleanName(params.name) || params.name,
        poster: '',
      };
    }
  }

  // 2. Discover authorized twins / healthy alternatives in parallel
  const twins = await twinsFor(primaryItem);
  await Promise.all(
    twins.map(async (twin) => {
      if (twin.src === src && twin.id === id && !primaryFailed) return;
      if (twin.src === src && !primaryFailed) return;
      const t0 = Date.now();
      if (twin.src === 's1') {
        const wantedSe = seasonWanted(primaryItem!);
        const d = await within(s1Detail(twin.id, wantedSe), 12000, null);
        if (d) {
          if (!primaryItem!.poster && d.item.poster) primaryItem!.poster = d.item.poster;
          if (!synopsis && d.synopsis) synopsis = d.synopsis;
          d.subtitles.forEach((s) => subtitleSet.add(s));
          audioList.push(...d.dubLanguages);
          if (d.item.dub) primaryItem!.dub = true;
          for (const s of d.seasons || []) {
            const seNum = Number(s.se) || 0;
            if (seNum > 0) seasonMap.set(seNum, Math.max(seasonMap.get(seNum) || 0, Number(s.maxEp) || 0));
          }
          if (d.files.length) {
            const classified = await classifyS1Files(d.files, d.subtitles, d.item, 's1_twin', undefined, undefined, true);
            downloadOptions.push(...classified.downloads);
            streamOptions.push(...classified.streams);
          } else {
            const epClsList = await Promise.all(
              d.episodes.slice(0, 6).map(async (ep) => {
                const epCls = await classifyS1Files(ep.files, ep.subtitles, d.item, `s1_twin_ep_${ep.season}_${ep.episode}`, ep.season, ep.episode, false);
                return {
                  season: ep.season,
                  episode: ep.episode,
                  title: ep.title,
                  streams: epCls.streams,
                  downloads: epCls.downloads,
                };
              })
            );
            for (const epGroup of epClsList) {
              if (epGroup.downloads.length || epGroup.streams.length) mergeEpisodeGroup(episodeMap, epGroup);
            }
          }
          alternatives.push({
            src: 's1',
            serverName: SERVER_NAME_MAP.s1,
            id: twin.id,
            title: twin.title,
            status: 'online',
            hasDownloads: false,
            hasStreams: false,
            ms: Date.now() - t0,
          });
        }
      } else if (twin.src === 's2') {
        const [d] = await Promise.all([
          within(s2Detail(twin.id), 13000, null),
          !twin.id.startsWith('/series/') ? within(s2Qualities(twin.id, 0, 0), 12000, []) : Promise.resolve([]),
        ]);
        if (d) {
          const s2It = fromS2({ title: d.title, path: twin.id, poster: d.poster });
          if (!primaryItem!.poster && s2It.poster) primaryItem!.poster = s2It.poster;
          if (!synopsis && d.synopsis) synopsis = d.synopsis;
          const rawEps = (d.episodes || []).filter((e) => e && Number(e.episode) > 0);
          const isS2Movie =
            twin.id.startsWith('/movie/') ||
            (rawEps.length === 1 && /^movie$/i.test(String(rawEps[0]?.title || '').trim()));
          if (isS2Movie || !rawEps.length || (d.streams || []).length > 0) {
            const mergedTopRaw = isS2Movie ? [...(d.streams || []), ...(rawEps[0]?.streams || [])] : d.streams || [];
            const classified =
              !isS2Movie && rawEps.length
                ? await classifyS2Streams(mergedTopRaw, s2It, undefined, undefined, true)
                : await loadS2MovieStreams(twin.id, mergedTopRaw, s2It);
            downloadOptions.push(...classified.downloads);
            streamOptions.push(...classified.streams);
            classified.subtitles.forEach((s) => subtitleSet.add(s));
          }
          if (!isS2Movie && rawEps.length) {
            const twinSe = seasonWanted(primaryItem!) || 1;
            const s2Eps = await loadS2SeasonEpisodes(twin.id, rawEps, s2It, twinSe);
            s2Eps.subtitles.forEach((s) => subtitleSet.add(s));
            for (const [se, cnt] of s2Eps.seasonCounts) {
              seasonMap.set(se, Math.max(seasonMap.get(se) || 0, cnt));
            }
            for (const epGroup of s2Eps.episodes) {
              mergeEpisodeGroup(episodeMap, epGroup);
            }
          }
          alternatives.push({
            src: 's2',
            serverName: SERVER_NAME_MAP.s2,
            id: twin.id,
            title: twin.title,
            status: 'online',
            hasDownloads: false,
            hasStreams: false,
            ms: Date.now() - t0,
          });
        }
      } else if (twin.src === 's3') {
        const s3It = await within(s3Detail(twin.id), 12000, null);
        if (s3It) {
          if (!primaryItem!.poster && s3It.poster) primaryItem!.poster = s3It.poster;
          const dls = await classifyS3Files(s3It);
          downloadOptions.push(...dls);
          alternatives.push({
            src: 's3',
            serverName: SERVER_NAME_MAP.s3,
            id: twin.id,
            title: twin.title,
            status: 'online',
            hasDownloads: dls.length > 0,
            hasStreams: false,
            ms: Date.now() - t0,
          });
        }
      } else if (twin.src === 's4') {
        const d = await within(s4Detail(twin.id), 12000, null);
        if (d && d.item) {
          const s4It = fromS4(d.item);
          if (!primaryItem!.poster && s4It.poster) primaryItem!.poster = s4It.poster;
          if (!synopsis && d.synopsis) synopsis = d.synopsis;
          if (Array.isArray(d.audio)) audioList.push(...d.audio.filter(Boolean));
          const seenSt = new Set<string>();
          const seenDl = new Set<string>();
          const rawStreams = [...(d.streams || [])];
          if (!rawStreams.length && d.player) rawStreams.push({ url: d.player, quality: 'HD', type: 'embed', language: d.audio_label || s4It.lang });
          for (let i = 0; i < rawStreams.length; i++) {
            const st = rawStreams[i];
            const u = String(st.url || '').trim();
            if (u && isSafePublicUrl(u, false) && !seenSt.has(u)) {
              seenSt.add(u);
              const sType = st.type === 'hls' || HLS_RE.test(u) ? 'hls' : st.type === 'mp4' ? 'mp4' : 'embed';
              streamOptions.push({
                id: `s4_twin_st_${i}`,
                src: 's4',
                serverName: SERVER_NAME_MAP.s4,
                label: `${st.quality || 'HD'} ${sType.toUpperCase()}`,
                type: sType,
                quality: st.quality || 'HD',
                language: st.language || d.audio_label || s4It.lang || '',
                url: u,
              });
            }
            const dlUrl = String(st.download || '').trim();
            if (dlUrl && isSafePublicUrl(dlUrl, false) && !HLS_RE.test(dlUrl) && !seenDl.has(dlUrl)) {
              seenDl.add(dlUrl);
              const check = await verifyDirectDownloadUrl(dlUrl);
              const fmt = check.contentType.includes('text/html') ? 'PAGE' : inferFormat(dlUrl);
              const opt: DownloadOption = {
                id: `s4_twin_stdl_${i}`,
                src: 's4',
                serverName: SERVER_NAME_MAP.s4,
                label: `${st.quality || 'HD'} ${fmt}`,
                quality: st.quality || 'HD',
                format: fmt,
                size: st.size || check.sizeLabel || '',
                language: st.language || d.audio_label || s4It.lang || '',
                dub: s4It.dub,
                subtitles: [],
                url: dlUrl,
                verified: check.verified,
                verifyNote: check.contentType.includes('text/html') ? 'Source Download Page' : check.note,
              };
              if (fmt === 'PAGE') s4PageDownloads.push(opt);
              else downloadOptions.push(opt);
            }
          }
          for (let i = 0; i < (d.downloads || []).length; i++) {
            const dl = d.downloads![i];
            const dlUrl = String(dl.page_url || dl.url || '').trim();
            if (!dlUrl || !isSafePublicUrl(dlUrl, false) || HLS_RE.test(dlUrl) || seenDl.has(dlUrl)) continue;
            seenDl.add(dlUrl);
            const check = await verifyDirectDownloadUrl(dlUrl);
            const fmt = check.contentType.includes('text/html') ? 'PAGE' : inferFormat(dlUrl);
            const opt: DownloadOption = {
              id: `s4_twin_dl_${i}`,
              src: 's4',
              serverName: SERVER_NAME_MAP.s4,
              label: `${dl.quality || 'HD'} ${fmt}`,
              quality: dl.quality || 'HD',
              format: fmt,
              size: dl.size || check.sizeLabel || '',
              language: dl.language || d.audio_label || s4It.lang || '',
              dub: s4It.dub,
              subtitles: [],
              url: dlUrl,
              verified: check.verified,
              verifyNote: check.contentType.includes('text/html') ? 'Source Download Page' : check.note,
            };
            if (fmt === 'PAGE') s4PageDownloads.push(opt);
            else downloadOptions.push(opt);
          }
          alternatives.push({
            src: 's4',
            serverName: SERVER_NAME_MAP.s4,
            id: twin.id,
            title: twin.title,
            status: 'app_delegated',
            hasDownloads: false,
            hasStreams: false,
            ms: Date.now() - t0,
          });
        }
      } else if (twin.src === 's5') {
        const d = await within(s5Detail(twin.id), 12000, null);
        if (d) {
          if (!primaryItem!.poster && d.item.poster) primaryItem!.poster = d.item.poster;
          if (!synopsis && d.synopsis) synopsis = d.synopsis;
          const classified = await classifyS5Sources(d.sources, d.item, d.playerUrl, 's5_twin');
          downloadOptions.push(...classified.downloads);
          streamOptions.push(...classified.streams);
          if (d.episodes.length) {
            seasonMap.set(1, Math.max(seasonMap.get(1) || 0, d.episodes.length));
            const s5Eps = await Promise.all(
              d.episodes.slice(0, 6).map(async (ep) => {
                const cEp = await classifyS5Sources(ep.sources, d.item, ep.playerUrl, `s5_twin_ep_${ep.episode}`, 1, ep.episode);
                return { season: 1, episode: ep.episode, title: ep.title, streams: cEp.streams, downloads: cEp.downloads };
              })
            );
            for (const g of s5Eps) if (g.downloads.length || g.streams.length) mergeEpisodeGroup(episodeMap, g);
          }
          alternatives.push({
            src: 's5',
            serverName: SERVER_NAME_MAP.s5,
            id: twin.id,
            title: twin.title,
            status: 'online',
            hasDownloads: false,
            hasStreams: false,
            ms: Date.now() - t0,
          });
        }
      } else if (twin.src === 's6') {
        const d = await within(s6Detail(twin.id), 12000, null);
        if (d) {
          const s6It = fromS6(d);
          if (!primaryItem!.poster && s6It.poster) primaryItem!.poster = s6It.poster;
          if (!synopsis && d.overview) synopsis = stripTags(d.overview).slice(0, 650);
          if (Array.isArray(d.language)) audioList.push(...d.language.filter(Boolean));
          const classified = await classifyS6Media(d.servers || [], d.downloadLinks || [], s6It, 's6_twin');
          downloadOptions.push(...classified.downloads);
          streamOptions.push(...classified.streams);
          for (const se of d.seasons || []) {
            const seNum = Number(se.seasonNumber) || 1;
            seasonMap.set(seNum, Math.max(seasonMap.get(seNum) || 0, (se.episodes || []).length));
          }
          const s6Se = (d.seasons || []).find((s) => (Number(s.seasonNumber) || 1) === wantedSeHint) || (d.seasons || [])[0];
          if (s6Se) {
            const seNum = Number(s6Se.seasonNumber) || 1;
            const s6Eps = await Promise.all(
              (s6Se.episodes || []).slice(0, 6).map(async (ep) => {
                const epNum = Number(ep.episodeNumber) || 1;
                const cEp = await classifyS6Media(ep.servers || [], ep.downloadLinks || [], s6It, `s6_twin_ep_${seNum}_${epNum}`, seNum, epNum);
                return { season: seNum, episode: epNum, title: ep.title || `Episode ${epNum}`, streams: cEp.streams, downloads: cEp.downloads };
              })
            );
            for (const g of s6Eps) if (g.downloads.length || g.streams.length) mergeEpisodeGroup(episodeMap, g);
          }
          alternatives.push({
            src: 's6',
            serverName: SERVER_NAME_MAP.s6,
            id: twin.id,
            title: twin.title,
            status: 'online',
            hasDownloads: false,
            hasStreams: false,
            ms: Date.now() - t0,
          });
        }
      } else if (twin.src === 'rt') {
        const o = await within(rtPost(twin.id), 12000, null);
        if (o) {
          const rtIt = rtItem(o);
          if (rtIt) {
            if (!primaryItem!.poster && rtIt.poster) primaryItem!.poster = rtIt.poster;
            const play = rtPlay(o);
            const rtSt = play.links.map((l, i) => ({
              id: `rt_twin_${i}`,
              src: 'rt' as const,
              serverName: SERVER_NAME_MAP.rt,
              label: l.label,
              type: 'embed' as const,
              quality: 'Web Embed',
              language: rtIt.lang,
              url: l.url,
            }));
            streamOptions.push(...rtSt);
            alternatives.push({
              src: 'rt',
              serverName: SERVER_NAME_MAP.rt,
              id: twin.id,
              title: twin.title,
              status: 'online',
              hasDownloads: false,
              hasStreams: rtSt.length > 0 || play.episodes.length > 0,
              ms: Date.now() - t0,
            });
          }
        }
      }
    })
  );

  const episodes = [...episodeMap.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
  for (const ep of episodes) {
    seasonMap.set(ep.season, Math.max(seasonMap.get(ep.season) || 0, ep.episode));
  }
  const seasons: SeasonSummary[] = [...seasonMap.entries()]
    .filter(([se]) => se > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([season, episodeCount]) => ({ season, episodeCount }));

  // Use S4 fallback mirror pages ONLY when zero direct video files exist on S1/S2/S3/S5/S6 (top-level or episodes)
  const hasDirectFiles =
    downloadOptions.some((d) => d.format !== 'PAGE') ||
    episodes.some((e) => e.downloads.some((d) => d.format !== 'PAGE'));
  if (!hasDirectFiles && s4PageDownloads.length > 0) {
    downloadOptions.push(...s4PageDownloads);
  }

  // Deduplicate and rank all download & stream options automatically by best quality
  const rankedDownloads = dedupeAndSortDownloads(downloadOptions);
  const rankedStreams = dedupeAndSortStreams(streamOptions);

  // Sync hasDownloads / hasStreams badges across all alternatives (including episode files)
  for (const alt of alternatives) {
    alt.hasDownloads =
      rankedDownloads.some((d) => d.src === alt.src) ||
      episodes.some((e) => e.downloads.some((d) => d.src === alt.src));
    alt.hasStreams =
      alt.hasStreams ||
      rankedStreams.some((s) => s.src === alt.src) ||
      episodes.some((e) => e.streams.some((s) => s.src === alt.src));
    if (alt.src === 's4' && (alt.hasDownloads || alt.hasStreams)) {
      alt.status = 'online';
    }
  }

  // Include primary in alternatives list
  const primaryHasDownloads =
    rankedDownloads.some((d) => d.src === src) ||
    episodes.some((e) => e.downloads.some((d) => d.src === src));
  const primaryHasStreams =
    rankedStreams.some((s) => s.src === src) ||
    episodes.some((e) => e.streams.some((s) => s.src === src));
  alternatives.unshift({
    src,
    serverName: SERVER_NAME_MAP[src],
    id,
    title: primaryItem.title,
    status: primaryFailed ? 'offline' : appHandoff && !primaryHasDownloads && !primaryHasStreams ? 'app_delegated' : 'online',
    hasDownloads: primaryHasDownloads,
    hasStreams: primaryHasStreams,
    ms: 0,
  });

  const resolvedSrc = primaryFailed && alternatives.find((a) => a.status === 'online')
    ? alternatives.find((a) => a.status === 'online')!.src
    : targetSrc;

  if (primaryFailed && resolvedSrc !== src) {
    logServerError({
      src,
      route: '/u/resolve',
      itemId: id,
      errorCode: 'FAILOVER',
      message: failoverReason,
      retryCount: 1,
      resolvedBySrc: resolvedSrc,
    });
  }

  const allDls = [...rankedDownloads, ...episodes.flatMap((e) => e.downloads)];
  const allSts = [...rankedStreams, ...episodes.flatMap((e) => e.streams)];

  // Deduplicate qualities from highest to lowest and languages strictly from real collected options
  const qualities = [...new Set([
    ...allDls.map((d) => d.quality),
    ...allSts.map((s) => s.quality),
  ].filter(Boolean))].sort((a, b) => parseResNumber(b) - parseResNumber(a));

  const languages = [...new Set([
    primaryItem.lang,
    ...audioList,
    ...allDls.map((d) => d.language),
    ...allSts.map((s) => s.language),
  ].filter(Boolean))];

  const dubInfo = primaryItem.dub
    ? languages.length
      ? `Dubbed (${languages.join(', ')})`
      : 'Dubbed / Dual Audio'
    : '';

  const topDl = rankedDownloads[0] || null;
  const epDl = episodes[0]?.bestDownload || episodes[0]?.downloads?.[0] || null;
  const bestDownload =
    topDl && epDl
      ? dedupeAndSortDownloads([topDl, epDl])[0] || topDl
      : topDl || epDl;

  const topSt = rankedStreams[0] || null;
  const epSt = episodes[0]?.bestStream || episodes[0]?.streams?.[0] || null;
  const bestStream =
    topSt && epSt
      ? dedupeAndSortStreams([topSt, epSt])[0] || topSt
      : topSt || epSt;

  const payload: UniversalMediaPayload = {
    ok: true,
    primarySrc: src,
    resolvedSrc,
    failoverUsed: primaryFailed && resolvedSrc !== src,
    failoverReason: primaryFailed ? failoverReason : undefined,
    item: primaryItem,
    synopsis,
    qualities,
    languages,
    subtitles: [...subtitleSet],
    dubInfo,
    bestDownload,
    bestStream,
    downloadOptions: rankedDownloads,
    streamOptions: rankedStreams,
    episodes,
    seasons: seasons.length > 0 ? seasons : undefined,
    alternatives,
    appHandoff,
    checkedAt: Date.now(),
  };

  persistSourceAndDownloads(payload);
  return payload;
}

export async function resolveUniversalEpisode(params: {
  src: ServerId;
  id: string;
  se: number;
  ep: number;
  name?: string;
  year?: string;
  kind?: 'movie' | 'series' | 'anime';
}): Promise<{ ok: true; episode: EpisodeGroup } | { ok: false; error: string }> {
  const { src, id } = params;
  const se = Math.max(1, Number(params.se) || 1);
  const ep = Math.max(1, Number(params.ep) || 1);
  if (!id || !['s1', 's2', 's3', 's4', 's5', 's6', 'rt'].includes(src)) {
    return { ok: false, error: 'Valid src and id are required' };
  }

  const baseName = params.name || cleanName(id.replace(/-[A-Za-z0-9]{8,}$/, '').replace(/[-_]+/g, ' ').trim());
  const seasonHint = se > 1 && baseName && !/\b(s|season)\s*0?\d+\b/i.test(baseName) ? ` S${String(se).padStart(2, '0')}` : '';
  const seedItem: MediaItem = {
    src,
    id,
    path: id,
    title: `${baseName || id}${seasonHint}`,
    name: cleanName(baseName || id) || baseName || id,
    year: params.year || '',
    poster: '',
    kind: params.kind || 'series',
    lang: '',
    dub: false,
  };

  const epMap = new Map<string, EpisodeGroup>();
  const targets: Array<{ src: ServerId; id: string }> = [{ src, id }];
  if (seedItem.name) {
    const twins = await twinsFor(seedItem);
    for (const tw of twins) {
      if (!targets.some((t) => t.src === tw.src)) targets.push({ src: tw.src, id: tw.id });
    }
  }

  await Promise.all(
    targets.map(async (t) => {
      if (t.src === 's1') {
        const d = await within(s1Detail(t.id, se, ep), 12000, null);
        const match = d?.episodes.find((e) => e.season === se && e.episode === ep) || d?.episodes[0];
        if (d && match) {
          const cls = await classifyS1Files(match.files, match.subtitles, d.item, `s1_ondemand_${se}_${ep}`, se, ep, false);
          mergeEpisodeGroup(epMap, {
            season: se,
            episode: ep,
            title: match.title,
            streams: cls.streams,
            downloads: cls.downloads,
          });
        }
      } else if (t.src === 's2') {
        const d = await within(s2Detail(t.id), 10000, null);
        if (d) {
          const s2It = fromS2({ title: d.title, path: t.id, poster: d.poster });
          const rawEps = (d.episodes || []).filter((e) => e && Number(e.episode) > 0);
          const s2Eps = await loadS2SeasonEpisodes(t.id, rawEps, s2It, se, ep);
          for (const g of s2Eps.episodes) mergeEpisodeGroup(epMap, g);
        }
      } else if (t.src === 's4') {
        const d = await within(s4Detail(t.id), 10000, null);
        const match = (d?.episodes || []).find((e) => (e.season || 1) === se && Number(e.episode) === ep);
        if (d?.item && match) {
          const s4It = fromS4(d.item);
          const stList: StreamOption[] = [];
          const dlList: DownloadOption[] = [];
          const raw = [...(match.streams || [])];
          if (!raw.length && match.player) raw.push({ url: match.player, quality: 'HD', type: 'embed' });
          raw.forEach((st, idx) => {
            const u = String(st.url || '').trim();
            if (u && isSafePublicUrl(u, false)) {
              const sType = st.type === 'hls' || HLS_RE.test(u) ? 'hls' : st.type === 'mp4' ? 'mp4' : 'embed';
              stList.push({
                id: `s4_ondemand_st_${se}_${ep}_${idx}`,
                src: 's4',
                serverName: SERVER_NAME_MAP.s4,
                label: `${st.quality || 'HD'} ${sType.toUpperCase()}`,
                type: sType,
                quality: st.quality || 'HD',
                language: st.language || s4It.lang || '',
                url: u,
                season: se,
                episode: ep,
              });
            }
            const dlUrl = String(st.download || '').trim();
            if (dlUrl && isSafePublicUrl(dlUrl, false) && !HLS_RE.test(dlUrl)) {
              dlList.push({
                id: `s4_ondemand_dl_${se}_${ep}_${idx}`,
                src: 's4',
                serverName: SERVER_NAME_MAP.s4,
                label: `${st.quality || 'HD'} Page`,
                quality: st.quality || 'HD',
                format: 'PAGE',
                size: st.size || '',
                language: st.language || s4It.lang || '',
                dub: s4It.dub,
                subtitles: [],
                url: dlUrl,
                verified: false,
                verifyNote: 'Source Download Page',
                season: se,
                episode: ep,
              });
            }
          });
          mergeEpisodeGroup(epMap, {
            season: se,
            episode: ep,
            title: match.title || `Episode ${ep}`,
            streams: stList,
            downloads: dlList,
          });
        }
      } else if (t.src === 's5') {
        const d = await within(s5Detail(t.id), 10000, null);
        const match = d?.episodes.find((e) => e.episode === ep);
        if (d && match) {
          const cls = await classifyS5Sources(match.sources, d.item, match.playerUrl, `s5_ondemand_${se}_${ep}`, se, ep);
          mergeEpisodeGroup(epMap, {
            season: se,
            episode: ep,
            title: match.title,
            streams: cls.streams,
            downloads: cls.downloads,
          });
        }
      } else if (t.src === 's6') {
        const d = await within(s6Detail(t.id), 10000, null);
        const s6Se = d?.seasons?.find((s) => (Number(s.seasonNumber) || 1) === se);
        const s6Ep = s6Se?.episodes?.find((e) => Number(e.episodeNumber) === ep);
        if (d && s6Ep) {
          const cls = await classifyS6Media(s6Ep.servers || [], s6Ep.downloadLinks || [], fromS6(d), `s6_ondemand_${se}_${ep}`, se, ep);
          mergeEpisodeGroup(epMap, {
            season: se,
            episode: ep,
            title: s6Ep.title || `Episode ${ep}`,
            streams: cls.streams,
            downloads: cls.downloads,
          });
        }
      }
    })
  );

  const group = epMap.get(`${se}:${ep}`) || {
    season: se,
    episode: ep,
    title: `Season ${se} Episode ${ep}`,
    streams: [],
    downloads: [],
  };
  return { ok: true, episode: group };
}

// ====================================================================================
// Live TV & Server Prober
// ====================================================================================
export async function getTvChannels() {
  if (isOff('tv')) return { ok: true, count: 0, channels: [], off: true };
  const files: Array<[string, string]> = [
    ['tv_channels.m3u', 'Bangladesh'],
    ['tv_bdxi.m3u', 'More Channels'],
    ['tv_more.m3u', 'International'],
  ];
  let [lists, logos, mhTvHtml] = await Promise.all([
    Promise.all(files.map(async ([f, g]) => parseM3u(await getText(`${ENV_CFG.TV_BASE}${f}`, 10000, 'tv', '/tv'), g))),
    getJson<Record<string, string>>(`${ENV_CFG.TV_BASE}logos.json`, 8000, 'tv', '/tv').then((j) => j || {}),
    within(
      fetchWithRetry('https://livetv.moviehubbd.com/', { ms: 9000, retries: 0, headers: S6_BROWSER_HEADERS, src: 'tv', route: '/livetv' }).then(
        (r) => (r ? r.text() : null)
      ),
      9500,
      null
    ),
  ]);
  if (!lists.some((l) => l.length)) {
    lists = await Promise.all(TV_FALLBACK.map(async ([u, g]) => parseM3u(await getText(u, 10000, 'tv', '/tv-fallback'), g)));
  }

  // Merge live HLS channels from livetv.moviehubbd.com if available
  const mhChannels: Array<{ name: string; logo: string; group: string; url: string; referer?: string }> = [];
  if (mhTvHtml) {
    const lf = flight(mhTvHtml);
    for (const m of lf.matchAll(/"name":"([^"]+)","logo":"([^"]*)","category":"([^"]*)","streams":\[([^\]]+)\]/g)) {
      const chName = unEntity(m[1]).trim();
      const chLogo = isSafePublicUrl(m[2], true) ? m[2] : '';
      const chGroup = m[3] ? m[3].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'MovieHubBD Live';
      const uMatch = m[4].match(/"url":"(https:[^"]+\.m3u8[^"]*)"/i);
      if (chName && uMatch && isSafePublicUrl(uMatch[1], false)) {
        mhChannels.push({ name: chName, logo: chLogo, group: chGroup, url: uMatch[1] });
      }
    }
  }

  const byName = new Map<string, { name: string; logo: string; group: string; url: string; referer?: string; backups: string[] }>();
  for (const c of ([] as Array<{ name: string; logo: string; group: string; url: string; referer?: string }>).concat(...lists, mhChannels)) {
    const k = c.name.replace(/\((\d{3,4}p|sd|hd|fhd)\)|\[[^\]]*\]/gi, '').trim().toLowerCase();
    if (!k) continue;
    if (!byName.has(k)) {
      byName.set(k, {
        ...c,
        name: c.name.replace(/\s*\((\d{3,4}p|sd|hd|fhd)\)/gi, '').replace(/\s*\[[^\]]*\]/g, '').trim(),
        backups: [],
      });
    } else {
      byName.get(k)!.backups.push(c.url);
    }
  }
  const channels = [...byName.values()];
  for (const c of channels) if (!c.logo) c.logo = logos[c.name.toLowerCase()] || '';
  return { ok: true, count: channels.length, channels };
}

function parseM3u(text: string | null, group: string) {
  const out: Array<{ name: string; logo: string; group: string; url: string; referer?: string }> = [];
  let cur: { name: string; logo: string; group: string; url?: string; referer?: string } | null = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const l = line.trim();
    if (l.startsWith('#EXTINF')) {
      cur = { name: l.slice(l.lastIndexOf(',') + 1).trim(), logo: (l.match(/tvg-logo="([^"]*)"/) || [])[1] || '', group };
    } else if (l.startsWith('#EXTVLCOPT')) {
      const ref = l.match(/http-referr?er=(.*)$/i);
      if (cur && ref) cur.referer = ref[1].trim();
    } else if (l && !l.startsWith('#') && cur) {
      cur.url = l;
      out.push(cur as { name: string; logo: string; group: string; url: string; referer?: string });
      cur = null;
    }
  }
  return out;
}

export async function probeAllServers(): Promise<ServerHealthRecord[]> {
  const probeOne = async (
    id: ServerId,
    name: string,
    role: string,
    fn: () => Promise<{ ok: boolean; note: string }>
  ): Promise<ServerHealthRecord> => {
    const t0 = Date.now();
    let ok = false;
    let note = '';
    try {
      const r = await within(fn(), 12000, { ok: false, note: 'Timed out' });
      ok = r.ok;
      note = r.note;
    } catch {
      ok = false;
      note = 'Probe exception';
    }
    const ms = Date.now() - t0;
    const status = isOff(id) ? 'offline' : ok ? (ms > 4500 ? 'degraded' : 'online') : 'offline';
    const prev = db.prepare('SELECT total_checks, failed_checks, avg_ms FROM server_records WHERE id = ?').get(id) as
      | { total_checks: number; failed_checks: number; avg_ms: number }
      | undefined;
    const totalChecks = (prev?.total_checks || 0) + 1;
    const failedChecks = (prev?.failed_checks || 0) + (ok ? 0 : 1);
    const avgMs = prev?.avg_ms ? Math.round((prev.avg_ms * 0.7) + ms * 0.3) : ms;
    const now = Date.now();
    const lastError = ok ? '' : note || 'No response';

    db.prepare(`
      UPDATE server_records
      SET status = ?, ms = ?, avg_ms = ?, total_checks = ?, failed_checks = ?, last_checked_at = ?, last_error = ?, note = ?
      WHERE id = ?
    `).run(status, ms, avgMs, totalChecks, failedChecks, now, lastError, note, id);

    if (!ok) {
      logServerError({ src: id, route: '/probe', errorCode: 'HEALTH_CHECK_FAIL', message: lastError });
    }

    return {
      id,
      name,
      role,
      status,
      ms,
      avg_ms: avgMs,
      total_checks: totalChecks,
      failed_checks: failedChecks,
      last_checked_at: now,
      last_error: lastError,
      switched_off: isOff(id),
      note,
    };
  };

  const results = await Promise.all([
    probeOne('s1', SERVER_NAME_MAP.s1, 'stream_download', async () => {
      const items = await s1Home();
      return {
        ok: items.length > 0,
        note: items.length > 0 ? `moviebox · ${items.length} trending titles` : LAST_HOST_ERR.get(hostKey(MB_API_BASE)) || 'MovieBox unreachable',
      };
    }),
    probeOne('s2', SERVER_NAME_MAP.s2, 'stream_download', async () => {
      const j = await getJson<{ items?: unknown[]; maxPage?: number }>(`${ENV_CFG.S2_URL}/list?page=1`, 10000, 's2', '/probe');
      return {
        ok: Boolean(j && j.items && j.items.length),
        note: j ? `${j.maxPage || 0} pages · ${(j.items || []).length} items` : LAST_HOST_ERR.get(hostKey(ENV_CFG.S2_URL)) || 'No response',
      };
    }),
    probeOne('s3', SERVER_NAME_MAP.s3, 'direct_download', async () => {
      const j = await bdFetch('per_page=1&_fields=id');
      return {
        ok: Array.isArray(j) && j.length > 0,
        note: Array.isArray(j) ? bdWorking.replace(/^https:\/\//, '') : 'BDHD hosts unreachable',
      };
    }),
    probeOne('s4', SERVER_NAME_MAP.s4, 'app_catalog', async () => {
      const j = await getJson<{ items?: unknown[] }>(`${ENV_CFG.S4_URL}/home?page=1`, 10000, 's4', '/probe');
      return {
        ok: Boolean(j && j.items && j.items.length),
        note: j ? `${(j.items || []).length} items on page 1` : LAST_HOST_ERR.get(hostKey(ENV_CFG.S4_URL)) || 'No response',
      };
    }),
    probeOne('s5', SERVER_NAME_MAP.s5, 'stream_download', async () => {
      const res = await s5List('/movies/', 1);
      return {
        ok: res.items.length > 0,
        note: res.items.length > 0 ? `filmsoo.vip · ${res.items.length} items on page 1` : LAST_HOST_ERR.get(hostKey(ENV_CFG.S5_URL)) || 'filmsoo.vip unreachable',
      };
    }),
    probeOne('s6', SERVER_NAME_MAP.s6, 'stream_download', async () => {
      const res = await s6List('/api/movies', 1);
      return {
        ok: res.items.length > 0,
        note:
          res.items.length > 0
            ? `${(mhWorking || ENV_CFG.S6_URL).replace(/^https:\/\//, '')} · ${res.items.length} items on page 1`
            : 'moviehubbd mirrors unreachable',
      };
    }),
    probeOne('rt', SERVER_NAME_MAP.rt, 'embed_only', async () => {
      const h = await getText(`${RT_BASE}/categories/bengali`, 10000, 'rt', '/probe');
      return {
        ok: Boolean(h && h.includes('__next_f')),
        note: h && h.includes('__next_f') ? 'rtally.site active' : LAST_HOST_ERR.get('rtally.site') || 'No Next.js flight payload',
      };
    }),
    probeOne('tv', SERVER_NAME_MAP.tv, 'live_tv', async () => {
      const t = await getText(`${ENV_CFG.TV_BASE}tv_channels.m3u`, 8000, 'tv', '/probe');
      if (t && t.includes('#EXTINF')) return { ok: true, note: 'Primary M3U playlist OK' };
      const f = await getText(TV_FALLBACK[0][0], 8000, 'tv', '/probe');
      return { ok: Boolean(f && f.includes('#EXTINF')), note: f ? 'Backup iptv-org playlist OK' : 'M3U lists unreachable' };
    }),
  ]);

  return results;
}

export function getCachedServerRecords(): ServerHealthRecord[] {
  const rows = db.prepare('SELECT * FROM server_records ORDER BY id ASC').all() as Array<{
    id: ServerId;
    name: string;
    role: string;
    status: ServerHealthRecord['status'];
    ms: number;
    avg_ms: number;
    total_checks: number;
    failed_checks: number;
    last_checked_at: number;
    last_error: string;
    note: string;
  }>;
  return rows.map((r) => ({
    ...r,
    switched_off: isOff(r.id),
  }));
}

export function recordApiUsage(kid: string, route: string, q: string, status: number, ms: number, country = ''): void {
  try {
    const now = Date.now();
    db.prepare('INSERT INTO logs (at, kid, route, q, status, ms, country) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      now,
      kid || '-',
      route,
      q.slice(0, 160),
      status,
      ms,
      country
    );
    db.prepare(
      'INSERT INTO daily (day, kid, n, err) VALUES (?, ?, 1, ?) ON CONFLICT (day, kid) DO UPDATE SET n = n + 1, err = err + excluded.err'
    ).run(dayOf(now), kid || '-', status >= 400 ? 1 : 0);
  } catch {
    // non-blocking
  }
}

let prewarmRunning = false;
export async function prewarmEngineCaches(): Promise<{ homeItems: MediaItem[] }> {
  if (prewarmRunning) return { homeItems: [] };
  prewarmRunning = true;
  try {
    const home = await getHomeCatalog().catch(() => null);
    const homeItems = (home?.sections?.[0]?.items || []) as MediaItem[];
    // Warm popular category tabs in parallel so clicking any tab is instant
    await Promise.allSettled([
      getCategoryCatalog('movies', 1),
      getCategoryCatalog('series', 1),
      getCategoryCatalog('anime', 1),
      getCategoryCatalog('bangla', 1),
      getCategoryCatalog('hindi', 1),
    ]);
    return { homeItems };
  } finally {
    prewarmRunning = false;
  }
}
