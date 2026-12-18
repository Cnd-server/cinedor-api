import { RefreshCw, Server, AlertTriangle, CheckCircle2, Smartphone } from 'lucide-react';
import type { LangCode, ServerHealthRecord } from '../types/cinedor';
import { t } from '../i18n/translations';

interface ServerMatrixViewProps {
  lang: LangCode;
  servers: ServerHealthRecord[];
  loading: boolean;
  onRefresh: () => void;
}

export function ServerMatrixView({ lang, servers, loading, onRefresh }: ServerMatrixViewProps) {
  const statusLabel = (s: ServerHealthRecord['status']) => {
    if (s === 'online') return t(lang, 'online');
    if (s === 'degraded') return t(lang, 'degraded');
    if (s === 'app_delegated') return t(lang, 'appDelegated');
    return t(lang, 'offline');
  };

  const statusColor = (s: ServerHealthRecord['status']) => {
    if (s === 'online') return 'text-[#2FBF71]';
    if (s === 'degraded') return 'text-[#F5B13D]';
    if (s === 'app_delegated') return 'text-[#A3A3AB]';
    return 'text-[#FF5A5F]';
  };

  const statusIcon = (s: ServerHealthRecord['status']) => {
    if (s === 'online') return <CheckCircle2 className="w-4 h-4 text-[#2FBF71] shrink-0" />;
    if (s === 'app_delegated') return <Smartphone className="w-4 h-4 text-[#A3A3AB] shrink-0" />;
    if (s === 'degraded') return <AlertTriangle className="w-4 h-4 text-[#F5B13D] shrink-0" />;
    return <AlertTriangle className="w-4 h-4 text-[#FF5A5F] shrink-0" />;
  };

  const roleDesc = (role: string) => {
    switch (role) {
      case 'stream_download':
        return lang === 'bn' ? 'MP4 ডাউনলোড ও HLS স্ট্রিম' : 'MP4 Downloads & HLS Streams';
      case 'direct_download':
        return lang === 'bn' ? 'সরাসরি ১-ক্লিক ডাউনলোড' : 'Direct 1-Click File Downloads';
      case 'embed_only':
        return lang === 'bn' ? 'ওয়েব এমবেড প্লেয়ার (শুধু স্ট্রিম)' : 'Web Embed Players (Stream Only)';
      case 'app_catalog':
        return lang === 'bn' ? 'অ্যাপ প্লেব্যাক + টুইন রিজলভার' : 'Native App Playback + Twin Resolver';
      case 'live_tv':
        return lang === 'bn' ? 'লাইভ টিভি M3U প্লেলিস্ট' : 'Live TV M3U Playlists';
      default:
        return role;
    }
  };

  const noteText = (srv: ServerHealthRecord) =>
    srv.switched_off
      ? lang === 'bn'
        ? 'অ্যাডমিন দ্বারা বন্ধ করা হয়েছে'
        : 'Disabled in admin settings'
      : srv.last_error || srv.note || '—';

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#26262C] pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F2F2F3]">
            {lang === 'bn' ? 'সংযুক্ত সার্ভার স্ট্যাটাস ম্যাট্রিক্স' : 'Connected Server Status Matrix'}
          </h1>
          <p className="text-sm text-[#A3A3AB] mt-1">
            {lang === 'bn'
              ? 'সব CINEDOR সার্ভার একই ইউনিভার্সাল নিয়মে পর্যবেক্ষণ ও স্বয়ংক্রিয় ফেইলওভার দ্বারা পরিচালিত।'
              : 'All CINEDOR servers monitored under unified rules with automatic retry and twin failover.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? t(lang, 'checking') : t(lang, 'checkAllServers')}
        </button>
      </div>

      {/* Mobile Card List (no horizontal table scrolling on phones) */}
      <div className="md:hidden space-y-3">
        {servers.length === 0 ? (
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-8 text-center text-sm text-[#A3A3AB]">
            {loading ? t(lang, 'checking') : 'No server probe records yet.'}
          </div>
        ) : (
          servers.map((srv) => (
            <div key={srv.id} className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Server className="w-4 h-4 text-[#A3A3AB] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#F2F2F3] truncate">{srv.name}</div>
                    <div className="text-xs font-mono text-[#7C7C88]">{srv.id.toUpperCase()}</div>
                  </div>
                </div>
                <div className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${statusColor(srv.status)}`}>
                  {statusIcon(srv.status)}
                  <span>{statusLabel(srv.status)}</span>
                </div>
              </div>

              <div className="text-xs text-[#C8C8D0]">{roleDesc(srv.role)}</div>

              <div className="flex items-center justify-between pt-2.5 border-t border-[#26262C] text-xs font-mono tabular-nums text-[#A3A3AB]">
                <span>{srv.status === 'app_delegated' ? '—' : `${srv.ms} ms`}</span>
                <span>
                  {srv.total_checks > 0 ? `${srv.total_checks - srv.failed_checks}/${srv.total_checks} ok` : '—'}
                </span>
              </div>

              <div className="text-xs text-[#7C7C88] leading-relaxed">{noteText(srv)}</div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Data Table */}
      <div className="hidden md:block bg-[#17171B] border border-[#26262C] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#26262C] text-xs font-medium text-[#A3A3AB]">
                <th className="py-3.5 px-4">{lang === 'bn' ? 'সার্ভার' : 'Server'}</th>
                <th className="py-3.5 px-4">{lang === 'bn' ? 'ধরন' : 'Capability'}</th>
                <th className="py-3.5 px-4">{lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                <th className="py-3.5 px-4 text-right">{lang === 'bn' ? 'রেসপন্স' : 'Latency'}</th>
                <th className="py-3.5 px-4 text-right">{lang === 'bn' ? 'পরীক্ষা (সফল/মোট)' : 'Checks'}</th>
                <th className="py-3.5 px-4">{lang === 'bn' ? 'তথ্য' : 'Notes'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#26262C] text-sm">
              {servers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#A3A3AB]">
                    {loading ? t(lang, 'checking') : 'No server probe records yet.'}
                  </td>
                </tr>
              ) : (
                servers.map((srv) => (
                  <tr key={srv.id} className="hover:bg-[#1D1D23] transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <Server className="w-4 h-4 text-[#A3A3AB] shrink-0" />
                        <div>
                          <div className="font-semibold text-[#F2F2F3]">{srv.name}</div>
                          <div className="text-xs font-mono text-[#7C7C88]">{srv.id.toUpperCase()}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-[#C8C8D0]">{roleDesc(srv.role)}</td>
                    <td className="py-3.5 px-4">
                      <div className={`inline-flex items-center gap-1.5 font-medium ${statusColor(srv.status)}`}>
                        {statusIcon(srv.status)}
                        <span>{statusLabel(srv.status)}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#F2F2F3]">
                      {srv.status === 'app_delegated' ? '—' : `${srv.ms} ms`}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#A3A3AB]">
                      {srv.total_checks > 0 ? `${srv.total_checks - srv.failed_checks}/${srv.total_checks}` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#A3A3AB] max-w-xs truncate">{noteText(srv)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
