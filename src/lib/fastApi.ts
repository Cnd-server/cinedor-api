import type { MediaItem } from '../types/cinedor';

interface CacheEntry<T = unknown> {
  at: number;
  data: T;
}

const mem = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const STORAGE_PREFIX = 'cinedor_fast_v1:';
const MAX_MEM = 180;
const MAX_STORAGE_KEYS = 45;

// Freshness windows (ms)
const DEFAULT_FRESH_MS = 2 * 60 * 1000;
const DEFAULT_STALE_MS = 60 * 60 * 1000; // serve stale immediately up to 1h

function readStorage<T>(key: string): CacheEntry<T> | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.at !== 'number' || !('data' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStorage<T>(key: string, entry: CacheEntry<T>): void {
  try {
    const serialized = JSON.stringify(entry);
    // Skip oversized entries (> 350 KB) to keep localStorage fast and within quota
    if (serialized.length > 350_000) return;
    window.localStorage.setItem(STORAGE_PREFIX + key, serialized);
    // Prune oldest keys if storage grows too large
    const keys: Array<{ k: string; at: number }> = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        try {
          const item = JSON.parse(window.localStorage.getItem(k) || '{}') as { at?: number };
          keys.push({ k, at: item.at || 0 });
        } catch {
          keys.push({ k, at: 0 });
        }
      }
    }
    if (keys.length > MAX_STORAGE_KEYS) {
      keys.sort((a, b) => a.at - b.at);
      for (const old of keys.slice(0, keys.length - MAX_STORAGE_KEYS)) {
        window.localStorage.removeItem(old.k);
      }
    }
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

function setEntry<T>(key: string, data: T, persist = true): CacheEntry<T> {
  const entry: CacheEntry<T> = { at: Date.now(), data };
  mem.set(key, entry);
  if (mem.size > MAX_MEM) {
    const firstKey = mem.keys().next().value;
    if (firstKey) mem.delete(firstKey);
  }
  if (persist && typeof window !== 'undefined') {
    writeStorage(key, entry);
  }
  return entry;
}

export function peekCached<T>(url: string, maxAgeMs = DEFAULT_STALE_MS): T | null {
  const now = Date.now();
  const memHit = mem.get(url);
  if (memHit && now - memHit.at < maxAgeMs) {
    return memHit.data as T;
  }
  if (typeof window !== 'undefined') {
    const diskHit = readStorage<T>(url);
    if (diskHit && now - diskHit.at < maxAgeMs) {
      mem.set(url, diskHit);
      return diskHit.data;
    }
  }
  return null;
}

export interface FastFetchOptions {
  freshMs?: number;
  staleMs?: number;
  persist?: boolean;
  force?: boolean;
  onUpdate?: (data: any) => void;
}

async function fetchNetwork<T>(url: string, persist: boolean): Promise<T> {
  const existing = inflight.get(url);
  if (existing) return existing as Promise<T>;
  const promise = fetch(url, { credentials: 'same-origin' })
    .then(async (res) => {
      const json = (await res.json()) as T;
      if (res.ok && json && typeof json === 'object' && (json as { ok?: boolean }).ok !== false) {
        setEntry(url, json, persist);
      }
      return json;
    })
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, promise);
  return promise;
}

/**
 * Stale-while-revalidate JSON fetch backed by memory + localStorage.
 * Returns cached data immediately when available and refreshes silently in background.
 */
export async function fetchFastJson<T>(url: string, opts: FastFetchOptions = {}): Promise<T> {
  const freshMs = opts.freshMs ?? DEFAULT_FRESH_MS;
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  const persist = opts.persist ?? true;
  const now = Date.now();

  if (!opts.force) {
    const memHit = mem.get(url) || (typeof window !== 'undefined' ? readStorage<T>(url) : null);
    if (memHit) {
      if (!mem.has(url)) mem.set(url, memHit);
      const age = now - memHit.at;
      if (age < freshMs) {
        return memHit.data as T;
      }
      if (age < staleMs) {
        // Return stale instantly, revalidate silently
        fetchNetwork<T>(url, persist)
          .then((freshData) => {
            if (opts.onUpdate && freshData && typeof freshData === 'object') {
              opts.onUpdate(freshData);
            }
          })
          .catch(() => {
            // Keep stale data on transient failure
          });
        return memHit.data as T;
      }
    }
  }

  return fetchNetwork<T>(url, persist);
}

/** Fire-and-forget prefetch for instant hover/touch navigation. */
export function prefetchJson(url: string, freshMs = DEFAULT_FRESH_MS, persist = true): void {
  const existing = mem.get(url);
  if (existing && Date.now() - existing.at < freshMs) return;
  if (inflight.has(url)) return;
  fetchNetwork(url, persist).catch(() => {
    // Non-blocking background prefetch
  });
}

export function buildResolveUrl(item: {
  src: string;
  id: string;
  name?: string;
  title?: string;
  year?: string;
  kind?: string;
  preferSrc?: string;
}): string {
  const qs = new URLSearchParams({
    src: item.src,
    id: item.id,
    name: item.name || item.title || '',
    year: item.year || '',
    kind: item.kind || 'movie',
  });
  if (item.preferSrc) qs.set('preferSrc', item.preferSrc);
  return `/api/u/resolve?${qs.toString()}`;
}

export function prefetchResolve(item: MediaItem): void {
  // Don't persist resolve payloads (they contain expiring signed stream URLs)
  prefetchJson(buildResolveUrl(item), 3 * 60 * 1000, false);
}

export function buildCatalogUrl(cat: string, serverFilter: string): string {
  const srcParam = serverFilter !== 'all' ? `src=${encodeURIComponent(serverFilter)}` : '';
  return cat === 'new'
    ? `/api/u/home${srcParam ? `?${srcParam}` : ''}`
    : `/api/u/list?cat=${encodeURIComponent(cat)}&page=1${srcParam ? `&${srcParam}` : ''}`;
}
