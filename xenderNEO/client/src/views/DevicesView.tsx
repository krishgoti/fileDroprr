import { Info, Laptop, MonitorSmartphone, ShieldCheck, ShieldOff, Smartphone, Tablet, Trash2 } from 'lucide-react';
import NetworkDiagnostics, { type NetworkDiagnosticsProps } from '../components/NetworkDiagnostics.tsx';
import type { DeviceType, PeerDevice, TrustedDevice } from '../types/protocol.ts';

function DeviceIcon({ type, className = 'w-5 h-5' }: { type: DeviceType; className?: string }) {
  return type === 'mobile' ? <Smartphone className={className} /> : type === 'tablet' ? <Tablet className={className} /> : <Laptop className={className} />;
}

interface DevicesViewProps {
  selfDevice: { name: string; platform: string }; nearbyDevices: PeerDevice[]; trustedDevices: TrustedDevice[];
  connectedPeer: PeerDevice | null; lanUrl: string; diagnostics?: NetworkDiagnosticsProps; onInviteDevice: (dev: PeerDevice) => void;
  onTrustDevice: (dev: PeerDevice) => void; onUntrustDevice: (deviceId: string) => void; onDisconnectPeer: () => void; onConnectPc: () => void;
}

export default function DevicesView({ selfDevice, nearbyDevices, trustedDevices, connectedPeer, lanUrl, diagnostics, onInviteDevice, onTrustDevice, onUntrustDevice, onDisconnectPeer, onConnectPc }: DevicesViewProps) {
  const isTrusted = (deviceId: string) => trustedDevices.some((d) => d.deviceId === deviceId);
  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold neo-text">Devices</h1><p className="text-sm neo-subtle">Discover nearby peers, manage trusted devices, and connect Phone ↔ PC.</p></div>
        <button type="button" onClick={onConnectPc} className="focus-neo inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-neo-blue hover:bg-neo-bright text-white text-xs font-semibold shrink-0"><MonitorSmartphone className="w-4 h-4" />Connect Phone ↔ PC</button>
      </div>
      {connectedPeer && (
        <section className="neo-surface rounded-2xl p-5 border-emerald-500/40 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center"><DeviceIcon type={connectedPeer.deviceType} /></div>
            <div><div className="flex items-center gap-2"><h2 className="text-sm font-semibold neo-text">{connectedPeer.name}</h2><span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">Connected</span></div><p className="text-xs neo-subtle mt-0.5">Encrypted direct connection is active.</p></div>
          </div>
          <div className="flex items-center gap-2">
            {!isTrusted(connectedPeer.deviceId) && <button type="button" onClick={() => onTrustDevice(connectedPeer)} className="focus-neo inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-neo-blue/15 text-neo-blue text-xs font-medium"><ShieldCheck className="w-3.5 h-3.5" />Trust Device</button>}
            <button type="button" onClick={onDisconnectPeer} className="focus-neo px-3 py-2 rounded-lg bg-rose-500/15 text-rose-500 text-xs font-medium">Disconnect</button>
          </div>
        </section>
      )}
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-4">
        <div><h2 className="text-sm font-semibold neo-text">Nearby Devices ({nearbyDevices.length})</h2><p className="text-[11px] neo-subtle">This device: <strong className="neo-text">{selfDevice.name}</strong> ({selfDevice.platform})</p></div>
        {nearbyDevices.length === 0 ? (
          <div className="neo-elevated rounded-xl p-8 text-center"><p className="text-sm font-medium neo-text">No other nearby devices detected</p><p className="text-xs neo-subtle mt-1 max-w-md mx-auto">Open <span className="font-mono">{lanUrl || 'this app URL'}</span> on another device or tab on the same Wi-Fi.</p></div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {nearbyDevices.map((dev) => {
              const trusted = isTrusted(dev.deviceId);
              return (
                <div key={dev.id} className="neo-elevated rounded-xl p-4 flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-neo-blue/12 text-neo-blue flex items-center justify-center shrink-0"><DeviceIcon type={dev.deviceType} /></div>
                  <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="text-sm font-semibold neo-text truncate">{dev.name}</p>{trusted && <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}</div><p className="text-xs neo-subtle truncate">{dev.platform}</p></div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button type="button" onClick={() => (trusted ? onUntrustDevice(dev.deviceId) : onTrustDevice(dev))} className="focus-neo p-2 rounded-lg neo-hover neo-muted" title={trusted ? 'Remove trust' : 'Mark as trusted'}>{trusted ? <ShieldOff className="w-4 h-4 text-amber-500" /> : <ShieldCheck className="w-4 h-4" />}</button>
                    <button type="button" onClick={() => onInviteDevice(dev)} className="focus-neo px-3 py-1.5 rounded-lg bg-neo-blue hover:bg-neo-bright text-white text-xs font-semibold">Send</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="rounded-xl bg-neo-blue/8 border border-neo-blue/20 px-4 py-3 flex items-start gap-2.5 text-[11px] neo-muted"><Info className="w-4 h-4 text-neo-blue shrink-0 mt-0.5" /><p>Devices appear automatically when they open this app on the same Wi-Fi. If a device doesn&apos;t show up, use the QR code or 6-character share code.</p></div>
      </section>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-4">
        <div><h2 className="text-sm font-semibold neo-text">Trusted Devices ({trustedDevices.length})</h2><p className="text-[11px] neo-subtle">Saved devices you recognize easily (you still approve every transfer).</p></div>
        {trustedDevices.length === 0 ? <div className="neo-elevated rounded-xl p-6 text-center text-xs neo-subtle">No trusted devices saved yet.</div> : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {trustedDevices.map((dev) => (
              <div key={dev.deviceId} className="neo-elevated rounded-xl p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0"><DeviceIcon type={dev.deviceType} className="w-4 h-4" /></div>
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold neo-text truncate">{dev.name}</p><p className="text-[11px] neo-subtle">{dev.platform} · Trusted {new Date(dev.trustedAt).toLocaleDateString()}</p></div>
                <button type="button" onClick={() => onUntrustDevice(dev.deviceId)} className="focus-neo p-2 rounded-lg text-rose-500 hover:bg-rose-500/10" title="Revoke trust"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}
      </section>
      {diagnostics && <NetworkDiagnostics {...diagnostics} />}
    </div>
  );
}
