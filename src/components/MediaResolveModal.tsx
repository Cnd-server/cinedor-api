import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Download,
  Play,
  Copy,
  Share2,
  Check,
  AlertTriangle,
  ShieldCheck,
  Link2,
  RefreshCw,
  ExternalLink,
  Layers,
} from 'lucide-react';
import type {
  EpisodeGroup,
  GeneratedLinkRecord,
  LangCode,
  MediaItem,
  ServerId,
  UniversalMediaPayload,
} from '../types/cinedor';
import { t } from '../i18n/translations';
import { PosterFrame } from './PosterFrame';
import { buildResolveUrl, fetchFastJson, peekCached, prefetchJson } from '../lib/fastApi';

interface MediaResolveModalProps {
  lang: LangCode;
  item: MediaItem;
  onClose: () => void;
  onOpenDownloadPage: (linkId: string, token: string) => void;
}

const TTL_OPTIONS = [
  { labelKey: 'expiry15m', sec: 900 },
  { labelKey: 'expiry1h', sec: 3600 },
  { labelKey: 'expiry6h', sec: 21600 },
  { labelKey: 'expiry24h', sec: 86400 },
  { labelKey: 'expiry7d', sec: 604800 },
  { labelKey: 'expiry30d', sec: 2592000 },
  { labelKey: 'expiryUnlimited', sec: 0 },
];

