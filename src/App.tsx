import { useEffect, useState } from 'react';
import { BookOpen, Film, Link2, Server, Shield } from 'lucide-react';
import type { LangCode, MediaItem, ServerHealthRecord } from './types/cinedor';
import { t } from './i18n/translations';
import { CatalogView } from './components/CatalogView';
import { ServerMatrixView } from './components/ServerMatrixView';
import { AdminDashboard } from './components/AdminDashboard';
import { MediaResolveModal } from './components/MediaResolveModal';
import { BrandedDownloadPage } from './components/BrandedDownloadPage';
import { ApiGuideView } from './components/ApiGuideView';
import { WatchPage } from './components/WatchPage';
import { fetchFastJson, peekCached, prefetchJson } from './lib/fastApi';

type ActiveRoute =
  | { view: 'catalog' }
  | { view: 'generator' }
  | { view: 'servers' }
  | { view: 'api' }
  | { view: 'admin' }
  | { view: 'watch' }
  | { view: 'download'; linkId: string; token: string };

function parseInitialRoute(): ActiveRoute {
  const path = window.location.pathname;
  if (path.startsWith('/d/')) {
    const linkId = path.slice(3).split('/')[0];
    const token = new URLSearchParams(window.location.search).get('token') || '';
    if (linkId) return { view: 'download', linkId, token };
  }
  if (path === '/admin' || path.startsWith('/admin/')) {
    return { view: 'admin' };
  }
  if (path === '/servers') {
    return { view: 'servers' };
  }
  if (path === '/api-guide') {
    return { view: 'api' };
  }
  if (path === '/generator') {
    return { view: 'generator' };
  }
  if (path === '/watch') {
    return { view: 'watch' };
  }
  return { view: 'catalog' };
}

