import { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Copy,
  Check,
  Download,
  ExternalLink,
  Code2,
  SlidersHorizontal,
  AlertCircle,
} from 'lucide-react';
import type { LangCode, RemoteConfig, ServerId } from '../types/cinedor';

interface RemoteConfigTabProps {
  lang: LangCode;
  adminFetch: (url: string, init?: RequestInit) => Promise<any>;
}

const SERVER_ORDER: ServerId[] = ['s1', 's2', 's3', 's4', 's5', 's6', 'rt', 'tv'];

export function RemoteConfigTab({ lang, adminFetch }: RemoteConfigTabProps) {
  const [config, setConfig] = useState<RemoteConfig | null>(null);
  const [rawJson, setRawJson] = useState('');
  const [mode, setMode] = useState<'visual' | 'raw'>('visual');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const origin = window.location.origin;
  const publicConfigUrl = `${origin}/api/u/config`;
  const shortConfigUrl = `${origin}/config`;
  const sampleEmbedUrl = `${origin}/watch?src=s1&id=lucifer-UQASHYbVPB2`;
  const sampleIframe = `<iframe src="${sampleEmbedUrl}" width="100%" height="480" frameborder="0" allowfullscreen allow="autoplay; fullscreen; picture-in-picture"></iframe>`;

  const loadConfig = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const json = await adminFetch('/api/admin/config');
      if (json.ok && json.config) {
        setConfig(json.config);
        setRawJson(JSON.stringify(json.config, null, 2));
      } else {
        setErrorMsg(json.error || 'Failed to load config');
      }
    } catch {
      setErrorMsg('Failed to reach admin config endpoint.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const flashCopied = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');
    let payload: unknown = config;
    if (mode === 'raw') {
      try {
        payload = JSON.parse(rawJson);
      } catch (err) {
        setErrorMsg(err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON');
        setSaving(false);
        return;
      }
    }
    try {
      const json = await adminFetch('/api/admin/config', {
        method: 'POST',
        body: JSON.stringify({ config: payload }),
      });
      if (json.ok && json.config) {
        setConfig(json.config);
        setRawJson(JSON.stringify(json.config, null, 2));
        setStatusMsg(lang === 'bn' ? 'রিমোট কনফিগ সংরক্ষণ হয়েছে।' : 'Remote JSON config saved.');
      } else {
        setErrorMsg(json.error || 'Save failed');
      }
    } catch {
      setErrorMsg('Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const json = await adminFetch('/api/admin/config/reset', { method: 'POST' });
      if (json.ok && json.config) {
        setConfig(json.config);
        setRawJson(JSON.stringify(json.config, null, 2));
        setStatusMsg(lang === 'bn' ? 'ডিফল্ট কনফিগে রিসেট হয়েছে।' : 'Reset to default config.');
      }
    } catch {
      setErrorMsg('Failed to reset configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadJson = () => {
    const content = mode === 'raw' ? rawJson : JSON.stringify(config, null, 2);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cinedor-config.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const updateConfig = (updater: (prev: RemoteConfig) => RemoteConfig) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      setRawJson(JSON.stringify(next, null, 2));
      return next;
    });
  };

  if (loading) {
    return (
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-6 text-sm text-[#A3A3AB]">
        {lang === 'bn' ? 'কনফিগ লোড হচ্ছে...' : 'Loading remote config...'}
      </div>
    );
  }

  if (!config) {
    return (
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-6 text-sm text-[#FF5A5F]">
        {errorMsg || 'Unable to load remote configuration.'}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Public URLs */}
      <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#F2F2F3]">
              {lang === 'bn' ? 'রিমোট JSON কনফিগ ও প্লেয়ার কন্ট্রোল' : 'Remote JSON Config & Player Control'}
            </h2>
            <p className="text-xs text-[#A3A3AB]">
              {lang === 'bn'
                ? 'অন্য যেকোনো App বা Website এই এক JSON লিংক থেকে সার্ভার, প্লেয়ার ও ফিচার অটো-সেটআপ করতে পারবে।'
                : 'Connect any external app or website to one live JSON URL to sync servers, player branding, and features.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              disabled={saving}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-[#26262C] hover:bg-[#32323A] text-xs font-semibold text-[#F2F2F3] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : lang === 'bn' ? 'সেভ করুন' : 'Save Config'}
            </button>
          </div>
        </div>

        {statusMsg && <p className="text-xs text-[#2FBF71] font-medium">{statusMsg}</p>}
        {errorMsg && (
          <p className="text-xs text-[#FF5A5F] font-medium flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5">
            <div className="text-[#A3A3AB] font-medium">Custom JSON Link (Your Own Path)</div>
            <div className="flex items-center gap-2">
              <code className="font-mono text-[#2FBF71] truncate flex-1">
                {`${origin}${config.customConfigPath || '/cinedor.json'}`}
              </code>
              <button
                type="button"
                onClick={() => flashCopied('custom', `${origin}${config.customConfigPath || '/cinedor.json'}`)}
                className="p-1.5 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E] cursor-pointer"
              >
                {copiedKey === 'custom' ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <a
                href={`${origin}${config.customConfigPath || '/cinedor.json'}`}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="text-[11px] font-mono text-[#7C7C88] truncate">Default: {publicConfigUrl} · {shortConfigUrl}</div>
          </div>

          <div className="p-3 rounded-xl bg-[#0F0F12] border border-[#26262C] space-y-1.5">
            <div className="text-[#A3A3AB] font-medium">Sample Player Iframe Embed</div>
            <div className="flex items-center gap-2">
              <code className="font-mono text-[#C8C8D0] truncate flex-1">{sampleEmbedUrl}</code>
              <button
                type="button"
                onClick={() => flashCopied('iframe', sampleIframe)}
                className="px-2 py-1 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E] text-[11px] font-medium cursor-pointer shrink-0"
              >
                {copiedKey === 'iframe' ? 'Copied' : 'Copy iframe'}
              </button>
              <a
                href={sampleEmbedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg bg-[#17171B] border border-[#26262C] hover:border-[#42424E]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#26262C]">
          <div className="inline-flex rounded-xl bg-[#0F0F12] border border-[#26262C] p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                if (mode === 'raw') {
                  try {
                    setConfig(JSON.parse(rawJson));
                    setErrorMsg('');
                  } catch {
                    setErrorMsg('Fix invalid JSON before switching to Visual Editor.');
                    return;
                  }
                }
                setMode('visual');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'visual' ? 'bg-[#E50914] text-white' : 'text-[#A3A3AB] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Visual Editor
            </button>
            <button
              type="button"
              onClick={() => {
                setRawJson(JSON.stringify(config, null, 2));
                setMode('raw');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'raw' ? 'bg-[#E50914] text-white' : 'text-[#A3A3AB] hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Raw JSON
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => flashCopied('json', mode === 'raw' ? rawJson : JSON.stringify(config, null, 2))}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs font-medium text-[#F2F2F3] cursor-pointer"
            >
              {copiedKey === 'json' ? <Check className="w-3.5 h-3.5 text-[#2FBF71]" /> : <Copy className="w-3.5 h-3.5" />}
              Copy JSON
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#0F0F12] border border-[#26262C] text-xs font-medium text-[#F2F2F3] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
          </div>
        </div>
      </div>

      {mode === 'raw' ? (
        <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-2">
          <textarea
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            spellCheck={false}
            rows={26}
            className="w-full bg-[#0F0F12] border border-[#26262C] rounded-xl p-4 text-xs font-mono text-[#F2F2F3] outline-none focus:border-[#E50914]"
          />
        </div>
      ) : (
        <div className="space-y-5">
          {/* App & Maintenance */}
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#F2F2F3]">App Identity & Maintenance</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[#A3A3AB] mb-1">App Name</label>
                <input
                  value={config.appName}
                  onChange={(e) => updateConfig((p) => ({ ...p, appName: e.target.value }))}
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3]"
                />
              </div>
              <div>
                <label className="block text-[#A3A3AB] mb-1">API Base URL (optional custom domain)</label>
                <input
                  value={config.apiBaseUrl}
                  onChange={(e) => updateConfig((p) => ({ ...p, apiBaseUrl: e.target.value }))}
                  placeholder={origin}
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3] font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[#A3A3AB] mb-1">
                  Custom JSON Link Path (e.g. /cinedor.json, /my-app.json, /setup/config.json)
                </label>
                <input
                  value={config.customConfigPath || ''}
                  onChange={(e) => updateConfig((p) => ({ ...p, customConfigPath: e.target.value }))}
                  placeholder="/cinedor.json"
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#2FBF71] font-mono"
                />
                <p className="text-[11px] text-[#7C7C88] mt-1">
                  {lang === 'bn'
                    ? 'সেভ করলেই এই নিজের পছন্দের লিংকে লাইভ JSON চালু হবে (নিজস্ব ডোমেইন ব্যবহার করতে Cloudflare Worker ডিপ্লয় করুন)।'
                    : 'Saves immediately so your custom path serves live JSON. For your own domain, deploy the Cloudflare Worker.'}
                </p>
              </div>
              <label className="sm:col-span-2 flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0F0F12] border border-[#26262C] cursor-pointer">
                <span className="font-medium text-[#F2F2F3]">Maintenance Mode (pauses apps & player)</span>
                <input
                  type="checkbox"
                  checked={config.maintenanceMode}
                  onChange={(e) => updateConfig((p) => ({ ...p, maintenanceMode: e.target.checked }))}
                  className="accent-[#E50914] w-4 h-4"
                />
              </label>
              <div className="sm:col-span-2">
                <label className="block text-[#A3A3AB] mb-1">Maintenance Message</label>
                <input
                  value={config.maintenanceMessage}
                  onChange={(e) => updateConfig((p) => ({ ...p, maintenanceMessage: e.target.value }))}
                  placeholder="We will be back shortly."
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3]"
                />
              </div>
            </div>
          </div>

          {/* Player Branding & Controls */}
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#F2F2F3]">My Video Player Branding & Rules</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[#A3A3AB] mb-1">Brand / Logo Text</label>
                <input
                  value={config.player.logoText}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      player: { ...p.player, logoText: e.target.value, brandName: e.target.value },
                    }))
                  }
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3]"
                />
              </div>
              <div>
                <label className="block text-[#A3A3AB] mb-1">Watermark Text</label>
                <input
                  value={config.player.watermarkText}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      player: { ...p.player, watermarkText: e.target.value },
                    }))
                  }
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3]"
                />
              </div>
              <div>
                <label className="block text-[#A3A3AB] mb-1">Accent Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.player.accentColor}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        player: { ...p.player, accentColor: e.target.value },
                      }))
                    }
                    className="h-10 w-12 rounded-lg bg-[#0F0F12] border border-[#26262C] cursor-pointer"
                  />
                  <input
                    value={config.player.accentColor}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        player: { ...p.player, accentColor: e.target.value },
                      }))
                    }
                    className="flex-1 min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[#A3A3AB] mb-1">Default Quality</label>
                <select
                  value={config.player.defaultQuality}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      player: {
                        ...p.player,
                        defaultQuality: e.target.value as RemoteConfig['player']['defaultQuality'],
                      },
                    }))
                  }
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3]"
                >
                  <option value="auto">Auto (HLS First)</option>
                  <option value="best">Best (Auto HLS First)</option>
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="480p">480p</option>
                  <option value="360p">360p</option>
                </select>
              </div>
              <div>
                <label className="block text-[#A3A3AB] mb-1">Stream Proxy Mode</label>
                <select
                  value={config.player.proxyMode}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      player: {
                        ...p.player,
                        proxyMode: e.target.value as RemoteConfig['player']['proxyMode'],
                      },
                    }))
                  }
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3]"
                >
                  <option value="auto">Auto (fallback to proxy)</option>
                  <option value="always">Always proxy via API</option>
                  <option value="direct">Direct only</option>
                </select>
              </div>
              <div>
                <label className="block text-[#A3A3AB] mb-1">Embed URL Template</label>
                <input
                  value={config.player.embedUrlTemplate}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      player: { ...p.player, embedUrlTemplate: e.target.value },
                    }))
                  }
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3] font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[#A3A3AB] mb-1">
                  Allowed Embed Domains (optional, comma-separated, e.g. https://mysite.com)
                </label>
                <input
                  value={config.player.allowedEmbedOrigins || ''}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      player: { ...p.player, allowedEmbedOrigins: e.target.value },
                    }))
                  }
                  placeholder="Leave empty to allow embedding on any site (playback still locked to your player)"
                  className="w-full min-h-[40px] bg-[#0F0F12] border border-[#26262C] rounded-xl px-3 text-[#F2F2F3] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {(
                [
                  ['lockToMyPlayer', 'Lock to My Player Only'],
                  ['watermarkEnabled', 'Watermark'],
                  ['autoplay', 'Autoplay'],
                  ['allowDownloadButton', 'Download Button'],
                  ['allowQualitySwitch', 'Quality Switch'],
                  ['allowSpeedControl', 'Speed Control'],
                  ['allowPip', 'Picture-in-Picture'],
                  ['allowIframeEmbed', 'Allow Iframe Embed'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0F0F12] border border-[#26262C] cursor-pointer"
                >
                  <span className="truncate text-[#C8C8D0]">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(config.player[key])}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        player: { ...p.player, [key]: e.target.checked },
                      }))
                    }
                    className="accent-[#E50914] w-4 h-4 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Features */}
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#F2F2F3]">Feature Switches</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {(Object.keys(config.features) as Array<keyof RemoteConfig['features']>).map((fk) => (
                <label
                  key={fk}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0F0F12] border border-[#26262C] cursor-pointer"
                >
                  <span className="capitalize text-[#C8C8D0]">{fk}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(config.features[fk])}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        features: { ...p.features, [fk]: e.target.checked },
                      }))
                    }
                    className="accent-[#E50914] w-4 h-4 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Servers */}
          <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#F2F2F3]">Server Visibility & Priority</h3>
            <div className="divide-y divide-[#26262C] text-xs">
              {SERVER_ORDER.map((sid) => {
                const srv = config.servers[sid];
                return (
                  <div
                    key={sid}
                    className="py-2.5 grid grid-cols-[44px_1fr_72px_56px] sm:grid-cols-[52px_1fr_90px_70px] items-center gap-2.5"
                  >
                    <span className="font-mono font-bold text-[#E50914]">{sid.toUpperCase()}</span>
                    <input
                      value={srv.name}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          servers: { ...p.servers, [sid]: { ...srv, name: e.target.value } },
                        }))
                      }
                      className="min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3]"
                    />
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={srv.priority}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          servers: {
                            ...p.servers,
                            [sid]: { ...srv, priority: Number(e.target.value) || 1 },
                          },
                        }))
                      }
                      className="min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2 text-center font-mono text-[#F2F2F3]"
                    />
                    <label className="flex items-center justify-end gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={srv.enabled}
                        onChange={(e) =>
                          updateConfig((p) => ({
                            ...p,
                            servers: {
                              ...p.servers,
                              [sid]: { ...srv, enabled: e.target.checked },
                            },
                          }))
                        }
                        className="accent-[#E50914] w-4 h-4"
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          {/* App Update, Notice, Ads */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#F2F2F3]">App Update</h3>
              <input
                value={config.appUpdate.latestVersion}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    appUpdate: { ...p.appUpdate, latestVersion: e.target.value },
                  }))
                }
                placeholder="Latest version (1.0.0)"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3] font-mono"
              />
              <input
                value={config.appUpdate.minVersion}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    appUpdate: { ...p.appUpdate, minVersion: e.target.value },
                  }))
                }
                placeholder="Min version (1.0.0)"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3] font-mono"
              />
              <input
                value={config.appUpdate.updateUrl}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    appUpdate: { ...p.appUpdate, updateUrl: e.target.value },
                  }))
                }
                placeholder="https://... APK / Store URL"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3]"
              />
              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-[#C8C8D0]">Force Update</span>
                <input
                  type="checkbox"
                  checked={config.appUpdate.forceUpdate}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      appUpdate: { ...p.appUpdate, forceUpdate: e.target.checked },
                    }))
                  }
                  className="accent-[#E50914] w-4 h-4"
                />
              </label>
            </div>

            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#F2F2F3]">In-App Notice</h3>
                <input
                  type="checkbox"
                  checked={config.notice.enabled}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      notice: { ...p.notice, enabled: e.target.checked },
                    }))
                  }
                  className="accent-[#E50914] w-4 h-4 cursor-pointer"
                />
              </div>
              <input
                value={config.notice.title}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, notice: { ...p.notice, title: e.target.value } }))
                }
                placeholder="Notice title"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3]"
              />
              <textarea
                rows={2}
                value={config.notice.message}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, notice: { ...p.notice, message: e.target.value } }))
                }
                placeholder="Notice message"
                className="w-full bg-[#0F0F12] border border-[#26262C] rounded-lg p-2.5 text-[#F2F2F3]"
              />
              <input
                value={config.notice.ctaUrl}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, notice: { ...p.notice, ctaUrl: e.target.value } }))
                }
                placeholder="Button URL (optional)"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3]"
              />
            </div>

            <div className="bg-[#17171B] border border-[#26262C] rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#F2F2F3]">Ads / VAST</h3>
                <input
                  type="checkbox"
                  checked={config.ads.enabled}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      ads: { ...p.ads, enabled: e.target.checked },
                    }))
                  }
                  className="accent-[#E50914] w-4 h-4 cursor-pointer"
                />
              </div>
              <select
                value={config.ads.provider}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    ads: { ...p.ads, provider: e.target.value as RemoteConfig['ads']['provider'] },
                  }))
                }
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3]"
              >
                <option value="none">None</option>
                <option value="admob">AdMob</option>
                <option value="unity">Unity Ads</option>
                <option value="applovin">AppLovin</option>
                <option value="vast">VAST Video Tag</option>
                <option value="custom">Custom</option>
              </select>
              <input
                value={config.ads.bannerId}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, ads: { ...p.ads, bannerId: e.target.value } }))
                }
                placeholder="Banner ID"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3] font-mono"
              />
              <input
                value={config.ads.vastUrl}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, ads: { ...p.ads, vastUrl: e.target.value } }))
                }
                placeholder="VAST Tag URL (optional)"
                className="w-full min-h-[36px] bg-[#0F0F12] border border-[#26262C] rounded-lg px-2.5 text-[#F2F2F3]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
