import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Share2,
  Check,
  Download,
  Play,
  ExternalLink,
  AlertTriangle,
  ShieldAlert,
  Clock,
  Server,
  Smartphone,
  RefreshCw,
} from 'lucide-react';
import type {
  EpisodeGroup,
  GeneratedLinkRecord,
  LangCode,
  RemotePlayerConfig,
  ServerId,
  StreamOption,
  UniversalMediaPayload,
} from '../types/cinedor';
import { t } from '../i18n/translations';
import { PosterFrame } from './PosterFrame';
import { CinedorPlayer } from './CinedorPlayer';

interface BrandedDownloadPageProps {
  lang: LangCode;
  linkId: string;
  token: string;
  onBack: () => void;
}

const PUBLIC_SERVER_LABELS: Record<ServerId, string> = {
  s1: 'Cinedor Server 1',
  s2: 'Cinedor Server 2',
  s3: 'Cinedor Server 3',
  s4: 'Cinedor Server 4',
  s5: 'Cinedor Server 5',
  s6: 'Cinedor Server 6',
  rt: 'Cinedor Stream Server',
  tv: 'Cinedor Live TV',
};

function getPublicServerLabel(src: ServerId): string {
  return PUBLIC_SERVER_LABELS[src] || `Cinedor ${src.toUpperCase()}`;
}

