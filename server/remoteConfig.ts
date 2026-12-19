import { getAllSettings, setSetting } from './db.ts';
import { isSafePublicUrl } from './security.ts';
import type { RemoteConfig, RemoteConfigServer, RemotePlayerConfig, ServerId } from '../src/types/cinedor.ts';

const CONFIG_KEY = 'remote_config_json';
const SERVER_IDS: ServerId[] = ['s1', 's2', 's3', 's4', 's5', 's6', 'rt', 'tv'];
const VALID_QUALITIES = new Set(['auto', 'best', '1080p', '720p', '480p', '360p']);
const VALID_PROXY_MODES = new Set(['auto', 'always', 'direct']);
const VALID_AD_PROVIDERS = new Set(['none', 'admob', 'unity', 'applovin', 'vast', 'custom']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function getDefaultRemoteConfig(): RemoteConfig {
  return {
    schemaVersion: 1,
    updatedAt: Date.now(),
    appName: 'CINEDOR',
    apiBaseUrl: '',
    customConfigPath: '/cinedor.json',
    maintenanceMode: false,
    maintenanceMessage: '',
    features: {
      home: true,
      search: true,
      downloads: true,
      streaming: true,
      liveTv: true,
      sports: true,
      subtitles: true,
    },
    servers: {
      s1: { enabled: true, priority: 1, name: 'Cinedor Server 1' },
      s2: { enabled: true, priority: 2, name: 'Cinedor Server 2' },
      s3: { enabled: true, priority: 3, name: 'Cinedor Server 3' },
      s4: { enabled: true, priority: 4, name: 'Cinedor Server 4' },
      s5: { enabled: true, priority: 5, name: 'Cinedor Server 5' },
      s6: { enabled: true, priority: 6, name: 'Cinedor Server 6' },
      rt: { enabled: true, priority: 7, name: 'Cinedor Stream Server' },
      tv: { enabled: true, priority: 8, name: 'Cinedor Live TV' },
    },
    player: {
      brandName: 'CINEDOR',
      accentColor: '#E50914',
      logoText: 'CINEDOR',
      watermarkText: 'CINEDOR',
      watermarkEnabled: true,
      autoplay: false,
      allowDownloadButton: true,
      allowQualitySwitch: true,
      allowSpeedControl: true,
      allowPip: true,
      allowIframeEmbed: true,
      embedUrlTemplate: '{base}/watch?src={src}&id={id}',
      defaultQuality: 'best',
      proxyMode: 'auto',
      lockToMyPlayer: true,
      allowedEmbedOrigins: '',
    },
    appUpdate: {
      latestVersion: '1.0.0',
      minVersion: '1.0.0',
      forceUpdate: false,
      updateUrl: '',
      message: '',
    },
    notice: {
      enabled: false,
      title: '',
      message: '',
      ctaText: '',
      ctaUrl: '',
    },
    ads: {
      enabled: false,
      provider: 'none',
      bannerId: '',
      interstitialId: '',
      vastUrl: '',
    },
    extra: {},
  };
}

function safeStr(v: unknown, fallback: string, maxLen = 300): string {
  if (typeof v !== 'string') return fallback;
  return v.trim().slice(0, maxLen);
}

function safeBool(v: unknown, fallback: boolean): boolean {
  if (typeof v === 'boolean') return v;
  return fallback;
}

function safeUrlOrEmpty(v: unknown, fallback = ''): string {
  if (typeof v !== 'string') return fallback;
  const trimmed = v.trim();
  if (!trimmed) return '';
  return isSafePublicUrl(trimmed, false) ? trimmed.replace(/\/+$/, '') : fallback;
}

const RESERVED_PREFIXES = ['/api/admin', '/admin', '/d/', '/watch', '/src/', '/assets/', '/node_modules', '/@vite', '/@react-refresh'];

export function sanitizeCustomConfigPath(raw: unknown, fallback = '/cinedor.json'): string {
  if (typeof raw !== 'string') return fallback;
  let s = raw.trim();
  if (!s) return '';
  if (!s.startsWith('/')) s = `/${s}`;
  s = s.replace(/\/+$/, '');
  if (!s || s === '/') return fallback;
  if (s.includes('..') || !/^\/[a-zA-Z0-9._\-\/]{1,80}$/.test(s)) return fallback;
  const low = s.toLowerCase();
  if (RESERVED_PREFIXES.some((p) => low === p || low.startsWith(p))) return fallback;
  return s;
}

function safeExtraMap(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 32);
  for (const [k, v] of entries) {
    const cleanKey = k.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanKey) continue;
    if (typeof v === 'string') out[cleanKey] = v.slice(0, 500);
    else if (typeof v === 'number' && Number.isFinite(v)) out[cleanKey] = v;
    else if (typeof v === 'boolean') out[cleanKey] = v;
  }
  return out;
}

