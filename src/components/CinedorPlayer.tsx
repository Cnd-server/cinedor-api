import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  Download,
  Settings,
  SkipForward,
  Layers,
  Loader2,
  AlertCircle,
  RefreshCw,
  Sun,
} from 'lucide-react';
import type {
  DownloadOption,
  EpisodeGroup,
  LangCode,
  RemotePlayerConfig,
  SeasonSummary,
  ServerId,
  StreamOption,
} from '../types/cinedor';

export interface CinedorPlayerProps {
  title: string;
  poster?: string;
  streams: StreamOption[];
  downloads?: DownloadOption[];
  episodes?: EpisodeGroup[];
  seasons?: SeasonSummary[];
  activeSeason?: number;
  activeEpisode?: number;
  initialStream?: StreamOption | null;
  playerConfig?: Partial<RemotePlayerConfig>;
  onSelectEpisode?: (season: number, episode: number) => void;
  onClose?: () => void;
  fullscreenLayout?: boolean;
  lang?: LangCode;
}

const DEFAULT_PLAYER: RemotePlayerConfig = {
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
};

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function qualityScore(q: string): number {
  const s = String(q || '').toLowerCase();
  if (s.includes('2160') || s.includes('4k')) return 2160;
  if (s.includes('1440') || s.includes('2k')) return 1440;
  if (s.includes('1080')) return 1080;
  if (s.includes('720')) return 720;
  if (s.includes('480')) return 480;
  if (s.includes('360')) return 360;
  if (s.includes('hd')) return 700;
  return 100;
}

function buildProxyUrl(rawUrl: string, src?: ServerId): string {
  const qs = new URLSearchParams({ url: rawUrl });
  if (src) qs.set('src', src);
  return `/api/u/stream?${qs.toString()}`;
}

function isLikelyMkv(url: string): boolean {
  return /fsl-cdn\.[^/%]+(?:\/|%2f)d(?:\/|%2f)/i.test(url) || /\.mkv(\?|%3f|$)/i.test(url);
}

function isHlsStream(s: StreamOption): boolean {
  return s.type === 'hls' || /\.m3u8(\?|$)/i.test(s.url);
}

function streamReliabilityRank(s: StreamOption): number {
  if (isLikelyMkv(s.url)) return 0;
  if (isHlsStream(s)) return 3;
  // Secondary fragmented HD MP4 streams are much more reliable on mobile than raw S1 MP4s
  if (s.src === 's2' && s.type === 'mp4') return 2;
  if (s.type === 'mp4') return 1;
  return 0;
}

function rankPlayableStreams(playable: StreamOption[]): StreamOption[] {
  return [...playable].sort((a, b) => {
    const ra = streamReliabilityRank(a);
    const rb = streamReliabilityRank(b);
    if (rb !== ra) return rb - ra;
    const qa = qualityScore(a.quality);
    const qb = qualityScore(b.quality);
    if (qb !== qa) return qb - qa;
    return 0;
  });
}

function pickInitialStream(
  playable: StreamOption[],
  defaultQuality: RemotePlayerConfig['defaultQuality'],
  explicit?: StreamOption | null
): StreamOption | null {
  if (explicit && (explicit.type === 'mp4' || explicit.type === 'hls')) return explicit;
  if (playable.length === 0) return null;
  const ranked = rankPlayableStreams(playable);
  if (defaultQuality !== 'best' && defaultQuality !== 'auto') {
    const exact = ranked.find(
      (s) =>
        !isLikelyMkv(s.url) &&
        String(s.quality || '').toLowerCase().includes(defaultQuality)
    );
    if (exact) return exact;
  }
  return ranked[0];
}

function isAlreadyProxied(raw: string): boolean {
  return /^\/(api\/u\/)?stream(\?|$)/i.test(raw) || /\/(api\/u\/)?stream\?/i.test(raw);
}

function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return false;
  if (raw.startsWith('/api/u/stream?') || raw.startsWith('/stream?')) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildDownloadHref(
  url: string,
  src?: ServerId,
  meta?: { title?: string; quality?: string; format?: string; season?: number; episode?: number }
): string {
  const base = isAlreadyProxied(url)
    ? url.includes('dl=1')
      ? url
      : `${url}&dl=1`
    : `${buildProxyUrl(url, src)}&dl=1`;
  const extra = new URLSearchParams();
  if (meta?.title) extra.set('title', meta.title);
  if (meta?.quality) extra.set('q', meta.quality);
  if (meta?.format) extra.set('fmt', meta.format);
  if (meta?.season && meta.season > 0) extra.set('se', String(meta.season));
  if (meta?.episode && meta.episode > 0) extra.set('ep', String(meta.episode));
  const qs = extra.toString();
  return qs ? `${base}&${qs}` : base;
}

