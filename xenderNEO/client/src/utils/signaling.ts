import { safeRandomId } from './crypto.ts';
import type { WsAck } from '../types/protocol.ts';

type EventHandler = (data: unknown) => void;
interface PendingRequest { resolve: (ack: WsAck<unknown>) => void; timer: ReturnType<typeof setTimeout>; }

/**
 * Dual-transport signaling client for Java + Spring Boot:
 * 1. Tries raw WebSocket (/ws/signaling) first for lowest latency.
 * 2. Automatically falls back to HTTP long-polling (/api/signal/*) if the Wi-Fi AP,
 *    browser, or proxy blocks/drops WebSocket Upgrade requests!
 * Both transports share the exact same presence & pairing session state on the server.
 */
export class SignalingClient {
  private ws: WebSocket | null = null;
  private httpClientId: string | null = null;
  private httpClientToken: string | null = null;
  private transport: 'none' | 'ws' | 'http' = 'none';
  private pollAbort: AbortController | null = null;
  private wsConnectTimeout: ReturnType<typeof setTimeout> | null = null;

  private readonly listeners = new Map<string, Set<EventHandler>>();
  private readonly pending = new Map<string, PendingRequest>();
  private openWaiters: Array<(ok: boolean) => void> = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private manualClose = false;
  private attempts = 0;

  get connected(): boolean {
    if (this.transport === 'ws') return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
    if (this.transport === 'http') return this.httpClientId !== null;
    return false;
  }

  get activeTransport(): 'none' | 'ws' | 'http' {
    return this.transport;
  }

  connect(): void {
    this.manualClose = false;
    if (this.connected) return;
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;
    this.tryWebSocket();
  }

  /**
   * Immediately retry connecting (used by Retry button, window online,
   * and tab visibilitychange when returning from camera/background).
   */
  forceReconnect(): void {
    this.manualClose = false;
    if (this.connected) return;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this.attempts = 0;
    if (this.ws) { this.detachAndCloseWs(this.ws); this.ws = null; }
    if (this.pollAbort) { this.pollAbort.abort(); this.pollAbort = null; }
    this.httpClientId = null;
    this.httpClientToken = null;
    this.transport = 'none';
    this.tryWebSocket();
  }