export default function App() {
  const [lang, setLang] = useState<LangCode>('en');
  const [route, setRoute] = useState<ActiveRoute>(parseInitialRoute);
  const [selectedItem, setSelectedItem] = useState<MediaItem | null>(null);
  const [servers, setServers] = useState<ServerHealthRecord[]>([]);
  const [serversLoading, setServersLoading] = useState(false);

  const navigate = (next: ActiveRoute, urlPath: string) => {
    window.history.pushState({}, '', urlPath);
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onPop = () => setRoute(parseInitialRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const loadServers = async (probe = false) => {
    const url = '/api/u/servers' + (probe ? '?probe=1' : '');
    const cached = !probe ? peekCached<{ ok?: boolean; servers?: ServerHealthRecord[] }>(url) : null;
    if (cached?.ok && cached.servers) {
      setServers(cached.servers);
      setServersLoading(false);
    } else {
      setServersLoading(true);
    }
    try {
      const json = await fetchFastJson<{ ok?: boolean; servers?: ServerHealthRecord[] }>(url, {
        force: probe,
        freshMs: 60 * 1000,
        onUpdate: (fresh) => {
          if (fresh?.ok) setServers(fresh.servers || []);
        },
      });
      if (json.ok) setServers(json.servers || []);
    } catch {
      // ignore
    } finally {
      setServersLoading(false);
    }
  };

  useEffect(() => {
    if (route.view === 'servers' && servers.length === 0) {
      loadServers(false);
    }
  }, [route.view]);

  // Silently prefetch home config & server health so tab switches feel instantaneous
  useEffect(() => {
    const timer = setTimeout(() => {
      prefetchJson('/api/u/config', 60 * 1000);
      prefetchJson('/api/u/servers', 60 * 1000);
      if (route.view !== 'catalog' && route.view !== 'generator') {
        prefetchJson('/api/u/home', 2 * 60 * 1000);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  const openDownloadPage = (linkId: string, token: string) => {
    setSelectedItem(null);
    navigate(
      { view: 'download', linkId, token },
      `/d/${encodeURIComponent(linkId)}?token=${encodeURIComponent(token)}`
    );
  };

  const navItems: Array<{
    id: 'catalog' | 'generator' | 'servers' | 'api' | 'admin';
    path: string;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'catalog',
      path: '/',
      label: t(lang, 'navCatalog'),
      shortLabel: lang === 'bn' ? 'ক্যাটালগ' : 'Catalog',
      icon: <Film className="w-4 h-4" />,
    },
    {
      id: 'generator',
      path: '/generator',
      label: t(lang, 'navGenerator'),
      shortLabel: lang === 'bn' ? 'লিংক' : 'Links',
      icon: <Link2 className="w-4 h-4" />,
    },
    {
      id: 'servers',
      path: '/servers',
      label: t(lang, 'navServers'),
      shortLabel: lang === 'bn' ? 'সার্ভার' : 'Servers',
      icon: <Server className="w-4 h-4" />,
    },
    {
      id: 'api',
      path: '/api-guide',
      label: t(lang, 'navApiGuide'),
      shortLabel: lang === 'bn' ? 'গাইড' : 'API',
      icon: <BookOpen className="w-4 h-4" />,
    },
    {
      id: 'admin',
      path: '/admin',
      label: t(lang, 'navAdmin'),
      shortLabel: lang === 'bn' ? 'অ্যাডমিন' : 'Admin',
      icon: <Shield className="w-4 h-4" />,
    },
  ];

  if (route.view === 'watch') {
    return <WatchPage lang={lang} />;
  }

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-[#F2F2F3] flex flex-col">
      {/* Top Bar: single compact row on mobile (56px), full 3-zone header on desktop (64px) */}
      <header className="sticky top-0 z-40 bg-[#0B0B0D]/95 backdrop-blur-md border-b border-[#26262C]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate({ view: 'catalog' }, '/');
            }}
            className="font-display text-xl font-extrabold tracking-tight text-[#F2F2F3] whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <span>
              CINE<span className="text-[#E50914]">DOR</span>
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#A3A3AB]">
            {navItems.map((nav) => (
              <a
                key={nav.id}
                href={nav.path}
                onClick={(e) => {
                  e.preventDefault();
                  navigate({ view: nav.id }, nav.path);
                }}
                className={`hover:text-[#F2F2F3] transition-colors whitespace-nowrap shrink-0 py-1 ${
                  route.view === nav.id
                    ? 'text-[#F2F2F3] underline decoration-[#E50914] decoration-2 underline-offset-8'
                    : ''
                }`}
              >
                {nav.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'bn' : 'en'))}
              className="min-h-[40px] sm:min-h-[36px] px-4 rounded-xl bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-xs font-semibold text-[#F2F2F3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t(lang, 'langSwitch')}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content (extra bottom clearance on mobile for thumb-zone bottom bar) */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-8">
        {route.view === 'catalog' && (
          <CatalogView lang={lang} mode="catalog" onSelectItem={setSelectedItem} />
        )}
        {route.view === 'generator' && (
          <CatalogView lang={lang} mode="generator" onSelectItem={setSelectedItem} />
        )}
        {route.view === 'servers' && (
          <ServerMatrixView
            lang={lang}
            servers={servers}
            loading={serversLoading}
            onRefresh={() => loadServers(true)}
          />
        )}
        {route.view === 'api' && (
          <ApiGuideView lang={lang} onOpenDownloadPage={openDownloadPage} />
        )}
        {route.view === 'admin' && (
          <AdminDashboard lang={lang} onOpenDownloadPage={openDownloadPage} />
        )}
        {route.view === 'download' && (
          <BrandedDownloadPage
            lang={lang}
            linkId={route.linkId}
            token={route.token}
            onBack={() => navigate({ view: 'catalog' }, '/')}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#26262C] pt-6 pb-20 md:pb-6 px-4 sm:px-6 text-xs text-[#7C7C88]">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>CINEDOR Universal Download Management System</span>
          <span>Authorized Sources Only · Strict Stream & Download Separation</span>
        </div>
      </footer>

      {/* Mobile Bottom Thumb-Zone Navigation (44px+ targets, compact 56px height) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#0B0B0D]/95 backdrop-blur-md border-t border-[#26262C] grid grid-cols-5"
      >
        {navItems.map((nav) => {
          const active = route.view === nav.id;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => navigate({ view: nav.id }, nav.path)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[#F2F2F3]' : 'text-[#7C7C88] hover:text-[#C8C8D0]'
              }`}
            >
              <span className={active ? 'text-[#E50914]' : ''}>{nav.icon}</span>
              <span className="truncate max-w-[76px]">{nav.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Inspection & Link Generator Sheet */}
      {selectedItem && (
        <MediaResolveModal
          lang={lang}
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onOpenDownloadPage={openDownloadPage}
        />
      )}
    </div>
  );
}
