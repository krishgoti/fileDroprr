import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ClipboardCopy, FolderOpen, Home, Info, Laptop, Loader2, Settings, ShieldCheck, X } from 'lucide-react';
import DashboardLayout from './components/dashboard/DashboardLayout.tsx';
import type { NavItem } from './components/dashboard/Sidebar.tsx';
import ConfirmModal, { type ConfirmDialogState } from './components/ConfirmModal.tsx';
import LandingView from './components/landing/LandingView.tsx';
import HomeView from './views/HomeView.tsx';

// Lazy-load secondary views so the initial homepage paints fast on mobile and desktop
const DevicesView = lazy(() => import('./views/DevicesView.tsx'));
const TransfersView = lazy(() => import('./views/TransfersView.tsx'));
const FilesView = lazy(() => import('./views/FilesView.tsx'));
const ShieldView = lazy(() => import('./views/ShieldView.tsx'));
const SettingsView = lazy(() => import('./views/SettingsView.tsx'));
const AboutView = lazy(() => import('./views/AboutView.tsx'));
const ConnectPcView = lazy(() => import('./views/ConnectPcView.tsx'));
const SendScreen = lazy(() => import('./screens/SendScreen.tsx'));
const ReceiveScreen = lazy(() => import('./screens/ReceiveScreen.tsx'));
const TransferScreen = lazy(() => import('./screens/TransferScreen.tsx'));
const CompleteScreen = lazy(() => import('./screens/CompleteScreen.tsx'));
import { computeFileSha256, formatBytes, normalizePairingCodeInput, safeRandomId, sanitizeFilename, validateSelectedFile } from './utils/crypto.ts';
import { DEFAULT_CHUNK_SIZE, createPeerConnection, sendControlMessage, sendMissingChunksOverDataChannel, shouldAttemptIceRestart, streamFileOverDataChannel } from './utils/webrtc.ts';
import { ChunkBitmap, decodeChunkFrame, isTransferComplete } from './transfer/chunkConfig.ts';
import { ACK_INTERVAL_CHUNKS, ACK_INTERVAL_MS, RetryBudget, decodeChunkRanges, encodeChunkRanges, type ChunkRange } from './transfer/resumeProtocol.ts';
import { ResumeStore, type ResumeManifest } from './transfer/resumeStore.ts';
import { RoomReceiverRegistry, type RoomReceiverState } from './transfer/roomManager.ts';
import type { TransferLifecycleState } from './transfer/transferState.ts';
import { createIndexedReceiveWriter, type IndexedMemoryWriter } from './transfer/streamWriter.ts';
import { samplePeerStats, type PeerStatsSnapshot } from './transfer/webrtcStats.ts';
import { downloadFileTurboStream, getTurboStreamStatus, requestTurboDownloadUrl, uploadFileTurbo } from './utils/turbo.ts';
import { BackendApi, type IceConfigResponse } from './utils/api.ts';
import { isExternalBackend, isLocalFrontendHost } from './utils/endpoints.ts';
import { SignalingClient } from './utils/signaling.ts';
import { LocalStore, detectDeviceProfile, getOrCreateDeviceId } from './utils/storage.ts';
import type { ActiveQueueItem, AppSettings, AppView, EventSeverity, FileCollection, FileMeta, IncomingInvite, IndexedFileRecord, PeerDevice, SecurityEvent, TransferFileResult, TransferProgress, TransferRecord, TrustedDevice, WebRtcSignalPayload } from './types/protocol.ts';

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'devices', label: 'Devices', icon: Laptop },
  { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
  { id: 'files', label: 'My Files', icon: FolderOpen },
  { id: 'shield', label: 'NEO Shield', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'about', label: 'About Us', icon: Info },
];