  private tryWebSocket(): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${proto}//${window.location.host}/ws/signaling`);
    } catch {
      void this.startHttpFallback();
      return;
    }
    this.ws = ws;
    let opened = false;

    if (this.wsConnectTimeout) clearTimeout(this.wsConnectTimeout);
    this.wsConnectTimeout = setTimeout(() => {
      if (this.ws === ws && !opened) {
        this.detachAndCloseWs(ws);
        void this.startHttpFallback();
      }
    }, 2500);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      opened = true;
      if (this.wsConnectTimeout) { clearTimeout(this.wsConnectTimeout); this.wsConnectTimeout = null; }
      this.transport = 'ws';
      this.attempts = 0;
      this.resolveOpenWaiters(true);
      this.dispatch('connect', { transport: 'ws' });
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.ws === ws && ws.readyState === WebSocket.OPEN) this.emit('ping', {});
      }, 25_000);
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      let msg: { type?: string; requestId?: string; ok?: boolean; data?: unknown; error?: string };
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (msg.type === 'ack' && msg.requestId) {
        const req = this.pending.get(msg.requestId);
        if (req) {
          clearTimeout(req.timer);
          this.pending.delete(msg.requestId);
          req.resolve({ ok: Boolean(msg.ok), data: msg.data, error: msg.error });
        }
        return;
      }
      if (msg.type) this.dispatch(msg.type, msg.data);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.wsConnectTimeout) { clearTimeout(this.wsConnectTimeout); this.wsConnectTimeout = null; }
      if (!opened && !this.manualClose) {
        // WS handshake blocked or failed -> immediately fall back to plain HTTP polling!
        void this.startHttpFallback();
        return;
      }
      this.transport = 'none';
      this.cleanupTimers();
      this.resolveOpenWaiters(false);
      this.failPending('Connection lost.');
      this.dispatch('disconnect', {});
      if (!this.manualClose) this.scheduleReconnect();
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      // onclose will trigger automatic HTTP fallback
    };
  }

  private async startHttpFallback(): Promise<void> {
    if (this.manualClose || this.transport === 'http') return;
    try {
      const res = await fetch('/api/signal/open', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { ok?: boolean; clientId?: string; token?: string };
      if (!data.ok || !data.clientId || !data.token || this.manualClose) throw new Error('Invalid signaling session');

      this.httpClientId = data.clientId;
      this.httpClientToken = data.token;
      this.transport = 'http';
      this.attempts = 0;
      this.resolveOpenWaiters(true);
      this.dispatch('connect', { transport: 'http' });
      void this.httpPollLoop(data.clientId, data.token);
    } catch {
      this.transport = 'none';
      this.httpClientId = null;
      this.httpClientToken = null;
      this.resolveOpenWaiters(false);
      this.dispatch('disconnect', {});
      if (!this.manualClose) this.scheduleReconnect();
    }
  }

  private async httpPollLoop(clientId: string, token: string): Promise<void> {
    let transientErrors = 0;
    while (!this.manualClose && this.transport === 'http' && this.httpClientId === clientId) {
      const ctrl = new AbortController();
      this.pollAbort = ctrl;
      try {
        const res = await fetch(`/api/signal/poll?clientId=${encodeURIComponent(clientId)}`, {
          signal: ctrl.signal,
          headers: { 'X-Signal-Token': token },
        });
        if (res.status === 404 || res.status === 401) throw new Error('Session expired');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        transientErrors = 0;
        const body = (await res.json()) as { events?: Array<{ type?: string; data?: unknown }> };
        if (Array.isArray(body.events)) {
          for (const ev of body.events) {
            if (ev.type) this.dispatch(ev.type, ev.data);
          }
        }
      } catch (err) {
        if (this.manualClose || (err instanceof DOMException && err.name === 'AbortError')) return;
        const msg = err instanceof Error ? err.message : '';
        // Retry brief Wi-Fi hiccups before marking disconnected
        if (msg !== 'Session expired' && transientErrors < 2) {
          transientErrors += 1;
          await new Promise((r) => setTimeout(r, 600 * transientErrors));
          continue;
        }
        this.httpClientId = null;
        this.httpClientToken = null;
        this.transport = 'none';
        this.dispatch('disconnect', {});
        this.scheduleReconnect();
        return;
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = Math.min(800 * Math.pow(1.4, this.attempts), 4000);
    this.attempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualClose) this.connect();
    }, delay);
  }

  private waitForOpen(timeoutMs = 5500): Promise<boolean> {
    if (this.connected) return Promise.resolve(true);
    if (this.transport === 'none' && (!this.ws || this.ws.readyState >= WebSocket.CLOSING)) {
      this.connect();
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.openWaiters = this.openWaiters.filter((w) => w !== done);
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), timeoutMs);
      this.openWaiters.push(done);
    });
  }

  private resolveOpenWaiters(ok: boolean): void {
    const waiters = this.openWaiters.splice(0);
    for (const w of waiters) w(ok);
  }

  on<T = unknown>(event: string, handler: (data: T) => void): () => void {
    const set = this.listeners.get(event) ?? new Set<EventHandler>();
    set.add(handler as EventHandler);
    this.listeners.set(event, set);
    return () => { set.delete(handler as EventHandler); };
  }

  emit(type: string, payload?: unknown): void {
    if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, payload }));
      return;
    }
    if (this.transport === 'http' && this.httpClientId && this.httpClientToken) {
      void fetch('/api/signal/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Signal-Token': this.httpClientToken },
        body: JSON.stringify({ clientId: this.httpClientId, type, payload }),
      }).catch(() => {});
    }
  }

  async request<T = unknown>(type: string, payload?: unknown, timeoutMs = 8000): Promise<WsAck<T>> {
    if (!this.connected) {
      const opened = await this.waitForOpen(5500);
      if (!opened) {
        return { ok: false, error: 'Unable to connect right now. Make sure both devices are on the same Wi-Fi and try again.' };
      }
    }

    if (this.transport === 'http' && this.httpClientId && this.httpClientToken) {
      try {
        const res = await fetch('/api/signal/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Signal-Token': this.httpClientToken },
          body: JSON.stringify({ clientId: this.httpClientId, type, requestId: safeRandomId(), payload }),
        });
        const ack = (await res.json()) as WsAck<T>;
        return { ok: Boolean(ack.ok), data: ack.data, error: ack.error };
      } catch {
        return { ok: false, error: 'Lost connection. Please make sure both devices stay on the same Wi-Fi.' };
      }
    }

    const requestId = safeRandomId();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, error: 'Signaling server request timed out.' });
      }, timeoutMs);
      this.pending.set(requestId, { resolve: resolve as (ack: WsAck<unknown>) => void, timer });
      this.ws!.send(JSON.stringify({ type, requestId, payload }));
    });
  }

  disconnect(): void {
    this.manualClose = true;
    this.cleanupTimers();
    this.resolveOpenWaiters(false);
    this.failPending('Disconnected.');
    if (this.wsConnectTimeout) { clearTimeout(this.wsConnectTimeout); this.wsConnectTimeout = null; }
    if (this.ws) {
      this.detachAndCloseWs(this.ws);
      this.ws = null;
    }
    if (this.pollAbort) { this.pollAbort.abort(); this.pollAbort = null; }
    if (this.httpClientId) {
      const id = this.httpClientId;
      const tok = this.httpClientToken;
      this.httpClientId = null;
      this.httpClientToken = null;
      void fetch('/api/signal/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(tok ? { 'X-Signal-Token': tok } : {}) },
        body: JSON.stringify({ clientId: id }),
        keepalive: true,
      }).catch(() => {});
    }
    this.transport = 'none';
  }

  private detachAndCloseWs(ws: WebSocket): void {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    try { ws.close(); } catch { /* ignore */ }
  }

  private dispatch(event: string, data: unknown): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const h of set) h(data);
  }

  private failPending(error: string): void {
    for (const [, req] of this.pending.entries()) { clearTimeout(req.timer); req.resolve({ ok: false, error }); }
    this.pending.clear();
  }

  private cleanupTimers(): void {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
  }
}
