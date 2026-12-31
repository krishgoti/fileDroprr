import { AlertTriangle, CheckCircle2, Lock, Shield, ShieldCheck, Trash2 } from 'lucide-react';
import type { AppSettings, PeerDevice, SecurityEvent, TransferRecord, TrustedDevice } from '../types/protocol.ts';

interface ShieldViewProps {
  signalingStatus: string; hasOpenChannel: boolean; connectedPeer: PeerDevice | null; settings: AppSettings;
  turnConfigured?: boolean; turboTokenActive?: boolean;
  transfers: TransferRecord[]; securityEvents: SecurityEvent[]; trustedDevices: TrustedDevice[];
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void; onClearEvents: () => void;
}

export default function ShieldView({ signalingStatus, hasOpenChannel, connectedPeer, settings, turnConfigured = false, turboTokenActive = false, transfers, securityEvents, trustedDevices, onUpdateSetting, onClearEvents }: ShieldViewProps) {
  const verifiedCount = transfers.filter((t) => t.verified).length;
  const failedCount = transfers.filter((t) => t.status === 'completed' && !t.verified && t.expectedHash).length;
  const isSecureCtx = typeof window !== 'undefined' ? window.isSecureContext : false;
  const controls = [
    { label: 'Encrypted Direct Connection (DTLS)', status: hasOpenChannel ? 'Active (Connected)' : 'Ready on connect', ok: true },
    { label: 'Secure Transport (HTTPS / WSS)', status: isSecureCtx ? 'HTTPS / Localhost Secure Context' : 'Plain HTTP LAN (upgrade in production)', ok: isSecureCtx },
    { label: 'Session Token Auth (192-bit)', status: turboTokenActive ? 'Token Issued for Active Session' : 'Armed (per-session)', ok: true },
    { label: 'Full Streaming SHA-256 Verification', status: settings.autoVerify ? 'Enabled (Web Worker)' : 'Disabled by user', ok: settings.autoVerify },
    { label: 'Cross-Network TURN Relay', status: turnConfigured ? 'Active (short-lived HMAC)' : 'Not configured (LAN / STUN only)', ok: turnConfigured },
    { label: 'Zero Cloud File Storage', status: 'Metadata-only DB', ok: true },
    { label: 'Per-IP & Session Rate Limiting', status: signalingStatus === 'connected' ? 'Active' : 'Reconnecting...', ok: signalingStatus === 'connected' },
    { label: 'Filename, Path & Header Sanitization', status: 'Active (CSP + NoSniff)', ok: true },
  ];

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto w-full">
      <div><h1 className="text-2xl font-bold neo-text">Safety &amp; Privacy</h1><p className="text-sm neo-subtle">See how your files and connections stay private, plus your recent safety log.</p></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="neo-surface rounded-xl p-4"><p className="text-[11px] neo-subtle uppercase tracking-wider font-medium">Privacy</p><p className="mt-1.5 text-lg font-bold text-emerald-500">{hasOpenChannel ? 'Protected' : 'Ready'}</p><p className="text-[11px] neo-subtle mt-0.5 truncate">{connectedPeer ? connectedPeer.name : 'No active device'}</p></div>
        <div className="neo-surface rounded-xl p-4"><p className="text-[11px] neo-subtle uppercase tracking-wider font-medium">Verified Files</p><p className="mt-1.5 text-lg font-bold neo-text font-mono">{verifiedCount}</p><p className="text-[11px] text-emerald-500 mt-0.5">Arrived intact</p></div>
        <div className="neo-surface rounded-xl p-4"><p className="text-[11px] neo-subtle uppercase tracking-wider font-medium">Needs Recheck</p><p className={`mt-1.5 text-lg font-bold font-mono ${failedCount > 0 ? 'text-rose-500' : 'neo-text'}`}>{failedCount}</p><p className="text-[11px] neo-subtle mt-0.5">Incomplete files</p></div>
        <div className="neo-surface rounded-xl p-4"><p className="text-[11px] neo-subtle uppercase tracking-wider font-medium">Trusted Devices</p><p className="mt-1.5 text-lg font-bold neo-text font-mono">{trustedDevices.length}</p><p className="text-[11px] neo-subtle mt-0.5">Saved on this device</p></div>
      </div>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2 mb-1"><ShieldCheck className="w-4 h-4 text-neo-blue" /><h2 className="text-sm font-semibold neo-text">Implemented Security Controls</h2></div>
        {controls.map((c) => (
          <div key={c.label} className="neo-elevated rounded-xl px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">{c.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />}<span className="text-sm neo-text truncate">{c.label}</span></div>
            <span className={`text-xs font-medium shrink-0 ${c.ok ? 'text-emerald-500' : 'text-amber-500'}`}>{c.status}</span>
          </div>
        ))}
      </section>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2"><Lock className="w-4 h-4 text-neo-blue" /><h2 className="text-sm font-semibold neo-text">Privacy Preferences</h2></div>
        <label htmlFor="shield-require-consent" className="flex items-center justify-between gap-4 cursor-pointer"><div><p className="text-sm font-medium neo-text">Ask before receiving files</p><p className="text-xs neo-subtle">Turn off to auto-accept files from devices you share a code with.</p></div><input id="shield-require-consent" name="requireConsent" type="checkbox" checked={settings.requireConsent} onChange={(e) => onUpdateSetting('requireConsent', e.target.checked)} className="w-4 h-4 accent-neo-blue" /></label>
        <label htmlFor="shield-auto-verify" className="flex items-center justify-between gap-4 cursor-pointer"><div><p className="text-sm font-medium neo-text">Check files for damage automatically</p><p className="text-xs neo-subtle">Confirms every received file matches the original copy.</p></div><input id="shield-auto-verify" name="autoVerify" type="checkbox" checked={settings.autoVerify} onChange={(e) => onUpdateSetting('autoVerify', e.target.checked)} className="w-4 h-4 accent-neo-blue" /></label>
      </section>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Shield className="w-4 h-4 text-neo-blue" /><h2 className="text-sm font-semibold neo-text">Security Event Log</h2></div>{securityEvents.length > 0 && <button type="button" onClick={onClearEvents} className="focus-neo inline-flex items-center gap-1 text-xs text-rose-500 hover:underline"><Trash2 className="w-3.5 h-3.5" />Clear Log</button>}</div>
        {securityEvents.length === 0 ? <div className="neo-elevated rounded-xl p-6 text-center text-xs neo-subtle">No security events logged yet.</div> : (
          <div className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1">
            {securityEvents.map((ev) => (
              <div key={ev.id} className="neo-elevated rounded-xl px-4 py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0"><p className={`text-xs font-semibold ${ev.severity === 'success' ? 'text-emerald-500' : ev.severity === 'warning' ? 'text-amber-500' : ev.severity === 'error' ? 'text-rose-500' : 'neo-text'}`}>{ev.title}</p>{ev.detail && <p className="text-[11px] neo-subtle break-all">{ev.detail}</p>}</div>
                <span className="text-[10px] neo-subtle shrink-0 font-mono">{new Date(ev.timestamp).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
