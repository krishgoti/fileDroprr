import type { EventSeverity, SecurityEvent, TransferRecord, TrustedDevice } from '../types/protocol.ts';
import { apiUrl } from './endpoints.ts';

const DEFAULT_PUBLIC_STUN: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

export interface IceConfigResponse {
  iceServers: RTCIceServer[];
  mode: 'stun+turn' | 'stun-only' | 'lan-only';
  turnConfigured: boolean;
  ttlSeconds: number;
  expiresAt: number;
}

const DEVICE_TOKEN_KEY = 'xender-neo-device-token';
let cachedDeviceToken = '';

function getDeviceToken(): string {
  if (cachedDeviceToken) return cachedDeviceToken;
  try {
    cachedDeviceToken = localStorage.getItem(DEVICE_TOKEN_KEY) || '';
  } catch { /* ignore */ }
  return cachedDeviceToken;
}

function setDeviceToken(token: string): void {
  cachedDeviceToken = token;
  try { localStorage.setItem(DEVICE_TOKEN_KEY, token); } catch { /* ignore */ }
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getDeviceToken();
  return {
    ...(extra || {}),
    ...(token ? { 'X-Device-Token': token } : {}),
  };
}

let authPromise: Promise<boolean> | null = null;

export const BackendApi = {
  async ensureDeviceAuth(
    deviceId: string,
    profile?: { name?: string; deviceType?: string; platform?: string },
  ): Promise<boolean> {
    if (authPromise) return authPromise;
    authPromise = (async () => {
      try {
        const res = await fetch(apiUrl('/api/devices/auth'), {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            deviceId,
            name: profile?.name || 'fileDroprr Device',
            deviceType: profile?.deviceType || 'browser',
            platform: profile?.platform || 'Browser',
          }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { ok?: boolean; token?: string };
        if (data.ok && data.token) {
          setDeviceToken(data.token);
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        authPromise = null;
      }
    })();
    return authPromise;
  },

  async iceServers(deviceId?: string): Promise<IceConfigResponse> {
    try {
      const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
      const res = await fetch(apiUrl(`/api/ice-servers${qs}`), { headers: authHeaders() });
      if (!res.ok) throw new Error('ICE config unavailable');
      const cfg = (await res.json()) as IceConfigResponse;
      if (!Array.isArray(cfg.iceServers) || cfg.iceServers.length === 0) {
        return { ...cfg, iceServers: DEFAULT_PUBLIC_STUN, mode: 'stun-only' };
      }
      return cfg;
    } catch {
      return { iceServers: DEFAULT_PUBLIC_STUN, mode: 'stun-only', turnConfigured: false, ttlSeconds: 0, expiresAt: 0 };
    }
  },
  async networkInfo(): Promise<{ port: number; primaryIp: string | null }> {
    const res = await fetch(apiUrl('/api/network-info'));
    if (!res.ok) throw new Error('Network info unavailable');
    return res.json();
  },
  async saveTransfer(deviceId: string, item: {
    id: string; fileId?: string; sessionCode?: string; name: string; size: number; type?: string;
    direction: 'sent' | 'received'; peerDeviceId?: string; peerName?: string; peerPlatform?: string; status: string;
    expectedHash?: string; actualHash?: string; verified: boolean; durationSec?: number;
  }): Promise<void> {
    if (!getDeviceToken()) return;
    await fetch(apiUrl('/api/transfers'), {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ...item, deviceId }),
    }).catch(() => {});
  },
  async listTransfers(deviceId: string): Promise<TransferRecord[] | null> {
    if (!getDeviceToken()) return null;
    try {
      const res = await fetch(apiUrl(`/api/transfers?deviceId=${encodeURIComponent(deviceId)}`), { headers: authHeaders() });
      if (!res.ok) return null;
      const rows = (await res.json()) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id), name: String(r.fileName || r.name || 'file'), size: Number(r.sizeBytes ?? r.size ?? 0),
        fileType: r.mimeType ? String(r.mimeType) : undefined,
        direction: r.direction === 'sent' ? 'sent' : 'received',
        peerName: r.peerName ? String(r.peerName) : undefined,
        peerPlatform: r.peerPlatform ? String(r.peerPlatform) : undefined,
        status: (r.status as TransferRecord['status']) || 'completed', verified: Boolean(r.verified),
        expectedHash: r.expectedSha256 ? String(r.expectedSha256) : undefined,
        actualHash: r.actualSha256 ? String(r.actualSha256) : undefined,
        durationSec: Number(r.durationSec || 0),
        updatedAt: r.updatedAt ? Date.parse(String(r.updatedAt)) : Date.now(),
      }));
    } catch { return null; }
  },
  async clearTransfers(deviceId: string): Promise<void> {
    if (!getDeviceToken()) return;
    await fetch(apiUrl(`/api/transfers?deviceId=${encodeURIComponent(deviceId)}`), { method: 'DELETE', headers: authHeaders() }).catch(() => {});
  },
  async listTrustedDevices(ownerDeviceId: string): Promise<TrustedDevice[] | null> {
    if (!getDeviceToken()) return null;
    try {
      const res = await fetch(apiUrl(`/api/trusted-devices?ownerDeviceId=${encodeURIComponent(ownerDeviceId)}`), { headers: authHeaders() });
      if (!res.ok) return null;
      const rows = (await res.json()) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        deviceId: String(r.trustedDeviceId), name: String(r.trustedName),
        deviceType: (r.trustedType as TrustedDevice['deviceType']) || 'browser',
        platform: String(r.trustedPlatform || 'Browser'),
        trustedAt: r.trustedAt ? Date.parse(String(r.trustedAt)) : Date.now(),
        lastConnectedAt: r.lastConnectedAt ? Date.parse(String(r.lastConnectedAt)) : Date.now(),
      }));
    } catch { return null; }
  },
  async trustDevice(ownerDeviceId: string, device: { deviceId: string; name: string; deviceType: string; platform?: string }): Promise<void> {
    if (!getDeviceToken()) return;
    await fetch(apiUrl(`/api/trusted-devices?ownerDeviceId=${encodeURIComponent(ownerDeviceId)}`), {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(device),
    }).catch(() => {});
  },
  async untrustDevice(ownerDeviceId: string, trustedDeviceId: string): Promise<void> {
    if (!getDeviceToken()) return;
    await fetch(apiUrl(`/api/trusted-devices/${encodeURIComponent(trustedDeviceId)}?ownerDeviceId=${encodeURIComponent(ownerDeviceId)}`), { method: 'DELETE', headers: authHeaders() }).catch(() => {});
  },
  async listSecurityEvents(deviceId: string): Promise<SecurityEvent[] | null> {
    if (!getDeviceToken()) return null;
    try {
      const res = await fetch(apiUrl(`/api/security-events?deviceId=${encodeURIComponent(deviceId)}`), { headers: authHeaders() });
      if (!res.ok) return null;
      const rows = (await res.json()) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id), type: String(r.eventType), title: String(r.title),
        detail: String(r.detail || ''), severity: (r.severity as EventSeverity) || 'info',
        timestamp: r.createdAt ? Date.parse(String(r.createdAt)) : Date.now(),
      }));
    } catch { return null; }
  },
  async logSecurityEvent(deviceId: string, type: string, title: string, detail: string, severity: EventSeverity): Promise<void> {
    if (!getDeviceToken()) return;
    await fetch(apiUrl('/api/security-events'), {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ deviceId, type, title, detail, severity }),
    }).catch(() => {});
  },
  async clearSecurityEvents(deviceId: string): Promise<void> {
    if (!getDeviceToken()) return;
    await fetch(apiUrl(`/api/security-events?deviceId=${encodeURIComponent(deviceId)}`), { method: 'DELETE', headers: authHeaders() }).catch(() => {});
  },
  async submitContact(payload: { name: string; email: string; phone: string; reason: string; message: string }): Promise<{ ok: boolean; error?: string; message?: string }> {
    try {
      const res = await fetch(apiUrl('/api/contact'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return (await res.json()) as { ok: boolean; error?: string; message?: string };
    } catch {
      return { ok: false, error: 'Could not reach the server. Please try again.' };
    }
  },
};