export function MediaResolveModal({ lang, item, onClose, onOpenDownloadPage }: MediaResolveModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<UniversalMediaPayload | null>(null);
  const [selectedSrc, setSelectedSrc] = useState<'all' | ServerId>('all');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [extraEpisodes, setExtraEpisodes] = useState<Record<string, EpisodeGroup>>({});
  const [loadingEpKey, setLoadingEpKey] = useState<string>('');
  const [ttlSec, setTtlSec] = useState(3600);
  const [allowShare, setAllowShare] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<GeneratedLinkRecord | null>(null);
  const [copied, setCopied] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);

  const applyResolved = (json: UniversalMediaPayload) => {
    setData(json);
    setSelectedSrc('all');
    const firstSeason = json.seasons?.[0]?.season || json.episodes?.[0]?.season || 1;
    const firstEp = json.episodes?.find((e: EpisodeGroup) => e.season === firstSeason)?.episode || json.episodes?.[0]?.episode || 1;
    setSelectedSeason(firstSeason);
    setSelectedEpisode(firstEp);
  };

  const loadResolved = async (prefer?: ServerId) => {
    setError('');
    setExtraEpisodes({});
    const resolveUrl = buildResolveUrl({ ...item, preferSrc: prefer });
    const cached = peekCached<UniversalMediaPayload & { error?: string }>(resolveUrl, 10 * 60 * 1000);
    if (cached?.ok) {
      applyResolved(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const json = await fetchFastJson<UniversalMediaPayload & { error?: string }>(resolveUrl, {
        freshMs: 3 * 60 * 1000,
        persist: false,
        onUpdate: (fresh) => {
          if (fresh?.ok) applyResolved(fresh);
        },
      });
      if (!json.ok) {
        if (!cached) {
          setError(json.error || 'Could not resolve media details');
          setData(null);
        }
      } else {
        applyResolved(json);
      }
    } catch {
      if (!cached) setError('Network error while resolving server metadata');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResolved();
  }, [item.src, item.id]);

  const mergedEpisodesMap = useMemo(() => {
    const map = new Map<string, EpisodeGroup>();
    for (const ep of data?.episodes || []) {
      map.set(`${ep.season}:${ep.episode}`, ep);
    }
    for (const [k, ep] of Object.entries(extraEpisodes)) {
      map.set(k, ep);
    }
    return map;
  }, [data?.episodes, extraEpisodes]);

  const seasonList = useMemo(() => {
    if (data?.seasons && data.seasons.length > 0) return data.seasons;
    const map = new Map<number, number>();
    for (const ep of mergedEpisodesMap.values()) {
      map.set(ep.season, Math.max(map.get(ep.season) || 0, ep.episode));
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([season, episodeCount]) => ({ season, episodeCount }));
  }, [data?.seasons, mergedEpisodesMap]);

  const activeSeasonInfo = seasonList.find((s) => s.season === selectedSeason) || seasonList[0];
  const episodeNumbers = useMemo(() => {
    if (!activeSeasonInfo) return [];
    const loadedForSeason = [...mergedEpisodesMap.values()]
      .filter((e) => e.season === activeSeasonInfo.season)
      .map((e) => e.episode);
    const maxCount = Math.max(activeSeasonInfo.episodeCount || 0, ...loadedForSeason, 0);
    return Array.from({ length: Math.min(maxCount, 100) }, (_, i) => i + 1);
  }, [activeSeasonInfo, mergedEpisodesMap]);

  const fetchOnDemandEpisode = async (se: number, ep: number) => {
    if (!data) return;
    const key = `${se}:${ep}`;
    setSelectedSeason(se);
    setSelectedEpisode(ep);
    if (mergedEpisodesMap.has(key)) return;
    const makeEpUrl = (sNum: number, eNum: number) => {
      const qs = new URLSearchParams({
        src: data.primarySrc || item.src,
        id: item.id,
        se: String(sNum),
        ep: String(eNum),
        name: data.item.name || data.item.title || item.name || item.title,
        year: data.item.year || item.year || '',
        kind: data.item.kind || item.kind || 'series',
      });
      return `/api/u/episode?${qs.toString()}`;
    };
    const epUrl = makeEpUrl(se, ep);
    const cachedEp = peekCached<{ ok?: boolean; episode?: EpisodeGroup }>(epUrl, 10 * 60 * 1000);
    if (cachedEp?.ok && cachedEp.episode) {
      setExtraEpisodes((prev) => ({ ...prev, [key]: cachedEp.episode! }));
    } else {
      setLoadingEpKey(key);
    }
    try {
      const json = await fetchFastJson<{ ok?: boolean; episode?: EpisodeGroup }>(epUrl, {
        freshMs: 3 * 60 * 1000,
        persist: false,
      });
      if (json.ok && json.episode) {
        setExtraEpisodes((prev) => ({ ...prev, [key]: json.episode! }));
      }
      // Prefetch next episode silently so binge-switching is instant
      if (ep < (activeSeasonInfo?.episodeCount || 0)) {
        prefetchJson(makeEpUrl(se, ep + 1), 3 * 60 * 1000, false);
      }
    } catch {
      // non-blocking
    } finally {
      setLoadingEpKey((cur) => (cur === key ? '' : cur));
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await fetch('/api/links/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          src: data?.resolvedSrc || item.src,
          externalId:
            data?.alternatives.find((a) => a.src === (data?.resolvedSrc || item.src))?.id || item.id,
          title: data?.item.title || item.title,
          poster: data?.item.poster || item.poster,
          year: data?.item.year || item.year,
          kind: data?.item.kind || item.kind,
          ttlSeconds: ttlSec,
          allowShare,
        }),
      });
      const json = await res.json();
      if (json.ok && json.link) {
        setGenerated(json.link);
      } else {
        setError(json.error || 'Failed to generate download link');
      }
    } catch {
      setError('Network error generating link');
    } finally {
      setGenerating(false);
    }
  };

  const fullUrl = generated?.url ? `${window.location.origin}${generated.url}` : '';

  const handleCopy = async () => {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShare = async () => {
    if (!fullUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${data?.item.name || item.name} — CINEDOR`,
          url: fullUrl,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    handleCopy();
  };

  const activeDownloads =
    selectedSrc === 'all'
      ? data?.downloadOptions || []
      : (data?.downloadOptions || []).filter((d) => d.src === selectedSrc);
  const activeStreams =
    selectedSrc === 'all'
      ? data?.streamOptions || []
      : (data?.streamOptions || []).filter((s) => s.src === selectedSrc);

  const currentEpKey = `${selectedSeason}:${selectedEpisode}`;
  const currentEpisode = mergedEpisodesMap.get(currentEpKey);
  const currentEpDownloads =
    selectedSrc === 'all'
      ? currentEpisode?.downloads || []
      : (currentEpisode?.downloads || []).filter((d) => d.src === selectedSrc);
  const currentEpStreams =
    selectedSrc === 'all'
      ? currentEpisode?.streams || []
      : (currentEpisode?.streams || []).filter((s) => s.src === selectedSrc);
  const isSeriesView = seasonList.length > 0 || mergedEpisodesMap.size > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-[#17171B] border-t sm:border border-[#26262C] rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[92dvh] flex flex-col shadow-2xl"
      >
        {/* Mobile Sheet Handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#3A3A44]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-3.5 sm:py-4 border-b border-[#26262C] shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#F2F2F3] truncate">{t(lang, 'resolveTitle')}</h2>
            <p className="text-xs text-[#A3A3AB] mt-0.5 truncate">
              {item.src.toUpperCase()} · {item.name || item.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#A3A3AB] hover:text-[#F2F2F3] hover:bg-[#26262C] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-[#A3A3AB] gap-3">
              <RefreshCw className="w-6 h-6 animate-spin text-[#E50914]" />
              <span className="text-sm text-center">
                {lang === 'bn'
                  ? 'সার্ভার থেকে তথ্য ও ডাউনলোড লিংক যাচাই করা হচ্ছে...'
                  : 'Probing primary server and authorized twins...'}
              </span>
            </div>
          ) : error && !data ? (
            <div className="p-5 rounded-xl bg-[#0F0F12] border border-[#26262C] text-center space-y-3">
              <AlertTriangle className="w-7 h-7 text-[#FF5A5F] mx-auto" />
              <p className="text-sm text-[#F2F2F3]">{error}</p>
              <button
                type="button"
                onClick={() => loadResolved()}
                className="min-h-[44px] px-5 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-sm font-medium text-[#F2F2F3] cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : data ? (
            <>
              {data.failoverUsed && (
                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#0F0F12] border border-[#F5B13D]/40 text-sm text-[#F5B13D]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">{t(lang, 'failoverNotice')}</span>
                    {data.failoverReason ? <span className="text-[#A3A3AB]"> ({data.failoverReason})</span> : null}
                  </div>
                </div>
              )}

              {/* Movie / Series Summary */}
              <div className="flex flex-col sm:flex-row gap-4 sm:gap-5">
                <PosterFrame
                  src={data.item.poster || item.poster}
                  alt={data.item.name || data.item.title}
                  className="w-28 sm:w-36 aspect-[2/3] rounded-xl shrink-0 mx-auto sm:mx-0"
                />
                <div className="flex-1 min-w-0 space-y-3">
                  <div className="text-center sm:text-left">
                    <h3 className="text-lg sm:text-xl font-bold text-[#F2F2F3] leading-snug">
                      {data.item.name || data.item.title}
                    </h3>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 text-xs text-[#A3A3AB] mt-1">
                      <span>{data.item.kind.toUpperCase()}</span>
                      {data.item.year && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{data.item.year}</span>
                        </>
                      )}
                      {data.qualities.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{data.qualities.join(' / ')}</span>
                        </>
                      )}
                      {data.languages.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{data.languages.join(', ')}</span>
                        </>
                      )}
                      {data.dubInfo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{data.dubInfo}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {data.synopsis && (
                    <p className="text-sm text-[#A3A3AB] line-clamp-3 leading-relaxed">{data.synopsis}</p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
                    <div>
                      <span className="text-[#7C7C88]">{t(lang, 'subtitles')}: </span>
                      <span className="text-[#F2F2F3]">
                        {data.subtitles.length > 0 ? data.subtitles.join(', ') : t(lang, 'notReported')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#7C7C88]">{t(lang, 'serverSelection')}: </span>
                      <span className="text-[#F2F2F3] font-medium">
                        {selectedSrc === 'all' ? t(lang, 'allServers') : selectedSrc.toUpperCase()}
                      </span>
                    </div>
                  </div>

                  {/* Server Switcher */}
                  {data.alternatives.length > 0 && (
                    <div className="pt-1">
                      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
                        <button
                          type="button"
                          onClick={() => setSelectedSrc('all')}
                          className={`min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            selectedSrc === 'all'
                              ? 'bg-[#E50914] border-[#E50914] text-white'
                              : 'bg-[#0F0F12] border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
                          }`}
                        >
                          {t(lang, 'allServers')} ({data.alternatives.length})
                        </button>
                        {data.alternatives.map((alt) => (
                          <button
                            key={alt.src}
                            type="button"
                            onClick={() => setSelectedSrc(alt.src)}
                            className={`min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              selectedSrc === alt.src
                                ? 'bg-[#E50914] border-[#E50914] text-white'
                                : 'bg-[#0F0F12] border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
                            }`}
                          >
                            {alt.src.toUpperCase()} · {alt.serverName}
                            {alt.hasDownloads ? ' · DL' : ''}
                            {alt.hasStreams ? ' · Stream' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Generate Tokenized Download Link Box */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[#0F0F12] border border-[#26262C] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#F2F2F3]">
                    <Link2 className="w-4 h-4 text-[#E50914]" />
                    <span>{t(lang, 'generateLink')}</span>
                  </div>
                  <span className="text-xs font-mono text-[#A3A3AB]">HMAC-SHA256</span>
                </div>

                <div className="space-y-2">
                  <div className="text-xs text-[#A3A3AB]">{t(lang, 'expiryLabel')}</div>
                  <div className="flex flex-wrap gap-2">
                    {TTL_OPTIONS.map((opt) => (
                      <button
                        key={opt.sec}
                        type="button"
                        onClick={() => setTtlSec(opt.sec)}
                        className={`min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                          ttlSec === opt.sec
                            ? 'bg-[#26262C] border-[#E50914] text-[#F2F2F3]'
                            : 'bg-[#17171B] border-[#26262C] text-[#A3A3AB] hover:text-[#F2F2F3]'
                        }`}
                      >
                        {t(lang, opt.labelKey)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <label className="inline-flex items-center gap-2.5 text-xs text-[#C8C8D0] cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={allowShare}
                      onChange={(e) => setAllowShare(e.target.checked)}
                      className="accent-[#E50914] w-4 h-4 rounded shrink-0"
                    />
                    <span>{t(lang, 'allowShareLabel')}</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={generating}
                    className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {generating ? '...' : t(lang, 'generateLink')}
                  </button>
                </div>

                {generated && (
                  <div className="pt-3.5 border-t border-[#26262C] space-y-3">
                    <div className="flex items-center gap-2 text-xs text-[#2FBF71] font-medium">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {t(lang, 'linkReady')} · ID: <span className="font-mono">{generated.link_id}</span>
                      </span>
                    </div>
                    <input
                      readOnly
                      value={fullUrl}
                      className="w-full min-h-[42px] bg-[#17171B] border border-[#26262C] rounded-xl px-3.5 text-xs font-mono text-[#F2F2F3] outline-none"
                    />
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-xs font-semibold text-[#F2F2F3] cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? t(lang, 'copied') : t(lang, 'copyLink')}
                      </button>
                      <button
                        type="button"
                        onClick={handleShare}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-xs font-semibold text-[#F2F2F3] cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        {t(lang, 'shareLink')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenDownloadPage(generated.link_id, generated.token || '')}
                        className="col-span-2 sm:col-span-1 sm:ml-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {t(lang, 'openDownloadPage')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* My Video Player & Iframe Embed Box */}
              {(() => {
                const embedParams = new URLSearchParams({
                  src: data.resolvedSrc || item.src,
                  id: data.item.id || item.id,
                  name: data.item.name || data.item.title || item.title,
                  year: data.item.year || item.year || '',
                  kind: data.item.kind || item.kind || 'movie',
                });
                const watchPath = `/watch?${embedParams.toString()}`;
                const watchFullUrl = `${window.location.origin}${watchPath}`;
                const iframeSnippet = `<iframe src="${watchFullUrl}" width="100%" height="480" frameborder="0" allowfullscreen allow="autoplay; fullscreen; picture-in-picture"></iframe>`;
                return (
                  <div className="p-4 sm:p-5 rounded-2xl bg-[#0F0F12] border border-[#26262C] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#F2F2F3]">
                        <Play className="w-4 h-4 text-[#E50914]" />
                        <span>{t(lang, 'embedPlayer')}</span>
                      </div>
                      <a
                        href={watchPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-white" />
                        {t(lang, 'playInMyPlayer')}
                      </a>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        readOnly
                        value={iframeSnippet}
                        className="flex-1 min-h-[40px] bg-[#17171B] border border-[#26262C] rounded-xl px-3 text-xs font-mono text-[#C8C8D0] outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(iframeSnippet);
                            setEmbedCopied(true);
                            setTimeout(() => setEmbedCopied(false), 1800);
                          } catch {
                            // ignore
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-xs font-semibold text-[#F2F2F3] cursor-pointer shrink-0"
                      >
                        {embedCopied ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
                        {embedCopied ? t(lang, 'copied') : lang === 'bn' ? 'এমবেড কপি' : 'Copy Embed'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Seasons & Episodes Quality Inspector */}
              {isSeriesView && (
                <div className="p-4 sm:p-5 rounded-2xl bg-[#0F0F12] border border-[#26262C] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-[#F2F2F3] flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#E50914]" />
                      <span>
                        {lang === 'bn' ? 'সিজন ও এপিসোড কোয়ালিটি' : 'Seasons & Episodes'}
                      </span>
                    </h4>
                    {activeSeasonInfo && (
                      <span className="text-xs text-[#A3A3AB] font-mono">
                        {activeSeasonInfo.episodeCount} {lang === 'bn' ? 'এপিসোড' : 'episodes'}
                      </span>
                    )}
                  </div>

                  {/* Season Tabs */}
                  {seasonList.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
                      {seasonList.map((se) => (
                        <button
                          key={se.season}
                          type="button"
                          onClick={() => fetchOnDemandEpisode(se.season, 1)}
                          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            selectedSeason === se.season
                              ? 'bg-[#E50914] border-[#E50914] text-white'
                              : 'bg-[#17171B] border-[#26262C] text-[#C8C8D0] hover:border-[#42424E]'
                          }`}
                        >
                          {t(lang, 'season')} {se.season}
                          {se.episodeCount > 0 ? ` (${se.episodeCount})` : ''}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Episode Numbers */}
                  {episodeNumbers.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
                      {episodeNumbers.map((epNum) => {
                        const isSelected = selectedEpisode === epNum;
                        const isCached = mergedEpisodesMap.has(`${selectedSeason}:${epNum}`);
                        return (
                          <button
                            key={epNum}
                            type="button"
                            onClick={() => fetchOnDemandEpisode(selectedSeason, epNum)}
                            className={`min-w-[44px] min-h-[36px] px-2.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer shrink-0 ${
                              isSelected
                                ? 'bg-[#26262C] border-[#E50914] text-[#F2F2F3]'
                                : isCached
                                ? 'bg-[#17171B] border-[#2FBF71]/40 text-[#C8C8D0] hover:border-[#42424E]'
                                : 'bg-[#17171B] border-[#26262C] text-[#7C7C88] hover:text-[#F2F2F3]'
                            }`}
                          >
                            E{epNum}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Selected Episode Downloads & Streams */}
                  {loadingEpKey === currentEpKey ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#A3A3AB]">
                      <RefreshCw className="w-4 h-4 animate-spin text-[#E50914]" />
                      <span>
                        {lang === 'bn'
                          ? `সিজন ${selectedSeason} এপিসোড ${selectedEpisode} লোড হচ্ছে...`
                          : `Loading Season ${selectedSeason} Episode ${selectedEpisode} qualities...`}
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#F2F2F3] flex items-center gap-1.5">
                          <Download className="w-3.5 h-3.5 text-[#E50914]" />
                          <span>
                            S{String(selectedSeason).padStart(2, '0')}E{String(selectedEpisode).padStart(2, '0')} · {t(lang, 'downloadSection')} ({currentEpDownloads.length})
                          </span>
                        </div>
                        {currentEpDownloads.length === 0 ? (
                          <p className="text-xs text-[#7C7C88] p-3 rounded-xl bg-[#17171B] border border-[#26262C]">
                            {lang === 'bn'
                              ? 'এই এপিসোডের সরাসরি ডাউনলোড ফাইল পাওয়া যায়নি।'
                              : 'No direct download files reported for this episode on the selected server.'}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {currentEpDownloads.map((dl, idx) => (
                              <div
                                key={dl.id}
                                className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-[#17171B] border text-xs ${
                                  idx === 0 ? 'border-[#2FBF71]/40' : 'border-[#26262C]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#F2F2F3] truncate">
                                    {dl.quality} · {dl.format}
                                    {dl.language ? ` · ${dl.language}` : ''}
                                    {dl.size ? ` · ${dl.size}` : ''}
                                  </div>
                                  <div className="text-[#A3A3AB] truncate">
                                    {dl.src.toUpperCase()} · {dl.serverName} · {dl.verified ? t(lang, 'verified') : dl.verifyNote}
                                  </div>
                                </div>
                                <span className={`font-mono text-[11px] shrink-0 ${idx === 0 ? 'text-[#2FBF71] font-semibold' : 'text-[#2FBF71]'}`}>
                                  {idx === 0 ? (lang === 'bn' ? 'সেরা' : 'BEST') : dl.verified ? 'OK' : 'LINK'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#F2F2F3] flex items-center gap-1.5">
                          <Play className="w-3.5 h-3.5 text-[#A3A3AB]" />
                          <span>
                            S{String(selectedSeason).padStart(2, '0')}E{String(selectedEpisode).padStart(2, '0')} · {t(lang, 'streamSection')} ({currentEpStreams.length})
                          </span>
                        </div>
                        {currentEpStreams.length === 0 ? (
                          <p className="text-xs text-[#7C7C88] p-3 rounded-xl bg-[#17171B] border border-[#26262C]">
                            {lang === 'bn' ? 'এই এপিসোডে কোনো স্ট্রিম পাওয়া যায়নি।' : 'No streams for this episode.'}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {currentEpStreams.map((st, idx) => (
                              <div
                                key={st.id}
                                className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-[#17171B] border text-xs ${
                                  idx === 0 ? 'border-[#2FBF71]/40' : 'border-[#26262C]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#F2F2F3] truncate">
                                    {st.quality} · {st.type.toUpperCase()}
                                    {st.language ? ` · ${st.language}` : ''}
                                  </div>
                                  <div className="text-[#A3A3AB] truncate">
                                    {st.src.toUpperCase()} · {st.serverName}
                                  </div>
                                </div>
                                <span className={`text-[11px] shrink-0 ${idx === 0 ? 'text-[#2FBF71] font-semibold' : 'text-[#A3A3AB]'}`}>
                                  {idx === 0 ? (lang === 'bn' ? 'সেরা' : 'BEST') : st.type === 'mp4' ? 'MP4' : 'STREAM'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Preview of Top-Level / Movie / Season-Pack Downloads & Streams */}
              {(!isSeriesView || activeDownloads.length > 0 || activeStreams.length > 0 || data.appHandoff) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2.5">
                    <h4 className="text-sm font-semibold text-[#F2F2F3] flex items-center gap-2">
                      <Download className="w-4 h-4 text-[#E50914]" />
                      {isSeriesView
                        ? `${lang === 'bn' ? 'সিজন প্যাক / শীর্ষ ডাউনলোড' : 'Season Pack / Top Downloads'} (${activeDownloads.length})`
                        : `${t(lang, 'downloadSection')} (${activeDownloads.length})`}
                    </h4>
                    {activeDownloads.length === 0 ? (
                      <p className="text-xs text-[#A3A3AB] p-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] leading-relaxed">
                        {t(lang, 'noDownloadNotice')}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activeDownloads.map((dl, idx) => (
                          <div
                            key={dl.id}
                            className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0F0F12] border text-xs ${
                              idx === 0 ? 'border-[#2FBF71]/40' : 'border-[#26262C]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#F2F2F3] truncate">
                                {dl.quality} · {dl.format}
                                {dl.language ? ` · ${dl.language}` : ''}
                                {dl.size ? ` · ${dl.size}` : ''}
                              </div>
                              <div className="text-[#A3A3AB] truncate">
                                {dl.src.toUpperCase()} · {dl.serverName} · {dl.verified ? t(lang, 'verified') : dl.verifyNote}
                              </div>
                            </div>
                            <span className={`font-mono text-[11px] shrink-0 ${idx === 0 ? 'text-[#2FBF71] font-semibold' : 'text-[#2FBF71]'}`}>
                              {idx === 0 ? (lang === 'bn' ? 'সেরা' : 'BEST') : dl.verified ? 'OK' : 'LINK'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <h4 className="text-sm font-semibold text-[#F2F2F3] flex items-center gap-2">
                      <Play className="w-4 h-4 text-[#A3A3AB]" />
                      {t(lang, 'streamSection')} ({activeStreams.length})
                    </h4>
                    {activeStreams.length === 0 && !data.appHandoff ? (
                      <p className="text-xs text-[#A3A3AB] p-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] leading-relaxed">
                        {t(lang, 'hlsStreamNotice')}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {data.appHandoff && (
                          <div className="p-3 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs text-[#C8C8D0]">
                            <div className="font-semibold text-[#F2F2F3]">{data.appHandoff.provider}</div>
                            <div className="text-[#A3A3AB] mt-0.5">{t(lang, 'appOnlyNotice')}</div>
                          </div>
                        )}
                        {activeStreams.map((st, idx) => (
                          <div
                            key={st.id}
                            className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0F0F12] border text-xs ${
                              idx === 0 ? 'border-[#2FBF71]/40' : 'border-[#26262C]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#F2F2F3] truncate">
                                {st.quality} · {st.type.toUpperCase()}
                                {st.language ? ` · ${st.language}` : ''}
                              </div>
                              <div className="text-[#A3A3AB] truncate">
                                {st.src.toUpperCase()} · {st.serverName}
                              </div>
                            </div>
                            <span className={`text-[11px] shrink-0 ${idx === 0 ? 'text-[#2FBF71] font-semibold' : 'text-[#A3A3AB]'}`}>
                              {idx === 0 ? (lang === 'bn' ? 'সেরা' : 'BEST') : st.type === 'mp4' ? 'MP4' : 'STREAM'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