export function CinedorPlayer({
  title,
  poster,
  streams,
  downloads = [],
  episodes = [],
  seasons = [],
  activeSeason,
  activeEpisode,
  initialStream,
  playerConfig,
  onSelectEpisode,
  fullscreenLayout = false,
  lang = 'en',
}: CinedorPlayerProps) {
  const cfg = useMemo<RemotePlayerConfig>(() => {
    const merged = { ...DEFAULT_PLAYER, ...(playerConfig || {}) };
    merged.accentColor = HEX_COLOR_RE.test(merged.accentColor)
      ? merged.accentColor
      : DEFAULT_PLAYER.accentColor;
    return merged;
  }, [playerConfig]);

  const playableStreams = useMemo(
    () =>
      rankPlayableStreams(
        streams.filter(
          (s) =>
            (s.type === 'mp4' || s.type === 'hls') &&
            s.url &&
            isSafeHttpUrl(s.url) &&
            !isLikelyMkv(s.url)
        )
      ),
    [streams]
  );

  const embedStreams = useMemo(
    () => streams.filter((s) => s.type === 'embed' && s.url && isSafeHttpUrl(s.url)),
    [streams]
  );

  const [selectedStreamId, setSelectedStreamId] = useState<string>(() => {
    const init = pickInitialStream(playableStreams, cfg.defaultQuality, initialStream);
    return init?.id || '';
  });

  const activeStream = useMemo(() => {
    if (playableStreams.length === 0) return null;
    return (
      playableStreams.find((s) => s.id === selectedStreamId) ||
      pickInitialStream(playableStreams, cfg.defaultQuality, initialStream)
    );
  }, [playableStreams, selectedStreamId, cfg.defaultQuality, initialStream]);

  const [activeEmbedIdx, setActiveEmbedIdx] = useState(0);
  const [useProxy, setUseProxy] = useState<boolean>(cfg.proxyMode === 'always');
  const [proxyTried, setProxyTried] = useState<boolean>(cfg.proxyMode === 'always');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const resumeTimeRef = useRef<number>(0);
  const hideTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const retryPlayRef = useRef<boolean>(false);
  const manualPickRef = useRef<boolean>(false);
  const isSwitchingRef = useRef<boolean>(false);
  const switchEpochRef = useRef<number>(0);
  const lastInitialStreamIdRef = useRef<string>('');
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [hlsLevels, setHlsLevels] = useState<
    Array<{ index: number; height: number; bitrate: number; label: string }>
  >([]);
  const [activeHlsLevel, setActiveHlsLevel] = useState<number>(-1);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem('cinedor_player_vol');
      if (raw === null) return 1;
      const saved = Number(raw);
      // Avoid starting stuck muted from older accidental swipe gestures
      if (!Number.isFinite(saved) || saved < 0.1 || saved > 1) return 1;
      return saved;
    } catch {
      return 1;
    }
  });
  // Always start brightness cleanly at 100% and clear any stale dimmed value
  const [brightness, setBrightness] = useState<number>(() => {
    try {
      window.localStorage.removeItem('cinedor_player_bri');
    } catch {
      // ignore
    }
    return 1;
  });
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'quality' | 'speed'>('quality');
  const [showEpisodes, setShowEpisodes] = useState(false);
  const [showBrightnessPanel, setShowBrightnessPanel] = useState(false);
  const [showMobileVolume, setShowMobileVolume] = useState(false);
  const [hud, setHud] = useState<{ kind: 'volume' | 'brightness' | 'skip'; label: string } | null>(null);

  // Sync proxy preference when config or stream changes
  useEffect(() => {
    const rawUrl = activeStream?.url || '';
    if (isAlreadyProxied(rawUrl)) {
      setUseProxy(false);
      setProxyTried(true);
      setErrorMsg('');
      return;
    }
    if (cfg.proxyMode === 'always' || cfg.lockToMyPlayer) {
      setUseProxy(true);
      setProxyTried(true);
    } else if (cfg.proxyMode === 'direct') {
      setUseProxy(false);
      setProxyTried(true);
    } else {
      const needsImmediateProxy =
        activeStream?.src === 's1' ||
        /hakunaymatata\.com|filmsoo\.vip|movielinkbd/i.test(rawUrl);
      setUseProxy(needsImmediateProxy);
      setProxyTried(needsImmediateProxy);
    }
    setErrorMsg('');
  }, [activeStream?.id, activeStream?.url, activeStream?.src, cfg.proxyMode, cfg.lockToMyPlayer]);

  // Reset failed stream tracker & manual pick when media stream list changes
  useEffect(() => {
    failedIdsRef.current.clear();
    manualPickRef.current = false;
  }, [streams]);

  // Update selected stream when explicit initialStream id or playable list changes
  useEffect(() => {
    const initId = initialStream?.id || '';
    if (initId && initId !== lastInitialStreamIdRef.current && playableStreams.some((s) => s.id === initId)) {
      lastInitialStreamIdRef.current = initId;
      manualPickRef.current = true;
      setSelectedStreamId(initId);
      return;
    }
    if (!playableStreams.some((s) => s.id === selectedStreamId)) {
      const next = pickInitialStream(playableStreams, cfg.defaultQuality, initialStream);
      manualPickRef.current = false;
      setSelectedStreamId(next?.id || '');
    }
  }, [playableStreams, initialStream?.id, cfg.defaultQuality]);

  // Effective playback URL
  const effectiveSrc = useMemo(() => {
    if (!activeStream) return '';
    if (isAlreadyProxied(activeStream.url)) return activeStream.url;
    if (activeStream.proxyUrl && cfg.lockToMyPlayer) return activeStream.proxyUrl;
    return useProxy ? buildProxyUrl(activeStream.url, activeStream.src) : activeStream.url;
  }, [activeStream, useProxy, cfg.lockToMyPlayer]);

  const activeIsHls = Boolean(activeStream && isHlsStream(activeStream));
  const mediaElementKey = activeStream
    ? activeIsHls
      ? `hls:${activeStream.id}:${retryNonce}`
      : `mp4:${activeStream.id}:${retryNonce}`
    : 'empty';

  // Load media into fresh engine-isolated <video> or hls.js
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeStream || !effectiveSrc) return;

    const myEpoch = ++switchEpochRef.current;
    isSwitchingRef.current = false;

    const teardownHls = () => {
      if (hlsRef.current) {
        try {
          hlsRef.current.stopLoad();
          hlsRef.current.detachMedia();
          hlsRef.current.destroy();
        } catch {
          // ignore
        }
        hlsRef.current = null;
      }
    };

    teardownHls();
    setErrorMsg('');
    setBuffering(true);
    setHlsLevels([]);
    setActiveHlsLevel(-1);

    // Ensure audio & speed carry across engine remounts cleanly
    video.volume = volume;
    video.muted = muted;
    video.playbackRate = playbackRate;

    const isHls = isHlsStream(activeStream);

    const restoreAndMaybePlay = () => {
      if (myEpoch !== switchEpochRef.current) return;
      if (resumeTimeRef.current > 0 && Number.isFinite(video.duration) && video.duration > 1) {
        const target = Math.min(resumeTimeRef.current, Math.max(0, video.duration - 1));
        try {
          video.currentTime = target;
        } catch {
          // ignore seek errors before range ready
        }
        resumeTimeRef.current = 0;
      }
      video.volume = volume;
      video.muted = muted;
      video.playbackRate = playbackRate;
      if (cfg.autoplay || retryPlayRef.current) {
        retryPlayRef.current = false;
        video.play().catch(() => {});
      }
    };

    const triggerProxyFallback = () => {
      if (myEpoch !== switchEpochRef.current) return true;
      if (cfg.proxyMode === 'auto' && !proxyTried && !isAlreadyProxied(activeStream.url)) {
        setProxyTried(true);
        setUseProxy(true);
        return true;
      }
      return false;
    };

    const triggerNextStreamFallback = () => {
      if (myEpoch !== switchEpochRef.current) return true;
      // Never silently bounce a manually selected stream back to Auto HLS
      if (manualPickRef.current) return false;
      if (video.currentTime > 0) {
        resumeTimeRef.current = video.currentTime;
      }
      failedIdsRef.current.add(activeStream.id);
      if (failedIdsRef.current.size >= Math.min(10, playableStreams.length)) return false;
      const next = playableStreams.find((s) => !failedIdsRef.current.has(s.id));
      if (next) {
        retryPlayRef.current = playing || cfg.autoplay;
        setHud({
          kind: 'skip',
          label: isHlsStream(next)
            ? lang === 'bn'
              ? 'Auto HLS-এ চালু হচ্ছে'
              : 'Switching to Auto HLS'
            : lang === 'bn'
              ? `${next.quality} সার্ভারে পরিবর্তন`
              : `Switching to ${next.quality}`,
        });
        if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
        hudTimerRef.current = window.setTimeout(() => setHud(null), 1600);
        setSelectedStreamId(next.id);
        return true;
      }
      return false;
    };

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
      });
      hlsRef.current = hls;
      hls.loadSource(effectiveSrc);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (myEpoch !== switchEpochRef.current) return;
        // Expose unique adaptive resolution levels (e.g. 1080p, 720p, 480p)
        const seenHeight = new Set<number>();
        const parsed = (data.levels || [])
          .map((lv, idx) => ({
            index: idx,
            height: lv.height || 0,
            bitrate: lv.bitrate || 0,
            label: lv.height ? `${lv.height}p` : `${Math.round((lv.bitrate || 0) / 1000)}k`,
          }))
          .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
          .filter((lv) => {
            if (lv.height <= 0) return true;
            if (seenHeight.has(lv.height)) return false;
            seenHeight.add(lv.height);
            return true;
          });
        setHlsLevels(parsed);
        setActiveHlsLevel(-1);
        setBuffering(false);
        restoreAndMaybePlay();
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (myEpoch !== switchEpochRef.current || !data.fatal) return;
        if (triggerProxyFallback()) return;
        if (triggerNextStreamFallback()) return;
        setBuffering(false);
        setErrorMsg(
          lang === 'bn'
            ? 'এই স্ট্রিমটি প্লে করা যায়নি। নিচে থেকে Retry অথবা Auto HLS চেষ্টা করুন।'
            : 'Unable to play this stream. Try Retry or Auto HLS.'
        );
      });
    } else {
      // Fresh un-tainted <video> element: assign src directly without empty-src reset
      video.src = effectiveSrc;
      video.load();
      const onLoadedMeta = () => {
        if (myEpoch !== switchEpochRef.current) return;
        setBuffering(false);
        restoreAndMaybePlay();
      };
      const onCanPlay = () => {
        if (myEpoch !== switchEpochRef.current) return;
        setBuffering(false);
      };
      video.addEventListener('loadedmetadata', onLoadedMeta, { once: true });
      video.addEventListener('canplay', onCanPlay, { once: true });
      return () => {
        video.removeEventListener('loadedmetadata', onLoadedMeta);
        video.removeEventListener('canplay', onCanPlay);
      };
    }

    return () => {
      teardownHls();
    };
  }, [effectiveSrc, mediaElementKey]);

  // Keep playback rate in sync
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-hide controls while playing (paused while any popup/slider is open)
  const anyPopupOpen = showSettings || showEpisodes || showBrightnessPanel || showMobileVolume;

  const pokeControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (playing && !anyPopupOpen) {
      hideTimerRef.current = window.setTimeout(() => setControlsVisible(false), 3000);
    }
  };

  useEffect(() => {
    if (!playing || anyPopupOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      return;
    }
    hideTimerRef.current = window.setTimeout(() => setControlsVisible(false), 3000);
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [playing, anyPopupOpen]);

  // Keep <video> volume and mute synced with controlled state
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
    }
  }, [effectiveSrc, volume, muted]);

  const showHudToast = (kind: 'volume' | 'brightness' | 'skip', label: string) => {
    setHud({ kind, label });
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHud(null), 900);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
    showHudToast('skip', delta > 0 ? `+${delta}s` : `${delta}s`);
    pokeControls();
  };

  const handleSeek = (val: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = val;
    setCurrentTime(val);
    pokeControls();
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    showHudToast('volume', v.muted ? 'Muted' : `${Math.round(volume * 100)}%`);
  };

  const handleVolume = (val: number) => {
    const clamped = Math.max(0, Math.min(1, Number(val.toFixed(2))));
    const v = videoRef.current;
    if (v) {
      v.volume = clamped;
      v.muted = clamped === 0;
    }
    setVolume(clamped);
    setMuted(clamped === 0);
    try {
      window.localStorage.setItem('cinedor_player_vol', String(clamped));
    } catch {
      // ignore
    }
    showHudToast('volume', clamped === 0 ? 'Muted' : `${Math.round(clamped * 100)}%`);
  };

  const handleBrightness = (val: number) => {
    const clamped = Math.max(0.3, Math.min(1.5, Number(val.toFixed(2))));
    setBrightness(clamped);
    showHudToast('brightness', `${Math.round(clamped * 100)}%`);
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore
    }
  };

  const togglePip = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  };

  const selectHlsLevel = (levelIdx: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = levelIdx;
    setActiveHlsLevel(levelIdx);
    const chosen = levelIdx === -1 ? 'Auto' : hlsLevels.find((l) => l.index === levelIdx)?.label || 'Auto';
    showHudToast('skip', `HLS · ${chosen}`);
    setShowSettings(false);
  };

  const retryActiveStream = () => {
    if (videoRef.current && videoRef.current.currentTime > 0) {
      resumeTimeRef.current = videoRef.current.currentTime;
    } else if (currentTime > 0) {
      resumeTimeRef.current = currentTime;
    }
    retryPlayRef.current = true;
    setErrorMsg('');
    setRetryNonce((n) => n + 1);
  };

  const switchStream = (next: StreamOption) => {
    manualPickRef.current = true;
    failedIdsRef.current.clear();
    if (videoRef.current) {
      resumeTimeRef.current = videoRef.current.currentTime || currentTime || 0;
      retryPlayRef.current = playing || !videoRef.current.paused || cfg.autoplay;
    } else {
      resumeTimeRef.current = currentTime || 0;
      retryPlayRef.current = playing || cfg.autoplay;
    }
    setErrorMsg('');
    if (next.id === activeStream?.id) {
      setRetryNonce((n) => n + 1);
    } else {
      setSelectedStreamId(next.id);
    }
    setShowSettings(false);
  };

  const handleVideoError = () => {
    const v = videoRef.current;
    // Ignore spurious teardown/abort events while switching between HLS and MP4
    if (isSwitchingRef.current) return;
    if (!v || !v.currentSrc || !v.getAttribute('src')) return;
    const errCode = v.error?.code || 0;
    if (errCode === 1 /* MEDIA_ERR_ABORTED */) return;

    if (v.currentTime > 0) {
      resumeTimeRef.current = v.currentTime;
    }
    if (activeStream && cfg.proxyMode === 'auto' && !proxyTried && !isAlreadyProxied(activeStream.url)) {
      setProxyTried(true);
      setUseProxy(true);
      return;
    }
    // Never silently bounce a manually selected stream back to Auto HLS
    if (!manualPickRef.current && activeStream) {
      failedIdsRef.current.add(activeStream.id);
      if (failedIdsRef.current.size < Math.min(10, playableStreams.length)) {
        const next = playableStreams.find((s) => !failedIdsRef.current.has(s.id));
        if (next) {
          retryPlayRef.current = playing || cfg.autoplay;
          setHud({
            kind: 'skip',
            label: isHlsStream(next)
              ? lang === 'bn'
                ? 'Auto HLS-এ চালু হচ্ছে'
                : 'Switching to Auto HLS'
              : lang === 'bn'
                ? `${next.quality} সার্ভারে পরিবর্তন`
                : `Switching to ${next.quality}`,
          });
          if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
          hudTimerRef.current = window.setTimeout(() => setHud(null), 1600);
          setSelectedStreamId(next.id);
          return;
        }
      }
    }
    setBuffering(false);
    const reasonBn =
      errCode === 2
        ? 'নেটওয়ার্ক সমস্যা বা সার্ভার রেসপন্স করেনি।'
        : errCode === 3
          ? 'ভিডিও ডিকোড করতে সমস্যা হয়েছে।'
          : errCode === 4
            ? 'এই ব্রাউজারে এই কোয়ালিটি ফরম্যাট সাপোর্ট করছে না।'
            : 'ভিডিও লোড হয়নি।';
    const reasonEn =
      errCode === 2
        ? 'Network error while loading this quality.'
        : errCode === 3
          ? 'Media decode error on this stream.'
          : errCode === 4
            ? 'Format or codec not supported by this browser.'
            : 'Video failed to load.';
    setErrorMsg(
      lang === 'bn'
        ? `${reasonBn} Auto HLS অথবা অন্য কোয়ালিটি চেষ্টা করুন।`
        : `${reasonEn} Try Auto HLS or another quality.`
    );
  };

  // Keyboard shortcuts
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.code === 'Space' || e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      toggleMute();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekBy(10);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekBy(-10);
    }
  };

  // Best direct download link matching active stream or top ranked
  const bestDownload = useMemo(() => {
    if (downloads.length > 0) {
      return downloads.find((d) => isSafeHttpUrl(d.url)) || null;
    }
    if (activeStream && activeStream.type === 'mp4') {
      return {
        id: activeStream.id,
        src: activeStream.src,
        serverName: activeStream.serverName,
        label: activeStream.label,
        quality: activeStream.quality,
        format: 'MP4',
        size: '',
        language: activeStream.language,
        dub: false,
        subtitles: [],
        url: activeStream.url,
        verified: true,
        verifyNote: '',
      };
    }
    return null;
  }, [downloads, activeStream]);

  // Compute Next Episode if available
  const nextEpisodeInfo = useMemo(() => {
    if (!onSelectEpisode || !activeSeason || !activeEpisode) return null;
    const seasonInfo = seasons.find((s) => s.season === activeSeason);
    const maxEpInSeason =
      seasonInfo?.episodeCount ||
      episodes
        .filter((e) => e.season === activeSeason)
        .reduce((acc, e) => Math.max(acc, e.episode), 0);
    if (maxEpInSeason > activeEpisode) {
      return { season: activeSeason, episode: activeEpisode + 1 };
    }
    const nextSeason = seasons.find((s) => s.season === activeSeason + 1);
    if (nextSeason) return { season: nextSeason.season, episode: 1 };
    return null;
  }, [onSelectEpisode, activeSeason, activeEpisode, seasons, episodes]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  // Fallback to sandboxed iframe embed ONLY when zero MP4/HLS streams exist
  if (playableStreams.length === 0 && embedStreams.length > 0) {
    const activeEmbed = embedStreams[activeEmbedIdx] || embedStreams[0];
    return (
      <div
        className={`relative w-full bg-black text-[#F2F2F3] overflow-hidden flex flex-col ${
          fullscreenLayout ? 'h-screen' : 'rounded-xl aspect-video'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0B0D]/95 border-b border-[#26262C] text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display font-extrabold tracking-tight" style={{ color: cfg.accentColor }}>
              {cfg.logoText || cfg.brandName}
            </span>
            <span className="text-[#7C7C88]">·</span>
            <span className="truncate font-medium text-[#F2F2F3]">{title}</span>
          </div>
          {embedStreams.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {embedStreams.map((em, idx) => (
                <button
                  key={em.id}
                  type="button"
                  onClick={() => setActiveEmbedIdx(idx)}
                  className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap cursor-pointer ${
                    idx === activeEmbedIdx
                      ? 'text-white'
                      : 'bg-[#17171B] text-[#A3A3AB] hover:text-white'
                  }`}
                  style={idx === activeEmbedIdx ? { backgroundColor: cfg.accentColor } : undefined}
                >
                  {em.provider || em.serverName || `Server ${idx + 1}`}
                </button>
              ))}
            </div>
          )}
        </div>
        <iframe
          src={activeEmbed.url}
          title={title}
          allowFullScreen
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
          className="flex-1 w-full border-0 bg-black"
        />
      </div>
    );
  }

  // Empty state (no playable streams)
  if (!activeStream) {
    return (
      <div
        className={`relative w-full bg-[#0B0B0D] text-[#F2F2F3] flex flex-col items-center justify-center p-6 text-center gap-3 ${
          fullscreenLayout ? 'h-screen' : 'rounded-xl aspect-video border border-[#26262C]'
        }`}
      >
        <AlertCircle className="w-8 h-8 text-[#7C7C88]" />
        <p className="text-sm font-medium text-[#C8C8D0]">
          {lang === 'bn'
            ? 'এই টাইটেলের জন্য কোনো সরাসরি ভিডিও স্ট্রিম পাওয়া যায়নি।'
            : 'No direct playable video stream is available for this title.'}
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          handleVolume((muted ? 0 : volume) + 0.05);
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          handleVolume((muted ? 0 : volume) - 0.05);
          return;
        }
        handleKeyDown(e);
      }}
      onMouseMove={pokeControls}
      onTouchStart={pokeControls}
      className={`relative w-full bg-black text-white select-none overflow-hidden outline-none group ${
        fullscreenLayout || isFullscreen ? 'h-screen w-screen' : 'rounded-xl aspect-video'
      }`}
    >
      <video
        key={mediaElementKey}
        ref={videoRef}
        poster={poster}
        playsInline
        preload="auto"
        style={{ filter: brightness !== 1 ? `brightness(${brightness})` : undefined }}
        onClick={() => {
          setShowBrightnessPanel(false);
          setShowMobileVolume(false);
          setShowSettings(false);
          setShowEpisodes(false);
          togglePlay();
        }}
        onDoubleClick={toggleFullscreen}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onPlaying={() => {
          setBuffering(false);
          setErrorMsg('');
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrentTime(v.currentTime || 0);
          if (v.buffered.length > 0) {
            setBufferedEnd(v.buffered.end(v.buffered.length - 1));
          }
        }}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        onError={handleVideoError}
        className="w-full h-full object-contain bg-black cursor-pointer transition-[filter] duration-150"
      />

      {/* Branded Watermark */}
      {cfg.watermarkEnabled && (cfg.watermarkText || cfg.brandName) && (
        <div className="pointer-events-none absolute top-14 right-4 z-10 text-xs sm:text-sm font-display font-bold tracking-widest uppercase text-white/30">
          {cfg.watermarkText || cfg.brandName}
        </div>
      )}

      {/* Top Gradient Header */}
      <div
        className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-b from-black/85 via-black/40 to-transparent transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="font-display text-sm sm:text-base font-extrabold tracking-tight shrink-0"
            style={{ color: cfg.accentColor }}
          >
            {cfg.logoText || cfg.brandName}
          </span>
          <span className="text-white/40 shrink-0">·</span>
          <span className="text-xs sm:text-sm font-semibold text-white truncate">
            {title}
            {activeSeason && activeEpisode
              ? ` · S${String(activeSeason).padStart(2, '0')}E${String(activeEpisode).padStart(2, '0')}`
              : ''}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-white/80">
          <span>
            {activeIsHls && activeHlsLevel >= 0
              ? `${hlsLevels.find((l) => l.index === activeHlsLevel)?.label || activeStream.quality} · HLS`
              : activeStream.quality}
          </span>
          {activeStream.language && (
            <span className="hidden sm:inline text-white/60">· {activeStream.language}</span>
          )}
        </div>
      </div>

      {/* Center Buffering Spinner or Big Play Button */}
      {buffering && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <Loader2 className="w-10 h-10 animate-spin text-white/90" />
        </div>
      )}

      {/* Live HUD Badge for Volume / Brightness / ±10s Skip */}
      {hud && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex items-center gap-2 px-4 py-2 rounded-full bg-black/80 backdrop-blur-md border border-white/15 text-xs sm:text-sm font-semibold text-white shadow-xl">
          {hud.kind === 'brightness' && <Sun className="w-4 h-4 text-amber-400" />}
          {hud.kind === 'volume' &&
            (muted || volume === 0 ? (
              <VolumeX className="w-4 h-4 text-red-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-white" />
            ))}
          {hud.kind === 'skip' &&
            (hud.label.startsWith('-') ? (
              <RotateCcw className="w-4 h-4 text-white" />
            ) : (
              <RotateCw className="w-4 h-4 text-white" />
            ))}
          <span className="font-mono tabular-nums">{hud.label}</span>
        </div>
      )}

      {/* Center Controls: -10s / Play-Pause / +10s (always visible when paused or controls shown) */}
      {!buffering && !errorMsg && (!playing || controlsVisible) && !hud && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-6 sm:gap-10">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              seekBy(-10);
            }}
            aria-label="Back 10 seconds"
            className="pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 flex flex-col items-center justify-center text-white transition-transform active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-[9px] font-mono leading-none mt-0.5">10</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label={playing ? 'Pause' : 'Play'}
            className="pointer-events-auto w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            style={{ backgroundColor: cfg.accentColor }}
          >
            {playing ? (
              <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-white text-white" />
            ) : (
              <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-white text-white ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              seekBy(10);
            }}
            aria-label="Forward 10 seconds"
            className="pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 flex flex-col items-center justify-center text-white transition-transform active:scale-95 cursor-pointer"
          >
            <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-[9px] font-mono leading-none mt-0.5">10</span>
          </button>
        </div>
      )}

      {/* Error Overlay (unaffected by video brightness filter) */}
      {errorMsg && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0B0B0D]/92 p-6 text-center gap-3"
        >
          <AlertCircle className="w-9 h-9 text-[#FF5A5F]" />
          <p className="text-sm text-[#F2F2F3] max-w-md">{errorMsg}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={retryActiveStream}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white bg-[#17171B] hover:bg-[#26262C] border border-[#26262C] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
            {cfg.proxyMode !== 'direct' && !useProxy && !isAlreadyProxied(activeStream.url) && (
              <button
                type="button"
                onClick={() => {
                  setProxyTried(true);
                  setUseProxy(true);
                  setErrorMsg('');
                }}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: cfg.accentColor }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'প্রক্সি দিয়ে চালান' : 'Retry via Proxy'}
              </button>
            )}
            {playableStreams.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const hlsAlt = playableStreams.find(
                    (s) => s.id !== activeStream.id && isHlsStream(s)
                  );
                  const idx = playableStreams.findIndex((s) => s.id === activeStream.id);
                  const next = hlsAlt || playableStreams[(idx + 1) % playableStreams.length];
                  if (next) switchStream(next);
                }}
                className="min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: cfg.accentColor }}
              >
                {lang === 'bn' ? 'Auto HLS / পরবর্তী কোয়ালিটি' : 'Try Auto HLS / Next'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Settings Popup (Quality / Speed) */}
      {showSettings && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="absolute right-3 bottom-16 z-30 w-64 max-h-72 overflow-y-auto bg-[#0F0F12]/95 backdrop-blur-md border border-[#26262C] rounded-xl p-2 text-xs shadow-2xl"
        >
          <div className="grid grid-cols-2 gap-1 pb-2 mb-2 border-b border-[#26262C]">
            {cfg.allowQualitySwitch && (
              <button
                type="button"
                onClick={() => setSettingsTab('quality')}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                  settingsTab === 'quality' ? 'bg-[#26262C] text-white' : 'text-[#A3A3AB]'
                }`}
              >
                {lang === 'bn' ? 'কোয়ালিটি / অডিও' : 'Quality / Audio'}
              </button>
            )}
            {cfg.allowSpeedControl && (
              <button
                type="button"
                onClick={() => setSettingsTab('speed')}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                  settingsTab === 'speed' ? 'bg-[#26262C] text-white' : 'text-[#A3A3AB]'
                }`}
              >
                {lang === 'bn' ? 'স্পিড' : 'Speed'}
              </button>
            )}
          </div>
          {settingsTab === 'quality' ? (
            <div className="space-y-2">
              {activeIsHls && hlsLevels.length > 1 && (
                <div className="pb-2 border-b border-[#26262C] space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A3A3AB] px-1">
                    {lang === 'bn' ? 'HLS কোয়ালিটি (তাত্ক্ষণিক)' : 'HLS Quality (Instant)'}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => selectHlsLevel(-1)}
                      className={`px-2 py-1 rounded-lg font-mono text-[11px] font-semibold cursor-pointer ${
                        activeHlsLevel === -1
                          ? 'text-white'
                          : 'bg-[#17171B] text-[#C8C8D0] hover:bg-[#26262C]'
                      }`}
                      style={activeHlsLevel === -1 ? { backgroundColor: cfg.accentColor } : undefined}
                    >
                      Auto
                    </button>
                    {hlsLevels.map((lv) => {
                      const isCur = activeHlsLevel === lv.index;
                      return (
                        <button
                          key={lv.index}
                          type="button"
                          onClick={() => selectHlsLevel(lv.index)}
                          className={`px-2 py-1 rounded-lg font-mono text-[11px] font-semibold cursor-pointer ${
                            isCur
                              ? 'text-white'
                              : 'bg-[#17171B] text-[#C8C8D0] hover:bg-[#26262C]'
                          }`}
                          style={isCur ? { backgroundColor: cfg.accentColor } : undefined}
                        >
                          {lv.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="space-y-1">
                {activeIsHls && hlsLevels.length > 1 && (
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A3A3AB] px-1">
                    {lang === 'bn' ? 'সব সোর্স (MP4 / HLS)' : 'All Sources (MP4 / HLS)'}
                  </div>
                )}
                {playableStreams.map((st) => {
                  const isActive = st.id === activeStream.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => switchStream(st)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer ${
                        isActive ? 'text-white bg-[#26262C]' : 'text-[#C8C8D0] hover:bg-[#17171B]'
                      }`}
                    >
                      <span className="truncate">
                        {st.quality} · {st.type.toUpperCase()}
                        {st.language ? ` · ${st.language}` : ''}
                      </span>
                      <span className="text-[10px] font-mono shrink-0" style={isActive ? { color: cfg.accentColor } : undefined}>
                        {isActive ? '●' : st.src.toUpperCase()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => {
                    setPlaybackRate(sp);
                    setShowSettings(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between cursor-pointer ${
                    playbackRate === sp
                      ? 'text-white bg-[#26262C]'
                      : 'text-[#C8C8D0] hover:bg-[#17171B]'
                  }`}
                >
                  <span>{sp === 1 ? 'Normal (1x)' : `${sp}x`}</span>
                  {playbackRate === sp && (
                    <span style={{ color: cfg.accentColor }}>●</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Episode Drawer */}
      {showEpisodes && onSelectEpisode && (seasons.length > 0 || episodes.length > 0) && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="absolute right-3 bottom-16 z-30 w-72 max-h-72 overflow-y-auto bg-[#0F0F12]/95 backdrop-blur-md border border-[#26262C] rounded-xl p-3 text-xs space-y-2 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-[#26262C] pb-2">
            <span className="font-semibold text-white">
              {lang === 'bn' ? 'এপিসোড তালিকা' : 'Episodes'}
            </span>
            <button
              type="button"
              onClick={() => setShowEpisodes(false)}
              className="text-[#A3A3AB] hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
          {(seasons.length > 0 ? seasons : [{ season: activeSeason || 1, episodeCount: episodes.length }]).map((se) => (
            <div key={se.season} className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#A3A3AB]">
                Season {se.season}
              </div>
              <div className="grid grid-cols-5 gap-1">
                {Array.from({ length: Math.min(se.episodeCount || 12, 50) }, (_, i) => i + 1).map((epNum) => {
                  const isCur = activeSeason === se.season && activeEpisode === epNum;
                  return (
                    <button
                      key={epNum}
                      type="button"
                      onClick={() => {
                        onSelectEpisode(se.season, epNum);
                        setShowEpisodes(false);
                      }}
                      className={`py-1.5 rounded-lg font-mono text-[11px] cursor-pointer ${
                        isCur
                          ? 'text-white font-bold'
                          : 'bg-[#17171B] text-[#C8C8D0] hover:bg-[#26262C]'
                      }`}
                      style={isCur ? { backgroundColor: cfg.accentColor } : undefined}
                    >
                      {epNum}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Brightness Popup Slider (sliders only — no bubbling to player surface) */}
      {showBrightnessPanel && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          className="absolute left-3 bottom-16 z-30 w-56 bg-[#0F0F12]/95 backdrop-blur-md border border-[#26262C] rounded-xl p-3 text-xs shadow-2xl space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              {lang === 'bn' ? 'ব্রাইটনেস' : 'Brightness'}
            </span>
            <span className="font-mono tabular-nums text-[#C8C8D0]">{Math.round(brightness * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.3}
            max={1.5}
            step={0.05}
            value={brightness}
            onChange={(e) => handleBrightness(Number(e.target.value))}
            aria-label="Brightness"
            className="w-full accent-amber-400 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[11px] text-[#A3A3AB]">
            <span>30%</span>
            <button
              type="button"
              onClick={() => handleBrightness(1)}
              className="text-white hover:underline cursor-pointer"
            >
              {lang === 'bn' ? 'রিসেট (100%)' : 'Reset (100%)'}
            </button>
            <span>150%</span>
          </div>
        </div>
      )}

      {/* Mobile Volume Popup Slider (sliders only — no bubbling to player surface) */}
      {showMobileVolume && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          className="sm:hidden absolute left-3 bottom-16 z-30 w-56 bg-[#0F0F12]/95 backdrop-blur-md border border-[#26262C] rounded-xl p-3 text-xs shadow-2xl space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              {lang === 'bn' ? 'ভলিউম' : 'Volume'}
            </span>
            <span className="font-mono tabular-nums text-[#C8C8D0]">
              {muted ? '0%' : `${Math.round(volume * 100)}%`}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => handleVolume(Number(e.target.value))}
            aria-label="Volume"
            className="w-full accent-white cursor-pointer"
          />
          <div className="flex items-center justify-between text-[11px] text-[#A3A3AB]">
            <button
              type="button"
              onClick={toggleMute}
              className="text-white hover:underline cursor-pointer"
            >
              {muted ? (lang === 'bn' ? 'আনমিউট' : 'Unmute') : lang === 'bn' ? 'মিউট' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={() => handleVolume(1)}
              className="text-white hover:underline cursor-pointer"
            >
              100%
            </button>
          </div>
        </div>
      )}

      {/* Bottom Controls Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-20 px-3 sm:px-4 pt-8 pb-3 bg-gradient-to-t from-black/95 via-black/60 to-transparent transition-opacity duration-200 space-y-2 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Seek Bar */}
        <div className="relative h-4 flex items-center group/seek">
          <div className="absolute inset-x-0 h-1 rounded-full bg-white/20 overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-white/35"
              style={{ width: `${bufferPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0"
              style={{ width: `${progressPct}%`, backgroundColor: cfg.accentColor }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.5}
            value={currentTime}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="Seek"
            className="relative z-10 w-full h-4 opacity-0 cursor-pointer"
          />
        </div>

      {/* Control Buttons Row */}
        <div className="flex items-center justify-between gap-1 sm:gap-2 text-xs">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pause' : 'Play'}
              className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
            >
              {playing ? <Pause className="w-4 h-4 sm:w-5 sm:h-5" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-white" />}
            </button>
            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Back 10 seconds"
              title="-10s"
              className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer hidden sm:inline-flex items-center gap-0.5"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="text-[10px] font-mono">10</span>
            </button>
            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              title="+10s"
              className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer hidden sm:inline-flex items-center gap-0.5"
            >
              <RotateCw className="w-4 h-4" />
              <span className="text-[10px] font-mono">10</span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 640) {
                    setShowMobileVolume((v) => !v);
                    setShowBrightnessPanel(false);
                    setShowSettings(false);
                    setShowEpisodes(false);
                  } else {
                    toggleMute();
                  }
                }}
                aria-label={muted ? 'Unmute' : 'Volume'}
                title={`Volume ${muted ? 0 : Math.round(volume * 100)}%`}
                className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => handleVolume(Number(e.target.value))}
                aria-label="Volume"
                className="w-16 hidden sm:block accent-white cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setShowBrightnessPanel((v) => !v);
                setShowMobileVolume(false);
                setShowSettings(false);
                setShowEpisodes(false);
              }}
              aria-label="Brightness"
              title={`Brightness ${Math.round(brightness * 100)}%`}
              className={`p-1.5 hover:bg-white/10 rounded-lg cursor-pointer ${
                showBrightnessPanel || brightness !== 1 ? 'text-amber-400' : 'text-white'
              }`}
            >
              <Sun className="w-4 h-4" />
            </button>

            <span className="font-mono tabular-nums text-[10px] sm:text-xs text-white/90 whitespace-nowrap">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
            {nextEpisodeInfo && onSelectEpisode && (
              <button
                type="button"
                onClick={() => onSelectEpisode(nextEpisodeInfo.season, nextEpisodeInfo.episode)}
                title={`Next: S${nextEpisodeInfo.season}E${nextEpisodeInfo.episode}`}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Next</span>
              </button>
            )}
            {onSelectEpisode && (seasons.length > 0 || episodes.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setShowEpisodes((v) => !v);
                  setShowSettings(false);
                  setShowBrightnessPanel(false);
                  setShowMobileVolume(false);
                }}
                aria-label="Episodes"
                className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <Layers className="w-4 h-4" />
              </button>
            )}
            {cfg.allowDownloadButton && bestDownload && (
              <a
                href={buildDownloadHref(bestDownload.url, bestDownload.src, {
                  title,
                  quality: bestDownload.quality,
                  format: bestDownload.format,
                  season: activeSeason,
                  episode: activeEpisode,
                })}
                download
                aria-label="Download"
                title={`Download ${bestDownload.quality}`}
                className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </a>
            )}
            {(cfg.allowQualitySwitch || cfg.allowSpeedControl) && (
              <button
                type="button"
                onClick={() => {
                  setShowSettings((v) => !v);
                  setShowEpisodes(false);
                  setShowBrightnessPanel(false);
                  setShowMobileVolume(false);
                  if (!cfg.allowQualitySwitch) setSettingsTab('speed');
                }}
                aria-label="Settings"
                className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            {cfg.allowPip && (
              <button
                type="button"
                onClick={togglePip}
                aria-label="Picture in Picture"
                className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer hidden sm:inline-flex"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Fullscreen"
              className="p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4" />
              ) : (
                <Maximize className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
