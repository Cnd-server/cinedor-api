import { useEffect, useState } from 'react';
import {
  Shield,
  Server,
  AlertOctagon,
  Link2,
  KeyRound,
  ScrollText,
  FileCode2,
  RefreshCw,
  Copy,
  Check,
  Download,
  ExternalLink,
  LogOut,
  Plus,
  Trash2,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  ApiKeyRecord,
  BrokenDownloadRecord,
  ErrorLogRecord,
  GeneratedLinkRecord,
  LangCode,
  ServerHealthRecord,
} from '../types/cinedor';
import { t } from '../i18n/translations';
import { RemoteConfigTab } from './RemoteConfigTab';

interface AdminDashboardProps {
  lang: LangCode;
  onOpenDownloadPage: (linkId: string, token: string) => void;
}

type AdminTab = 'overview' | 'config' | 'servers' | 'broken' | 'links' | 'keys' | 'logs' | 'export';

interface OverviewPayload {
  today: { requests: number; errors: number; clicks: number };
  keys: { active: number; total: number };
  links: { active: number; total: number; totalClicks: number };
  servers: { online: number; total: number; list: ServerHealthRecord[] };
  brokenDownloadsCount: number;
  errCount24h: number;
  days: Array<{ day: string; requests: number; errors: number; clicks: number; success: number; fail: number }>;
  settings: Record<string, string>;
}

interface ExportFileItem {
  name: string;
  description: string;
  content: string;
}

