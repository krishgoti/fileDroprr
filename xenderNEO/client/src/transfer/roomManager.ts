export type RoomReceiverStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'CONNECTING'
  | 'TRANSFERRING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'DISCONNECTED'
  | 'FAILED';

export interface RoomReceiverState {
  receiverId: string;
  name: string;
  deviceType: string;
  platform: string;
  status: RoomReceiverStatus;
  percent: number;
  speedBps: number;
  bytesSent: number;
  totalBytes: number;
  joinedAt: number;
  error?: string;
}

export interface ReceiverConnectionHandle {
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  abortController: AbortController;
  pendingIce: RTCIceCandidateInit[];
}

/**
 * Pure multi-receiver room state & concurrency coordinator.
 * Keeps one independent peer connection/DataChannel per receiver while reading
 * from the SAME immutable File handle (zero per-receiver RAM duplication).
 */
export class RoomReceiverRegistry {
  private readonly states = new Map<string, RoomReceiverState>();
  private readonly handles = new Map<string, ReceiverConnectionHandle>();
  readonly maxConcurrent: number;

  constructor(maxConcurrent = 3) {
    this.maxConcurrent = Math.max(1, Math.min(maxConcurrent, 10));
  }

  addPending(info: { receiverId: string; name: string; deviceType?: string; platform?: string; totalBytes: number; joinedAt?: number }): RoomReceiverState {
    const state: RoomReceiverState = {
      receiverId: info.receiverId,
      name: info.name || 'Receiver Device',
      deviceType: info.deviceType || 'browser',
      platform: info.platform || 'Browser',
      status: 'PENDING',
      percent: 0,
      speedBps: 0,
      bytesSent: 0,
      totalBytes: info.totalBytes,
      joinedAt: info.joinedAt || Date.now(),
    };
    this.states.set(info.receiverId, state);
    return state;
  }

  countActiveTransfers(): number {
    let n = 0;
    for (const s of this.states.values()) {
      if (s.status === 'APPROVED' || s.status === 'CONNECTING' || s.status === 'TRANSFERRING') n += 1;
    }
    return n;
  }

  canApproveMore(): boolean {
    return this.countActiveTransfers() < this.maxConcurrent;
  }

  updateStatus(receiverId: string, status: RoomReceiverStatus, error?: string): RoomReceiverState | null {
    const cur = this.states.get(receiverId);
    if (!cur) return null;
    cur.status = status;
    if (error !== undefined) cur.error = error;
    return { ...cur };
  }

  updateProgress(receiverId: string, bytesSent: number, totalBytes: number, speedBps: number): RoomReceiverState | null {
    const cur = this.states.get(receiverId);
    if (!cur) return null;
    cur.bytesSent = bytesSent;
    cur.totalBytes = totalBytes;
    cur.speedBps = speedBps;
    cur.percent = totalBytes > 0 ? Math.min(100, (bytesSent / totalBytes) * 100) : 0;
    if (cur.status !== 'COMPLETED' && cur.status !== 'CANCELLED' && cur.status !== 'DISCONNECTED') {
      cur.status = 'TRANSFERRING';
    }
    return { ...cur };
  }

  attachHandle(receiverId: string, handle: ReceiverConnectionHandle): void {
    this.detachHandle(receiverId);
    this.handles.set(receiverId, handle);
  }

  getHandle(receiverId: string): ReceiverConnectionHandle | undefined {
    return this.handles.get(receiverId);
  }

  detachHandle(receiverId: string): void {
    const h = this.handles.get(receiverId);
    if (!h) return;
    this.handles.delete(receiverId);
    try { h.abortController.abort(); } catch { /* ignore */ }
    h.dc.onmessage = null;
    h.dc.onopen = null;
    h.dc.onclose = null;
    try { h.dc.close(); } catch { /* ignore */ }
    h.pc.onicecandidate = null;
    h.pc.onconnectionstatechange = null;
    try { h.pc.close(); } catch { /* ignore */ }
  }

  cancelReceiver(receiverId: string): void {
    this.detachHandle(receiverId);
    this.updateStatus(receiverId, 'CANCELLED');
  }

  markDisconnected(receiverId: string): void {
    this.detachHandle(receiverId);
    const cur = this.states.get(receiverId);
    if (cur && cur.status !== 'COMPLETED' && cur.status !== 'REJECTED' && cur.status !== 'CANCELLED') {
      cur.status = 'DISCONNECTED';
    }
  }

  snapshot(): RoomReceiverState[] {
    return [...this.states.values()].map((s) => ({ ...s })).sort((a, b) => a.joinedAt - b.joinedAt);
  }

  disposeAll(): void {
    for (const id of [...this.handles.keys()]) this.detachHandle(id);
    this.states.clear();
  }
}
