/**
 * Resolves REST API and WebSocket signaling endpoints.
 *
 * - Local Vite dev and same-origin Docker/Caddy deployments leave VITE_BACKEND_URL
 *   unset so relative paths (/api/*, /ws/signaling) continue working unchanged.
 * - Split deployments (e.g., frontend on Vercel, Spring Boot backend on Railway/Render/VPS)
 *   set VITE_BACKEND_URL=https://api.example.com (and optionally VITE_WS_URL).
 */

const rawBackendUrl = (import.meta.env.VITE_BACKEND_URL ?? '').trim().replace(/\/+$/, '');
const rawWsUrl = (import.meta.env.VITE_WS_URL ?? '').trim().replace(/\/+$/, '');

export const BACKEND_BASE_URL = rawBackendUrl;

export function isExternalBackend(): boolean {
  return Boolean(rawBackendUrl || rawWsUrl);
}

export function isLocalFrontendHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]'
    || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(h);
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return rawBackendUrl ? `${rawBackendUrl}${normalized}` : normalized;
}

export function wsSignalingUrl(): string {
  if (rawWsUrl) {
    return rawWsUrl.endsWith('/ws/signaling') ? rawWsUrl : `${rawWsUrl}/ws/signaling`;
  }
  if (rawBackendUrl) {
    try {
      const parsed = new URL(rawBackendUrl);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/signaling`;
    } catch {
      // Fall through to current origin if VITE_BACKEND_URL is malformed
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/signaling`;
}

/**
 * Returns true when running on a static-only host (*.vercel.app) without a
 * configured Spring Boot backend URL.
 */
export function isStaticHostWithoutBackend(): boolean {
  if (rawBackendUrl || rawWsUrl) return false;
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('.vercel.app');
}
