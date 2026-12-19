import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, ShieldAlert } from 'lucide-react';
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
import { fetchFastJson, peekCached } from '../lib/fastApi';

interface WatchPageProps {
  lang?: LangCode;
}

export function WatchPage({ lang = 'en' }: WatchPageProps) {
  const [config, setConfig] = useState<RemoteConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('CINEDOR Player');
  const [poster, setPoster] = useState('');
  const [streams, setStreams] = useState<StreamOption[]>([]);
  const [downloads, setDownloads] = useState<DownloadOption[]>([]);
  const [seasons, setSeasons] = useState<SeasonSummary[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeGroup[]>([]);
  const [activeSeason, setActiveSeason] = useState<number>(1);
  const [activeEpisode, setActiveEpisode] = useState<number>(1);

  const params = new URLSearchParams(window.location.search);
  const directUrl = params.get('url') || '';
  const directTitle = params.get('title') || '';
  const directPoster = params.get('poster') || '';
  const srcParam = (params.get('src') || 's1') as ServerId;
  const idParam = params.get('id') || '';
  const nameParam = params.get('name') || '';
  const yearParam = params.get('year') || '';
  const kindParam = params.get('kind') || 'movie';
  const seParam = Number(params.get('se') || '0');
  const epParam = Number(params.get('ep') || '0');

  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const fetchEpisode = async (season: number, episode: number, baseName: string) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        src: srcParam,
        id: idParam,
        se: String(season),
        ep: String(episode),
        name: baseName,
      });
      const res = await fetch(`/api/u/episode?${qs.toString()}`);
      const json = await res.json();
      if (!json.ok) {
        setError(json.error || 'Episode streams unavailable');
        return;
      }
      setActiveSeason(season);
      setActiveEpisode(episode);
      setStreams(json.episode?.streams || json.streams || []);
      setDownloads(json.episode?.downloads || json.downloads || []);
      const url = new URL(window.location.href);
      url.searchParams.set('se', String(season));
      url.searchParams.set('ep', String(episode));
      window.history.replaceState({}, '', url.toString());
    } catch {
      setError(lang === 'bn' ? 'এপিসোড লোড হয়নি।' : 'Failed to load episode streams.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      setLoading(true);
      setError('');

      // 1. Kick off Remote Config & Resolve in parallel (no waterfall!)
      const cfgPromise = fetchFastJson<RemoteConfig>('/api/u/config', { freshMs: 60 * 1000 }).catch(
        () => null
      );
      const resolveQs = idParam
        ? new URLSearchParams({
            src: srcParam,
            id: idParam,
            name: nameParam,
            year: yearParam,
            kind: kindParam,
          })
        : null;
      const resolveUrl = resolveQs ? `/api/u/resolve?${resolveQs.toString()}` : '';
      const cachedCfg = peekCached<RemoteConfig>('/api/u/config');
      if (cachedCfg?.player && !cancelled) setConfig(cachedCfg);

      const resolvePromise =
        !directUrl && resolveUrl
          ? fetchFastJson<UniversalMediaPayload & { error?: string }>(resolveUrl, {
              freshMs: 3 * 60 * 1000,
              persist: false,
            }).catch(() => null)
          : Promise.resolve(null);

      const remoteCfg = await cfgPromise;
      if (remoteCfg && remoteCfg.player && !cancelled) {
        setConfig(remoteCfg);
      }

      if (cancelled) return;

      if (remoteCfg?.maintenanceMode) {
        setError(remoteCfg.maintenanceMessage || 'Player is temporarily under maintenance.');
        setLoading(false);
        return;
      }

      if (remoteCfg?.player?.allowIframeEmbed === false && isInIframe) {
        setError('Iframe embedding is disabled by the administrator.');
        setLoading(false);
        return;
      }

      // 2. Direct URL mode (?url=...)
      if (directUrl) {
        const isHls = /\.m3u8(\?|$)/i.test(directUrl);
        setTitle(directTitle || remoteCfg?.player?.brandName || 'CINEDOR Player');
        setPoster(directPoster);
        setStreams([
          {
            id: 'direct-1',
            src: srcParam,
            serverName: 'Direct Stream',
            label: isHls ? 'HLS Stream' : 'Direct MP4',
            type: isHls ? 'hls' : 'mp4',
            quality: 'HD',
            language: '',
            url: directUrl,
          },
        ]);
        setDownloads(
          isHls
            ? []
            : [
                {
                  id: 'direct-dl-1',
                  src: srcParam,
                  serverName: 'Direct File',
                  label: 'Direct MP4',
                  quality: 'HD',
                  format: 'MP4',
                  size: '',
                  language: '',
                  dub: false,
                  subtitles: [],
                  url: directUrl,
                  verified: true,
                  verifyNote: '',
                },
              ]
        );
        setLoading(false);
        return;
      }

      // 3. Resolve mode (?src=&id=...)
      if (!idParam) {
        setError(
          lang === 'bn'
            ? 'কোনো ভিডিও আইডি বা URL পাওয়া যায়নি।'
            : 'Missing video id or direct url parameter.'
        );
        setLoading(false);
        return;
      }

      try {
        const data = await resolvePromise;
        if (cancelled) return;
        if (!data || !data.ok) {
          setError(data?.error || 'Title could not be resolved.');
          setLoading(false);
          return;
        }
        const resolvedTitle = data.item?.name || data.item?.title || nameParam || idParam;
        setTitle(resolvedTitle);
        setPoster(data.item?.poster || '');
        setSeasons(data.seasons || []);
        setEpisodes(data.episodes || []);

        if (seParam > 0 && epParam > 0) {
          const matched = (data.episodes || []).find(
            (e) => e.season === seParam && e.episode === epParam
          );
          if (matched && (matched.streams.length > 0 || matched.downloads.length > 0)) {
            setActiveSeason(seParam);
            setActiveEpisode(epParam);
            setStreams(matched.streams);
            setDownloads(matched.downloads);
            setLoading(false);
            return;
          }
          await fetchEpisode(seParam, epParam, resolvedTitle);
          return;
        }

        const topStreams = data.streamOptions || [];
        const firstEp = (data.episodes || [])[0];
        if (firstEp && firstEp.streams && firstEp.streams.length > topStreams.length) {
          setActiveSeason(firstEp.season);
          setActiveEpisode(firstEp.episode);
          setStreams(firstEp.streams);
          setDownloads(firstEp.downloads?.length ? firstEp.downloads : data.downloadOptions || []);
        } else if (topStreams.length > 0 || (data.downloadOptions || []).length > 0) {
          setStreams(topStreams);
          setDownloads(data.downloadOptions || []);
        } else if (firstEp) {
          setActiveSeason(firstEp.season);
          setActiveEpisode(firstEp.episode);
          setStreams(firstEp.streams || []);
          setDownloads(firstEp.downloads || []);
        } else {
          setStreams([]);
          setDownloads([]);
        }
      } catch {
        if (!cancelled) {
          setError(
            lang === 'bn'
              ? 'ভিডিও তথ্য লোড করতে সমস্যা হয়েছে।'
              : 'Failed to resolve media streams.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [directUrl, srcParam, idParam]);

  useEffect(() => {
    document.title = `${title} — ${config?.player?.brandName || 'CINEDOR'}`;
  }, [title, config?.player?.brandName]);

  if (loading) {
    return (
      <div className="min-h-screen w-full bg-black text-[#F2F2F3] flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-8 h-8 animate-spin text-[#E50914]" />
        <span className="text-xs font-medium text-[#A3A3AB]">
          {lang === 'bn' ? 'প্লেয়ার প্রস্তুত হচ্ছে...' : 'Preparing CINEDOR Player...'}
        </span>
      </div>
    );
  }

  if (error) {
    const isBlocked = /iframe|maintenance/i.test(error);
    return (
      <div className="min-h-screen w-full bg-[#0B0B0D] text-[#F2F2F3] flex flex-col items-center justify-center gap-3 p-6 text-center">
        {isBlocked ? (
          <ShieldAlert className="w-9 h-9 text-[#F5B13D]" />
        ) : (
          <AlertTriangle className="w-9 h-9 text-[#FF5A5F]" />
        )}
        <h1 className="text-base font-bold text-[#F2F2F3]">
          {config?.player?.brandName || 'CINEDOR'} Player
        </h1>
        <p className="text-sm text-[#A3A3AB] max-w-md">{error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-black overflow-hidden">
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
        fullscreenLayout
        lang={lang}
        onSelectEpisode={
          idParam && !directUrl ? (se, ep) => fetchEpisode(se, ep, title) : undefined
        }
      />
    </div>
  );
}
