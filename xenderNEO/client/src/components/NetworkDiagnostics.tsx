import { Activity, Globe, RefreshCw, ShieldCheck, Wifi } from 'lucide-react';
import { formatDuration, formatSpeed } from '../utils/crypto.ts';
import type { PeerStatsSnapshot } from '../transfer/webrtcStats.ts';

export interface NetworkDiagnosticsProps {
  signalingStatus: 'connecting' | 'connected' | 'offline';
  signalingTransport: 'none' | 'ws' | 'http';
  iceMode: 'stun+turn' | 'stun-only' | 'lan-only';
  turnConfigured: boolean;
  pcState: string;
  iceState: string;
  iceRestarts: number;
  stats: PeerStatsSnapshot | null;
  referenceEtaSec?: number;
  onRefreshIceConfig?: () => void;
}

export default function NetworkDiagnostics({
  signalingStatus,
  signalingTransport,
  iceMode,
  turnConfigured,
  pcState,
  iceState,
  iceRestarts,
  stats,
  referenceEtaSec,
  onRefreshIceConfig,
}: NetworkDiagnosticsProps) {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const routeLabel = stats?.connectionLabel || 'Not connected';
  const modeLabel =
    iceMode === 'stun+turn'
      ? 'STUN + TURN Relay Ready'
      : iceMode === 'stun-only'
        ? 'STUN Only (Direct NAT)'
        : 'LAN Only';

  const qualityColor =
    stats?.quality === 'Excellent'
      ? 'text-emerald-500'
      : stats?.quality === 'Good'
        ? 'text-neo-blue'
        : 'text-amber-500';

  return (
    <section className="neo-surface rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-neo-blue" />
          <div>
            <h2 className="text-sm font-semibold neo-text">Network Diagnostics</h2>
            <p className="text-[11px] neo-subtle">Live connection metrics via WebRTC stats (no raw IP addresses exposed).</p>
          </div>
        </div>
        {onRefreshIceConfig && (
          <button
            type="button"
            onClick={onRefreshIceConfig}
            className="focus-neo inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg neo-elevated text-xs font-medium neo-text"
          >
            <RefreshCw className="w-3.5 h-3.5 text-neo-blue" />Refresh ICE
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="neo-elevated rounded-xl p-3.5">
          <p className="text-[10px] uppercase tracking-wider neo-subtle font-medium flex items-center gap-1">
            <Wifi className="w-3 h-3" />Network / Signal
          </p>
          <p className={`mt-1 font-semibold ${isOnline && signalingStatus === 'connected' ? 'text-emerald-500' : 'text-amber-500'}`}>
            {isOnline ? (signalingStatus === 'connected' ? `Online · ${signalingTransport === 'http' ? 'HTTP' : 'WS'}` : 'Reconnecting') : 'Offline'}
          </p>
        </div>

        <div className="neo-elevated rounded-xl p-3.5">
          <p className="text-[10px] uppercase tracking-wider neo-subtle font-medium flex items-center gap-1">
            <Globe className="w-3 h-3" />NAT Traversal
          </p>
          <p className={`mt-1 font-semibold ${turnConfigured ? 'text-emerald-500' : 'neo-text'}`}>{modeLabel}</p>
        </div>

        <div className="neo-elevated rounded-xl p-3.5">
          <p className="text-[10px] uppercase tracking-wider neo-subtle font-medium">Connection Route</p>
          <p className={`mt-1 font-semibold ${stats?.connectionRoute === 'turn-relay' ? 'text-amber-500' : stats ? 'text-emerald-500' : 'neo-muted'}`}>
            {routeLabel}
          </p>
        </div>

        <div className="neo-elevated rounded-xl p-3.5">
          <p className="text-[10px] uppercase tracking-wider neo-subtle font-medium">Quality / RTT</p>
          <p className={`mt-1 font-semibold font-mono ${stats ? qualityColor : 'neo-muted'}`}>
            {stats ? `${stats.quality}${stats.rttMs !== null ? ` · ${stats.rttMs} ms` : ''}` : '--'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] neo-subtle">
        <div className="neo-elevated rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span>WebRTC State</span>
          <span className="font-mono neo-text font-medium">{pcState || 'idle'}</span>
        </div>
        <div className="neo-elevated rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span>ICE State</span>
          <span className="font-mono neo-text font-medium">{iceState || 'idle'}</span>
        </div>
        <div className="neo-elevated rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span>Speed / Restarts</span>
          <span className="font-mono neo-text font-medium">{stats ? formatSpeed(stats.measuredBps) : '--'} / {iceRestarts}</span>
        </div>
        <div className="neo-elevated rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span>Est. Time / Loss</span>
          <span className="font-mono neo-text font-medium">
            {referenceEtaSec && referenceEtaSec > 0 ? formatDuration(referenceEtaSec) : '--'} / {stats?.packetsLost ?? 0}
          </span>
        </div>
      </div>

      {!turnConfigured && (
        <div className="rounded-xl bg-amber-500/8 border border-amber-500/20 px-4 py-2.5 flex items-start gap-2 text-[11px] neo-muted">
          <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <p>
            TURN relay is not configured on this server yet. Direct peer-to-peer works on the same Wi-Fi and open NATs;
            restrictive mobile/corporate NATs require configuring{' '}
            <code className="px-1 py-0.5 rounded bg-amber-500/10 font-mono text-[10px] align-baseline">coturn</code> with{' '}
            <code className="px-1 py-0.5 rounded bg-amber-500/10 font-mono text-[10px] align-baseline">XENDERNEO_TURN_URLS</code> and{' '}
            <code className="px-1 py-0.5 rounded bg-amber-500/10 font-mono text-[10px] align-baseline">XENDERNEO_TURN_SHARED_SECRET</code>.
          </p>
        </div>
      )}
    </section>
  );
}
