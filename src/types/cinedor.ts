export type ServerId = 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 'rt' | 'tv';
export type LangCode = 'en' | 'bn';

export interface MediaItem {
  src: ServerId;
  id: string;
  path: string;
  title: string;
  name: string;
  year: string;
  poster: string;
  kind: 'movie' | 'series' | 'anime';
  lang: string;
  dub: boolean;
  adult?: boolean;
  rating?: string;
  also?: Array<{ src: ServerId; id: string; path: string }>;
}

export interface DownloadOption {
  id: string;
  src: ServerId;
  serverName: string;
  label: string;
  quality: string;
  format: string;
  size: string;
  language: string;
  dub: boolean;
  subtitles: string[];
  url: string;
  verified: boolean;
  verifyNote: string;
  season?: number;
  episode?: number;
}

export interface StreamOption {
  id: string;
  src: ServerId;
  serverName: string;
  label: string;
  type: 'hls' | 'mp4' | 'embed' | 'app';
  quality: string;
  language: string;
  url: string;
  proxyUrl?: string;
  playerUrl?: string;
  provider?: string;
  note?: string;
  season?: number;
  episode?: number;
}

export interface EpisodeGroup {
  season: number;
  episode: number;
  title: string;
  bestDownload?: DownloadOption | null;
  bestStream?: StreamOption | null;
  streams: StreamOption[];
  downloads: DownloadOption[];
}

export interface SeasonSummary {
  season: number;
  episodeCount: number;
}

export interface ServerAlternative {
  src: ServerId;
  serverName: string;
  id: string;
  title: string;
  status: 'online' | 'degraded' | 'offline' | 'app_delegated';
  hasDownloads: boolean;
  hasStreams: boolean;
  ms: number;
}

export interface UniversalMediaPayload {
  ok: boolean;
  primarySrc: ServerId;
  resolvedSrc: ServerId;
  failoverUsed: boolean;
  failoverReason?: string;
  item: MediaItem;
  synopsis: string;
  qualities: string[];
  languages: string[];
  subtitles: string[];
  dubInfo: string;
  bestDownload?: DownloadOption | null;
  bestStream?: StreamOption | null;
  playerUrl?: string;
  downloadOptions: DownloadOption[];
  streamOptions: StreamOption[];
  episodes: EpisodeGroup[];
  seasons?: SeasonSummary[];
  alternatives: ServerAlternative[];
  appHandoff?: {
    provider: string;
    path: string;
    note: string;
  } | null;
  checkedAt: number;
}

export interface GeneratedLinkRecord {
  link_id: string;
  source_key: string;
  src: ServerId;
  external_id: string;
  title: string;
  poster: string;
  year: string;
  kind: string;
  created_at: number;
  expires_at: number;
  status: 'active' | 'expired' | 'revoked';
  created_by: string;
  allow_share: number;
  max_clicks: number;
  click_count: number;
  last_clicked_at: number;
  url?: string;
  token?: string;
}

export interface ServerHealthRecord {
  id: ServerId | 'al';
  name: string;
  role: string;
  status: 'online' | 'degraded' | 'offline' | 'app_delegated';
  ms: number;
  avg_ms: number;
  total_checks: number;
  failed_checks: number;
  last_checked_at: number;
  last_error: string;
  switched_off: boolean;
  note: string;
}

export interface ErrorLogRecord {
  id: number;
  at: number;
  src: string;
  route: string;
  item_id: string;
  error_code: string;
  message: string;
  retry_count: number;
  resolved_by_src: string;
}

export interface BrokenDownloadRecord {
  id: string;
  source_key: string;
  src: string;
  title: string;
  quality: string;
  format: string;
  target_url: string;
  verify_status: number;
  content_type: string;
  last_verified_at: number;
}

export interface ApiKeyRecord {
  id: string;
  key: string;
  name: string;
  created: number;
  expires: number;
  enabled: boolean;
  origins: string;
  rate: number;
  today: number;
  total: number;
  last: number;
  state: 'active' | 'expired' | 'off';
}

export interface RemoteConfigServer {
  enabled: boolean;
  priority: number;
  name: string;
}

export interface RemotePlayerConfig {
  brandName: string;
  accentColor: string;
  logoText: string;
  watermarkText: string;
  watermarkEnabled: boolean;
  autoplay: boolean;
  allowDownloadButton: boolean;
  allowQualitySwitch: boolean;
  allowSpeedControl: boolean;
  allowPip: boolean;
  allowIframeEmbed: boolean;
  embedUrlTemplate: string;
  defaultQuality: 'auto' | 'best' | '1080p' | '720p' | '480p' | '360p';
  proxyMode: 'auto' | 'always' | 'direct';
  lockToMyPlayer: boolean;
  allowedEmbedOrigins: string;
}

export interface RemoteConfig {
  schemaVersion: number;
  updatedAt: number;
  appName: string;
  apiBaseUrl: string;
  customConfigPath?: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  requireApiKey?: boolean;
  features: {
    home: boolean;
    search: boolean;
    downloads: boolean;
    streaming: boolean;
    liveTv: boolean;
    sports: boolean;
    subtitles: boolean;
  };
  servers: Record<ServerId, RemoteConfigServer>;
  player: RemotePlayerConfig;
  appUpdate: {
    latestVersion: string;
    minVersion: string;
    forceUpdate: boolean;
    updateUrl: string;
    message: string;
  };
  notice: {
    enabled: boolean;
    title: string;
    message: string;
    ctaText: string;
    ctaUrl: string;
  };
  ads: {
    enabled: boolean;
    provider: 'none' | 'admob' | 'unity' | 'applovin' | 'vast' | 'custom';
    bannerId: string;
    interstitialId: string;
    vastUrl: string;
  };
  endpoints?: {
    config: string;
    customConfig?: string;
    health: string;
    home: string;
    list: string;
    search: string;
    resolve: string;
    episode: string;
    servers: string;
    tv: string;
    generateLink: string;
    streamProxy: string;
    playerEmbed: string;
    playerDirect: string;
  };
  extra?: Record<string, string | number | boolean>;
}