export function sanitizeRemoteConfig(input: unknown, base?: RemoteConfig): RemoteConfig {
  const def = base || getDefaultRemoteConfig();
  const obj = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const fObj = obj.features && typeof obj.features === 'object' ? (obj.features as Record<string, unknown>) : {};
  const sObj = obj.servers && typeof obj.servers === 'object' ? (obj.servers as Record<string, unknown>) : {};
  const pObj = obj.player && typeof obj.player === 'object' ? (obj.player as Record<string, unknown>) : {};
  const uObj = obj.appUpdate && typeof obj.appUpdate === 'object' ? (obj.appUpdate as Record<string, unknown>) : {};
  const nObj = obj.notice && typeof obj.notice === 'object' ? (obj.notice as Record<string, unknown>) : {};
  const aObj = obj.ads && typeof obj.ads === 'object' ? (obj.ads as Record<string, unknown>) : {};

  const servers = {} as Record<ServerId, RemoteConfigServer>;
  for (const sid of SERVER_IDS) {
    const cur = def.servers[sid];
    const incoming = sObj[sid] && typeof sObj[sid] === 'object' ? (sObj[sid] as Record<string, unknown>) : {};
    const pr = Number(incoming.priority);
    servers[sid] = {
      enabled: safeBool(incoming.enabled, cur.enabled),
      priority: Number.isFinite(pr) && pr >= 1 && pr <= 99 ? Math.round(pr) : cur.priority,
      name: safeStr(incoming.name, cur.name, 60) || cur.name,
    };
  }

  const rawAccent = safeStr(pObj.accentColor, def.player.accentColor, 16);
  const rawQuality = safeStr(pObj.defaultQuality, def.player.defaultQuality, 16);
  const rawProxy = safeStr(pObj.proxyMode, def.player.proxyMode, 16);
  const rawAdProvider = safeStr(aObj.provider, def.ads.provider, 24);

  const player: RemotePlayerConfig = {
    brandName: safeStr(pObj.brandName, def.player.brandName, 40) || def.player.brandName,
    accentColor: HEX_COLOR_RE.test(rawAccent) ? rawAccent : def.player.accentColor,
    logoText: safeStr(pObj.logoText, def.player.logoText, 40) || def.player.logoText,
    watermarkText: safeStr(pObj.watermarkText, def.player.watermarkText, 40),
    watermarkEnabled: safeBool(pObj.watermarkEnabled, def.player.watermarkEnabled),
    autoplay: safeBool(pObj.autoplay, def.player.autoplay),
    allowDownloadButton: safeBool(pObj.allowDownloadButton, def.player.allowDownloadButton),
    allowQualitySwitch: safeBool(pObj.allowQualitySwitch, def.player.allowQualitySwitch),
    allowSpeedControl: safeBool(pObj.allowSpeedControl, def.player.allowSpeedControl),
    allowPip: safeBool(pObj.allowPip, def.player.allowPip),
    allowIframeEmbed: safeBool(pObj.allowIframeEmbed, def.player.allowIframeEmbed),
    embedUrlTemplate: safeStr(pObj.embedUrlTemplate, def.player.embedUrlTemplate, 200) || '{base}/watch?src={src}&id={id}',
    defaultQuality: (VALID_QUALITIES.has(rawQuality) ? rawQuality : def.player.defaultQuality) as RemotePlayerConfig['defaultQuality'],
    proxyMode: (VALID_PROXY_MODES.has(rawProxy) ? rawProxy : def.player.proxyMode) as RemotePlayerConfig['proxyMode'],
    lockToMyPlayer: safeBool(pObj.lockToMyPlayer, def.player.lockToMyPlayer),
    allowedEmbedOrigins: safeStr(pObj.allowedEmbedOrigins, def.player.allowedEmbedOrigins, 500),
  };

  return {
    schemaVersion: 1,
    updatedAt: Date.now(),
    appName: safeStr(obj.appName, def.appName, 60) || 'CINEDOR',
    apiBaseUrl: safeUrlOrEmpty(obj.apiBaseUrl, def.apiBaseUrl),
    customConfigPath: sanitizeCustomConfigPath(obj.customConfigPath, def.customConfigPath || '/cinedor.json'),
    maintenanceMode: safeBool(obj.maintenanceMode, def.maintenanceMode),
    maintenanceMessage: safeStr(obj.maintenanceMessage, def.maintenanceMessage, 300),
    features: {
      home: safeBool(fObj.home, def.features.home),
      search: safeBool(fObj.search, def.features.search),
      downloads: safeBool(fObj.downloads, def.features.downloads),
      streaming: safeBool(fObj.streaming, def.features.streaming),
      liveTv: safeBool(fObj.liveTv, def.features.liveTv),
      sports: safeBool(fObj.sports, def.features.sports),
      subtitles: safeBool(fObj.subtitles, def.features.subtitles),
    },
    servers,
    player,
    appUpdate: {
      latestVersion: safeStr(uObj.latestVersion, def.appUpdate.latestVersion, 32) || '1.0.0',
      minVersion: safeStr(uObj.minVersion, def.appUpdate.minVersion, 32) || '1.0.0',
      forceUpdate: safeBool(uObj.forceUpdate, def.appUpdate.forceUpdate),
      updateUrl: safeUrlOrEmpty(uObj.updateUrl, def.appUpdate.updateUrl),
      message: safeStr(uObj.message, def.appUpdate.message, 300),
    },
    notice: {
      enabled: safeBool(nObj.enabled, def.notice.enabled),
      title: safeStr(nObj.title, def.notice.title, 100),
      message: safeStr(nObj.message, def.notice.message, 400),
      ctaText: safeStr(nObj.ctaText, def.notice.ctaText, 40),
      ctaUrl: safeUrlOrEmpty(nObj.ctaUrl, def.notice.ctaUrl),
    },
    ads: {
      enabled: safeBool(aObj.enabled, def.ads.enabled),
      provider: (VALID_AD_PROVIDERS.has(rawAdProvider) ? rawAdProvider : def.ads.provider) as RemoteConfig['ads']['provider'],
      bannerId: safeStr(aObj.bannerId, def.ads.bannerId, 160),
      interstitialId: safeStr(aObj.interstitialId, def.ads.interstitialId, 160),
      vastUrl: safeUrlOrEmpty(aObj.vastUrl, def.ads.vastUrl),
    },
    extra: safeExtraMap(obj.extra !== undefined ? obj.extra : def.extra),
  };
}