export default function App() {
  const [view, setView] = useState<AppView>('landing');
  const [connectPcReturnView, setConnectPcReturnView] = useState<'landing' | 'home' | 'devices'>('home');
  const [role, setRole] = useState<'sender' | 'receiver' | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [settings, setSettings] = useState<AppSettings>({
    deviceName: detectDeviceProfile().defaultName,
    chunkSize: DEFAULT_CHUNK_SIZE,
    adaptiveChunks: true,
    transferMode: isExternalBackend() ? 'webrtc' : 'turbo',
    requireConsent: true,
    autoVerify: true,
    autoDownload: false,
  });

  const deviceProfileRef = useRef(detectDeviceProfile());
  const deviceIdRef = useRef(getOrCreateDeviceId());
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  const [indexedFiles, setIndexedFiles] = useState<IndexedFileRecord[]>([]);
  const [transferHistory, setTransferHistory] = useState<TransferRecord[]>([]);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([]);
  const [collections, setCollections] = useState<FileCollection[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);

  const signalingRef = useRef<SignalingClient | null>(null);
  const [signalingStatus, setSignalingStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const [signalingTransport, setSignalingTransport] = useState<'none' | 'ws' | 'http'>('none');
  const [lanUrl, setLanUrl] = useState('');
  const [nearbyDevices, setNearbyDevices] = useState<PeerDevice[]>([]);
  const [connectedPeer, setConnectedPeer] = useState<PeerDevice | null>(null);
  const [hasOpenChannel, setHasOpenChannel] = useState(false);
  const [iceConfig, setIceConfig] = useState<IceConfigResponse>({ iceServers: [], mode: 'lan-only', turnConfigured: false, ttlSeconds: 0, expiresAt: 0 });
  const [pcConnState, setPcConnState] = useState('idle');
  const [iceConnState, setIceConnState] = useState('idle');
  const [iceRestarts, setIceRestarts] = useState(0);
  const [livePeerStats, setLivePeerStats] = useState<PeerStatsSnapshot | null>(null);
  const iceConfigRef = useRef<IceConfigResponse>(iceConfig);
  const iceRestartCountRef = useRef(0);
  const iceRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { iceConfigRef.current = iceConfig; }, [iceConfig]);

  const [incomingInvite, setIncomingInvite] = useState<IncomingInvite | null>(null);
  const [incomingClipboard, setIncomingClipboard] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [sendFiles, setSendFiles] = useState<File[]>([]);
  const [sendMetas, setSendMetas] = useState<FileMeta[]>([]);
  const [targetDevice, setTargetDevice] = useState<PeerDevice | null>(null);
  const [isHashing, setIsHashing] = useState(false);
  const [hashingProgress, setHashingProgress] = useState(0);
  const [pairingCode, setPairingCode] = useState('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [sendStatus, setSendStatus] = useState('idle');
  const [sendError, setSendError] = useState('');
  const [roomMode, setRoomMode] = useState(false);
  const [maxReceivers, setMaxReceivers] = useState(5);
  const [allowLateJoin, setAllowLateJoin] = useState(true);
  const [roomReceivers, setRoomReceivers] = useState<RoomReceiverState[]>([]);
  const roomRegistryRef = useRef(new RoomReceiverRegistry(3));
  const roomModeRef = useRef(false);
  const activeRoomReceiverIdRef = useRef<string | null>(null);
  const pendingResumeRef = useRef<ResumeManifest | null>(null);
  useEffect(() => { roomModeRef.current = roomMode; }, [roomMode]);

  const [initialCode, setInitialCode] = useState('');
  const [receiveState, setReceiveState] = useState('idle');
  const [incomingMeta, setIncomingMeta] = useState<FileMeta | null>(null);
  const [incomingFilesList, setIncomingFilesList] = useState<FileMeta[]>([]);
  const [receiveError, setReceiveError] = useState('');

  const [activeQueue, setActiveQueue] = useState<ActiveQueueItem[]>([]);
  const [transferLifecycle, setTransferLifecycle] = useState<TransferLifecycleState>('CREATED');
  const [resumableManifests, setResumableManifests] = useState<ResumeManifest[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState<TransferProgress>({ transferredBytes: 0, totalBytes: 0, percent: 0, speedBps: 0, etaSec: 0 });
  const [isVerifying, setIsVerifying] = useState(false);
  const [batchResults, setBatchResults] = useState<TransferFileResult[]>([]);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const peerStatsRef = useRef<PeerStatsSnapshot | null>(null);
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const sendFilesRef = useRef<File[]>([]);
  const sendMetasRef = useRef<FileMeta[]>([]);
  const incomingMetaRef = useRef<FileMeta | null>(null);
  const connectedPeerRef = useRef<PeerDevice | null>(null);
  const downloadUrlsRef = useRef<string[]>([]);
  const opfsCleanupsRef = useRef<Array<() => Promise<void>>>([]);
  const batchResultsRef = useRef<TransferFileResult[]>([]);
  const roleRef = useRef<'sender' | 'receiver' | null>(null);
  const pairingCodeRef = useRef('');
  const turboTokenRef = useRef('');
  const [hasTurboToken, setHasTurboToken] = useState(false);

  useEffect(() => { sendFilesRef.current = sendFiles; }, [sendFiles]);
  useEffect(() => { sendMetasRef.current = sendMetas; }, [sendMetas]);
  useEffect(() => { incomingMetaRef.current = incomingMeta; }, [incomingMeta]);
  useEffect(() => { connectedPeerRef.current = connectedPeer; }, [connectedPeer]);
  useEffect(() => { roleRef.current = role; }, [role]);
  useEffect(() => { pairingCodeRef.current = pairingCode; }, [pairingCode]);

  const receiveBufferRef = useRef<{
    transferId: string; fileId: string | null; writer: IndexedMemoryWriter | null;
    earlyChunks: Array<{ idx: number; payload: Uint8Array }>;
    pendingIdbChunks: Array<{ idx: number; payload: Uint8Array }>;
    persistEnabled: boolean; retryBudget: RetryBudget; lastAckAt: number; chunksSinceAck: number;
    bitmap: ChunkBitmap | null; chunkSize: number; receivedBytes: number; totalChunks: number;
    verifyMode: 'full' | 'sampled' | 'none'; startedAt: number; lastUiAt: number; active: boolean; finalized?: boolean;
  }>({
    transferId: '', fileId: null, writer: null, earlyChunks: [], pendingIdbChunks: [],
    persistEnabled: false, retryBudget: new RetryBudget(3), lastAckAt: 0, chunksSinceAck: 0,
    bitmap: null, chunkSize: DEFAULT_CHUNK_SIZE, receivedBytes: 0, totalChunks: 0, verifyMode: 'full',
    startedAt: 0, lastUiAt: 0, active: false, finalized: false,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 3200);
  }, []);

  const refreshLocalData = useCallback(async () => {
    const devId = deviceIdRef.current;
    try {
      const [files, lh, lt, cols, le, ph, pt, pe, resumable] = await Promise.all([
        LocalStore.listFiles(), LocalStore.listTransfers(), LocalStore.listTrustedDevices(),
        LocalStore.listCollections(), LocalStore.listSecurityEvents(),
        BackendApi.listTransfers(devId), BackendApi.listTrustedDevices(devId), BackendApi.listSecurityEvents(devId),
        ResumeStore.listResumableManifests(),
      ]);
      setIndexedFiles(files); setCollections(cols); setResumableManifests(resumable);
      setTransferHistory(ph && ph.length >= lh.length ? ph : lh);
      setTrustedDevices(pt && pt.length >= lt.length ? pt : lt);
      setSecurityEvents(pe && pe.length >= le.length ? pe : le);
    } catch { /* ignore */ }
  }, []);

  const logEvent = useCallback(async (type: string, title: string, detail = '', severity: EventSeverity = 'info') => {
    try {
      await Promise.all([
        LocalStore.logSecurityEvent(type, title, detail, severity),
        BackendApi.logSecurityEvent(deviceIdRef.current, type, title, detail, severity),
      ]);
      setSecurityEvents(await LocalStore.listSecurityEvents());
    } catch { /* ignore */ }
  }, []);

  const registerSelf = useCallback((name?: string) => {
    signalingRef.current?.request<{ selfId: string; devices: PeerDevice[] }>('register-device', {
      deviceId: deviceIdRef.current, name: name ?? settingsRef.current.deviceName,
      deviceType: deviceProfileRef.current.deviceType, platform: deviceProfileRef.current.platform,
    }).then((r) => { if (r.ok && r.data?.devices) setNearbyDevices(r.data.devices); });
  }, []);

  const refreshIceConfig = useCallback(async (): Promise<IceConfigResponse> => {
    const cfg = await BackendApi.iceServers(deviceIdRef.current);
    setIceConfig(cfg);
    iceConfigRef.current = cfg;
    return cfg;
  }, []);

  useEffect(() => {
    LocalStore.getAllSettings().then((saved) => {
      if (saved.theme === 'light' || saved.theme === 'dark') {
        setTheme(saved.theme);
        document.documentElement.setAttribute('data-theme', saved.theme);
      }
      const nextName = typeof saved.deviceName === 'string' && saved.deviceName.trim() ? saved.deviceName.trim() : settingsRef.current.deviceName;
      setSettings((prev) => ({
        deviceName: nextName, chunkSize: Number(saved.chunkSize) || prev.chunkSize,
        adaptiveChunks: saved.adaptiveChunks !== false,
        transferMode: saved.transferMode === 'webrtc' || saved.transferMode === 'turbo'
          ? saved.transferMode
          : (isExternalBackend() ? 'webrtc' : 'turbo'),
        requireConsent: saved.requireConsent !== false, autoVerify: saved.autoVerify !== false, autoDownload: Boolean(saved.autoDownload),
      }));
      if (signalingRef.current?.connected) registerSelf(nextName);
    }).catch(() => {});
    void Promise.all([
      BackendApi.ensureDeviceAuth(deviceIdRef.current, {
        name: settingsRef.current.deviceName,
        deviceType: deviceProfileRef.current.deviceType,
        platform: deviceProfileRef.current.platform,
      }),
      ResumeStore.pruneExpiredManifests(),
    ]).then(() => {
      void refreshLocalData();
      void refreshIceConfig();
    });
  }, [refreshIceConfig, refreshLocalData, registerSelf]);

  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next); LocalStore.setSetting('theme', next).catch(() => {});
  };

  const handleUpdateSetting = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    LocalStore.setSetting(key, value).catch(() => {});
    if (key === 'deviceName' && signalingRef.current?.connected) registerSelf(String(value));
  };

  const revokeAllDownloadUrls = useCallback(() => {
    for (const url of downloadUrlsRef.current) URL.revokeObjectURL(url);
    downloadUrlsRef.current = [];
    for (const fn of opfsCleanupsRef.current.splice(0)) void fn();
  }, []);

  const stopStatsPolling = useCallback(() => {
    if (statsTimerRef.current) { clearInterval(statsTimerRef.current); statsTimerRef.current = null; }
    peerStatsRef.current = null;
    setLivePeerStats(null);
  }, []);

  const startStatsPolling = useCallback((pc: RTCPeerConnection) => {
    stopStatsPolling();
    statsTimerRef.current = setInterval(async () => {
      const snap = await samplePeerStats(pc, peerStatsRef.current, roleRef.current);
      if (snap) {
        peerStatsRef.current = snap;
        setLivePeerStats(snap);
      }
    }, 1000);
  }, [stopStatsPolling]);

  const closePeerConnection = useCallback(() => {
    stopStatsPolling();
    if (iceRestartTimerRef.current) { clearTimeout(iceRestartTimerRef.current); iceRestartTimerRef.current = null; }
    iceRestartCountRef.current = 0; setIceRestarts(0); setPcConnState('idle'); setIceConnState('idle');
    if (abortControllerRef.current) { abortControllerRef.current.abort(); abortControllerRef.current = null; }
    pausedRef.current = false; setIsPaused(false); setHasOpenChannel(false); setConnectedPeer(null);
    if (dcRef.current) {
      dcRef.current.onmessage = null; dcRef.current.onopen = null; dcRef.current.onclose = null; dcRef.current.onerror = null;
      try { dcRef.current.close(); } catch { /* ignore */ } dcRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null; pcRef.current.ondatachannel = null; pcRef.current.onconnectionstatechange = null; pcRef.current.oniceconnectionstatechange = null;
      try { pcRef.current.close(); } catch { /* ignore */ } pcRef.current = null;
    }
    pendingIceRef.current = [];
  }, [stopStatsPolling]);

  const resetReceiveBuffer = useCallback(() => {
    const prev = receiveBufferRef.current;
    if (prev.writer) { void prev.writer.abort(); }
    receiveBufferRef.current = {
      transferId: '', fileId: null, writer: null, earlyChunks: [], pendingIdbChunks: [],
      persistEnabled: false, retryBudget: new RetryBudget(3), lastAckAt: 0, chunksSinceAck: 0,
      bitmap: null, chunkSize: DEFAULT_CHUNK_SIZE, receivedBytes: 0, totalChunks: 0, verifyMode: 'full',
      startedAt: 0, lastUiAt: 0, active: false, finalized: true,
    };
  }, []);

  useEffect(() => {
    if (!isExternalBackend() && isLocalFrontendHost()) {
      BackendApi.networkInfo().then((d) => {
        if (d.primaryIp) {
          const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
          setLanUrl(`${proto}//${d.primaryIp}:${window.location.port || String(d.port || 5173)}`);
        }
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qrCode = normalizePairingCodeInput(params.get('code'));
    if (qrCode.length === 6) {
      setInitialCode(qrCode); setRole('receiver'); setView('receive');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const setupSenderDataChannel = useCallback((channel: RTCDataChannel) => {
    dcRef.current = channel; channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      setHasOpenChannel(true); setSendStatus('awaiting-consent'); setTransferLifecycle('WAITING_FOR_APPROVAL');
      logEvent('dtls-open', 'Private connection established', 'Encrypted direct connection ready.', 'success');
    };
    channel.onmessage = async (event) => {
      if (typeof event.data !== 'string') return;
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.type === 'consent-accepted') {
        const files = sendFilesRef.current; const metas = sendMetasRef.current;
        if (!files.length) return;
        batchResultsRef.current = []; setBatchResults([]);
        setActiveQueue(metas.map((m) => ({ id: m.id, name: m.name, size: m.size, direction: 'sent', status: 'queued', percent: 0, transferredBytes: 0, speedBps: 0, etaSec: 0 })));
        setView('transfer'); setIsVerifying(false); pausedRef.current = false; setIsPaused(false); setTransferLifecycle('TRANSFERRING');
        const controller = new AbortController(); abortControllerRef.current = controller;
        try {
          for (let i = 0; i < files.length; i += 1) {
            const file = files[i]; const meta = metas[i];
            setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, status: 'transferring' } : x));
            const verifyMode = settingsRef.current.autoVerify ? 'full' : 'none';
            const useTurbo = settingsRef.current.transferMode === 'turbo' && Boolean(pairingCodeRef.current);
            let res: { fileId: string; totalBytes: number; durationSec: number };

            if (useTurbo) {
              // Tell receiver to start high-speed local TCP stream (zero disk storage on server).
              // Never transmit sender's upload-only turboToken; receiver uses its own download token from join-session.
              sendControlMessage(channel, {
                type: 'turbo-start', fileId: meta.id, code: pairingCodeRef.current,
                verifyMode, totalFilesInBatch: files.length, fileIndexInBatch: i,
                metadata: {
                  id: meta.id, name: meta.name, relativePath: meta.relativePath || meta.name,
                  size: file.size, type: meta.type || 'application/octet-stream',
                  sha256: settingsRef.current.autoVerify ? meta.sha256 : '',
                },
              });
              res = await uploadFileTurbo({
                code: pairingCodeRef.current, token: turboTokenRef.current, file, meta, abortSignal: controller.signal,
                onProgress: (p) => {
                  setProgress(p);
                  setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, ...p } : x));
                  // Mirror real-time progress (10 Hz) so receiver sees live %, speed & ETA
                  // even when huge files (> 150 MB) stream straight to disk via browser download!
                  if (file.size > 150 * 1024 * 1024 && channel.readyState === 'open') {
                    try {
                      sendControlMessage(channel, {
                        type: 'turbo-progress',
                        fileId: meta.id,
                        transferredBytes: p.transferredBytes,
                        totalBytes: p.totalBytes,
                        percent: p.percent,
                        speedBps: p.speedBps,
                        etaSec: p.etaSec,
                        quality: p.quality,
                      });
                    } catch { /* ignore transient control error */ }
                  }
                },
              });
              sendControlMessage(channel, {
                type: 'turbo-complete', fileId: meta.id, durationSec: res.durationSec,
                sha256: settingsRef.current.autoVerify ? meta.sha256 : '',
                verifyMode, isLastInBatch: i >= files.length - 1,
              });
            } else {
              res = await streamFileOverDataChannel({
                pc: pcRef.current, channel, transferId: `txr-${meta.id}`, fileId: meta.id, file, sha256: settingsRef.current.autoVerify ? meta.sha256 : '',
                verifyMode, metadata: meta,
                chunkSize: settingsRef.current.chunkSize || DEFAULT_CHUNK_SIZE,
                adaptiveChunks: settingsRef.current.adaptiveChunks,
                totalFilesInBatch: files.length, fileIndexInBatch: i,
                isPaused: () => pausedRef.current,
                getRttMs: () => peerStatsRef.current?.rttMs ?? null,
                getConnectionLabel: () => peerStatsRef.current?.connectionLabel,
                abortSignal: controller.signal,
                onProgress: (p) => {
                  setProgress(p);
                  setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, ...p } : x));
                },
              });
            }
            batchResultsRef.current.push({ metadata: meta, expectedHash: meta.sha256, actualHash: '', verified: false, durationSec: res.durationSec, downloadUrl: '' });
            setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, status: 'verifying', percent: 100 } : x));
          }
          setIsVerifying(true); setTransferLifecycle('VERIFYING');
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Transfer interrupted.';
          if (message !== 'Transfer cancelled.') {
            if (settingsRef.current.transferMode === 'turbo' && channel.readyState === 'open') {
              try { sendControlMessage(channel, { type: 'turbo-failed', message }); } catch { /* ignore */ }
            }
            setSendError(message); setSendStatus('error'); setTransferLifecycle('INTERRUPTED'); setView('send');
            logEvent('transfer-error', 'Transfer failed', message, 'error');
          }
        } finally { abortControllerRef.current = null; }
      } else if (msg.type === 'chunk-ack') {
        // Track receiver-confirmed chunk persistence for live recovery diagnostics
        const confirmed = Number(msg.confirmedBytes || 0);
        if (confirmed > 0 && msg.fileId) {
          setActiveQueue((q) => q.map((x) => x.id === msg.fileId ? { ...x, chunkIndex: Number(msg.confirmedCount || x.chunkIndex || 0) } : x));
        }
      } else if (msg.type === 'resume-request') {
        const fileId = String(msg.fileId || '');
        const transferId = String(msg.transferId || `txr-${fileId}`);
        const chunkSize = Number(msg.chunkSize || settingsRef.current.chunkSize || DEFAULT_CHUNK_SIZE);
        const totalChunks = Number(msg.totalChunks || 0);
        const ranges = Array.isArray(msg.missingRanges) ? (msg.missingRanges as ChunkRange[]) : [];
        const fileIdx = sendMetasRef.current.findIndex((m) => m.id === fileId);
        if (fileIdx < 0 || !sendFilesRef.current[fileIdx]) {
          try { sendControlMessage(channel, { type: 'resume-unavailable', transferId, fileId, reason: 'sender-file-unavailable' }); } catch { /* ignore */ }
          return;
        }
        const indices = decodeChunkRanges(ranges, totalChunks);
        if (indices.length === 0) return;
        setTransferLifecycle('RESUMING');
        const controller = new AbortController(); abortControllerRef.current = controller;
        try {
          await sendMissingChunksOverDataChannel({
            channel, transferId, fileId, file: sendFilesRef.current[fileIdx],
            chunkSize, chunkIndices: indices,
            sha256: settingsRef.current.autoVerify ? sendMetasRef.current[fileIdx].sha256 : '',
            verifyMode: settingsRef.current.autoVerify ? 'full' : 'none',
            totalFilesInBatch: sendFilesRef.current.length, fileIndexInBatch: fileIdx,
            isPaused: () => pausedRef.current, abortSignal: controller.signal,
            onProgress: (p) => { setProgress(p); setActiveQueue((q) => q.map((x) => x.id === fileId ? { ...x, ...p } : x)); },
          });
          setTransferLifecycle('VERIFYING');
        } catch (err) {
          if (!(err instanceof Error && err.message === 'Transfer cancelled.')) setTransferLifecycle('INTERRUPTED');
        } finally { abortControllerRef.current = null; }
      } else if (msg.type === 'consent-rejected') {
        logEvent('consent-rejected', 'Receiver rejected transfer', 'No file bytes were transmitted.', 'warning');
        closePeerConnection(); setSendStatus('rejected');
      } else if (msg.type === 'verify-result') {
        const fileId = String(msg.fileId || ''); const verified = Boolean(msg.verified);
        const verifyStatus = (msg.verifyStatus === 'unverified' || msg.verifyStatus === 'mismatch' || msg.verifyStatus === 'verified')
          ? msg.verifyStatus
          : (verified ? 'verified' : 'mismatch');
        const actualHash = String(msg.actualHash || ''); const durationSec = Number(msg.durationSec || 0);
        const idx = batchResultsRef.current.findIndex((r) => r.metadata.id === fileId);
        const target = batchResultsRef.current[idx >= 0 ? idx : batchResultsRef.current.length - 1];
        if (target) {
          target.actualHash = actualHash; target.verified = verified; target.verifyStatus = verifyStatus; if (durationSec > 0) target.durationSec = durationSec;
          const peer = connectedPeerRef.current;
          const peerName = peer?.name || 'Paired Device';
          const peerPlatform = peer?.platform || '';
          await LocalStore.saveTransfer({
            id: `tx-${target.metadata.id}`,
            name: target.metadata.name,
            size: target.metadata.size,
            fileType: target.metadata.type,
            direction: 'sent',
            peerName,
            peerPlatform,
            status: 'completed',
            verified,
            verifyStatus,
            expectedHash: target.expectedHash,
            actualHash,
            durationSec: target.durationSec,
          });
          await BackendApi.saveTransfer(deviceIdRef.current, {
            id: `tx-${target.metadata.id}`,
            fileId: target.metadata.id,
            sessionCode: pairingCodeRef.current,
            name: target.metadata.name,
            size: target.metadata.size,
            type: target.metadata.type,
            direction: 'sent',
            peerDeviceId: peer?.deviceId,
            peerName,
            peerPlatform,
            status: 'completed',
            expectedHash: target.expectedHash,
            actualHash,
            verified,
            durationSec: target.durationSec,
          });
        }
        setActiveQueue((q) => q.map((x) => x.id === fileId ? { ...x, status: 'completed', percent: 100 } : x));
        logEvent(
          verifyStatus === 'verified' ? 'verify-ok' : verifyStatus === 'unverified' ? 'verify-skipped' : 'verify-fail',
          verifyStatus === 'verified' ? 'File check passed' : verifyStatus === 'unverified' ? 'Sent via direct stream (hash skipped)' : 'File check failed',
          actualHash || target?.metadata.name || '',
          verifyStatus === 'verified' ? 'success' : verifyStatus === 'unverified' ? 'info' : 'error',
        );
        const done = batchResultsRef.current.filter((r) => r.verifyStatus || r.actualHash || !settingsRef.current.autoVerify).length;
        if (Boolean(msg.isLastInBatch) || done >= (sendMetasRef.current.length || 1)) {
          setIsVerifying(false); setTransferLifecycle('COMPLETED'); setBatchResults([...batchResultsRef.current]); setActiveQueue([]); setView('complete'); refreshLocalData();
        }
      } else if (msg.type === 'transfer-cancel') {
        abortControllerRef.current?.abort(); closePeerConnection(); setActiveQueue([]); setSendStatus('waiting'); setSendError('Receiver cancelled the transfer.'); setView('send');
        logEvent('transfer-cancel', 'Transfer cancelled by receiver', '', 'warning');
      } else if (msg.type === 'clipboard-share' && typeof msg.text === 'string') {
        setIncomingClipboard(msg.text.slice(0, 4000));
      }
    };
    channel.onclose = () => {
      setHasOpenChannel(false);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
        setTransferLifecycle('INTERRUPTED');
      }
    };
  }, [closePeerConnection, logEvent, refreshLocalData]);

  const setupReceiverDataChannel = useCallback((channel: RTCDataChannel) => {
    dcRef.current = channel; channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      setHasOpenChannel(true);
      logEvent('dtls-open', 'Private connection established', 'Ready to receive files.', 'success');
      if (!settingsRef.current.requireConsent) {
        batchResultsRef.current = []; setBatchResults([]); setView('transfer'); setIsVerifying(false);
        sendControlMessage(channel, { type: 'consent-accepted' });
        showToast('Auto-accepted transfer (consent disabled)');
      } else setReceiveState('consent');
    };
    channel.onmessage = async (event) => {
      if (event.data instanceof ArrayBuffer) {
        const buf = receiveBufferRef.current;
        if (!buf.active) return;
        const decoded = decodeChunkFrame(event.data);
        if (!decoded) return;
        // Compact bitset dedup (O(1), ~1.3 KB for 1.34 GB file, supports unordered chunks!)
        if (buf.bitmap && !buf.bitmap.mark(decoded.chunkIndex)) return;

        buf.receivedBytes += decoded.payload.byteLength;
        if (buf.writer) {
          void buf.writer.writeChunk(decoded.chunkIndex, decoded.payload, buf.chunkSize);
        } else {
          // Hold chunks arriving while OPFS writer initializes so zero early chunks drop!
          buf.earlyChunks.push({ idx: decoded.chunkIndex, payload: decoded.payload.slice() });
        }

        // Batch chunk persistence + ACK every 16 chunks or ~500 ms for low overhead
        if (buf.persistEnabled && buf.transferId) {
          buf.pendingIdbChunks.push({ idx: decoded.chunkIndex, payload: decoded.payload.slice() });
        }
        buf.chunksSinceAck += 1;
        const nowAck = performance.now();
        if (buf.chunksSinceAck >= ACK_INTERVAL_CHUNKS || nowAck - buf.lastAckAt >= ACK_INTERVAL_MS) {
          buf.chunksSinceAck = 0;
          buf.lastAckAt = nowAck;
          if (buf.persistEnabled && buf.transferId && buf.pendingIdbChunks.length > 0) {
            const batch = buf.pendingIdbChunks.splice(0);
            void ResumeStore.saveChunkBatch(buf.transferId, batch).then((ok) => {
              if (!ok) buf.persistEnabled = false;
            });
          }
          if (channel.readyState === 'open' && buf.bitmap && buf.transferId) {
            try {
              sendControlMessage(channel, {
                type: 'chunk-ack',
                transferId: buf.transferId,
                fileId: buf.fileId,
                confirmedCount: buf.bitmap.receivedCount,
                confirmedBytes: buf.receivedBytes,
              });
            } catch { /* ignore */ }
          }
        }

        const now = performance.now();
        const total = incomingMetaRef.current?.size || buf.receivedBytes;
        // Throttle UI re-renders to ~10 Hz
        if (now - buf.lastUiAt >= 100 || buf.receivedBytes >= total) {
          buf.lastUiAt = now;
          const speedBps = buf.receivedBytes / Math.max((now - buf.startedAt) / 1000, 0.05);
          const next: TransferProgress = {
            transferredBytes: buf.receivedBytes,
            totalBytes: total,
            percent: Math.min(100, (buf.receivedBytes / total) * 100),
            speedBps,
            etaSec: speedBps > 0 ? Math.max(total - buf.receivedBytes, 0) / speedBps : 0,
            connectionLabel: peerStatsRef.current?.connectionLabel,
            rttMs: peerStatsRef.current?.rttMs ?? null,
            writerMode: buf.writer?.mode,
          };
          setProgress(next);
          setActiveQueue((q) => q.map((x) => x.id === buf.fileId ? { ...x, ...next, chunkIndex: buf.bitmap?.receivedCount ?? 0, status: 'transferring' } : x));
        }
        return;
      }
      if (typeof event.data !== 'string') return;
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.type === 'turbo-start') {
        const meta = msg.metadata as FileMeta;
        const code = String(msg.code || pairingCodeRef.current);
        const token = turboTokenRef.current;
        const isLast = Number(msg.fileIndexInBatch || 0) >= Number(msg.totalFilesInBatch || 1) - 1;
        setIncomingMeta(meta);
        setProgress({ transferredBytes: 0, totalBytes: meta.size, percent: 0, speedBps: 0, etaSec: 0 });
        setActiveQueue((prev) => prev.some((x) => x.id === meta.id) ? prev : [...prev, { id: meta.id, name: meta.name, size: meta.size, direction: 'received', status: 'transferring', percent: 0 }]);

        // Huge files (> 150 MB): stream straight to device Downloads via native browser TCP (0 MB JS RAM!)
        const DIRECT_DISK_THRESHOLD = 150 * 1024 * 1024;
        // Sender sends live turbo-progress updates right away; switch to transfer view cleanly
        setView('transfer');
        if (meta.size > DIRECT_DISK_THRESHOLD) {
          try {
            const dlUrl = await requestTurboDownloadUrl(code, meta, token);
            const a = document.createElement('a');
            a.href = dlUrl;
            a.download = sanitizeFilename(meta.name);
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            showToast(`Turbo downloading ${meta.name} straight to Downloads`);
          } catch (err) {
            setReceiveError(err instanceof Error ? err.message : 'Could not start Turbo download.');
            setReceiveState('error');
            setView('receive');
          }
          return;
        }

        // Files <= 150 MB: stream through OPFS (or memory fallback), hash off-thread in Worker, save into My Files!
        try {
          const { blob, durationSec, cleanup } = await downloadFileTurboStream({
            code, token, meta,
            onProgress: (p) => {
              setProgress(p);
              setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, ...p } : x));
            },
          });
          setIsVerifying(true);
          const vMode: 'full' | 'sampled' | 'none' = (msg.verifyMode === 'sampled' || msg.verifyMode === 'none') ? msg.verifyMode : 'full';
          const expectedHash = String(meta.sha256 || '').toLowerCase();
          let actualHash = '';
          let verified = false;
          let verifyStatus: 'verified' | 'mismatch' | 'unverified' = 'unverified';
          if (settingsRef.current.autoVerify && vMode !== 'none' && expectedHash) {
            actualHash = await computeFileSha256(blob);
            verified = blob.size === meta.size && actualHash === expectedHash;
            verifyStatus = verified ? 'verified' : 'mismatch';
          }
          const downloadUrl = URL.createObjectURL(blob); downloadUrlsRef.current.push(downloadUrl);
          try {
            await LocalStore.saveFile({ id: meta.id || safeRandomId(), name: sanitizeFilename(meta.name), relativePath: meta.relativePath || meta.name, size: blob.size, type: meta.type, sha256: actualHash, verified, sourceDevice: connectedPeerRef.current?.name || 'Paired Peer', direction: 'received', blob });
            await LocalStore.saveTransfer({ id: `rx-${meta.id}`, name: sanitizeFilename(meta.name), size: blob.size, direction: 'received', status: 'completed', verified, verifyStatus, expectedHash, actualHash, durationSec });
            await BackendApi.saveTransfer(deviceIdRef.current, { id: `rx-${meta.id}`, fileId: meta.id, sessionCode: code, name: sanitizeFilename(meta.name), size: blob.size, type: meta.type, direction: 'received', peerDeviceId: connectedPeerRef.current?.deviceId, status: 'completed', expectedHash, actualHash, verified, durationSec });
            await logEvent(
              verifyStatus === 'verified' ? 'verify-ok' : verifyStatus === 'unverified' ? 'verify-skipped' : 'verify-fail',
              verifyStatus === 'verified' ? 'File check passed' : verifyStatus === 'unverified' ? 'File received (hash skipped)' : 'File check failed',
              sanitizeFilename(meta.name),
              verifyStatus === 'verified' ? 'success' : verifyStatus === 'unverified' ? 'info' : 'error',
            );
            refreshLocalData();
          } catch { /* quota */ }
          if (cleanup) opfsCleanupsRef.current.push(cleanup);
          if (settingsRef.current.autoDownload && verifyStatus !== 'mismatch') {
            downloadBlob(downloadUrl, meta.name);
          }
          try { sendControlMessage(channel, { type: 'verify-result', fileId: meta.id, actualHash, verified, verifyStatus, durationSec, isLastInBatch: isLast }); } catch { /* ignore */ }
          batchResultsRef.current.push({ metadata: meta, expectedHash, actualHash, verified, verifyStatus, durationSec, downloadUrl });
          setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, status: 'completed', percent: 100 } : x));
          setIsVerifying(false);
          if (isLast) { setBatchResults([...batchResultsRef.current]); setActiveQueue([]); setView('complete'); }
        } catch (err) {
          setIsVerifying(false);
          setReceiveError(err instanceof Error ? err.message : 'Turbo transfer failed.');
          setReceiveState('error');
          setView('receive');
        }
      } else if (msg.type === 'turbo-progress') {
        const next: TransferProgress = {
          fileId: String(msg.fileId || ''),
          transferredBytes: Number(msg.transferredBytes || 0),
          totalBytes: Number(msg.totalBytes || incomingMetaRef.current?.size || 0),
          percent: Number(msg.percent || 0),
          speedBps: Number(msg.speedBps || 0),
          etaSec: Number(msg.etaSec || 0),
          quality: msg.quality as TransferProgress['quality'],
          connectionLabel: 'Turbo Wi-Fi',
        };
        setProgress(next);
        setActiveQueue((q) => q.map((x) => x.id === next.fileId ? { ...x, ...next, status: 'transferring' } : x));
      } else if (msg.type === 'turbo-complete') {
        // Direct-to-Downloads streaming (> 150 MB): verify exact delivered byte count from server stream outcome
        const meta = incomingMetaRef.current;
        if (!meta || batchResultsRef.current.some((r) => r.metadata.id === meta.id)) return;
        const durationSec = Number(msg.durationSec || 0);
        const expectedHash = String(msg.sha256 || meta.sha256 || '').toLowerCase();
        const isLast = msg.isLastInBatch !== false;
        const streamOutcome = await getTurboStreamStatus(pairingCodeRef.current, meta.id, turboTokenRef.current);
        const downloadFailed = streamOutcome !== null && (
          streamOutcome.state === 'FAILED'
          || streamOutcome.state === 'CANCELLED'
          || streamOutcome.state === 'EXPIRED'
          || (streamOutcome.state === 'COMPLETED' && streamOutcome.expectedSize > 0 && streamOutcome.downloadedBytes !== streamOutcome.expectedSize)
        );
        if (downloadFailed) {
          const reason = streamOutcome.reason || `Download incomplete (${streamOutcome.downloadedBytes}/${streamOutcome.expectedSize} bytes).`;
          try {
            await LocalStore.saveTransfer({ id: `rx-${meta.id}`, name: sanitizeFilename(meta.name), size: meta.size, direction: 'received', status: 'failed', verified: false, verifyStatus: 'mismatch', expectedHash, actualHash: '', durationSec });
            await BackendApi.saveTransfer(deviceIdRef.current, { id: `rx-${meta.id}`, fileId: meta.id, sessionCode: pairingCodeRef.current, name: sanitizeFilename(meta.name), size: meta.size, type: meta.type, direction: 'received', peerDeviceId: connectedPeerRef.current?.deviceId, status: 'failed', expectedHash, actualHash: '', verified: false, durationSec });
            await logEvent('transfer-error', 'Direct download failed', `${sanitizeFilename(meta.name)}: ${reason}`, 'error');
            refreshLocalData();
          } catch { /* ignore */ }
          try { sendControlMessage(channel, { type: 'verify-result', fileId: meta.id, actualHash: '', verified: false, verifyStatus: 'mismatch', durationSec, isLastInBatch: isLast }); } catch { /* ignore */ }
          setActiveQueue([]);
          setTransferLifecycle('FAILED');
          setReceiveError(reason);
          setReceiveState('error');
          setView('receive');
          return;
        }
        try {
          await LocalStore.saveTransfer({ id: `rx-${meta.id}`, name: sanitizeFilename(meta.name), size: meta.size, direction: 'received', status: 'completed', verified: false, verifyStatus: 'unverified', expectedHash, actualHash: '', durationSec });
          await BackendApi.saveTransfer(deviceIdRef.current, { id: `rx-${meta.id}`, fileId: meta.id, sessionCode: pairingCodeRef.current, name: sanitizeFilename(meta.name), size: meta.size, type: meta.type, direction: 'received', peerDeviceId: connectedPeerRef.current?.deviceId, status: 'completed', expectedHash, actualHash: '', verified: false, durationSec });
          await logEvent('verify-skipped', 'Saved directly to Downloads', `${sanitizeFilename(meta.name)} (direct stream — hash skipped)`, 'info');
          refreshLocalData();
        } catch { /* ignore */ }
        try { sendControlMessage(channel, { type: 'verify-result', fileId: meta.id, actualHash: '', verified: false, verifyStatus: 'unverified', durationSec, isLastInBatch: isLast }); } catch { /* ignore */ }
        batchResultsRef.current.push({ metadata: meta, expectedHash, actualHash: '', verified: false, verifyStatus: 'unverified', durationSec, downloadUrl: '' });
        setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, status: 'completed', percent: 100 } : x));
        if (isLast) { setBatchResults([...batchResultsRef.current]); setActiveQueue([]); setView('complete'); }
      } else if (msg.type === 'turbo-failed') {
        setIsVerifying(false);
        setActiveQueue([]);
        setTransferLifecycle('FAILED');
        setReceiveError(String(msg.message || 'Sender failed to upload the file.'));
        setReceiveState('error');
        setView('receive');
      } else if (msg.type === 'transfer-start') {
        const meta = msg.metadata as FileMeta;
        const vMode: 'full' | 'sampled' | 'none' = (msg.verifyMode === 'sampled' || msg.verifyMode === 'none') ? msg.verifyMode : 'full';
        const rawChunkSize = Number(msg.chunkSize || DEFAULT_CHUNK_SIZE);
        const chunkSize = Number.isFinite(rawChunkSize) && rawChunkSize >= 16 * 1024 && rawChunkSize <= 1024 * 1024 ? Math.floor(rawChunkSize) : DEFAULT_CHUNK_SIZE;
        const expectedChunks = Math.ceil(Math.max(0, meta.size) / chunkSize);
        const rawTotalChunks = Number(msg.totalChunks || expectedChunks);
        const totalChunks = rawTotalChunks === expectedChunks && rawTotalChunks >= 0 && rawTotalChunks <= 200_000 ? rawTotalChunks : expectedChunks;
        const transferId = String(msg.transferId || `txr-${meta.id}`);
        const resumeMatch = pendingResumeRef.current && (pendingResumeRef.current.transferId === transferId || pendingResumeRef.current.fileId === meta.id)
          ? pendingResumeRef.current
          : null;
        pendingResumeRef.current = null;

        setIncomingMeta(meta); setTransferLifecycle(resumeMatch ? 'RESUMING' : 'TRANSFERRING');
        setProgress({ transferredBytes: 0, totalBytes: meta.size, percent: 0, speedBps: 0, etaSec: 0, connectionLabel: peerStatsRef.current?.connectionLabel });
        // Mark active SYNCHRONOUSLY so binary chunks arriving during OPFS/IDB init are queued, never dropped!
        const nextBuf = {
          transferId, fileId: String(msg.fileId || meta.id), writer: null as IndexedMemoryWriter | null,
          earlyChunks: [] as Array<{ idx: number; payload: Uint8Array }>,
          pendingIdbChunks: [] as Array<{ idx: number; payload: Uint8Array }>,
          persistEnabled: false, retryBudget: new RetryBudget(3), lastAckAt: performance.now(), chunksSinceAck: 0,
          bitmap: new ChunkBitmap(totalChunks),
          chunkSize, receivedBytes: 0, totalChunks, verifyMode: vMode,
          startedAt: performance.now(), lastUiAt: 0, active: true, finalized: false,
        };
        receiveBufferRef.current = nextBuf;
        setActiveQueue((prev) => prev.some((x) => x.id === meta.id) ? prev : [...prev, { id: meta.id, name: meta.name, size: meta.size, direction: 'received', status: 'transferring', percent: 0, totalChunks }]);
        void Promise.all([
          createIndexedReceiveWriter(meta.id, meta.type || 'application/octet-stream', meta.size),
          ResumeStore.canPersistBytes(meta.size),
        ]).then(async ([writer, canPersist]) => {
          if (receiveBufferRef.current !== nextBuf || nextBuf.finalized) { void writer.abort(); return; }
          nextBuf.writer = writer;
          nextBuf.persistEnabled = canPersist && meta.size <= 512 * 1024 * 1024;
          for (const ec of nextBuf.earlyChunks.splice(0)) {
            void writer.writeChunk(ec.idx, ec.payload, nextBuf.chunkSize);
            if (nextBuf.persistEnabled) nextBuf.pendingIdbChunks.push(ec);
          }

          // Cross-reconnect resume: replay persisted chunks from IndexedDB and request ONLY missing ranges
          if (resumeMatch && nextBuf.bitmap && resumeMatch.chunkSize === nextBuf.chunkSize && resumeMatch.totalChunks === totalChunks) {
            const replayed = await ResumeStore.replayChunksToWriter(
              resumeMatch.transferId,
              totalChunks,
              (idx, payload) => writer.writeChunk(idx, payload, nextBuf.chunkSize),
            );
            if (replayed.bitmap.receivedCount > 0 && receiveBufferRef.current === nextBuf && !nextBuf.finalized) {
              for (let i = 0; i < totalChunks; i += 1) {
                if (replayed.bitmap.has(i) && nextBuf.bitmap.mark(i)) {
                  nextBuf.receivedBytes += Math.min(nextBuf.chunkSize, Math.max(0, meta.size - i * nextBuf.chunkSize));
                }
              }
              if (!nextBuf.bitmap.isComplete() && channel.readyState === 'open') {
                const missingRanges = encodeChunkRanges(nextBuf.bitmap.getAllMissingIndices());
                try {
                  sendControlMessage(channel, {
                    type: 'resume-request', transferId, fileId: meta.id,
                    chunkSize: nextBuf.chunkSize, totalChunks, missingRanges,
                  });
                } catch { /* ignore */ }
              }
            }
          }

          await ResumeStore.saveManifest({
            transferId, sessionCode: pairingCodeRef.current, role: 'receiver',
            fileId: meta.id, fileName: sanitizeFilename(meta.name), relativePath: meta.relativePath || meta.name,
            fileSize: meta.size, mimeType: meta.type || 'application/octet-stream', expectedSha256: String(meta.sha256 || '').toLowerCase(),
            chunkSize, totalChunks, bitmapBase64: nextBuf.bitmap?.toBase64() || '', bytesConfirmed: nextBuf.receivedBytes,
            state: 'TRANSFERRING', retryCount: 0, maxRetries: 3,
            peerName: connectedPeerRef.current?.name || 'Paired Peer', peerPlatform: connectedPeerRef.current?.platform || '',
            storageWarning: nextBuf.persistEnabled ? undefined : 'Device storage quota low — resume persistence skipped for this large file.',
            createdAt: Date.now(), updatedAt: Date.now(), expiresAt: Date.now() + 24 * 60 * 60 * 1000,
          });
        });
      } else if (msg.type === 'resume-unavailable') {
        const buf = receiveBufferRef.current;
        if (buf.transferId) void ResumeStore.deleteTransferState(buf.transferId);
        setTransferLifecycle('FAILED');
        setReceiveError('Sender no longer holds the original file. Please ask them to send it again.');
        setReceiveState('error'); setView('receive'); refreshLocalData();
      } else if (msg.type === 'transfer-complete') {
        const isLast = msg.isLastInBatch !== false;
        const buf = receiveBufferRef.current;
        const meta = incomingMetaRef.current!;
        const expectedChunks = Number(msg.totalChunks || buf.totalChunks);
        const expectedBytes = Number(msg.totalBytes || meta.size);

        // Flush any pending IDB chunks before checking completeness
        if (buf.persistEnabled && buf.transferId && buf.pendingIdbChunks.length > 0) {
          await ResumeStore.saveChunkBatch(buf.transferId, buf.pendingIdbChunks.splice(0));
        }

        // If any chunks are missing, automatically request ONLY missing ranges before finalizing!
        if (buf.bitmap && !buf.bitmap.isComplete() && channel.readyState === 'open') {
          const delayMs = buf.retryBudget.nextDelayMs();
          if (delayMs !== null) {
            const missingRanges = encodeChunkRanges(buf.bitmap.getAllMissingIndices());
            setTransferLifecycle('RESUMING');
            showToast(`Recovering ${missingRanges.length} missing chunk range(s)...`);
            await new Promise((r) => setTimeout(r, Math.min(delayMs, 1000)));
            try {
              sendControlMessage(channel, {
                type: 'resume-request', transferId: buf.transferId, fileId: meta.id,
                chunkSize: buf.chunkSize, totalChunks: expectedChunks, missingRanges,
              });
              return; // Wait for missing chunks + follow-up transfer-complete
            } catch { /* fall through to incomplete failure handling */ }
          }
        }

        setIsVerifying(true); setTransferLifecycle('VERIFYING');
        buf.active = false;
        buf.finalized = true;
        // Wait briefly if OPFS writer is still finishing init for tiny single-chunk files
        if (!buf.writer && buf.earlyChunks.length > 0) {
          const fallbackWriter = await createIndexedReceiveWriter(buf.fileId || 'file', incomingMetaRef.current?.type || 'application/octet-stream', incomingMetaRef.current?.size || 0, false);
          for (const ec of buf.earlyChunks.splice(0)) await fallbackWriter.writeChunk(ec.idx, ec.payload, buf.chunkSize);
          buf.writer = fallbackWriter;
        }
        const durationSec = Math.max((performance.now() - buf.startedAt) / 1000, 0.01);
        const chunksComplete = buf.bitmap
          ? isTransferComplete(buf.bitmap.receivedCount, expectedChunks, buf.receivedBytes, expectedBytes)
          : buf.receivedBytes === expectedBytes;
        const finalized = buf.writer ? await buf.writer.finalize() : { blob: new Blob([], { type: meta.type }), bytesWritten: 0, cleanup: async () => {} };
        const blob = finalized.blob;
        buf.writer = null;

        const vMode = (msg.verifyMode === 'sampled' || msg.verifyMode === 'none') ? msg.verifyMode : buf.verifyMode;
        const expectedHash = String(msg.sha256 || incomingMetaRef.current?.sha256 || '').toLowerCase();
        let actualHash = '';
        let verified = false;
        let verifyStatus: 'verified' | 'mismatch' | 'unverified' = chunksComplete ? 'unverified' : 'mismatch';
        if (settingsRef.current.autoVerify && vMode !== 'none' && expectedHash && chunksComplete) {
          actualHash = await computeFileSha256(blob);
          verified = blob.size === expectedBytes && actualHash === expectedHash;
          verifyStatus = verified ? 'verified' : 'mismatch';
        }
        const recordStatus = verifyStatus === 'mismatch' ? 'failed' : 'completed';
        const downloadUrl = verifyStatus === 'mismatch' ? '' : URL.createObjectURL(blob);
        if (downloadUrl) downloadUrlsRef.current.push(downloadUrl);
        try {
          if (verifyStatus !== 'mismatch') {
            await LocalStore.saveFile({ id: meta.id || safeRandomId(), name: sanitizeFilename(meta.name), relativePath: meta.relativePath || meta.name, size: blob.size, type: meta.type, sha256: actualHash, verified, sourceDevice: connectedPeerRef.current?.name || 'Paired Peer', direction: 'received', blob });
          }
          await LocalStore.saveTransfer({ id: `rx-${meta.id}`, name: sanitizeFilename(meta.name), size: blob.size, direction: 'received', status: recordStatus, verified, verifyStatus, expectedHash, actualHash, durationSec });
          await BackendApi.saveTransfer(deviceIdRef.current, { id: `rx-${meta.id}`, fileId: meta.id, sessionCode: pairingCodeRef.current, name: sanitizeFilename(meta.name), size: blob.size, type: meta.type, direction: 'received', peerDeviceId: connectedPeerRef.current?.deviceId, status: recordStatus, expectedHash, actualHash, verified, durationSec });
          await logEvent(
            verifyStatus === 'verified' ? 'verify-ok' : verifyStatus === 'unverified' ? 'verify-skipped' : 'verify-fail',
            verifyStatus === 'verified' ? 'Received file verified' : verifyStatus === 'unverified' ? 'Received file (hash skipped)' : 'Received file integrity FAILED',
            chunksComplete ? sanitizeFilename(meta.name) : `${sanitizeFilename(meta.name)} (missing chunks)`,
            verifyStatus === 'verified' ? 'success' : verifyStatus === 'unverified' ? 'info' : 'error',
          );
          refreshLocalData();
        } catch { /* quota */ }
        if (finalized.cleanup) opfsCleanupsRef.current.push(finalized.cleanup);
        if (buf.transferId && verifyStatus === 'verified') {
          void ResumeStore.deleteTransferState(buf.transferId);
        }
        if (settingsRef.current.autoDownload && verifyStatus !== 'mismatch' && downloadUrl) {
          const a = document.createElement('a'); a.href = downloadUrl; a.download = sanitizeFilename(meta.name); document.body.appendChild(a); a.click(); document.body.removeChild(a);
        }
        try { sendControlMessage(channel, { type: 'verify-result', fileId: meta.id, actualHash, verified, verifyStatus, durationSec, isLastInBatch: isLast }); } catch { /* ignore */ }
        batchResultsRef.current.push({ metadata: meta, expectedHash, actualHash, verified, verifyStatus, durationSec, downloadUrl });
        setActiveQueue((q) => q.map((x) => x.id === meta.id ? { ...x, status: recordStatus, percent: verifyStatus === 'mismatch' ? x.percent : 100 } : x));
        setIsVerifying(false);
        if (isLast) { setTransferLifecycle(verifyStatus === 'mismatch' ? 'FAILED' : 'COMPLETED'); setBatchResults([...batchResultsRef.current]); setActiveQueue([]); setView('complete'); }
      } else if (msg.type === 'transfer-cancel') {
        resetReceiveBuffer(); closePeerConnection(); setActiveQueue([]); setReceiveError('Sender cancelled the transfer.'); setReceiveState('error'); setView('receive');
      } else if (msg.type === 'clipboard-share' && typeof msg.text === 'string') {
        setIncomingClipboard(msg.text.slice(0, 4000));
      }
    };
    channel.onclose = () => {
      setHasOpenChannel(false);
      const buf = receiveBufferRef.current;
      if (buf.active && buf.transferId && buf.bitmap) {
        setTransferLifecycle('INTERRUPTED');
        void ResumeStore.saveChunkBatch(buf.transferId, buf.pendingIdbChunks.splice(0)).then(async () => {
          const m = await ResumeStore.loadManifest(buf.transferId);
          if (m) {
            await ResumeStore.saveManifest({
              ...m, state: 'INTERRUPTED', bitmapBase64: buf.bitmap?.toBase64() || m.bitmapBase64,
              bytesConfirmed: buf.receivedBytes, updatedAt: Date.now(),
            });
            refreshLocalData();
          }
        });
      }
    };
  }, [closePeerConnection, logEvent, refreshLocalData, resetReceiveBuffer, showToast]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    for (const c of pendingIceRef.current.splice(0)) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch { /* ignore */ } }
  }, []);

  useEffect(() => {
    const client = new SignalingClient();
    signalingRef.current = client;
    client.on<{ transport?: 'ws' | 'http' }>('connect', (d) => {
      setSignalingStatus('connected');
      setSignalingTransport(d?.transport || client.activeTransport);
      registerSelf();
    });
    client.on('disconnect', () => {
      setSignalingStatus('offline');
      setSignalingTransport('none');
    });
    client.on('error', () => setSignalingStatus('offline'));
    client.on<{ devices: PeerDevice[] }>('nearby-devices', ({ devices }) => { if (Array.isArray(devices)) setNearbyDevices(devices); });
    client.on<IncomingInvite>('incoming-invite', (inv) => {
      setIncomingInvite(inv);
      logEvent('invite-received', `Incoming invite from ${inv.fromDevice?.name || 'Nearby Device'}`, `Code ${inv.code}`, 'info');
    });
    client.on<{ peerDevice?: PeerDevice }>('peer-joined', async ({ peerDevice }) => {
      setConnectedPeer(peerDevice || { id: '', deviceId: '', name: 'Connected Device', deviceType: 'browser' });
      setSendStatus('connecting'); setTransferLifecycle('CONNECTING'); closePeerConnection();
      const freshIce = (iceConfigRef.current.expiresAt && iceConfigRef.current.expiresAt < Date.now() + 60_000)
        ? await refreshIceConfig()
        : iceConfigRef.current;
      const pc = createPeerConnection(
        (candidate) => client.emit('webrtc-signal', { signal: { type: 'candidate', candidate } }),
        (state) => {
          setPcConnState(state);
          if (state === 'failed') {
            setSendError(freshIce.turnConfigured
              ? 'Connection failed even with relay fallback. Please check internet/network and retry.'
              : 'Direct connection failed. On different networks or strict NATs, configure TURN relay on the server.');
            setSendStatus('error'); setTransferLifecycle('INTERRUPTED');
          }
        },
        {
          iceServers: freshIce.iceServers,
          onIceConnectionStateChange: (iceState) => {
            setIceConnState(iceState);
            if (iceState === 'connected' || iceState === 'completed') {
              if (iceRestartTimerRef.current) { clearTimeout(iceRestartTimerRef.current); iceRestartTimerRef.current = null; }
            } else if (shouldAttemptIceRestart(iceState, iceRestartCountRef.current)) {
              if (iceRestartTimerRef.current) return;
              iceRestartTimerRef.current = setTimeout(async () => {
                iceRestartTimerRef.current = null;
                if (!pcRef.current || pcRef.current !== pc) return;
                if (pc.iceConnectionState !== 'disconnected' && pc.iceConnectionState !== 'failed') return;
                iceRestartCountRef.current += 1; setIceRestarts(iceRestartCountRef.current);
                try {
                  pc.restartIce();
                  const offer = await pc.createOffer({ iceRestart: true });
                  await pc.setLocalDescription(offer);
                  client.emit('webrtc-signal', { signal: { type: 'offer', sdp: offer.sdp } });
                } catch { /* ignore */ }
              }, 1800);
            }
          },
        },
      );
      pcRef.current = pc;
      startStatsPolling(pc);
      setupSenderDataChannel(pc.createDataChannel('xender-neo-file', { ordered: false }));
      try { const offer = await pc.createOffer(); await pc.setLocalDescription(offer); client.emit('webrtc-signal', { signal: { type: 'offer', sdp: offer.sdp } }); }
      catch { setSendError('Could not start direct connection. Please try again.'); setSendStatus('error'); }
    });
    client.on<{ signal?: WebRtcSignalPayload }>('webrtc-signal', async ({ signal }) => {
      if (!signal) return;
      if (signal.type === 'offer') {
        // Support mid-session ICE restart offers without destroying the existing DataChannel!
        const existingPc = pcRef.current;
        if (existingPc && existingPc.signalingState !== 'closed' && existingPc.remoteDescription) {
          try {
            await existingPc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
            const answer = await existingPc.createAnswer();
            await existingPc.setLocalDescription(answer);
            client.emit('webrtc-signal', { signal: { type: 'answer', sdp: answer.sdp } });
            return;
          } catch { /* fall through to recreate */ }
        }
        setReceiveState('connecting'); setTransferLifecycle('CONNECTING'); closePeerConnection();
        const freshIce = (iceConfigRef.current.expiresAt && iceConfigRef.current.expiresAt < Date.now() + 60_000)
          ? await refreshIceConfig()
          : iceConfigRef.current;
        const pc = createPeerConnection(
          (candidate) => client.emit('webrtc-signal', { signal: { type: 'candidate', candidate } }),
          (state) => {
            setPcConnState(state);
            if (state === 'failed') {
              setReceiveError(freshIce.turnConfigured
                ? 'Connection failed even with relay fallback. Please check network and retry.'
                : 'Direct connection failed. On different networks or strict NATs, configure TURN relay on the server.');
              setReceiveState('error'); setTransferLifecycle('INTERRUPTED');
            }
          },
          {
            iceServers: freshIce.iceServers,
            onIceConnectionStateChange: (iceState) => setIceConnState(iceState),
          },
        );
        pcRef.current = pc; startStatsPolling(pc); pc.ondatachannel = (e) => setupReceiverDataChannel(e.channel);
        try {
          await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp }); await flushPendingIce(pc);
          const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
          client.emit('webrtc-signal', { signal: { type: 'answer', sdp: answer.sdp } });
        } catch { setReceiveError('Could not connect to the other device. Please try again.'); setReceiveState('error'); }
      } else if (signal.type === 'answer') {
        const pc = pcRef.current; if (!pc) return;
        try { await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp }); await flushPendingIce(pc); }
        catch { setSendError('Could not finish connecting. Please try again.'); setSendStatus('error'); }
      } else if (signal.type === 'candidate' && signal.candidate) {
        const pc = pcRef.current;
        if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch { /* ignore */ } }
        else pendingIceRef.current.push(signal.candidate);
      }
    });
    client.on('peer-left', () => { closePeerConnection(); if (roleRef.current === 'sender') setSendStatus('waiting'); });
    client.on<{ code: string; receiver: { receiverId: string; name: string; deviceType: string; platform: string; joinedAt: number } }>('room-receiver-pending', ({ receiver }) => {
      const totalBytes = sendMetasRef.current.reduce((s, f) => s + f.size, 0);
      roomRegistryRef.current.addPending({ ...receiver, totalBytes });
      setRoomReceivers(roomRegistryRef.current.snapshot());
      showToast(`${receiver.name} wants to join your room`);
    });
    client.on<{ code: string; receiverId: string }>('room-receiver-left', ({ receiverId }) => {
      roomRegistryRef.current.markDisconnected(receiverId);
      setRoomReceivers(roomRegistryRef.current.snapshot());
    });
    client.on<{ code: string; receiverId: string; fromRole?: string; fromReceiverId?: string; signal: WebRtcSignalPayload }>('room-signal', async ({ fromRole, fromReceiverId, signal }) => {
      if (!signal) return;
      if (fromRole === 'receiver' && fromReceiverId) {
        const handle = roomRegistryRef.current.getHandle(fromReceiverId);
        if (!handle) return;
        if (signal.type === 'answer') {
          try {
            await handle.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
            for (const c of handle.pendingIce.splice(0)) { try { await handle.pc.addIceCandidate(new RTCIceCandidate(c)); } catch { /* ignore */ } }
          } catch { /* ignore */ }
        } else if (signal.type === 'candidate' && signal.candidate) {
          if (handle.pc.remoteDescription) { try { await handle.pc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch { /* ignore */ } }
          else handle.pendingIce.push(signal.candidate);
        }
      } else if (fromRole === 'sender') {
        if (signal.type === 'offer') {
          setReceiveState('connecting'); setTransferLifecycle('CONNECTING'); closePeerConnection();
          const freshIce = (iceConfigRef.current.expiresAt && iceConfigRef.current.expiresAt < Date.now() + 60_000)
            ? await refreshIceConfig()
            : iceConfigRef.current;
          const pc = createPeerConnection(
            (candidate) => client.emit('room-signal', { signal: { type: 'candidate', candidate } }),
            (state) => { if (state === 'failed') { setReceiveError('Could not connect to room sender.'); setReceiveState('error'); } },
            { iceServers: freshIce.iceServers },
          );
          pcRef.current = pc; startStatsPolling(pc); pc.ondatachannel = (e) => setupReceiverDataChannel(e.channel);
          try {
            await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp }); await flushPendingIce(pc);
            const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
            client.emit('room-signal', { signal: { type: 'answer', sdp: answer.sdp } });
          } catch { setReceiveError('Room connection failed.'); setReceiveState('error'); }
        } else if (signal.type === 'candidate' && signal.candidate) {
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch { /* ignore */ } }
          else pendingIceRef.current.push(signal.candidate);
        }
      }
    });
    client.on('room-approved', () => {
      setReceiveState('connecting');
      showToast('Approved! Connecting to sender...');
    });
    client.on('room-rejected', () => {
      closePeerConnection();
      setReceiveError('The sender declined your request to join this room.');
      setReceiveState('error'); setView('receive');
    });
    client.on('room-cancelled', () => {
      closePeerConnection(); resetReceiveBuffer(); setActiveQueue([]);
      setReceiveError('The sender removed this device from the room.');
      setReceiveState('error'); setView('receive');
    });
    client.on<{ reason?: string }>('room-closed', ({ reason }) => {
      roomRegistryRef.current.disposeAll(); setRoomReceivers([]);
      if (roleRef.current === 'receiver') {
        closePeerConnection(); resetReceiveBuffer(); setActiveQueue([]);
        setReceiveError(reason === 'expired' ? 'Room expired.' : 'Sender closed the room.');
        setReceiveState('error'); setView('receive');
      }
    });
    client.on<{ reason?: string }>('session-closed', ({ reason }) => {
      closePeerConnection(); resetReceiveBuffer(); setActiveQueue([]);
      if (roleRef.current === 'receiver') { setReceiveError(reason === 'expired' ? 'Pairing session expired.' : 'Sender closed the session.'); setReceiveState('error'); setView('receive'); }
      else if (roleRef.current === 'sender' && reason === 'expired') { setSendError('Pairing code expired.'); setSendStatus('error'); }
    });
    client.connect();
    const onOnline = () => { if (!client.connected) client.forceReconnect(); };
    const onVisibility = () => { if (document.visibilityState === 'visible' && !client.connected) client.forceReconnect(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      closePeerConnection(); revokeAllDownloadUrls(); client.disconnect();
    };
  }, [closePeerConnection, flushPendingIce, logEvent, refreshIceConfig, registerSelf, resetReceiveBuffer, revokeAllDownloadUrls, setupReceiverDataChannel, setupSenderDataChannel, startStatsPolling]);

  const createSenderSession = useCallback(async (metas: FileMeta[], inviteTarget: PeerDevice | null = null) => {
    const client = signalingRef.current;
    if (!client) { setSendError('Still connecting — please wait a second and try again.'); setSendStatus('error'); return; }
    setSendStatus('creating'); setSendError('');
    if (roomModeRef.current && !inviteTarget) {
      roomRegistryRef.current.disposeAll(); setRoomReceivers([]);
      const resp = await client.request<{ code: string; expiresAt: number }>('create-room', {
        files: metas, maxReceivers, allowLateJoin,
      });
      if (!resp.ok || !resp.data) { setSendError(resp.error || 'Could not create room.'); setSendStatus('error'); return; }
      setPairingCode(resp.data.code); setExpiresAt(resp.data.expiresAt); setSendStatus('waiting');
      logEvent('room-created', 'Multi-device room created', `Code ${resp.data.code} · max ${maxReceivers} · ${metas.length} file(s)`, 'info');
      return;
    }
    const resp = await client.request<{ code: string; turboToken?: string; expiresAt: number }>('create-session', { files: metas });
    if (!resp.ok || !resp.data) { setSendError(resp.error || 'Could not create pairing session.'); setSendStatus('error'); return; }
    turboTokenRef.current = resp.data.turboToken || ''; setHasTurboToken(Boolean(turboTokenRef.current));
    setPairingCode(resp.data.code); setExpiresAt(resp.data.expiresAt); setSendStatus('waiting');
    logEvent('session-created', 'Pairing session created', `Code ${resp.data.code} · ${metas.length} file(s)`, 'info');
    if (inviteTarget?.id) {
      const inv = await client.request('invite-peer', { targetSocketId: inviteTarget.id, code: resp.data.code });
      if (inv.ok) showToast(`Invite sent to ${inviteTarget.name}`);
    }
  }, [allowLateJoin, logEvent, maxReceivers, showToast]);

  const handleApproveRoomReceiver = useCallback(async (receiverId: string) => {
    const client = signalingRef.current;
    const code = pairingCodeRef.current;
    if (!client || !code) return;
    if (!roomRegistryRef.current.canApproveMore()) {
      showToast(`Concurrent transfer limit (${roomRegistryRef.current.maxConcurrent}) reached — wait for one to finish.`);
      return;
    }
    const resp = await client.request('approve-room-receiver', { code, receiverId });
    if (!resp.ok) { showToast(resp.error || 'Could not approve receiver.'); return; }
    roomRegistryRef.current.updateStatus(receiverId, 'CONNECTING');
    setRoomReceivers(roomRegistryRef.current.snapshot());

    const freshIce = (iceConfigRef.current.expiresAt && iceConfigRef.current.expiresAt < Date.now() + 60_000)
      ? await refreshIceConfig()
      : iceConfigRef.current;
    const abortController = new AbortController();
    const pc = createPeerConnection(
      (candidate) => client.emit('room-signal', { targetReceiverId: receiverId, signal: { type: 'candidate', candidate } }),
      (state) => {
        if (state === 'failed') {
          roomRegistryRef.current.updateStatus(receiverId, 'FAILED', 'Connection failed');
          setRoomReceivers(roomRegistryRef.current.snapshot());
        }
      },
      { iceServers: freshIce.iceServers },
    );
    const dc = pc.createDataChannel(`xender-neo-room-${receiverId}`, { ordered: false });
    dc.binaryType = 'arraybuffer';
    roomRegistryRef.current.attachHandle(receiverId, { pc, dc, abortController, pendingIce: [] });

    dc.onmessage = async (ev) => {
      if (typeof ev.data !== 'string') return;
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'consent-accepted') {
        const files = sendFilesRef.current; const metas = sendMetasRef.current;
        const totalAll = metas.reduce((s, f) => s + f.size, 0);
        let doneBytes = 0;
        try {
          for (let i = 0; i < files.length; i += 1) {
            await streamFileOverDataChannel({
              pc, channel: dc, transferId: `rm-${receiverId}-${metas[i].id}`,
              fileId: metas[i].id, file: files[i], sha256: settingsRef.current.autoVerify ? metas[i].sha256 : '',
              verifyMode: settingsRef.current.autoVerify ? 'full' : 'none', metadata: metas[i],
              chunkSize: settingsRef.current.chunkSize || DEFAULT_CHUNK_SIZE,
              adaptiveChunks: settingsRef.current.adaptiveChunks,
              totalFilesInBatch: files.length, fileIndexInBatch: i,
              isPaused: () => pausedRef.current, abortSignal: abortController.signal,
              onProgress: (p) => {
                roomRegistryRef.current.updateProgress(receiverId, doneBytes + p.transferredBytes, totalAll, p.speedBps);
                setRoomReceivers(roomRegistryRef.current.snapshot());
              },
            });
            doneBytes += files[i].size;
          }
          // Wait for receiver verify-result before marking COMPLETED
          roomRegistryRef.current.updateProgress(receiverId, totalAll, totalAll, 0);
          setRoomReceivers(roomRegistryRef.current.snapshot());
        } catch (err) {
          if (!(err instanceof Error && err.message === 'Transfer cancelled.')) {
            roomRegistryRef.current.updateStatus(receiverId, 'FAILED', err instanceof Error ? err.message : 'Failed');
            setRoomReceivers(roomRegistryRef.current.snapshot());
          }
        }
      } else if (msg.type === 'resume-request') {
        const fileId = String(msg.fileId || '');
        const transferId = String(msg.transferId || `rm-${receiverId}-${fileId}`);
        const chunkSize = Number(msg.chunkSize || settingsRef.current.chunkSize || DEFAULT_CHUNK_SIZE);
        const totalChunks = Number(msg.totalChunks || 0);
        const ranges = Array.isArray(msg.missingRanges) ? (msg.missingRanges as ChunkRange[]) : [];
        const fileIdx = sendMetasRef.current.findIndex((m) => m.id === fileId);
        if (fileIdx < 0 || !sendFilesRef.current[fileIdx]) {
          try { sendControlMessage(dc, { type: 'resume-unavailable', transferId, fileId, reason: 'sender-file-unavailable' }); } catch { /* ignore */ }
          return;
        }
        const indices = decodeChunkRanges(ranges, totalChunks);
        if (indices.length === 0) return;
        try {
          await sendMissingChunksOverDataChannel({
            channel: dc, transferId, fileId, file: sendFilesRef.current[fileIdx],
            chunkSize, chunkIndices: indices,
            sha256: settingsRef.current.autoVerify ? sendMetasRef.current[fileIdx].sha256 : '',
            verifyMode: settingsRef.current.autoVerify ? 'full' : 'none',
            totalFilesInBatch: sendFilesRef.current.length, fileIndexInBatch: fileIdx,
            isPaused: () => pausedRef.current, abortSignal: abortController.signal,
          });
        } catch {
          roomRegistryRef.current.updateStatus(receiverId, 'FAILED', 'Resume failed');
          setRoomReceivers(roomRegistryRef.current.snapshot());
        }
      } else if (msg.type === 'verify-result') {
        const fileId = String(msg.fileId || '');
        const verified = Boolean(msg.verified);
        const verifyStatus = (msg.verifyStatus === 'unverified' || msg.verifyStatus === 'mismatch' || msg.verifyStatus === 'verified')
          ? msg.verifyStatus
          : (verified ? 'verified' : 'mismatch');
        const actualHash = String(msg.actualHash || '');
        const durationSec = Number(msg.durationSec || 0);
        const meta = sendMetasRef.current.find((m) => m.id === fileId);
        const rxState = roomRegistryRef.current.snapshot().find((r) => r.receiverId === receiverId);
        if (meta) {
          const recStatus = verifyStatus === 'mismatch' ? 'failed' : 'completed';
          await LocalStore.saveTransfer({
            id: `tx-rm-${receiverId}-${meta.id}`, name: meta.name, size: meta.size, fileType: meta.type,
            direction: 'sent', peerName: rxState?.name || 'Room Receiver', peerPlatform: rxState?.platform || '',
            status: recStatus, verified, verifyStatus, expectedHash: meta.sha256, actualHash, durationSec,
          });
          await BackendApi.saveTransfer(deviceIdRef.current, {
            id: `tx-rm-${receiverId}-${meta.id}`, fileId: meta.id, sessionCode: pairingCodeRef.current,
            name: meta.name, size: meta.size, type: meta.type, direction: 'sent',
            peerName: rxState?.name || 'Room Receiver', peerPlatform: rxState?.platform || '',
            status: recStatus, expectedHash: meta.sha256, actualHash, verified, durationSec,
          });
          refreshLocalData();
        }
        if (verifyStatus === 'mismatch') {
          roomRegistryRef.current.updateStatus(receiverId, 'FAILED', 'Verification mismatch');
          setRoomReceivers(roomRegistryRef.current.snapshot());
        } else if (Boolean(msg.isLastInBatch)) {
          roomRegistryRef.current.updateStatus(receiverId, 'COMPLETED');
          setRoomReceivers(roomRegistryRef.current.snapshot());
        }
      } else if (msg.type === 'consent-rejected' || msg.type === 'transfer-cancel') {
        roomRegistryRef.current.cancelReceiver(receiverId);
        setRoomReceivers(roomRegistryRef.current.snapshot());
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      client.emit('room-signal', { targetReceiverId: receiverId, signal: { type: 'offer', sdp: offer.sdp } });
    } catch {
      roomRegistryRef.current.updateStatus(receiverId, 'FAILED', 'Offer failed');
      setRoomReceivers(roomRegistryRef.current.snapshot());
    }
  }, [refreshIceConfig, refreshLocalData, showToast]);

  const handleRejectRoomReceiver = useCallback(async (receiverId: string) => {
    const code = pairingCodeRef.current;
    if (!code) return;
    await signalingRef.current?.request('reject-room-receiver', { code, receiverId });
    roomRegistryRef.current.updateStatus(receiverId, 'REJECTED');
    setRoomReceivers(roomRegistryRef.current.snapshot());
  }, []);

  const handleCancelRoomReceiver = useCallback(async (receiverId: string) => {
    const code = pairingCodeRef.current;
    if (!code) return;
    await signalingRef.current?.request('cancel-room-receiver', { code, receiverId });
    roomRegistryRef.current.cancelReceiver(receiverId);
    setRoomReceivers(roomRegistryRef.current.snapshot());
  }, []);

  const handleUpdateRoomOptions = useCallback(async (opts: { maxReceivers?: number; allowLateJoin?: boolean }) => {
    if (opts.maxReceivers !== undefined) setMaxReceivers(opts.maxReceivers);
    if (opts.allowLateJoin !== undefined) setAllowLateJoin(opts.allowLateJoin);
    if (roomModeRef.current && pairingCodeRef.current) {
      await signalingRef.current?.request('update-room-options', { code: pairingCodeRef.current, ...opts });
    }
  }, []);

  const handleSelectFiles = async (picked: File[]) => {
    setSendError('');
    for (const f of picked) { const c = validateSelectedFile(f); if (!c.valid) { setSendError(c.error || 'Invalid file.'); return; } }
    try {
      const metas: FileMeta[] = picked.map((f) => ({ id: safeRandomId(), name: sanitizeFilename(f.name), relativePath: (f as File & { webkitRelativePath?: string }).webkitRelativePath || sanitizeFilename(f.name), size: f.size, type: f.type || 'application/octet-stream', sha256: '' }));
      setSendFiles(picked); setSendMetas(metas); setPairingCode(''); setExpiresAt(null); setIsHashing(true); setHashingProgress(5);
      const total = picked.reduce((s, f) => s + f.size, 0); let done = 0; const hashed: FileMeta[] = [];
      for (let i = 0; i < picked.length; i += 1) {
        const f = picked[i];
        const hash = await computeFileSha256(f, (p) => setHashingProgress(Math.min(100, Math.round(((done + (f.size * p) / 100) / total) * 100))));
        done += f.size; hashed.push({ ...metas[i], sha256: hash });
      }
      setSendMetas(hashed); setIsHashing(false); await createSenderSession(hashed, targetDevice);
    } catch (err) { setIsHashing(false); setSendError(err instanceof Error ? err.message : 'Could not prepare file(s).'); }
  };

  const handleJoinSession = async (code: string) => {
    const client = signalingRef.current;
    if (!client) { setReceiveError('Still connecting — please wait a second and try again.'); setReceiveState('error'); return; }
    setReceiveError(''); setReceiveState('joining');
    const resp = await client.request<{ code: string; turboToken?: string; files: FileMeta[]; metadata: FileMeta; peerDevice?: PeerDevice }>('join-session', { code });
    if (!resp.ok || !resp.data) {
      // Seamlessly try joining a multi-device Room using the exact same 6-character code/QR!
      const roomResp = await client.request<{ code: string; receiverId: string; files: FileMeta[]; senderDevice?: PeerDevice }>('join-room', { code });
      if (roomResp.ok && roomResp.data) {
        activeRoomReceiverIdRef.current = roomResp.data.receiverId;
        setPairingCode(roomResp.data.code);
        setConnectedPeer(roomResp.data.senderDevice || { id: '', deviceId: '', name: 'Room Host', deviceType: 'browser' });
        setIncomingFilesList(roomResp.data.files || []);
        setIncomingMeta(roomResp.data.files?.[0] || null);
        setReceiveState('connecting');
        showToast('Joined room — waiting for host approval...');
        return;
      }
      setReceiveError(resp.error || roomResp.error || 'Unable to join session.'); setReceiveState('error'); logEvent('join-failed', 'Pairing attempt failed', `Code ${code}: ${resp.error || ''}`, 'warning'); return;
    }
    activeRoomReceiverIdRef.current = null;
    turboTokenRef.current = resp.data.turboToken || ''; setHasTurboToken(Boolean(turboTokenRef.current));
    setPairingCode(resp.data.code);
    setConnectedPeer(resp.data.peerDevice || { id: '', deviceId: '', name: 'Sender Device', deviceType: 'browser' });
    setIncomingFilesList(resp.data.files || (resp.data.metadata ? [resp.data.metadata] : []));
    setIncomingMeta(resp.data.metadata || resp.data.files?.[0] || null);
    setReceiveState('connecting');
  };

  const handleAcceptTransfer = () => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') { setReceiveError('Connection lost before transfer started.'); setReceiveState('error'); return; }
    batchResultsRef.current = []; setBatchResults([]); setView('transfer'); setIsVerifying(false);
    setProgress({ transferredBytes: 0, totalBytes: incomingMeta?.size || 0, percent: 0, speedBps: 0, etaSec: 0 });
    sendControlMessage(dc, { type: 'consent-accepted' });
  };

  const handleRejectTransfer = () => {
    const dc = dcRef.current;
    if (dc && dc.readyState === 'open') { try { sendControlMessage(dc, { type: 'consent-rejected' }); } catch { /* ignore */ } }
    signalingRef.current?.emit(activeRoomReceiverIdRef.current ? 'leave-room' : 'leave-session');
    activeRoomReceiverIdRef.current = null; closePeerConnection();
    setIncomingMeta(null); setIncomingFilesList([]); setReceiveState('idle'); setRole(null); setView('home');
    logEvent('consent-rejected', 'Rejected incoming transfer', '', 'warning');
  };

  const handleCancelTransfer = () => {
    const dc = dcRef.current; abortControllerRef.current?.abort();
    const currentMeta = role === 'sender' ? sendMetas[0] : incomingMeta;
    if (currentMeta) {
      const cancelId = `cx-${currentMeta.id}-${Date.now()}`;
      const peer = connectedPeerRef.current;
      void LocalStore.saveTransfer({ id: cancelId, name: currentMeta.name, size: currentMeta.size, fileType: currentMeta.type, direction: role === 'sender' ? 'sent' : 'received', peerName: peer?.name || 'Paired Device', peerPlatform: peer?.platform || '', status: 'cancelled', verified: false });
      void BackendApi.saveTransfer(deviceIdRef.current, { id: cancelId, fileId: currentMeta.id, sessionCode: pairingCodeRef.current, name: currentMeta.name, size: currentMeta.size, type: currentMeta.type, direction: role === 'sender' ? 'sent' : 'received', peerDeviceId: peer?.deviceId, peerName: peer?.name || 'Paired Device', peerPlatform: peer?.platform || '', status: 'cancelled', verified: false });
      void refreshLocalData();
    }
    if (dc && dc.readyState === 'open') { try { sendControlMessage(dc, { type: 'transfer-cancel' }); } catch { /* ignore */ } }
    const leaveEvent = (roomModeRef.current || activeRoomReceiverIdRef.current) ? 'leave-room' : 'leave-session';
    signalingRef.current?.emit(leaveEvent);
    if (leaveEvent === 'leave-room') { roomRegistryRef.current.disposeAll(); setRoomReceivers([]); activeRoomReceiverIdRef.current = null; }
    resetReceiveBuffer(); closePeerConnection(); setActiveQueue([]);
    setView(role === 'sender' ? 'send' : 'home');
  };

  const handleSendClipboard = (text: string): boolean => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    try { sendControlMessage(dc, { type: 'clipboard-share', text }); logEvent('clipboard-sent', 'Sent text privately', `${text.length} characters`, 'info'); return true; }
    catch { return false; }
  };

  const downloadBlob = (url: string, name: string) => {
    const a = document.createElement('a'); a.href = url; a.download = sanitizeFilename(name);
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  };

  const goSend = (device: PeerDevice | null = null) => {
    signalingRef.current?.emit((roomModeRef.current || activeRoomReceiverIdRef.current) ? 'leave-room' : 'leave-session');
    roomRegistryRef.current.disposeAll(); setRoomReceivers([]); activeRoomReceiverIdRef.current = null;
    closePeerConnection(); revokeAllDownloadUrls();
    setRole('sender'); setTargetDevice(device); setSendFiles([]); setSendMetas([]); setPairingCode(''); setExpiresAt(null); setSendStatus('idle'); setSendError(''); setView('send');
  };

  const goReceive = (prefill = '') => {
    signalingRef.current?.emit((roomModeRef.current || activeRoomReceiverIdRef.current) ? 'leave-room' : 'leave-session');
    roomRegistryRef.current.disposeAll(); setRoomReceivers([]); activeRoomReceiverIdRef.current = null;
    closePeerConnection(); revokeAllDownloadUrls();
    setRole('receiver'); setInitialCode(prefill); setIncomingMeta(null); setIncomingFilesList([]); setReceiveState('idle'); setReceiveError(''); setView('receive');
  };

  const totalIndexedBytes = indexedFiles.reduce((s, f) => s + (f.size || 0), 0);

  return (
    <>
      {view === 'landing' ? (
        <LandingView
          nearbyDevices={nearbyDevices}
          recentTransfers={transferHistory}
          onOpenApp={() => setView('home')}
          onStartSharing={() => goSend(null)}
          onOpenReceive={() => goReceive('')}
          onOpenConnectPc={() => { setConnectPcReturnView('landing'); setView('connect-pc'); }}
          onOpenAbout={() => setView('about')}
        />
      ) : (
      <DashboardLayout
        navItems={NAV_ITEMS}
        activeView={view}
        deviceName={settings.deviceName}
        deviceType={deviceProfileRef.current.deviceType}
        platform={deviceProfileRef.current.platform}
        signalingStatus={signalingStatus}
        signalingTransport={signalingTransport}
        theme={theme}
        notifications={securityEvents}
        onToggleTheme={handleToggleTheme}
        onNavigate={setView}
        onRetryConnection={() => signalingRef.current?.forceReconnect()}
      >
        <Suspense fallback={<div className="flex items-center justify-center py-20 neo-subtle text-sm gap-2"><Loader2 className="w-4 h-4 animate-spin text-[#4935C8]" />Loading...</div>}>
          {view === 'home' && <HomeView deviceName={settings.deviceName} nearbyDevices={nearbyDevices} activeQueue={activeQueue} recentTransfers={transferHistory} onRefreshNearby={async () => { const r = await signalingRef.current?.request<{ devices: PeerDevice[] }>('get-nearby'); if (r?.ok && r.data?.devices) setNearbyDevices(r.data.devices); }} onSend={() => goSend(null)} onReceive={() => goReceive('')} onConnectPc={() => { setConnectPcReturnView('home'); setView('connect-pc'); }} onGoDevices={() => setView('devices')} onGoTransfers={() => setView('transfers')} onInviteDevice={(d) => goSend(d)} />}
          {view === 'devices' && <DevicesView selfDevice={{ name: settings.deviceName, platform: deviceProfileRef.current.platform }} nearbyDevices={nearbyDevices} trustedDevices={trustedDevices} connectedPeer={connectedPeer} lanUrl={lanUrl} diagnostics={{ signalingStatus, signalingTransport, iceMode: iceConfig.mode, turnConfigured: iceConfig.turnConfigured, pcState: pcConnState, iceState: iceConnState, iceRestarts, stats: livePeerStats, referenceEtaSec: progress.etaSec, onRefreshIceConfig: () => { void refreshIceConfig().then(() => showToast('ICE configuration refreshed')); } }} onInviteDevice={(d) => goSend(d)} onTrustDevice={async (d) => { await LocalStore.trustDevice(d); await BackendApi.trustDevice(deviceIdRef.current, d); await logEvent('device-trusted', `Trusted device: ${d.name}`, d.platform || '', 'success'); refreshLocalData(); showToast(`Trusted ${d.name}`); }} onUntrustDevice={(id) => { const dev = trustedDevices.find((t) => t.deviceId === id); setConfirmDialog({ title: 'Remove Trusted Device?', message: `Are you sure you want to remove "${dev?.name || 'this device'}" from your trusted devices list?`, confirmLabel: 'Remove', onConfirm: async () => { await LocalStore.removeTrustedDevice(id); await BackendApi.untrustDevice(deviceIdRef.current, id); refreshLocalData(); showToast('Device removed from trusted list'); } }); }} onDisconnectPeer={() => { signalingRef.current?.emit('leave-session'); closePeerConnection(); }} onConnectPc={() => { setConnectPcReturnView('devices'); setView('connect-pc'); }} />}
          {view === 'transfers' && <TransfersView activeQueue={activeQueue} history={transferHistory} resumableManifests={resumableManifests} isPaused={isPaused} pauseSupported={settings.transferMode === 'webrtc'} hasOpenChannel={hasOpenChannel} onPause={() => { pausedRef.current = true; setIsPaused(true); setTransferLifecycle('PAUSED'); }} onResume={() => { pausedRef.current = false; setIsPaused(false); setTransferLifecycle('TRANSFERRING'); }} onCancel={() => { setTransferLifecycle('CANCELLED'); handleCancelTransfer(); }} onResumeManifest={(m) => { if (m.sessionCode) { pendingResumeRef.current = m; setRole('receiver'); setInitialCode(m.sessionCode); setView('receive'); void handleJoinSession(m.sessionCode); showToast(`Reconnecting to code ${m.sessionCode} to resume ${m.fileName}`); } else { showToast('Original share code expired — ask sender to share again.'); } }} onDiscardManifest={(tid) => { const m = resumableManifests.find((x) => x.transferId === tid); setConfirmDialog({ title: 'Discard Resumable Transfer?', message: `Delete saved partial progress for "${m?.fileName || 'this transfer'}"? This cannot be undone.`, confirmLabel: 'Discard', onConfirm: async () => { await ResumeStore.deleteTransferState(tid); refreshLocalData(); showToast('Interrupted transfer discarded'); } }); }} onSendClipboard={handleSendClipboard} onClearHistory={() => { setConfirmDialog({ title: 'Clear Sending History?', message: 'Are you sure you want to delete all transfer history records? This cannot be undone.', confirmLabel: 'Clear History', onConfirm: async () => { await LocalStore.clearTransfers(); await BackendApi.clearTransfers(deviceIdRef.current); refreshLocalData(); showToast('Transfer history cleared'); } }); }} onGoSend={() => goSend(null)} onGoReceive={() => goReceive('')} />}
          {view === 'files' && <FilesView files={indexedFiles} collections={collections} onDeleteFiles={(ids, description, onConfirmed) => { const desc = description || (ids.length === 1 ? 'this file' : `${ids.length} files`); setConfirmDialog({ title: ids.length === 1 ? 'Delete File?' : 'Delete Files?', message: `Are you sure you want to permanently delete ${desc} from this device? This action cannot be undone.`, confirmLabel: 'Delete', onConfirm: async () => { for (const id of ids) await LocalStore.deleteFile(id); onConfirmed?.(); refreshLocalData(); showToast(ids.length === 1 ? 'File deleted from this device' : `${ids.length} files deleted`); } }); }} onCreateCollection={async (name) => { await LocalStore.createCollection(name); refreshLocalData(); }} onToggleFileCollection={async (fid, cid) => { const t = indexedFiles.find((f) => f.id === fid); if (!t) return; await LocalStore.updateFileCollections(fid, t.collectionIds.includes(cid) ? t.collectionIds.filter((x) => x !== cid) : [...t.collectionIds, cid]); refreshLocalData(); }} onDownloadFile={(f) => { if (!f.blob) return; const u = URL.createObjectURL(f.blob); downloadBlob(u, f.name); setTimeout(() => URL.revokeObjectURL(u), 1000); }} />}
          {view === 'shield' && <ShieldView signalingStatus={signalingStatus} hasOpenChannel={hasOpenChannel} connectedPeer={connectedPeer} settings={settings} turnConfigured={iceConfig.turnConfigured} turboTokenActive={hasTurboToken} transfers={transferHistory} securityEvents={securityEvents} trustedDevices={trustedDevices} onUpdateSetting={handleUpdateSetting} onClearEvents={() => { setConfirmDialog({ title: 'Clear Security Log?', message: 'Are you sure you want to delete all recorded security events? This cannot be undone.', confirmLabel: 'Clear Log', onConfirm: async () => { await LocalStore.clearSecurityEvents(); await BackendApi.clearSecurityEvents(deviceIdRef.current); refreshLocalData(); showToast('Security event log cleared'); } }); }} />}
          {view === 'settings' && <SettingsView theme={theme} onToggleTheme={handleToggleTheme} settings={settings} onUpdateSetting={handleUpdateSetting} lanUrl={lanUrl} fileStorageBytes={totalIndexedBytes} fileCount={indexedFiles.length} onClearAllFiles={() => { setConfirmDialog({ title: 'Clear All Saved Files?', message: `Are you sure you want to permanently delete all ${indexedFiles.length} saved file(s) (${formatBytes(totalIndexedBytes)}) from this browser?`, confirmLabel: 'Delete All', onConfirm: async () => { await LocalStore.clearFiles(); refreshLocalData(); showToast('Indexed files cleared'); } }); }} onClearHistory={() => { setConfirmDialog({ title: 'Clear Transfer History?', message: 'Are you sure you want to delete all transfer history records? This cannot be undone.', confirmLabel: 'Clear History', onConfirm: async () => { await LocalStore.clearTransfers(); await BackendApi.clearTransfers(deviceIdRef.current); refreshLocalData(); showToast('Transfer history cleared'); } }); }} />}
          {view === 'about' && <AboutView lanUrl={lanUrl} />}
          {view === 'connect-pc' && <ConnectPcView lanUrl={lanUrl} pairingCode={pairingCode} onStartPcSend={() => goSend(null)} onStartPcReceive={() => goReceive('')} onBack={() => setView(connectPcReturnView)} />}
          {view === 'send' && <SendScreen files={sendFiles} fileMetas={sendMetas} hashingProgress={hashingProgress} isHashing={isHashing} pairingCode={pairingCode} expiresAt={expiresAt} sessionStatus={sendStatus} error={sendError} lanUrl={lanUrl} targetDevice={targetDevice} roomMode={roomMode} maxReceivers={maxReceivers} allowLateJoin={allowLateJoin} roomReceivers={roomReceivers} onToggleRoomMode={(v) => setRoomMode(v)} onUpdateRoomOptions={handleUpdateRoomOptions} onApproveReceiver={handleApproveRoomReceiver} onRejectReceiver={handleRejectRoomReceiver} onCancelReceiver={handleCancelRoomReceiver} onSelectFiles={handleSelectFiles} onResetFiles={() => { signalingRef.current?.emit(roomMode ? 'leave-room' : 'leave-session'); roomRegistryRef.current.disposeAll(); setRoomReceivers([]); closePeerConnection(); setSendFiles([]); setSendMetas([]); setPairingCode(''); setExpiresAt(null); setSendStatus('idle'); setSendError(''); }} onCreateSession={() => { if (sendMetas.length) createSenderSession(sendMetas, targetDevice); }} onBack={() => setView('home')} />}
          {view === 'receive' && <ReceiveScreen initialCode={initialCode} receiveState={receiveState} incomingFiles={incomingFilesList} incomingMetadata={incomingMeta} error={receiveError} onJoin={handleJoinSession} onAccept={handleAcceptTransfer} onReject={handleRejectTransfer} onReset={() => { setReceiveError(''); setReceiveState('idle'); }} onBack={() => setView('home')} />}
          {view === 'transfer' && <TransferScreen role={role} metadata={role === 'sender' ? sendMetas[0] || null : incomingMeta} progress={progress} queue={activeQueue} isPaused={isPaused} isVerifying={isVerifying} pauseSupported={settings.transferMode === 'webrtc'} lifecycleState={transferLifecycle} onRetry={pairingCode ? () => { if (role === 'receiver') void handleJoinSession(pairingCode); else if (sendMetas.length) void createSenderSession(sendMetas, targetDevice); } : undefined} onPause={() => { pausedRef.current = true; setIsPaused(true); setTransferLifecycle('PAUSED'); }} onResume={() => { pausedRef.current = false; setIsPaused(false); setTransferLifecycle('TRANSFERRING'); }} onCancel={() => { setTransferLifecycle('CANCELLED'); handleCancelTransfer(); }} />}
          {view === 'complete' && <CompleteScreen role={role} results={batchResults} onDownload={(item) => item.downloadUrl && downloadBlob(item.downloadUrl, item.metadata.name)} onViewFiles={() => setView('files')} onSendAnother={() => goSend(null)} onHome={() => setView('home')} />}
        </Suspense>
      </DashboardLayout>
      )}

      {incomingInvite && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="neo-surface rounded-2xl p-6 w-full max-w-sm flex flex-col gap-4">
            <h2 className="text-lg font-bold neo-text">Incoming File Invite</h2>
            <p className="text-sm neo-muted"><strong>{incomingInvite.fromDevice?.name || 'Nearby Device'}</strong> wants to share <strong>{incomingInvite.files?.length || 1} file(s)</strong> ({formatBytes(incomingInvite.totalSize || 0)}).</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setIncomingInvite(null)} className="focus-neo py-2.5 rounded-xl neo-elevated neo-muted text-sm font-semibold">Decline</button>
              <button type="button" onClick={() => { const c = incomingInvite.code; setIncomingInvite(null); setRole('receiver'); setView('receive'); handleJoinSession(c); }} className="focus-neo py-2.5 rounded-xl bg-neo-blue text-white text-sm font-semibold">Accept</button>
            </div>
          </div>
        </div>
      )}

      {incomingClipboard && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="neo-surface rounded-2xl p-6 w-full max-w-md flex flex-col gap-4">
            <div className="flex items-center justify-between"><div className="flex items-center gap-2"><ClipboardCopy className="w-5 h-5 text-neo-blue" /><h2 className="text-base font-bold neo-text">Shared Clipboard Text</h2></div><button type="button" onClick={() => setIncomingClipboard('')} className="neo-muted"><X className="w-4 h-4" /></button></div>
            <pre className="neo-elevated rounded-xl p-3 text-xs font-mono neo-text max-h-40 overflow-auto whitespace-pre-wrap break-all">{incomingClipboard}</pre>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setIncomingClipboard('')} className="focus-neo py-2.5 rounded-xl neo-elevated neo-muted text-sm font-semibold">Dismiss</button>
              <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(incomingClipboard); showToast('Copied to clipboard'); } catch { showToast('Copy manually'); } setIncomingClipboard(''); }} className="focus-neo py-2.5 rounded-xl bg-neo-blue text-white text-sm font-semibold">Copy Text</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal dialog={confirmDialog} onCancel={() => setConfirmDialog(null)} />

      {toast && <div className="fixed bottom-6 right-4 z-40 px-4 py-2.5 rounded-xl bg-[#3730A3] text-white text-[13px] font-medium shadow-lg">{toast}</div>}
    </>
  );
}