export function AdminDashboard({ lang, onOpenDownloadPage }: AdminDashboardProps) {
  // Admin session Bearer token kept strictly in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string>('');
  const [authChecked, setAuthChecked] = useState(false);
  const [needsClaim, setNeedsClaim] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [servers, setServers] = useState<ServerHealthRecord[]>([]);
  const [probing, setProbing] = useState(false);
  const [broken, setBroken] = useState<BrokenDownloadRecord[]>([]);
  const [links, setLinks] = useState<GeneratedLinkRecord[]>([]);
  const [linkFilter, setLinkFilter] = useState('');
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [errorLogs, setErrorLogs] = useState<ErrorLogRecord[]>([]);
  const [requestLogs, setRequestLogs] = useState<
    Array<{ id: number; at: number; kid: string; route: string; q: string; status: number; ms: number }>
  >([]);
  const [exportFiles, setExportFiles] = useState<ExportFileItem[]>([]);
  const [copiedId, setCopiedId] = useState('');

  // Create API key state
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyDays, setNewKeyDays] = useState(30);
  const [newKeyRate, setNewKeyRate] = useState('300');

  const adminFetch = async (url: string, init?: RequestInit) => {
    const headers: Record<string, string> = {
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    if (init?.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { ...init, headers, credentials: 'same-origin' });
    if (res.status === 401) {
      setAuthenticated(false);
      setAdminToken('');
    }
    return res.json();
  };

  useEffect(() => {
    fetch('/api/admin/auth/status', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => {
        setNeedsClaim(Boolean(j.needsClaim));
        setAuthenticated(Boolean(j.authenticated));
      })
      .catch(() => {})
      .finally(() => setAuthChecked(true));
  }, []);

  const loadTabData = async (targetTab: AdminTab) => {
    if (!authenticated) return;
    if (targetTab === 'overview') {
      const j = await adminFetch('/api/admin/overview');
      if (j.ok) {
        setOverview(j);
        setServers(j.servers?.list || []);
      }
    } else if (targetTab === 'servers') {
      const j = await adminFetch('/api/admin/servers');
      if (j.ok) setServers(j.servers || []);
    } else if (targetTab === 'broken') {
      const j = await adminFetch('/api/admin/broken-downloads');
      if (j.ok) setBroken(j.items || []);
    } else if (targetTab === 'links') {
      const q = linkFilter ? `?status=${encodeURIComponent(linkFilter)}` : '';
      const j = await adminFetch(`/api/admin/links${q}`);
      if (j.ok) setLinks(j.links || []);
    } else if (targetTab === 'keys') {
      const j = await adminFetch('/api/admin/keys');
      if (j.ok) setKeys(j.keys || []);
    } else if (targetTab === 'logs') {
      const j = await adminFetch('/api/admin/logs');
      if (j.ok) {
        setErrorLogs(j.errorLogs || []);
        setRequestLogs(j.requestLogs || []);
      }
    } else if (targetTab === 'export') {
      const j = await adminFetch('/api/admin/export');
      if (j.ok) setExportFiles(j.files || []);
    }
  };

  useEffect(() => {
    if (authenticated) {
      loadTabData(tab);
    }
  }, [authenticated, tab, linkFilter]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const endpoint = needsClaim ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ password: passwordInput }),
      });
      const json = await res.json();
      if (!json.ok) {
        setAuthError(json.error || 'Authentication failed');
      } else {
        setAdminToken(json.token || '');
        setNeedsClaim(false);
        setAuthenticated(true);
        setPasswordInput('');
      }
    } catch {
      setAuthError('Network error');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await adminFetch('/api/admin/auth/logout', { method: 'POST' });
    setAdminToken('');
    setAuthenticated(false);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleProbeServers = async () => {
    setProbing(true);
    try {
      const j = await adminFetch('/api/admin/servers/probe', { method: 'POST' });
      if (j.ok) setServers(j.servers || []);
    } finally {
      setProbing(false);
    }
  };

  const handleToggleServer = async (id: string, off: boolean) => {
    const j = await adminFetch('/api/admin/servers/toggle', {
      method: 'POST',
      body: JSON.stringify({ id, off }),
    });
    if (j.ok) setServers(j.servers || []);
  };

  const handleRevokeLink = async (linkId: string) => {
    const j = await adminFetch('/api/admin/links/revoke', {
      method: 'POST',
      body: JSON.stringify({ linkId }),
    });
    if (j.ok) loadTabData('links');
  };

  const handleExtendLink = async (linkId: string) => {
    const j = await adminFetch('/api/admin/links/extend', {
      method: 'POST',
      body: JSON.stringify({ linkId, addSeconds: 86400 }),
    });
    if (j.ok) loadTabData('links');
  };

  const handleMakeUnlimited = async (linkId: string) => {
    const j = await adminFetch('/api/admin/links/unlimited', {
      method: 'POST',
      body: JSON.stringify({ linkId }),
    });
    if (j.ok) loadTabData('links');
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    const j = await adminFetch('/api/admin/keys/create', {
      method: 'POST',
      body: JSON.stringify({ name: newKeyName.trim(), days: newKeyDays, rate: Number(newKeyRate) || 300 }),
    });
    if (j.ok) {
      setNewKeyName('');
      loadTabData('keys');
    }
  };

  const handleToggleKey = async (id: string, enabled: boolean) => {
    await adminFetch('/api/admin/keys/toggle', {
      method: 'POST',
      body: JSON.stringify({ id, enabled }),
    });
    loadTabData('keys');
  };

  const handleDeleteKey = async (id: string) => {
    await adminFetch('/api/admin/keys/delete', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
    loadTabData('keys');
  };

  const handleSettingChange = async (key: string, value: boolean | string) => {
    const j = await adminFetch('/api/admin/settings', {
      method: 'POST',
      body: JSON.stringify({ [key]: value }),
    });
    if (j.ok && overview) {
      setOverview({ ...overview, settings: j.settings });
    }
  };

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.split('/').pop() || filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!authChecked) {
    return (
      <div className="py-20 text-center text-sm text-[#A3A3AB]">
        Loading admin security status...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto py-10 sm:py-16">
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-6 sm:p-7 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#0F0F12] border border-[#26262C] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-[#E50914]" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#F2F2F3]">
                {needsClaim ? t(lang, 'adminClaimTitle') : t(lang, 'adminSignIn')}
              </h1>
              <p className="text-xs text-[#A3A3AB]">CINEDOR Control Console</p>
            </div>
          </div>

          {needsClaim && (
            <p className="text-xs text-[#A3A3AB] leading-relaxed bg-[#0F0F12] border border-[#26262C] rounded-xl p-3.5">
              {t(lang, 'adminClaimDesc')}
            </p>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#A3A3AB] mb-1.5">
                {t(lang, 'passwordLabel')}
              </label>
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required
                minLength={needsClaim ? 6 : 1}
                placeholder={needsClaim ? 'Minimum 6 characters' : '••••••••'}
                className="w-full min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] outline-none focus:border-[#E50914]"
              />
            </div>
            {authError && <p className="text-xs text-[#FF5A5F]">{authError}</p>}
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full min-h-[44px] rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {authSubmitting ? '...' : needsClaim ? t(lang, 'claimBtn') : t(lang, 'signInBtn')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: t(lang, 'tabOverview'), icon: <Shield className="w-4 h-4 shrink-0" /> },
    { id: 'config', label: t(lang, 'tabConfig'), icon: <SlidersHorizontal className="w-4 h-4 shrink-0" /> },
    { id: 'servers', label: t(lang, 'tabServers'), icon: <Server className="w-4 h-4 shrink-0" /> },
    { id: 'broken', label: t(lang, 'tabBroken'), icon: <AlertOctagon className="w-4 h-4 shrink-0" /> },
    { id: 'links', label: t(lang, 'tabLinks'), icon: <Link2 className="w-4 h-4 shrink-0" /> },
    { id: 'keys', label: t(lang, 'tabKeys'), icon: <KeyRound className="w-4 h-4 shrink-0" /> },
    { id: 'logs', label: t(lang, 'tabLogs'), icon: <ScrollText className="w-4 h-4 shrink-0" /> },
    { id: 'export', label: t(lang, 'tabExport'), icon: <FileCode2 className="w-4 h-4 shrink-0" /> },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 sm:gap-6 items-start">
      {/* Sidebar / Mobile Scroll Tabs */}
      <aside className="bg-[#17171B] border border-[#26262C] rounded-2xl p-3 space-y-1.5">
        <div className="px-2.5 py-2 flex items-center justify-between border-b border-[#26262C] mb-1">
          <span className="text-xs font-semibold text-[#A3A3AB] tracking-wide">ADMIN CONSOLE</span>
          <button
            type="button"
            onClick={handleLogout}
            title={t(lang, 'signOutBtn')}
            className="min-h-[36px] px-2 text-xs text-[#A3A3AB] hover:text-[#F2F2F3] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="lg:hidden">{t(lang, 'signOutBtn')}</span>
          </button>
        </div>
        <div className="flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0">
          {navItems.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setTab(n.id)}
              className={`min-h-[42px] lg:min-h-[40px] flex items-center gap-2.5 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === n.id
                  ? 'bg-[#E50914] text-white'
                  : 'text-[#A3A3AB] hover:text-[#F2F2F3] hover:bg-[#0F0F12]'
              }`}
            >
              {n.icon}
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      </aside>

      {/* Main Content */}
      <div className="space-y-5 sm:space-y-6 min-w-0">
        {tab === 'overview' && overview && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4">
                <div className="text-xs text-[#A3A3AB]">
                  {lang === 'bn' ? 'আজকের রিকোয়েস্ট' : 'Requests Today'}
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F2F2F3] mt-1">
                  {overview.today.requests}
                </div>
                <div className="text-xs text-[#7C7C88] mt-1 font-mono tabular-nums">
                  {overview.today.errors} failed
                </div>
              </div>
              <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4">
                <div className="text-xs text-[#A3A3AB]">
                  {lang === 'bn' ? 'সক্রিয় ডাউনলোড লিংক' : 'Active Links'}
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F2F2F3] mt-1">
                  {overview.links.active}
                </div>
                <div className="text-xs text-[#7C7C88] mt-1 font-mono tabular-nums">
                  {overview.links.total} total generated
                </div>
              </div>
              <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4">
                <div className="text-xs text-[#A3A3AB]">
                  {lang === 'bn' ? 'মোট ডাউনলোড ক্লিক' : 'Download Clicks'}
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F2F2F3] mt-1">
                  {overview.links.totalClicks}
                </div>
                <div className="text-xs text-[#7C7C88] mt-1 font-mono tabular-nums">
                  {overview.today.clicks} today
                </div>
              </div>
              <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4">
                <div className="text-xs text-[#A3A3AB]">
                  {lang === 'bn' ? 'সার্ভার সচল' : 'Servers Online'}
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F2F2F3] mt-1">
                  {overview.servers.online} / {overview.servers.total}
                </div>
                <div className="text-xs text-[#7C7C88] mt-1 font-mono tabular-nums">
                  {overview.brokenDownloadsCount} broken · {overview.errCount24h} errs/24h
                </div>
              </div>
            </div>

            {/* 14-day Statistics Table & Bar View */}
            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#F2F2F3]">
                  {lang === 'bn' ? 'গত ১৪ দিনের ট্রাফিক ও ডাউনলোড পরিসংখ্যান' : '14-Day Request & Download Telemetry'}
                </h2>
                <span className="text-xs text-[#A3A3AB]">Requests vs Clicks</span>
              </div>
              <div className="h-32 sm:h-36 flex items-end gap-1 sm:gap-1.5 border-b border-[#26262C] pb-1">
                {(() => {
                  const maxVal = Math.max(1, ...overview.days.map((d) => d.requests + d.clicks));
                  return overview.days.map((d) => {
                    const pct = Math.round(((d.requests + d.clicks) / maxVal) * 100);
                    return (
                      <div
                        key={d.day}
                        className="flex-1 flex flex-col items-center justify-end h-full group"
                        title={`${d.day}: ${d.requests} req, ${d.clicks} clicks`}
                      >
                        <div
                          style={{ height: `${Math.max(4, pct)}%` }}
                          className="w-full bg-[#E50914]/85 group-hover:bg-[#E50914] rounded-t transition-colors"
                        />
                      </div>
                    );
                  });
                })()}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="text-[#A3A3AB] border-b border-[#26262C]">
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 px-2 text-right">Requests</th>
                      <th className="py-2 px-2 text-right">Errors</th>
                      <th className="py-2 pl-2 text-right">DL Clicks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#26262C] font-mono tabular-nums">
                    {overview.days.slice(-7).reverse().map((d) => (
                      <tr key={d.day}>
                        <td className="py-2.5 pr-2 text-[#C8C8D0]">{d.day}</td>
                        <td className="py-2.5 px-2 text-right text-[#F2F2F3]">{d.requests}</td>
                        <td className="py-2.5 px-2 text-right text-[#FF5A5F]">{d.errors}</td>
                        <td className="py-2.5 pl-2 text-right text-[#2FBF71]">{d.clicks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Security & Expiry Settings */}
            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
              <h2 className="text-base font-bold text-[#F2F2F3]">
                {lang === 'bn' ? 'সিকিউরিটি ও লিংক এক্সপায়ারি সেটিংস' : 'Security & Link Expiry Policy'}
              </h2>
              <div className="divide-y divide-[#26262C] text-sm">
                <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="font-medium text-[#F2F2F3]">Require X-Api-Key on legacy API routes</div>
                    <div className="text-xs text-[#A3A3AB]">Blocks requests without a valid API key</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={overview.settings.require_key === '1'}
                    onChange={(e) => handleSettingChange('require_key', e.target.checked)}
                    className="accent-[#E50914] w-5 h-5 shrink-0"
                  />
                </label>
                <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="font-medium text-[#F2F2F3]">Pause entire API</div>
                    <div className="text-xs text-[#A3A3AB]">Returns HTTP 503 maintenance mode to clients</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={overview.settings.api_off === '1'}
                    onChange={(e) => handleSettingChange('api_off', e.target.checked)}
                    className="accent-[#E50914] w-5 h-5 shrink-0"
                  />
                </label>
                <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#F2F2F3]">Default Download Link Expiry</div>
                    <div className="text-xs text-[#A3A3AB]">Applied when no custom TTL is supplied</div>
                  </div>
                  <select
                    value={overview.settings.default_link_ttl_sec || '3600'}
                    onChange={(e) => handleSettingChange('default_link_ttl_sec', e.target.value)}
                    className="min-h-[42px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-sm sm:text-xs text-[#F2F2F3]"
                  >
                    <option value="900">15 Minutes</option>
                    <option value="3600">1 Hour</option>
                    <option value="21600">6 Hours</option>
                    <option value="86400">24 Hours</option>
                    <option value="604800">7 Days</option>
                    <option value="2592000">30 Days</option>
                    <option value="0">Unlimited (Never Expires)</option>
                  </select>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'config' && (
          <RemoteConfigTab lang={lang} adminFetch={adminFetch} />
        )}

        {tab === 'servers' && (
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#F2F2F3]">{t(lang, 'tabServers')}</h2>
                <p className="text-xs text-[#A3A3AB]">Toggle server availability or run live upstream checks</p>
              </div>
              <button
                type="button"
                onClick={handleProbeServers}
                disabled={probing}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
                {probing ? t(lang, 'checking') : t(lang, 'checkAllServers')}
              </button>
            </div>
            <div className="divide-y divide-[#26262C]">
              {servers.map((s) => (
                <div key={s.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-[#F2F2F3]">{s.name}</span>
                      <span
                        className={`text-xs font-medium ${
                          s.status === 'online'
                            ? 'text-[#2FBF71]'
                            : s.status === 'app_delegated'
                              ? 'text-[#A3A3AB]'
                              : s.status === 'degraded'
                                ? 'text-[#F5B13D]'
                                : 'text-[#FF5A5F]'
                        }`}
                      >
                        · {s.status}
                      </span>
                    </div>
                    <div className="text-xs text-[#A3A3AB] font-mono tabular-nums mt-0.5 truncate">
                      {s.ms} ms · avg {s.avg_ms} ms · {s.last_error || s.note}
                    </div>
                  </div>
                  <label className="inline-flex items-center justify-between sm:justify-end gap-2.5 text-xs text-[#C8C8D0] cursor-pointer shrink-0 min-h-[36px]">
                    <span>{s.switched_off ? 'Disabled' : 'Enabled'}</span>
                    <input
                      type="checkbox"
                      checked={!s.switched_off}
                      onChange={(e) => handleToggleServer(s.id, !e.target.checked)}
                      className="accent-[#E50914] w-5 h-5"
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'broken' && (
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base font-bold text-[#F2F2F3]">
              {lang === 'bn' ? 'যেসব মুভির ডাউনলোড কাজ করছে না' : 'Broken or Unverified Movie Downloads'}
            </h2>
            {broken.length === 0 ? (
              <p className="text-sm text-[#A3A3AB] py-6">
                No broken download records detected yet. Inspect titles in the catalog to verify upstream files.
              </p>
            ) : (
              <>
                <div className="md:hidden space-y-3">
                  {broken.map((b) => (
                    <div key={b.id} className="p-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5 text-xs">
                      <div className="font-semibold text-sm text-[#F2F2F3]">{b.title}</div>
                      <div className="flex items-center justify-between text-[#A3A3AB] font-mono">
                        <span>{b.src.toUpperCase()} · {b.quality} · {b.format}</span>
                        <span>{new Date(b.last_verified_at).toLocaleTimeString()}</span>
                      </div>
                      <div className="text-[#FF5A5F]">{b.content_type || `HTTP ${b.verify_status}`}</div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="text-[#A3A3AB] border-b border-[#26262C]">
                        <th className="py-2.5 pr-3">Title</th>
                        <th className="py-2.5 pr-3">Server</th>
                        <th className="py-2.5 pr-3">Quality / Format</th>
                        <th className="py-2.5 pr-3">Reason</th>
                        <th className="py-2.5">Checked</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#26262C]">
                      {broken.map((b) => (
                        <tr key={b.id}>
                          <td className="py-2.5 pr-3 font-medium text-[#F2F2F3] max-w-xs truncate">{b.title}</td>
                          <td className="py-2.5 pr-3 font-mono text-[#A3A3AB]">{b.src.toUpperCase()}</td>
                          <td className="py-2.5 pr-3 text-[#C8C8D0]">
                            {b.quality} · {b.format}
                          </td>
                          <td className="py-2.5 pr-3 text-[#FF5A5F]">{b.content_type || `HTTP ${b.verify_status}`}</td>
                          <td className="py-2.5 font-mono tabular-nums text-[#7C7C88]">
                            {new Date(b.last_verified_at).toLocaleTimeString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'links' && (
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#F2F2F3]">{t(lang, 'tabLinks')}</h2>
              <select
                value={linkFilter}
                onChange={(e) => setLinkFilter(e.target.value)}
                className="min-h-[42px] sm:min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-sm sm:text-xs text-[#F2F2F3]"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="expired">Expired</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
            {links.length === 0 ? (
              <p className="text-sm text-[#A3A3AB] py-6">No generated download links yet.</p>
            ) : (
              <div className="divide-y divide-[#26262C]">
                {links.map((lk) => {
                  const full = lk.url ? `${window.location.origin}${lk.url}` : '';
                  const tok = lk.url ? new URL(full).searchParams.get('token') || '' : '';
                  return (
                    <div key={lk.link_id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-[#F2F2F3] truncate">{lk.title}</span>
                          <span
                            className={`text-xs font-medium ${
                              lk.status === 'active'
                                ? 'text-[#2FBF71]'
                                : lk.status === 'expired'
                                  ? 'text-[#F5B13D]'
                                  : 'text-[#FF5A5F]'
                            }`}
                          >
                            · {lk.status}
                          </span>
                        </div>
                        <div className="text-xs text-[#A3A3AB] font-mono tabular-nums mt-0.5 break-all sm:break-normal">
                          {lk.link_id} · {lk.src.toUpperCase()} · {lk.click_count} clicks ·{' '}
                          {lk.expires_at === 0 ? (
                            <span className="text-[#2FBF71]">{t(lang, 'neverExpires')}</span>
                          ) : (
                            `expires ${new Date(lk.expires_at).toLocaleString()}`
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(lk.link_id, full)}
                          className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs font-medium text-[#F2F2F3] cursor-pointer"
                        >
                          {copiedId === lk.link_id ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          aria-label="Open link"
                          onClick={() => onOpenDownloadPage(lk.link_id, tok)}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs text-[#F2F2F3] cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        {(lk.expires_at !== 0 || lk.status !== 'active') && (
                          <button
                            type="button"
                            onClick={() => handleMakeUnlimited(lk.link_id)}
                            className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-[#162C20] hover:bg-[#1E3B2B] text-xs font-medium text-[#2FBF71] cursor-pointer whitespace-nowrap"
                          >
                            {t(lang, 'makeUnlimited')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExtendLink(lk.link_id)}
                          className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-xs font-medium text-[#F2F2F3] cursor-pointer"
                        >
                          {t(lang, 'extend24h')}
                        </button>
                        {lk.status !== 'revoked' && (
                          <button
                            type="button"
                            onClick={() => handleRevokeLink(lk.link_id)}
                            className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-[#3A1519] hover:bg-[#521C22] text-xs font-medium text-[#FF5A5F] cursor-pointer"
                          >
                            {t(lang, 'revoke')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'keys' && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateKey}
              className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs text-[#A3A3AB] mb-1.5">App / Client Name</label>
                <input
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Cinedor Android App"
                  required
                  className="w-full min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A3A3AB] mb-1.5">Days (0 = forever)</label>
                <input
                  type="number"
                  min={0}
                  value={newKeyDays}
                  onChange={(e) => setNewKeyDays(Number(e.target.value))}
                  className="w-full min-h-[44px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3.5 text-base sm:text-sm text-[#F2F2F3] font-mono tabular-nums"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] text-white text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Key
              </button>
            </form>

            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-base font-bold text-[#F2F2F3]">Issued API Keys</h2>
              {keys.length === 0 ? (
                <p className="text-sm text-[#A3A3AB]">No API keys created yet.</p>
              ) : (
                <div className="divide-y divide-[#26262C]">
                  {keys.map((k) => (
                    <div key={k.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-[#F2F2F3]">
                          {k.name} ·{' '}
                          <span className={k.state === 'active' ? 'text-[#2FBF71]' : 'text-[#FF5A5F]'}>
                            {k.state}
                          </span>
                        </div>
                        <div className="text-xs font-mono text-[#A3A3AB] mt-0.5 truncate">{k.key}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(k.id, k.key)}
                          className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs font-medium text-[#F2F2F3] cursor-pointer"
                        >
                          {copiedId === k.id ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleKey(k.id, !k.enabled)}
                          className="min-h-[40px] sm:min-h-[34px] px-3 rounded-xl bg-[#26262C] text-xs font-medium text-[#F2F2F3] cursor-pointer"
                        >
                          {k.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          aria-label="Delete key"
                          onClick={() => handleDeleteKey(k.id)}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-xl bg-[#3A1519] text-[#FF5A5F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-5 sm:space-y-6">
            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-base font-bold text-[#F2F2F3]">Server Error & Failover Logs</h2>
              {errorLogs.length === 0 ? (
                <p className="text-sm text-[#A3A3AB]">No server errors logged.</p>
              ) : (
                <div className="divide-y divide-[#26262C] text-xs">
                  {errorLogs.slice(0, 40).map((e) => (
                    <div key={e.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[#FF5A5F] mr-2">[{e.src.toUpperCase()}]</span>
                        <span className="text-[#F2F2F3]">{e.error_code}</span>
                        <span className="text-[#A3A3AB] ml-2">{e.message}</span>
                        {e.resolved_by_src && (
                          <span className="text-[#2FBF71] ml-2">→ Failover: {e.resolved_by_src.toUpperCase()}</span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-[#7C7C88] shrink-0">
                        {new Date(e.at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-base font-bold text-[#F2F2F3]">Recent API Requests</h2>
              <div className="divide-y divide-[#26262C] text-xs font-mono tabular-nums">
                {requestLogs.slice(0, 40).map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="truncate">
                      <span className={r.status < 400 ? 'text-[#2FBF71]' : 'text-[#FF5A5F]'}>{r.status}</span>{' '}
                      <span className="text-[#F2F2F3]">{r.route}</span>{' '}
                      <span className="text-[#7C7C88]">{r.q}</span>
                    </div>
                    <span className="text-[#A3A3AB] shrink-0">{r.ms} ms</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'export' && (
          <div className="space-y-4">
            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-2">
              <h2 className="text-base font-bold text-[#F2F2F3]">
                Exportable Cloudflare Worker & Non-Destructive D1 Migration
              </h2>
              <p className="text-xs text-[#A3A3AB] leading-relaxed">
                Deploy these files to Cloudflare when ready. Existing D1 tables (settings, keys, logs, daily) and Android App routes remain preserved.
              </p>
            </div>
            {exportFiles.map((f) => (
              <div key={f.name} className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold text-[#F2F2F3] truncate">{f.name}</div>
                    <div className="text-xs text-[#A3A3AB]">{f.description}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(f.name, f.content)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs font-medium text-[#F2F2F3] cursor-pointer"
                    >
                      {copiedId === f.name ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === f.name ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadFile(f.name, f.content)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3.5 rounded-xl bg-[#E50914] text-xs font-semibold text-white cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                </div>
                <pre className="bg-[#0F0F12] border border-[#26262C] rounded-xl p-3.5 text-xs font-mono text-[#C8C8D0] max-h-64 overflow-auto">
                  {f.content}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
