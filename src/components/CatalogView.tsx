import { useEffect, useState } from 'react';
import { Search, Link2, Film, ArrowRight } from 'lucide-react';
import type { LangCode, MediaItem, ServerId } from '../types/cinedor';
import { t } from '../i18n/translations';
import { PosterFrame } from './PosterFrame';
import { buildCatalogUrl, fetchFastJson, peekCached, prefetchJson, prefetchResolve } from '../lib/fastApi';

interface CatalogViewProps {
  lang: LangCode;
  mode: 'catalog' | 'generator';
  onSelectItem: (item: MediaItem) => void;
}

const CATEGORIES = [
  { id: 'new', key: 'catAll' },
  { id: 'movies', key: 'catMovies' },
  { id: 'series', key: 'catSeries' },
  { id: 'anime', key: 'catAnime' },
  { id: 'bangla', key: 'catBangla' },
  { id: 'korean', key: 'catKorean' },
  { id: 'hindi', key: 'catHindi' },
  { id: 'south', key: 'catSouth' },
  { id: 'hollywood', key: 'catHollywood' },
];

const SERVER_FILTERS: Array<{ id: 'all' | 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 'rt'; label: string }> = [
  { id: 'all', label: 'All Servers' },
  { id: 's1', label: 'S1 · MovieBox' },
  { id: 's2', label: 'S2 · Cinedor 2' },
  { id: 's3', label: 'S3 · BDHD' },
  { id: 's4', label: 'S4 · MovieNestBD' },
  { id: 's5', label: 'S5 · FilmSoo' },
  { id: 's6', label: 'S6 · MovieHubBD' },
  { id: 'rt', label: 'RT · Embed' },
];

