export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'browser';
export type TransferDirection = 'sent' | 'received';
export type TransferStatus = 'queued' | 'transferring' | 'paused' | 'verifying' | 'completed' | 'failed' | 'cancelled';
export type EventSeverity = 'info' | 'success' | 'warning' | 'error';
export type AppView =
  | 'landing' | 'home' | 'devices' | 'transfers' | 'files' | 'shield' | 'settings' | 'about'
  | 'connect-pc' | 'send' | 'receive' | 'transfer' | 'complete';

export interface PeerDevice {
  id: string; deviceId: string; name: string; deviceType: DeviceType;
  platform?: string; onlineAt?: number; busy?: boolean;
}

export interface FileMeta {
  id: string; name: string; relativePath: string; size: number; type: string; sha256: string;
}

export interface IndexedFileRecord extends FileMeta {
  category: string; verified: boolean; sourceDevice: string;
  direction: TransferDirection; collectionIds: string[]; createdAt: number; blob: Blob | null;
}

export interface TransferRecord {
  id: string; name: string; size: number; fileType?: string; direction: TransferDirection; status: TransferStatus;
  peerName?: string; peerPlatform?: string;
  verified: boolean; verifyStatus?: 'verified' | 'mismatch' | 'unverified';
  expectedHash?: string; actualHash?: string; durationSec?: number; updatedAt: number;
}

export interface TrustedDevice {
  deviceId: string; name: string; deviceType: DeviceType; platform: string; trustedAt: number; lastConnectedAt: number;
}

export interface FileCollection { id: string; name: string; color: string; system: boolean; }

export interface SecurityEvent {
  id: string; type: string; title: string; detail: string; severity: EventSeverity; timestamp: number;
}

export interface AppSettings {
  deviceName: string; chunkSize: number; adaptiveChunks: boolean; transferMode: 'turbo' | 'webrtc';
  requireConsent: boolean; autoVerify: boolean; autoDownload: boolean;
}

export interface ActiveQueueItem {
  id: string; name: string; size: number; direction: TransferDirection; status: TransferStatus;
  percent: number; transferredBytes?: number; speedBps?: number; etaSec?: number;
  chunkIndex?: number; totalChunks?: number; quality?: 'Excellent' | 'Good' | 'Fair';
}

export interface TransferProgress {
  fileId?: string; transferredBytes: number; totalBytes: number; chunkIndex?: number;
  totalChunks?: number; percent: number; speedBps: number; etaSec: number;
  quality?: 'Excellent' | 'Good' | 'Fair';
  connectionLabel?: string;
  rttMs?: number | null;
  writerMode?: 'opfs' | 'memory';
}

export interface TransferFileResult {
  metadata: FileMeta; expectedHash: string; actualHash: string; verified: boolean;
  verifyStatus?: 'verified' | 'mismatch' | 'unverified';
  durationSec: number; downloadUrl: string;
}

export interface IncomingInvite {
  code: string; fromDevice?: PeerDevice; mode: string; files: FileMeta[]; totalSize: number; expiresAt: number;
}

export type WebRtcSignalPayload =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'candidate'; candidate: RTCIceCandidateInit };

export interface WsAck<T = unknown> { ok: boolean; data?: T; error?: string; }
