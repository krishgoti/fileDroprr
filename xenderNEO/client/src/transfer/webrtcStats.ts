export type ConnectionRoute = 'direct-lan' | 'direct-nat' | 'turn-relay' | 'unknown';

export interface PeerStatsSnapshot {
  connectionRoute: ConnectionRoute;
  connectionLabel: string;
  rttMs: number | null;
  bytesSent: number;
  bytesReceived: number;
  measuredBps: number;
  packetsLost: number;
  quality: 'Excellent' | 'Good' | 'Fair';
  timestamp: number;
}

const ROUTE_LABELS: Record<ConnectionRoute, string> = {
  'direct-lan': 'Direct LAN',
  'direct-nat': 'Direct P2P',
  'turn-relay': 'TURN Relay',
  unknown: 'WebRTC P2P',
};

/**
 * Samples RTCPeerConnection.getStats() without exposing raw IP addresses.
 */
export async function samplePeerStats(
  pc: RTCPeerConnection | null,
  previous?: PeerStatsSnapshot | null,
  role: 'sender' | 'receiver' | null = 'sender',
): Promise<PeerStatsSnapshot | null> {
  if (!pc || typeof pc.getStats !== 'function') return null;
  try {
    const stats = await pc.getStats();
    let selectedPair: Record<string, unknown> | null = null;
    const candidates = new Map<string, Record<string, unknown>>();
    let bytesSent = 0;
    let bytesReceived = 0;
    let packetsLost = 0;

    stats.forEach((raw) => {
      const report = raw as unknown as Record<string, unknown>;
      const type = String(report.type || '');
      if (type === 'local-candidate' || type === 'remote-candidate') {
        candidates.set(String(report.id), report);
      } else if (type === 'candidate-pair') {
        if (report.selected === true || (report.nominated === true && report.state === 'succeeded')) {
          selectedPair = report;
        } else if (!selectedPair && report.state === 'succeeded') {
          selectedPair = report;
        }
      } else if (type === 'data-channel') {
        bytesSent += Number(report.bytesSent || 0);
        bytesReceived += Number(report.bytesReceived || 0);
      } else if (type === 'transport' && bytesSent === 0 && bytesReceived === 0) {
        bytesSent += Number(report.bytesSent || 0);
        bytesReceived += Number(report.bytesReceived || 0);
      } else if (type === 'inbound-rtp') {
        packetsLost += Number(report.packetsLost || 0);
      }
    });

    const pair = selectedPair as Record<string, unknown> | null;
    let route: ConnectionRoute = 'unknown';
    let rttMs: number | null = null;

    if (pair) {
      const local = candidates.get(String(pair.localCandidateId || ''));
      const remote = candidates.get(String(pair.remoteCandidateId || ''));
      const localType = String(local?.candidateType || '');
      const remoteType = String(remote?.candidateType || '');
      if (localType === 'relay' || remoteType === 'relay') {
        route = 'turn-relay';
      } else if (localType === 'srflx' || localType === 'prflx' || remoteType === 'srflx' || remoteType === 'prflx') {
        route = 'direct-nat';
      } else if (localType === 'host' && remoteType === 'host') {
        route = 'direct-lan';
      }
      if (typeof pair.currentRoundTripTime === 'number' && Number.isFinite(pair.currentRoundTripTime)) {
        rttMs = Math.round(pair.currentRoundTripTime * 1000);
      }
      if (bytesSent === 0) bytesSent = Number(pair.bytesSent || 0);
      if (bytesReceived === 0) bytesReceived = Number(pair.bytesReceived || 0);
    }

    const now = performance.now();
    let measuredBps = 0;
    if (previous && now > previous.timestamp) {
      const dt = (now - previous.timestamp) / 1000;
      const curBytes = role === 'receiver' ? bytesReceived : bytesSent;
      const prevBytes = role === 'receiver' ? previous.bytesReceived : previous.bytesSent;
      if (curBytes >= prevBytes && dt > 0.1) {
        measuredBps = (curBytes - prevBytes) / dt;
      }
    }

    const quality: PeerStatsSnapshot['quality'] =
      measuredBps >= 8 * 1024 * 1024 || (rttMs !== null && rttMs < 15)
        ? 'Excellent'
        : measuredBps >= 2 * 1024 * 1024 || (rttMs !== null && rttMs < 80)
          ? 'Good'
          : 'Fair';

    return {
      connectionRoute: route,
      connectionLabel: ROUTE_LABELS[route],
      rttMs,
      bytesSent,
      bytesReceived,
      measuredBps,
      packetsLost,
      quality,
      timestamp: now,
    };
  } catch {
    return null;
  }
}