let storedCfgCache: { at: number; cfg: RemoteConfig } | null = null;
const CFG_CACHE_TTL_MS = 15000;

export function invalidateRemoteConfigCache(): void {
  storedCfgCache = null;
}

export function getStoredRemoteConfig(): RemoteConfig {
  if (storedCfgCache && Date.now() - storedCfgCache.at < CFG_CACHE_TTL_MS) {
    return storedCfgCache.cfg;
  }
  const settings = getAllSettings();
  let cfg = getDefaultRemoteConfig();
  if (settings[CONFIG_KEY]) {
    try {
      const parsed = JSON.parse(settings[CONFIG_KEY]);
      cfg = sanitizeRemoteConfig(parsed, cfg);
      if (typeof parsed?.updatedAt === 'number') {
        cfg.updatedAt = parsed.updatedAt;
      }
    } catch {
      // fall back to default
    }
  }
  // Keep server enabled flags synced with settings.off_<sid>
  for (const sid of SERVER_IDS) {
    if (settings[`off_${sid}`] === '1') {
      cfg.servers[sid].enabled = false;
    } else if (settings[`off_${sid}`] === '0') {
      cfg.servers[sid].enabled = true;
    }
  }
  storedCfgCache = { at: Date.now(), cfg };
  return cfg;
}

export function getEffectiveRemoteConfig(originBase: string): RemoteConfig {
  const settings = getAllSettings();
  const cfg = getStoredRemoteConfig();
  const cleanOrigin = String(originBase || '').trim().replace(/\/+$/, '');
  const base = cfg.apiBaseUrl || cleanOrigin;
  const tpl = (cfg.player.embedUrlTemplate || '{base}/watch?src={src}&id={id}').replace('{base}', base);
  const customPath = sanitizeCustomConfigPath(cfg.customConfigPath, '/cinedor.json');
  return {
    ...cfg,
    apiBaseUrl: base,
    customConfigPath: customPath,
    requireApiKey: settings.require_key === '1',
    maintenanceMode: cfg.maintenanceMode || settings.api_off === '1',
    player: {
      ...cfg.player,
      embedUrlTemplate: tpl,
    },
    endpoints: {
      config: `${base}/api/u/config`,
      customConfig: customPath ? `${base}${customPath}` : `${base}/api/u/config`,
      health: `${base}/health`,
      home: `${base}/api/u/home`,
      list: `${base}/api/u/list?cat=movies&page=1`,
      search: `${base}/api/u/search?q={query}`,
      resolve: `${base}/api/u/resolve?src={src}&id={id}`,
      episode: `${base}/api/u/episode?src={src}&id={id}&se={se}&ep={ep}&name={name}`,
      servers: `${base}/api/u/servers`,
      tv: `${base}/tv`,
      generateLink: `${base}/api/links/generate`,
      streamProxy: `${base}/api/u/stream?url={encodedUrl}&src={src}`,
      playerEmbed: `${base}/watch?src={src}&id={id}`,
      playerDirect: `${base}/watch?url={encodedUrl}&title={title}`,
    },
  };
}

export function saveRemoteConfig(input: unknown): RemoteConfig {
  const current = getStoredRemoteConfig();
  const next = sanitizeRemoteConfig(input, current);
  setSetting(CONFIG_KEY, JSON.stringify(next));
  // Sync server toggles immediately so API endpoints respect the Remote JSON switches
  for (const sid of SERVER_IDS) {
    setSetting(`off_${sid}`, next.servers[sid].enabled ? '0' : '1');
  }
  // Bump API cache version
  setSetting('ver', String(Date.now()));
  invalidateRemoteConfigCache();
  return next;
}

export function resetRemoteConfig(): RemoteConfig {
  const def = getDefaultRemoteConfig();
  setSetting(CONFIG_KEY, JSON.stringify(def));
  for (const sid of SERVER_IDS) {
    setSetting(`off_${sid}`, '0');
  }
  setSetting('ver', String(Date.now()));
  invalidateRemoteConfigCache();
  return def;
}
