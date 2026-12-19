import { useState } from 'react';
import {
  Play,
  ExternalLink,
  Copy,
  Check,
  Lock,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  MonitorPlay,
} from 'lucide-react';
import type {
  DownloadOption,
  EpisodeGroup,
  LangCode,
  RemoteConfig,
  SeasonSummary,
  ServerId,
  StreamOption,
  UniversalMediaPayload,
} from '../types/cinedor';
import { CinedorPlayer } from './CinedorPlayer';

interface PlayerTesterCardProps {
  lang: LangCode;
  initialSrc?: ServerId;
  initialId?: string;
}

export function PlayerTesterCard({
  lang,
  initialSrc = 's1',
  initialId = 'lucifer-UQASHYbVPB2',
}: PlayerTesterCardProps) {
  const [testMode, setTestMode] = useState<'resolve' | 'url'>('resolve');
  const [src, setSrc] = useState<ServerId>(initialSrc);
  const [mediaId, setMediaId] = useState(initialId);
  const [titleHint, setTitleHint] = useState('Lucifer');
  const [directUrl, setDirectUrl] = useState('');
  const [viewMode, setViewMode] = useState<'inline' | 'iframe'>('inline');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tested, setTested] = useState(false);
  const [statusInfo, setStatusInfo] = useState<{
    httpStatus: number;
    ms: number;
    locked: boolean;
    streamCount: number;
  } | null>(null);

  const [config, setConfig] = useState<RemoteConfig | null>(null);
  const [title, setTitle] = useState('CINEDOR Player');
  const [poster, setPoster] = useState('');
  const [streams, setStreams] = useState<StreamOption[]>([]);
  const [downloads, setDownloads] = useState<DownloadOption[]>([]);
  const [seasons, setSeasons] = useState<SeasonSummary[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeGroup[]>([]);
  const [activeSeason, setActiveSeason] = useState(1);
  const [activeEpisode, setActiveEpisode] = useState(1);

  const [lockCheck, setLockCheck] = useState<{ status: number; message: string } | null>(null);
  const [checkingLock, setCheckingLock] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const watchPath =
    testMode === 'url' && directUrl.trim()
      ? `/watch?url=${encodeURIComponent(directUrl.trim())}&title=${encodeURIComponent(titleHint || 'CINEDOR Player')}`
      : `/watch?src=${encodeURIComponent(src)}&id=${encodeURIComponent(mediaId.trim())}${titleHint ? `&name=${encodeURIComponent(titleHint)}` : ''}`;
  const fullWatchUrl = `${origin}${watchPath}`;
  const iframeSnippet = `<iframe src="${fullWatchUrl}" width="100%" height="480" frameborder="0" allowfullscreen allow="autoplay; fullscreen; picture-in-picture"></iframe>`;

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore
    }
  };

  const runPlayerTest = async (overrideSrc?: ServerId, overrideId?: string, overrideTitle?: string) => {
    const useSrc = overrideSrc || src;
    const useId = (overrideId !== undefined ? overrideId : mediaId).trim();
    const useTitle = overrideTitle !== undefined ? overrideTitle : titleHint;

    setLoading(true);
    setError('');
    setTested(true);
    setStatusInfo(null);
    const t0 = performance.now();

    try {
      let cfg: RemoteConfig | null = null;
      try {
        const cfgRes = await fetch('/api/u/config?fresh=1');
        const cfgJson = await cfgRes.json();
        if (cfgJson?.player) {
          cfg = cfgJson as RemoteConfig;
          setConfig(cfg);
        }
      } catch {
        // continue with defaults
      }

      if (testMode === 'url' && !overrideSrc) {
        const u = directUrl.trim();
        if (!u) {
          setError(lang === 'bn' ? 'একটি MP4 বা HLS (.m3u8) লিংক দিন।' : 'Enter an MP4 or HLS (.m3u8) URL.');
          setLoading(false);
          return;
        }
        const isHls = /\.m3u8(\?|$)/i.test(u);
        setTitle(useTitle || cfg?.player?.brandName || 'CINEDOR Player');
        setPoster('');
        setStreams([
          {
            id: 'test-direct-1',
            src: useSrc,
            serverName: 'Direct Test',
            label: isHls ? 'HLS Stream' : 'Direct MP4',
            type: isHls ? 'hls' : 'mp4',
            quality: 'HD',
            language: '',
            url: u,
          },
        ]);
        setDownloads([]);
        setSeasons([]);
        setEpisodes([]);
        setStatusInfo({
          httpStatus: 200,
          ms: Math.round(performance.now() - t0),
          locked: Boolean(cfg?.player?.lockToMyPlayer),
          streamCount: 1,
        });
        return;
      }

      if (!useId) {
        setError(lang === 'bn' ? 'একটি মুভি বা সিরিজ ID দিন।' : 'Enter a movie or series ID.');
        setLoading(false);
        return;
      }

      const qs = new URLSearchParams({ src: useSrc, id: useId });
      if (useTitle) qs.set('name', useTitle);
      const res = await fetch(`/api/u/resolve?${qs.toString()}`);
      const data = (await res.json()) as UniversalMediaPayload & { error?: string; playerLocked?: boolean };
      const elapsed = Math.round(performance.now() - t0);

      if (!res.ok || !data.ok) {
        setError(data.error || `HTTP ${res.status}: Failed to resolve title`);
        setStreams([]);
        setStatusInfo({ httpStatus: res.status, ms: elapsed, locked: Boolean(cfg?.player?.lockToMyPlayer), streamCount: 0 });
        return;
      }

      setTitle(data.item?.name || data.item?.title || useTitle || useId);
      setPoster(data.item?.poster || '');
      setSeasons(data.seasons || []);
      setEpisodes(data.episodes || []);
      setDownloads(data.downloadOptions || []);

      let nextStreams = data.streamOptions || [];
      const firstEp = (data.episodes || [])[0];
      if (firstEp && firstEp.streams && firstEp.streams.length > nextStreams.length) {
        setActiveSeason(firstEp.season);
        setActiveEpisode(firstEp.episode);
        nextStreams = firstEp.streams;
        setDownloads(firstEp.downloads?.length ? firstEp.downloads : data.downloadOptions || []);
      } else if (nextStreams.length === 0 && firstEp) {
        setActiveSeason(firstEp.season);
        setActiveEpisode(firstEp.episode);
        nextStreams = firstEp.streams || [];
        setDownloads(firstEp.downloads || []);
      }

      setStreams(nextStreams);
      setStatusInfo({
        httpStatus: res.status,
        ms: elapsed,
        locked: Boolean(data.playerLocked ?? cfg?.player?.lockToMyPlayer),
        streamCount: nextStreams.length,
      });
    } catch {
      setError(lang === 'bn' ? 'প্লেয়ার টেস্ট লোড করতে সমস্যা হয়েছে।' : 'Failed to load player test.');
    } finally {
      setLoading(false);
    }
  };

  const handleEpisodeSelect = async (se: number, ep: number) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        src,
        id: mediaId.trim(),
        se: String(se),
        ep: String(ep),
        name: title,
      });
      const res = await fetch(`/api/u/episode?${qs.toString()}`);
      const json = await res.json();
      if (json.ok) {
        setActiveSeason(se);
        setActiveEpisode(ep);
        setStreams(json.episode?.streams || json.streams || []);
        setDownloads(json.episode?.downloads || json.downloads || []);
      }
    } finally {
      setLoading(false);
    }
  };

  const verifyLockBlocked = async () => {
    setCheckingLock(true);
    setLockCheck(null);
    try {
      const res = await fetch('/api/u/stream?url=https://example.com/test.mp4&src=s1');
      const json = await res.json().catch(() => ({}));
      setLockCheck({
        status: res.status,
        message: json.error || `HTTP ${res.status}`,
      });
    } catch {
      setLockCheck({ status: 0, message: 'Network error' });
    } finally {
      setCheckingLock(false);
    }
  };

  return (
    <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3] flex items-center gap-2">
            <MonitorPlay className="w-5 h-5 text-[#E50914] shrink-0" />
            <span>{lang === 'bn' ? 'লাইভ ভিডিও প্লেয়ার টেস্টার' : 'Live Video Player Tester'}</span>
          </h2>
          <p className="text-xs text-[#A3A3AB] mt-0.5">
            {lang === 'bn'
              ? 'API ও iframe এমবেড মোডে সরাসরি আপনার ব্র্যান্ডেড প্লেয়ার ও লক সিস্টেম পরীক্ষা করুন।'
              : 'Preview and verify your branded CINEDOR Player inline or inside an iframe embed, plus test the 403 player lock.'}
          </p>
        </div>
        <div className="inline-flex rounded-xl bg-[#0F0F12] border border-[#26262C] p-1 gap-1 self-start shrink-0">
          <button
            type="button"
            onClick={() => setTestMode('resolve')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              testMode === 'resolve' ? 'bg-[#E50914] text-white' : 'text-[#A3A3AB] hover:text-white'
            }`}
          >
            Server + ID
          </button>
          <button
            type="button"
            onClick={() => setTestMode('url')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              testMode === 'url' ? 'bg-[#E50914] text-white' : 'text-[#A3A3AB] hover:text-white'
            }`}
          >
            Direct URL
          </button>
        </div>
      </div>

      {/* Quick Presets */}
      {testMode === 'resolve' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#7C7C88]">{lang === 'bn' ? 'দ্রুত টেস্ট:' : 'Quick test:'}</span>
          <button
            type="button"
            onClick={() => {
              setSrc('s1');
              setMediaId('lucifer-UQASHYbVPB2');
              setTitleHint('Lucifer');
              runPlayerTest('s1', 'lucifer-UQASHYbVPB2', 'Lucifer');
            }}
            className="min-h-[32px] px-3 rounded-lg bg-[#0F0F12] border border-[#26262C] hover:border-[#E50914] text-[#C8C8D0] cursor-pointer"
          >
            Lucifer (S1 Series)
          </button>
          <button
            type="button"
            onClick={() => {
              setSrc('s2');
              setMediaId('/movie/mKs_tgdlkecrmxiekh5edh3qj4eof4');
              setTitleHint('Borbaad');
              runPlayerTest('s2', '/movie/mKs_tgdlkecrmxiekh5edh3qj4eof4', 'Borbaad');
            }}
            className="min-h-[32px] px-3 rounded-lg bg-[#0F0F12] border border-[#26262C] hover:border-[#E50914] text-[#C8C8D0] cursor-pointer"
          >
            Borbaad (S2 Movie)
          </button>
        </div>
      )}

      {/* Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        {testMode === 'resolve' ? (
          <>
            <select
              value={src}
              onChange={(e) => setSrc(e.target.value as ServerId)}
              aria-label="Server"
              className="sm:col-span-2 min-h-[42px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-sm font-mono text-[#F2F2F3]"
            >
              <option value="s1">s1</option>
              <option value="s2">s2</option>
              <option value="s3">s3</option>
              <option value="s4">s4</option>
              <option value="s5">s5</option>
              <option value="s6">s6</option>
              <option value="rt">rt</option>
            </select>
            <input
              type="text"
              value={mediaId}
              onChange={(e) => setMediaId(e.target.value)}
              placeholder="ID / Path (e.g. lucifer-UQASHYbVPB2)"
              className="sm:col-span-4 min-h-[42px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-sm font-mono text-[#F2F2F3] outline-none focus:border-[#E50914]"
            />
            <input
              type="text"
              value={titleHint}
              onChange={(e) => setTitleHint(e.target.value)}
              placeholder={lang === 'bn' ? 'টাইটেল' : 'Title hint'}
              className="sm:col-span-3 min-h-[42px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
            />
          </>
        ) : (
          <>
            <input
              type="url"
              value={directUrl}
              onChange={(e) => setDirectUrl(e.target.value)}
              placeholder="https://example.com/video.mp4 or .m3u8"
              className="sm:col-span-6 min-h-[42px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-sm font-mono text-[#F2F2F3] outline-none focus:border-[#E50914]"
            />
            <input
              type="text"
              value={titleHint}
              onChange={(e) => setTitleHint(e.target.value)}
              placeholder={lang === 'bn' ? 'ভিডিও টাইটেল' : 'Video title'}
              className="sm:col-span-3 min-h-[42px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
            />
          </>
        )}

        <button
          type="button"
          onClick={() => runPlayerTest()}
          disabled={loading}
          className="sm:col-span-3 min-h-[42px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-white" />}
          <span>{loading ? (lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...') : lang === 'bn' ? 'প্লেয়ার টেস্ট করুন' : 'Test Player'}</span>
        </button>
      </div>

      {/* Status + Mode + Lock Check Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono">
          {statusInfo && (
            <>
              <span className={statusInfo.httpStatus < 400 ? 'text-[#2FBF71] font-semibold' : 'text-[#FF5A5F] font-semibold'}>
                HTTP {statusInfo.httpStatus}
              </span>
              <span className="text-[#A3A3AB]">{statusInfo.ms} ms</span>
              <span className="text-[#C8C8D0]">{statusInfo.streamCount} streams</span>
              <span className={`inline-flex items-center gap-1 ${statusInfo.locked ? 'text-[#2FBF71]' : 'text-[#F5B13D]'}`}>
                <Lock className="w-3 h-3" />
                {statusInfo.locked ? 'Locked' : 'Unlocked'}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={verifyLockBlocked}
            disabled={checkingLock}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[#0F0F12] border border-[#26262C] hover:border-[#42424E] text-[#F2F2F3] font-medium cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#2FBF71]" />
            <span>{checkingLock ? '...' : lang === 'bn' ? 'লক চেক (403)' : 'Verify Lock (403)'}</span>
          </button>
          <a
            href={watchPath}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[#0F0F12] border border-[#26262C] hover:border-[#42424E] text-[#F2F2F3] font-medium"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>/watch</span>
          </a>
        </div>
      </div>

      {lockCheck && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            lockCheck.status === 403
              ? 'bg-[#12261B] border-[#2FBF71]/40 text-[#2FBF71]'
              : 'bg-[#2B1D12] border-[#F5B13D]/40 text-[#F5B13D]'
          }`}
        >
          {lockCheck.status === 403 ? <ShieldCheck className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>
            <strong>HTTP {lockCheck.status}</strong> — {lockCheck.message}
          </span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-[#2B1417] border border-[#FF5A5F]/40 text-xs text-[#FF5A5F] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Preview Switcher & Player */}
      {tested && !error && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex rounded-xl bg-[#0F0F12] border border-[#26262C] p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode('inline')}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                  viewMode === 'inline' ? 'bg-[#26262C] text-white' : 'text-[#A3A3AB] hover:text-white'
                }`}
              >
                {lang === 'bn' ? 'ইনলাইন প্লেয়ার' : 'Inline Player'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('iframe')}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                  viewMode === 'iframe' ? 'bg-[#26262C] text-white' : 'text-[#A3A3AB] hover:text-white'
                }`}
              >
                {lang === 'bn' ? 'Iframe এমবেড প্রিভিউ' : 'Iframe Embed Preview'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copy('watch', fullWatchUrl)}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[#0F0F12] border border-[#26262C] text-[#F2F2F3] cursor-pointer"
              >
                {copiedKey === 'watch' ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>URL</span>
              </button>
              <button
                type="button"
                onClick={() => copy('iframe', iframeSnippet)}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[#0F0F12] border border-[#26262C] text-[#F2F2F3] cursor-pointer"
              >
                {copiedKey === 'iframe' ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>iframe</span>
              </button>
            </div>
          </div>

          {viewMode === 'iframe' ? (
            <iframe
              src={watchPath}
              title={title}
              allowFullScreen
              allow="autoplay; fullscreen; picture-in-picture"
              className="w-full aspect-video rounded-xl border border-[#26262C] bg-black"
            />
          ) : (
            <CinedorPlayer
              title={title}
              poster={poster}
              streams={streams}
              downloads={downloads}
              seasons={seasons}
              episodes={episodes}
              activeSeason={seasons.length > 0 || episodes.length > 0 ? activeSeason : undefined}
              activeEpisode={seasons.length > 0 || episodes.length > 0 ? activeEpisode : undefined}
              playerConfig={config?.player}
              onSelectEpisode={testMode === 'resolve' ? handleEpisodeSelect : undefined}
              lang={lang}
            />
          )}
        </div>
      )}
    </div>
  );
}