export function CatalogView({ lang, mode, onSelectItem }: CatalogViewProps) {
  const initialHomeUrl = buildCatalogUrl('new', 'all');
  const initialHome = peekCached<any>(initialHomeUrl);
  const initialItems: MediaItem[] = initialHome?.sections?.[0]?.items || [];

  const [cat, setCat] = useState('new');
  const [serverFilter, setServerFilter] = useState<'all' | 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 'rt'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<MediaItem[]>(initialItems);
  const [loading, setLoading] = useState(initialItems.length === 0);
  const [activeSearch, setActiveSearch] = useState('');

  // Manual Direct Source Resolver state
  const [manualSrc, setManualSrc] = useState<ServerId>('s2');
  const [manualId, setManualId] = useState('');
  const [manualTitle, setManualTitle] = useState('');

  const extractCatalogItems = (targetCat: string, json: any): MediaItem[] =>
    targetCat === 'new' ? json?.sections?.[0]?.items || [] : json?.items || [];

  const loadCategory = async (targetCat: string, targetSrc: 'all' | 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 'rt') => {
    setActiveSearch('');
    const url = buildCatalogUrl(targetCat, targetSrc);
    const cached = peekCached<any>(url);
    if (cached) {
      setItems(extractCatalogItems(targetCat, cached));
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const json = await fetchFastJson<any>(url, {
        freshMs: 2 * 60 * 1000,
        onUpdate: (fresh) => {
          setItems(extractCatalogItems(targetCat, fresh));
        },
      });
      setItems(extractCatalogItems(targetCat, json));
    } catch {
      if (!cached) setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      loadCategory(cat, serverFilter);
      return;
    }
    setActiveSearch(q);
    const srcParam = serverFilter !== 'all' ? `&src=${encodeURIComponent(serverFilter)}` : '';
    const url = `/api/u/search?q=${encodeURIComponent(q)}${srcParam}`;
    const cached = peekCached<any>(url);
    if (cached) {
      setItems(cached.items || []);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const json = await fetchFastJson<any>(url, {
        freshMs: 90 * 1000,
        onUpdate: (fresh) => setItems(fresh.items || []),
      });
      setItems(json.items || []);
    } catch {
      if (!cached) setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeSearch) {
      const runFilteredSearch = async () => {
        const srcParam = serverFilter !== 'all' ? `&src=${encodeURIComponent(serverFilter)}` : '';
        const url = `/api/u/search?q=${encodeURIComponent(activeSearch)}${srcParam}`;
        const cached = peekCached<any>(url);
        if (cached) {
          setItems(cached.items || []);
          setLoading(false);
        } else {
          setLoading(true);
        }
        try {
          const json = await fetchFastJson<any>(url, {
            freshMs: 90 * 1000,
            onUpdate: (fresh) => setItems(fresh.items || []),
          });
          setItems(json.items || []);
        } catch {
          if (!cached) setItems([]);
        } finally {
          setLoading(false);
        }
      };
      runFilteredSearch();
    } else {
      loadCategory(cat, serverFilter);
    }
  }, [cat, serverFilter]);

  // Silently prefetch top categories once catalog is rendered
  useEffect(() => {
    const timer = setTimeout(() => {
      prefetchJson(buildCatalogUrl('movies', 'all'));
      prefetchJson(buildCatalogUrl('series', 'all'));
      prefetchJson(buildCatalogUrl('anime', 'all'));
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  const handleManualResolve = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualId.trim()) return;
    onSelectItem({
      src: manualSrc,
      id: manualId.trim(),
      path: manualId.trim(),
      title: manualTitle.trim() || manualId.trim(),
      name: manualTitle.trim() || manualId.trim(),
      year: '',
      poster: '',
      kind: 'movie',
      lang: '',
      dub: false,
    });
  };

  const spotlight =
    mode === 'catalog' && !activeSearch && !loading && items.length > 0
      ? items.find((x) => Boolean(x.poster)) || items[0]
      : null;

  const serverCounts: Record<string, number> = {};
  for (const it of items) {
    const srcs = new Set<string>([it.src, ...(it.also || []).map((a) => a.src)]);
    for (const s of srcs) {
      serverCounts[s] = (serverCounts[s] || 0) + 1;
    }
  }
  const serverBreakdown = (['s2', 's5', 's6', 's4', 's3', 'rt', 's1'] as const)
    .filter((s) => (serverCounts[s] || 0) > 0)
    .map((s) => `${s.toUpperCase()}: ${serverCounts[s]}`)
    .join(' · ');

  const getItemServerLabel = (it: MediaItem) => {
    const list = [it.src, ...(it.also || []).map((a) => a.src)];
    return [...new Set(list)].map((s) => s.toUpperCase()).join(' · ');
  };

  return (
    <div className="space-y-6">
      {/* Direct Link Generator Panel (shown prominently in generator mode) */}
      {mode === 'generator' && (
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Link2 className="w-5 h-5 text-[#E50914] shrink-0" />
            <h1 className="text-lg sm:text-xl font-bold text-[#F2F2F3]">
              {lang === 'bn' ? 'সেন্ট্রাল ডাউনলোড লিংক জেনারেটর' : 'Centralized Download Link Generator'}
            </h1>
          </div>
          <p className="text-sm text-[#A3A3AB] leading-relaxed">
            {lang === 'bn'
              ? 'যেকোনো সার্ভারের (s1, s2, s3, s4, s5, s6, rt) আইডি দিয়ে সরাসরি যাচাই করুন অথবা নিচের তালিকা থেকে মুভি/সিরিজ নির্বাচন করুন।'
              : 'Resolve any item directly by Server + Source ID, or pick any title from the multi-server catalog below to generate a tokenized CINEDOR download page.'}
          </p>
          <form onSubmit={handleManualResolve} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <select
              value={manualSrc}
              onChange={(e) => setManualSrc(e.target.value as ServerId)}
              className="sm:col-span-2 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
            >
              <option value="s2">s2 · Cinedor 2</option>
              <option value="s3">s3 · Cinedor 3</option>
              <option value="s4">s4 · MovieNestBD</option>
              <option value="s5">s5 · FilmSoo</option>
              <option value="s6">s6 · MovieHubBD</option>
              <option value="rt">rt · Embed</option>
              <option value="s1">s1 · MovieBox</option>
            </select>
            <input
              type="text"
              value={manualId}
              onChange={(e) => setManualId(e.target.value)}
              placeholder="Source ID / path (e.g. /movie/... or 12345)"
              required
              className="sm:col-span-5 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] placeholder:text-[#7C7C88] outline-none focus:border-[#E50914]"
            />
            <input
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder={lang === 'bn' ? 'টাইটেল (ঐচ্ছিক)' : 'Title hint (optional, for twin matching)'}
              className="sm:col-span-3 min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] placeholder:text-[#7C7C88] outline-none focus:border-[#E50914]"
            />
            <button
              type="submit"
              className="sm:col-span-2 min-h-[44px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {lang === 'bn' ? 'পরীক্ষা করুন' : 'Inspect'}
            </button>
          </form>
        </div>
      )}

      {/* Search & Category Filters */}
      <div className="space-y-3.5">
        <form onSubmit={runSearch} className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#7C7C88] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="w-full min-h-[44px] bg-[#17171B] border border-[#26262C] rounded-xl pl-10 pr-4 text-base sm:text-sm text-[#F2F2F3] placeholder:text-[#7C7C88] outline-none focus:border-[#E50914]"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(lang, 'searchBtn')}
          </button>
        </form>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onMouseEnter={() => prefetchJson(buildCatalogUrl(c.id, serverFilter))}
              onTouchStart={() => prefetchJson(buildCatalogUrl(c.id, serverFilter))}
              onClick={() => {
                setSearchQuery('');
                setActiveSearch('');
                setCat(c.id);
              }}
              className={`min-h-[40px] sm:min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                !activeSearch && cat === c.id
                  ? 'bg-[#E50914] text-white'
                  : 'bg-[#17171B] border border-[#26262C] text-[#A3A3AB] hover:text-[#F2F2F3] hover:border-[#3A3A44]'
              }`}
            >
              {t(lang, c.key)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {SERVER_FILTERS.map((sf) => (
            <button
              key={sf.id}
              type="button"
              onMouseEnter={() => !activeSearch && prefetchJson(buildCatalogUrl(cat, sf.id))}
              onTouchStart={() => !activeSearch && prefetchJson(buildCatalogUrl(cat, sf.id))}
              onClick={() => setServerFilter(sf.id)}
              className={`min-h-[38px] sm:min-h-[32px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                serverFilter === sf.id
                  ? 'bg-[#26262C] border-[#E50914] text-[#F2F2F3]'
                  : 'bg-[#0F0F12] border-[#26262C] text-[#A3A3AB] hover:text-[#F2F2F3]'
              }`}
            >
              {sf.id === 'all' ? t(lang, 'allServers') : sf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Real-Data Spotlight Hero (from live upstream catalog, never fabricated) */}
      {spotlight && (
        <div className="relative overflow-hidden rounded-2xl border border-[#26262C] bg-[#141418]">
          {spotlight.poster && (
            <img
              src={spotlight.poster}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-25 blur-2xl scale-110 pointer-events-none"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B0B0D] via-[#0B0B0D]/85 to-[#0B0B0D]/55 pointer-events-none" />
          <div className="relative z-10 p-4 sm:p-6 flex items-center gap-4 sm:gap-6">
            <PosterFrame
              src={spotlight.poster}
              alt={spotlight.name || spotlight.title}
              priority
              className="w-24 sm:w-32 aspect-[2/3] rounded-xl shrink-0 shadow-2xl ring-1 ring-white/10"
            />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="text-xs font-mono text-[#A3A3AB] truncate">
                CINEDOR · {spotlight.kind.toUpperCase()}
                {spotlight.year ? ` · ${spotlight.year}` : ''}
                {spotlight.lang ? ` · ${spotlight.lang}` : ''}
                {` · ${getItemServerLabel(spotlight)}`}
              </div>
              <h1 className="text-lg sm:text-2xl md:text-3xl font-extrabold text-[#F2F2F3] leading-tight line-clamp-2 text-balance">
                {spotlight.name || spotlight.title}
              </h1>
              <div className="pt-1">
                <button
                  type="button"
                  onMouseEnter={() => prefetchResolve(spotlight)}
                  onTouchStart={() => prefetchResolve(spotlight)}
                  onClick={() => onSelectItem(spotlight)}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 sm:px-5 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <span>{t(lang, 'resolveTitle')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A3A3AB]">
        <span className="font-medium text-[#C8C8D0]">
          {activeSearch
            ? `${lang === 'bn' ? 'অনুসন্ধান ফলাফল' : 'Search results for'} "${activeSearch}"`
            : t(lang, CATEGORIES.find((c) => c.id === cat)?.key || 'catAll')}
        </span>
        <span className="font-mono tabular-nums">
          {items.length} titles{serverBreakdown ? ` (${serverBreakdown})` : ''}
        </span>
      </div>

      {/* Media Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="space-y-2 animate-pulse">
              <div className="aspect-[2/3] rounded-xl bg-[#17171B] border border-[#26262C]" />
              <div className="h-4 w-3/4 rounded bg-[#17171B]" />
              <div className="h-3 w-1/2 rounded bg-[#17171B]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl py-16 px-6 text-center space-y-2">
          <Film className="w-8 h-8 text-[#5B5B66] mx-auto" />
          <p className="text-sm font-medium text-[#F2F2F3]">
            {lang === 'bn' ? 'কোনো কনটেন্ট পাওয়া যায়নি' : 'No titles returned from active servers'}
          </p>
          <p className="text-xs text-[#A3A3AB]">
            {lang === 'bn' ? 'অন্য কীওয়ার্ড দিয়ে চেষ্টা করুন।' : 'Try another search query or check Server Matrix.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
          {items.map((item, idx) => (
            <button
              key={`${item.src}:${item.id}`}
              type="button"
              onMouseEnter={() => prefetchResolve(item)}
              onTouchStart={() => prefetchResolve(item)}
              onClick={() => onSelectItem(item)}
              className="group text-left bg-[#17171B] border border-[#26262C] hover:border-[#E50914] hover:-translate-y-0.5 rounded-xl overflow-hidden transition-all duration-200 cursor-pointer flex flex-col"
            >
              <div className="relative aspect-[2/3] w-full overflow-hidden">
                <PosterFrame
                  src={item.poster}
                  alt={item.name || item.title}
                  priority={idx < 6}
                  className="w-full h-full border-0 group-hover:scale-[1.03] transition-transform duration-300"
                />
                <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0B0B0D]/90 via-[#0B0B0D]/40 to-transparent pointer-events-none" />
                <span className="absolute bottom-2 left-2.5 right-2.5 truncate text-[11px] font-mono font-semibold text-[#F2F2F3] drop-shadow">
                  {getItemServerLabel(item)}
                  {item.year ? ` · ${item.year}` : ''}
                </span>
              </div>
              <div className="p-2.5 sm:p-3 space-y-1 flex-1 flex flex-col justify-between">
                <div className="text-xs sm:text-sm font-semibold text-[#F2F2F3] line-clamp-2 leading-snug">
                  {item.name || item.title}
                </div>
                <div className="text-[11px] text-[#A3A3AB] truncate font-mono tabular-nums pt-0.5">
                  {item.kind.toUpperCase()}
                  {item.lang ? ` · ${item.lang}` : ''}
                  {item.dub ? ' · Dub' : ''}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