function formatCountdown(expiresAt: number): string {
  const diff = expiresAt - Date.now();
  if (diff <= 0) return '00:00:00';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function BrandedDownloadPage({ lang, linkId, token, onBack }: BrandedDownloadPageProps) {
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [link, setLink] = useState<GeneratedLinkRecord | null>(null);
  const [media, setMedia] = useState<UniversalMediaPayload | null>(null);
  const [selectedSrc, setSelectedSrc] = useState<'all' | ServerId>('all');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [extraEpisodes, setExtraEpisodes] = useState<Record<string, EpisodeGroup>>({});
  const [loadingEpKey, setLoadingEpKey] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState('');
  const [activeStream, setActiveStream] = useState<StreamOption | null>(null);
  // Streams handed to the player: null = top-level list, otherwise the clicked episode's own streams
  const [playerStreams, setPlayerStreams] = useState<StreamOption[] | null>(null);
  const [playerConfig, setPlayerConfig] = useState<Partial<RemotePlayerConfig> | undefined>(undefined);

  useEffect(() => {
    fetch('/api/u/config')
      .then((r) => r.json())
      .then((j) => {
        if (j?.player) setPlayerConfig(j.player);
      })
      .catch(() => {});
  }, []);

  const fetchLinkData = async (prefer?: ServerId) => {
    setLoading(true);
    setErrorCode('');
    setErrorMessage('');
    setExtraEpisodes({});
    try {
      const qs = new URLSearchParams({ token });
      if (prefer) qs.set('preferSrc', prefer);
      const res = await fetch(`/api/d/${encodeURIComponent(linkId)}?${qs.toString()}`);
      const json = await res.json();
      if (!json.ok) {
        setErrorCode(json.code || 'INVALID_TOKEN');
        setErrorMessage(json.error || 'Could not validate download link');
        setLink(json.link || null);
        setMedia(null);
      } else {
        setLink(json.link);
        setMedia(json.media);
        setSelectedSrc('all');
        const firstSeason = json.media?.seasons?.[0]?.season || json.media?.episodes?.[0]?.season || 1;
        setSelectedSeason(firstSeason);
      }
    } catch {
      setErrorCode('NETWORK');
      setErrorMessage('Network error loading CINEDOR download page');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLinkData();
  }, [linkId, token]);

  useEffect(() => {
    if (!link?.expires_at || link.expires_at === 0) {
      setCountdown('');
      return;
    }
    setCountdown(formatCountdown(link.expires_at));
    const timer = setInterval(() => {
      setCountdown(formatCountdown(link.expires_at));
    }, 1000);
    return () => clearInterval(timer);
  }, [link?.expires_at]);

  const pageUrl = `${window.location.origin}/d/${encodeURIComponent(linkId)}?token=${encodeURIComponent(token)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${media?.item.name || link?.title || 'CINEDOR'} — Download`,
          url: pageUrl,
        });
        return;
      } catch {
        // fallback
      }
    }
    handleCopy();
  };

  const mergedEpisodesMap = useMemo(() => {
    const map = new Map<string, EpisodeGroup>();
    for (const ep of media?.episodes || []) {
      map.set(`${ep.season}:${ep.episode}`, ep);
    }
    for (const [k, ep] of Object.entries(extraEpisodes)) {
      map.set(k, ep);
    }
    return map;
  }, [media?.episodes, extraEpisodes]);

  const seasonList = useMemo(() => {
    if (media?.seasons && media.seasons.length > 0) return media.seasons;
    const map = new Map<number, number>();
    for (const ep of mergedEpisodesMap.values()) {
      map.set(ep.season, Math.max(map.get(ep.season) || 0, ep.episode));
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([season, episodeCount]) => ({ season, episodeCount }));
  }, [media?.seasons, mergedEpisodesMap]);

  const loadEpisode = async (se: number, ep: number) => {
    if (!media || !link) return;
    const key = `${se}:${ep}`;
    if (mergedEpisodesMap.has(key)) return;
    setLoadingEpKey(key);
    try {
      const qs = new URLSearchParams({
        src: media.primarySrc || link.src,
        id: media.item.id || link.external_id,
        se: String(se),
        ep: String(ep),
        name: media.item.name || media.item.title || link.title,
        year: media.item.year || link.year || '',
        kind: media.item.kind || link.kind || 'series',
      });
      const res = await fetch(`/api/u/episode?${qs.toString()}`);
      const json = await res.json();
      if (json.ok && json.episode) {
        setExtraEpisodes((prev) => ({ ...prev, [key]: json.episode }));
      }
    } catch {
      // non-blocking
    } finally {
      setLoadingEpKey((cur) => (cur === key ? '' : cur));
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-20 flex flex-col items-center justify-center gap-3 text-[#A3A3AB]">
        <RefreshCw className="w-7 h-7 animate-spin text-[#E50914]" />
        <p className="text-sm text-center px-4">
          {lang === 'bn'
            ? 'সুরক্ষিত টোকেন এবং সার্ভার যাচাই করা হচ্ছে...'
            : 'Verifying download token and checking server availability...'}
        </p>
      </div>
    );
  }

  if (errorCode || !media || !link) {
    const isExpired = errorCode === 'EXPIRED' || errorCode === 'REVOKED' || errorCode === 'LIMIT_REACHED';
    return (
      <div className="max-w-lg mx-auto py-12 sm:py-16">
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#0F0F12] border border-[#26262C] flex items-center justify-center mx-auto">
            {isExpired ? (
              <Clock className="w-6 h-6 text-[#F5B13D]" />
            ) : (
              <ShieldAlert className="w-6 h-6 text-[#FF5A5F]" />
            )}
          </div>
          <h1 className="text-xl font-bold text-[#F2F2F3]">
            {isExpired ? t(lang, 'linkExpiredTitle') : t(lang, 'linkInvalidTitle')}
          </h1>
          <p className="text-sm text-[#A3A3AB] leading-relaxed">
            {isExpired ? t(lang, 'linkExpiredDesc') : t(lang, 'linkInvalidDesc')}
          </p>
          {errorMessage && (
            <p className="text-xs font-mono text-[#7C7C88]">{errorMessage}</p>
          )}
          <div className="pt-2">
            <button
              type="button"
              onClick={onBack}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              {t(lang, 'backToCatalog')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const item = media.item;
  const posterUrl = item.poster || link.poster;
  const filteredDownloads =
    selectedSrc === 'all'
      ? media.downloadOptions
      : media.downloadOptions.filter((d) => d.src === selectedSrc);
  const filteredStreams =
    selectedSrc === 'all'
      ? media.streamOptions
      : media.streamOptions.filter((s) => s.src === selectedSrc);

  const activeSeasonMeta = seasonList.find((s) => s.season === selectedSeason) || seasonList[0];
  const currentSeasonNumber = activeSeasonMeta?.season || selectedSeason || 1;
  const loadedInSeason = [...mergedEpisodesMap.values()]
    .filter((ep) => ep.season === currentSeasonNumber)
    .sort((a, b) => a.episode - b.episode);
  const totalSeasonEpCount = Math.max(
    activeSeasonMeta?.episodeCount || 0,
    loadedInSeason.reduce((max, ep) => Math.max(max, ep.episode), 0)
  );
  const allSeasonEpNums = Array.from({ length: Math.min(totalSeasonEpCount, 100) }, (_, i) => i + 1);

  const buildDownloadHref = (
    url: string,
    src: ServerId,
    quality?: string,
    format?: string,
    season?: number,
    episode?: number
  ) => {
    const qs = new URLSearchParams({
      id: link.link_id,
      token,
      src,
      target: url,
    });
    if (quality) qs.set('q', quality);
    if (format) qs.set('fmt', format);
    if (season && season > 0) qs.set('se', String(season));
    if (episode && episode > 0) qs.set('ep', String(episode));
    return `/api/links/go?${qs.toString()}`;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5 sm:space-y-6">
      {/* Navigation & Link Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#26262C]">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[44px] px-1 text-sm text-[#A3A3AB] hover:text-[#F2F2F3] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t(lang, 'backToCatalog')}</span>
          </button>

          <div className="sm:hidden text-xs text-[#A3A3AB] font-mono tabular-nums text-right">
            <span className={link.expires_at === 0 ? 'text-[#2FBF71] font-semibold' : 'text-[#F2F2F3] font-semibold'}>
              {link.expires_at === 0 ? t(lang, 'unlimitedLabel') : countdown}
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{link.click_count} {t(lang, 'clicksCount')}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden sm:block text-xs text-[#A3A3AB] font-mono tabular-nums mr-1">
            <span>{t(lang, 'expiresIn')}: </span>
            <span className={link.expires_at === 0 ? 'text-[#2FBF71] font-semibold' : 'text-[#F2F2F3] font-semibold'}>
              {link.expires_at === 0 ? t(lang, 'unlimitedLabel') : countdown}
            </span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{t(lang, 'clicksCount')}: </span>
            <span className="text-[#F2F2F3] font-semibold">{link.click_count}</span>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-xs font-semibold text-[#F2F2F3] cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? t(lang, 'copied') : t(lang, 'copyLink')}
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-xs font-semibold text-[#F2F2F3] cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            {t(lang, 'shareLink')}
          </button>
        </div>
      </div>

      {/* Failover Notice */}
      {media.failoverUsed && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-[#17171B] border border-[#F5B13D]/40 text-sm text-[#F5B13D]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">{t(lang, 'failoverNotice')}</span>
            {media.failoverReason ? <span className="text-[#A3A3AB]"> — {media.failoverReason}</span> : null}
          </div>
        </div>
      )}

      {/* Cinematic Blurred Poster Backdrop Hero Card */}
      <div className="relative overflow-hidden bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6">
        {posterUrl && (
          <img
            src={posterUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#17171B] via-[#17171B]/85 to-[#17171B]/60 pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row gap-5 sm:gap-6">
          <PosterFrame
            src={posterUrl}
            alt={item.name || item.title}
            className="w-44 md:w-48 aspect-[2/3] rounded-xl shrink-0 mx-auto md:mx-0 shadow-2xl ring-1 ring-white/10"
          />
          <div className="flex-1 min-w-0 space-y-4">
            <div className="text-center md:text-left">
              <div className="text-xs font-mono font-medium text-[#A3A3AB] mb-1">
                CINEDOR · {item.kind.toUpperCase()}
                {item.year ? ` · ${item.year}` : ''}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#F2F2F3] leading-tight text-balance">
                {item.name || item.title}
              </h1>
            </div>

            {media.synopsis && (
              <p className="text-sm text-[#C8C8D0] leading-relaxed max-w-2xl">{media.synopsis}</p>
            )}

            {/* Real Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4 pt-3 border-t border-white/10 text-sm">
              <div>
                <div className="text-xs text-[#A3A3AB]">{t(lang, 'releaseYear')}</div>
                <div className="font-semibold text-[#F2F2F3] font-mono tabular-nums mt-0.5">
                  {item.year || t(lang, 'notReported')}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A3A3AB]">{t(lang, 'qualities')}</div>
                <div className="font-semibold text-[#F2F2F3] mt-0.5">
                  {media.qualities.length > 0 ? media.qualities.join(' · ') : t(lang, 'notReported')}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A3A3AB]">{t(lang, 'languages')}</div>
                <div className="font-semibold text-[#F2F2F3] mt-0.5">
                  {media.languages.length > 0
                    ? `${media.languages.join(', ')}${item.dub ? ' (Dub)' : ''}`
                    : t(lang, 'notReported')}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A3A3AB]">{t(lang, 'subtitles')}</div>
                <div className="font-semibold text-[#F2F2F3] mt-0.5">
                  {media.subtitles.length > 0 ? media.subtitles.join(', ') : t(lang, 'notReported')}
                </div>
              </div>
            </div>

            {/* Server Selection */}
            {media.alternatives.length > 0 && (
              <div className="pt-2 space-y-2">
                <div className="text-xs text-[#A3A3AB] flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5" />
                  <span>
                    {t(lang, 'serverSelection')}
                    {lang === 'bn'
                      ? ' (এই এক পেজেই সব সার্ভারের লিংক)'
                      : ' (All matched servers on one page)'}
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedSrc('all')}
                    className={`min-h-[44px] sm:min-h-[38px] px-4 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedSrc === 'all'
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#0F0F12]/90 border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
                    }`}
                  >
                    {t(lang, 'allServers')} ({media.alternatives.length})
                  </button>
                  {media.alternatives.map((alt) => (
                    <button
                      key={alt.src}
                      type="button"
                      onClick={() => setSelectedSrc(alt.src)}
                      className={`min-h-[44px] sm:min-h-[38px] px-4 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        selectedSrc === alt.src
                          ? 'bg-[#E50914] border-[#E50914] text-white'
                          : 'bg-[#0F0F12]/90 border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
                      }`}
                    >
                      {getPublicServerLabel(alt.src)}
                      {alt.status === 'offline' ? ` (${t(lang, 'offline')})` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Branded CINEDOR Player (MP4, HLS & Embeds — locked to our player) */}
      {activeStream && (activeStream.type === 'mp4' || activeStream.type === 'hls' || activeStream.type === 'embed') && (
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-[#F2F2F3] truncate">
              {getPublicServerLabel(activeStream.src)} · {activeStream.quality} · {activeStream.type.toUpperCase()}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={`/watch?src=${encodeURIComponent(link.src)}&id=${encodeURIComponent(link.external_id)}&name=${encodeURIComponent(media.item.name || link.title)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t(lang, 'playInMyPlayer')}
              </a>
              <button
                type="button"
                onClick={() => {
                  setActiveStream(null);
                  setPlayerStreams(null);
                }}
                className="min-h-[36px] px-3 rounded-lg bg-[#0F0F12] border border-[#26262C] text-xs text-[#A3A3AB] hover:text-[#F2F2F3] cursor-pointer"
              >
                {lang === 'bn' ? 'প্লেয়ার বন্ধ করুন' : 'Close Player'}
              </button>
            </div>
          </div>
          <CinedorPlayer
            title={media.item.name || media.item.title}
            poster={media.item.poster || link.poster}
            streams={playerStreams || filteredStreams}
            downloads={playerStreams ? [] : filteredDownloads}
            initialStream={activeStream}
            playerConfig={playerConfig}
            lang={lang}
          />
        </div>
      )}

      {/* Download & Stream Panels (Strictly Separated) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        {/* Authorized Download Options — Hidden download actions when zero verified files exist */}
        {filteredDownloads.length > 0 ? (
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3] flex items-center gap-2">
                <Download className="w-5 h-5 text-[#E50914] shrink-0" />
                <span>{t(lang, 'downloadSection')}</span>
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#A3A3AB]">
                {filteredDownloads.length} {filteredDownloads.length === 1 ? 'file' : 'files'}
              </span>
            </div>

            <div className="space-y-3">
              {filteredDownloads.map((dl, idx) => (
                <div
                  key={dl.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0F0F12] border ${
                    idx === 0 ? 'border-[#2FBF71]/45' : 'border-[#26262C]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#F2F2F3]">
                      {dl.quality} · {dl.format}
                      {dl.size ? <span className="font-mono tabular-nums text-[#A3A3AB]"> · {dl.size}</span> : ''}
                      {idx === 0 && (
                        <span className="ml-2 text-[11px] font-mono text-[#2FBF71]">
                          · {lang === 'bn' ? 'সেরা কোয়ালিটি' : 'Best Quality'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#A3A3AB] mt-0.5 truncate">
                      {getPublicServerLabel(dl.src)}
                      {dl.language ? ` · ${dl.language}` : ''}
                      {` · ${
                        dl.verified
                          ? t(lang, 'verified')
                          : dl.format === 'PAGE'
                          ? lang === 'bn'
                            ? 'সোর্স মিরর পেজ'
                            : 'Mirror Download Page'
                          : dl.verifyNote
                      }`}
                    </div>
                  </div>
                  <a
                    href={buildDownloadHref(dl.url, dl.src, dl.quality, dl.format)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    {t(lang, 'downloadNow')}
                  </a>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 flex flex-col justify-center space-y-2">
            <h2 className="text-base font-bold text-[#F2F2F3]">{t(lang, 'downloadSection')}</h2>
            <p className="text-sm text-[#A3A3AB] leading-relaxed">{t(lang, 'noDownloadNotice')}</p>
          </div>
        )}

        {/* Stream & Web Embed Options */}
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3] flex items-center gap-2">
              <Play className="w-5 h-5 text-[#A3A3AB] shrink-0" />
              <span>{t(lang, 'streamSection')}</span>
            </h2>
            <span className="text-xs font-mono text-[#A3A3AB]">HLS / Embed</span>
          </div>

          <p className="text-xs text-[#7C7C88]">{t(lang, 'hlsStreamNotice')}</p>

          {media.appHandoff && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs">
              <Smartphone className="w-4 h-4 text-[#A3A3AB] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-[#F2F2F3]">{media.appHandoff.provider}</div>
                <div className="text-[#A3A3AB] mt-0.5">{t(lang, 'appOnlyNotice')}</div>
              </div>
            </div>
          )}

          {filteredStreams.length === 0 ? (
            !media.appHandoff && (
              <p className="text-sm text-[#A3A3AB] py-2">
                {lang === 'bn' ? 'কোনো স্ট্রিম পাওয়া যায়নি।' : 'No stream endpoints reported by selected server.'}
              </p>
            )
          ) : (
            <div className="space-y-3">
              {filteredStreams.map((st, idx) => (
                <div
                  key={st.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0F0F12] border ${
                    idx === 0 ? 'border-[#2FBF71]/45' : 'border-[#26262C]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#F2F2F3]">
                      {st.quality} · {st.type.toUpperCase()}
                      {idx === 0 && (
                        <span className="ml-2 text-[11px] font-mono text-[#2FBF71]">
                          · {lang === 'bn' ? 'সেরা কোয়ালিটি' : 'Best Quality'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#A3A3AB] mt-0.5 truncate">
                      {getPublicServerLabel(st.src)}
                      {st.language ? ` · ${st.language}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayerStreams(null);
                      setActiveStream(st);
                    }}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-[#F2F2F3] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {t(lang, 'playInMyPlayer')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Series Seasons & Episodes List */}
      {(seasonList.length > 0 || mergedEpisodesMap.size > 0) && (
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3]">
              {t(lang, 'episodes')} ({totalSeasonEpCount || loadedInSeason.length})
            </h2>
            {seasonList.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
                {seasonList.map((se) => (
                  <button
                    key={se.season}
                    type="button"
                    onClick={() => {
                      setSelectedSeason(se.season);
                      loadEpisode(se.season, 1);
                    }}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentSeasonNumber === se.season
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#0F0F12] border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
                    }`}
                  >
                    {t(lang, 'season')} {se.season}
                    {se.episodeCount > 0 ? ` (${se.episodeCount})` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="divide-y divide-[#26262C]">
            {allSeasonEpNums.map((epNum) => {
              const key = `${currentSeasonNumber}:${epNum}`;
              const epData = mergedEpisodesMap.get(key);
              const epDownloads =
                selectedSrc === 'all'
                  ? epData?.downloads || []
                  : (epData?.downloads || []).filter((d) => d.src === selectedSrc);
              const epStreams =
                selectedSrc === 'all'
                  ? epData?.streams || []
                  : (epData?.streams || []).filter((s) => s.src === selectedSrc);

              if (epData && selectedSrc !== 'all' && epDownloads.length === 0 && epStreams.length === 0) {
                return null;
              }

              return (
                <div
                  key={key}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="text-sm font-semibold text-[#F2F2F3]">
                    {t(lang, 'season')} {currentSeasonNumber} · {t(lang, 'episode')} {epNum}
                    {epData?.title && !/^(?:season\s*\d+\s*)?episode\s*\d+$/i.test(epData.title)
                      ? ` — ${epData.title}`
                      : ''}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!epData ? (
                      <button
                        type="button"
                        onClick={() => loadEpisode(currentSeasonNumber, epNum)}
                        disabled={loadingEpKey === key}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] hover:border-[#E50914] text-[#C8C8D0] text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingEpKey === key ? 'animate-spin' : ''}`} />
                        {loadingEpKey === key
                          ? lang === 'bn'
                            ? 'লোড হচ্ছে...'
                            : 'Loading...'
                          : lang === 'bn'
                          ? `এপিসোড ${epNum} লিংক লোড করুন`
                          : `Load S${currentSeasonNumber} E${epNum} Links`}
                      </button>
                    ) : (
                      <>
                        {epDownloads.map((dl) => (
                          <a
                            key={dl.id}
                            href={buildDownloadHref(dl.url, dl.src, dl.quality, dl.format, currentSeasonNumber, epNum)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" />
                            S{dl.src.slice(1)} · {dl.quality} {dl.format}
                            {dl.language ? ` · ${dl.language}` : ''}
                            {dl.size ? ` (${dl.size})` : ''}
                          </a>
                        ))}
                        {epStreams.map((st) =>
                          st.type === 'mp4' || st.type === 'hls' ? (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                setPlayerStreams(epStreams.filter((x) => x.type === 'mp4' || x.type === 'hls'));
                                setActiveStream(st);
                              }}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-[#F2F2F3] text-xs font-medium cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              S{st.src.slice(1)} · {st.quality}
                              {st.language ? ` (${st.language})` : ''}
                            </button>
                          ) : (
                            <a
                              key={st.id}
                              href={st.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-[#F2F2F3] text-xs font-medium"
                            >
                              <Play className="w-3.5 h-3.5" />
                              S{st.src.slice(1)} · {st.label}
                            </a>
                          )
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
