import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Clock, Copy, File as FileIcon, FolderOpen, Loader2, QrCode as QrIcon, RefreshCw, ShieldCheck, Smartphone, Upload, Users, X } from 'lucide-react';
import QrCode from '../components/QrCode.tsx';
import { isExternalBackend } from '../utils/endpoints.ts';
import { formatBytes, formatPairingCode, formatSpeed, sanitizeFilename } from '../utils/crypto.ts';
import type { RoomReceiverState } from '../transfer/roomManager.ts';
import type { FileMeta, PeerDevice } from '../types/protocol.ts';

function useCountdown(expiresAt: number | null) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!expiresAt) { setSec(0); return undefined; }
    const update = () => setSec(Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return { remainingSec: sec, formatted: `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}` };
}

interface SendScreenProps {
  files: File[]; fileMetas: FileMeta[]; hashingProgress: number; isHashing: boolean;
  pairingCode: string; expiresAt: number | null; sessionStatus: string; error: string;
  lanUrl: string; targetDevice: PeerDevice | null;
  roomMode?: boolean; maxReceivers?: number; allowLateJoin?: boolean;
  roomReceivers?: RoomReceiverState[];
  onToggleRoomMode?: (enabled: boolean) => void;
  onUpdateRoomOptions?: (opts: { maxReceivers?: number; allowLateJoin?: boolean }) => void;
  onApproveReceiver?: (receiverId: string) => void;
  onRejectReceiver?: (receiverId: string) => void;
  onCancelReceiver?: (receiverId: string) => void;
  onSelectFiles: (files: File[]) => void; onResetFiles: () => void; onBack: () => void; onCreateSession: () => void;
}

export default function SendScreen({
  files, fileMetas, hashingProgress, isHashing, pairingCode, expiresAt, sessionStatus, error, lanUrl, targetDevice,
  roomMode = false, maxReceivers = 5, allowLateJoin = true, roomReceivers = [],
  onToggleRoomMode, onUpdateRoomOptions, onApproveReceiver, onRejectReceiver, onCancelReceiver,
  onSelectFiles, onResetFiles, onBack, onCreateSession,
}: SendScreenProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const countdown = useCountdown(expiresAt);

  const shareBaseUrl = lanUrl ? lanUrl.replace(/\/$/, '') : window.location.origin;
  const qrValue = pairingCode ? `${shareBaseUrl}/?code=${pairingCode}` : '';
  const totalBytes = files.reduce((s, f) => s + f.size, 0);

  const copy = async (text: string, setter: (v: boolean) => void) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
    }
    setter(true); setTimeout(() => setter(false), 1800);
  };

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="focus-neo inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm neo-muted neo-hover"><ArrowLeft className="w-4 h-4" />Back</button>
        <span className="text-xs font-semibold tracking-wider uppercase text-neo-blue">Send Files {targetDevice ? `→ ${targetDevice.name}` : ''}</span>
      </div>
      <div className="neo-surface rounded-2xl p-5 sm:p-8">
        {files.length === 0 ? (
          <div onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => { e.preventDefault(); setIsDragging(false); const p = Array.from(e.dataTransfer?.files || []); if (p.length) onSelectFiles(p); }}
            className={`rounded-xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors ${isDragging ? 'border-neo-bright bg-neo-blue/10' : 'border-[var(--neo-border-strong)] neo-elevated'}`}>
            <input ref={fileRef} id="send-files-input" name="sendFiles" type="file" multiple onChange={(e) => { const p = Array.from(e.target.files || []); if (p.length) onSelectFiles(p); e.target.value = ''; }} className="hidden" aria-label="Choose files to send" />
            <input ref={folderRef} id="send-folder-input" name="sendFolder" type="file" multiple {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)} onChange={(e) => { const p = Array.from(e.target.files || []); if (p.length) onSelectFiles(p); e.target.value = ''; }} className="hidden" aria-label="Choose folder to send" />
            <div className="w-14 h-14 mx-auto rounded-2xl bg-neo-blue/15 flex items-center justify-center mb-4"><Upload className="w-7 h-7 text-neo-blue" /></div>
            <h2 className="text-lg font-semibold neo-text">Select files or a folder</h2>
            <p className="mt-1.5 text-sm neo-subtle">Drag &amp; drop here or choose below. Multiple files and folder structures are preserved.</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button type="button" onClick={() => fileRef.current?.click()} className="focus-neo inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-neo-blue hover:bg-neo-bright text-white text-sm font-semibold"><FileIcon className="w-4 h-4" />Choose Files</button>
              <button type="button" onClick={() => folderRef.current?.click()} className="focus-neo inline-flex items-center gap-2 px-5 py-3 rounded-xl neo-surface hover:border-neo-blue/40 neo-text text-sm font-semibold"><FolderOpen className="w-4 h-4 text-neo-blue" />Choose Folder</button>
            </div>
            <p className="mt-4 text-xs neo-subtle">Private &amp; direct — files are never uploaded to the cloud.</p>
            {onToggleRoomMode && (
              <div className="mt-5 pt-4 border-t border-[var(--neo-border)] flex flex-wrap items-center justify-center gap-3 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer neo-text font-medium">
                  <input id="room-mode-toggle" name="roomMode" type="checkbox" checked={roomMode} onChange={(e) => onToggleRoomMode(e.target.checked)} className="w-4 h-4 accent-neo-blue" />
                  <Users className="w-3.5 h-3.5 text-neo-blue" />
                  Share with multiple devices (Room)
                </label>
                {roomMode && onUpdateRoomOptions && (
                  <>
                    <select id="room-max-receivers" name="maxReceivers" value={maxReceivers} onChange={(e) => onUpdateRoomOptions({ maxReceivers: Number(e.target.value) })} className="neo-input px-2.5 py-1 rounded-lg text-xs">
                      {[2, 3, 5, 8, 10].map((n) => <option key={n} value={n}>Max {n}</option>)}
                    </select>
                    <label htmlFor="room-allow-late-join" className="inline-flex items-center gap-1.5 cursor-pointer neo-muted">
                      <input id="room-allow-late-join" name="allowLateJoin" type="checkbox" checked={allowLateJoin} onChange={(e) => onUpdateRoomOptions({ allowLateJoin: e.target.checked })} className="w-3.5 h-3.5 accent-neo-blue" />
                      Allow late join
                    </label>
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="neo-elevated rounded-xl p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold neo-text">{files.length === 1 ? fileMetas[0]?.name || sanitizeFilename(files[0].name) : `${files.length} files selected`}</p>
                  <p className="text-xs neo-subtle mt-0.5">Total size: {formatBytes(totalBytes)}</p>
                </div>
                <button type="button" onClick={onResetFiles} className="focus-neo shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium neo-surface neo-muted hover:neo-text">Change</button>
              </div>
              {files.length > 1 && (
                <div className="max-h-28 overflow-y-auto flex flex-col gap-1 pt-2 border-t border-[var(--neo-border)] text-[11px] neo-subtle">
                  {fileMetas.map((m) => <div key={m.id} className="flex justify-between gap-3"><span className="truncate">{m.relativePath || m.name}</span><span className="font-mono shrink-0">{formatBytes(m.size)}</span></div>)}
                </div>
              )}
            </div>
            {isHashing && (
              <div className="neo-elevated rounded-xl p-4 flex items-center gap-3.5 border border-neo-blue/25">
                <div className="w-9 h-9 rounded-lg bg-neo-blue/15 flex items-center justify-center shrink-0"><Loader2 className="w-4 h-4 text-neo-blue animate-spin" /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-xs mb-1.5"><span className="font-semibold neo-text">Checking file integrity...</span><span className="font-mono text-neo-blue font-semibold">{hashingProgress}%</span></div>
                  <div className="w-full h-1.5 rounded-full bg-slate-500/20 overflow-hidden"><div className="h-full bg-neo-blue transition-all duration-100 rounded-full" style={{ width: `${Math.max(8, hashingProgress)}%` }} /></div>
                </div>
              </div>
            )}
            {!isHashing && pairingCode && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                <div className="flex flex-col items-center md:items-start text-center md:text-left gap-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider neo-subtle">6-Character Share Code</p>
                    <div className="mt-2 font-mono text-3xl sm:text-4xl font-bold tracking-[0.18em] neo-text select-all">{formatPairingCode(pairingCode)}</div>
                  </div>
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                    <button type="button" onClick={() => copy(pairingCode, setCopiedCode)} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-neo-blue/15 text-xs font-medium text-neo-blue">{copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copiedCode ? 'Copied' : 'Copy Code'}</button>
                    <button type="button" onClick={() => copy(qrValue, setCopiedLink)} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg neo-elevated text-xs font-medium neo-muted">{copiedLink ? <Check className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}{copiedLink ? 'Link Copied' : 'Copy Link'}</button>
                  </div>
                  <div className="flex items-center gap-2 text-xs neo-subtle"><Clock className="w-3.5 h-3.5 text-neo-blue" /><span>Expires in <strong className="font-mono neo-text">{countdown.formatted}</strong></span></div>
                  <div className="w-full rounded-lg neo-elevated px-3.5 py-2.5 text-xs">
                    {sessionStatus === 'waiting' && <span className="inline-flex items-center gap-2 neo-muted"><Loader2 className="w-3.5 h-3.5 text-neo-blue animate-spin" />{targetDevice ? `Invite sent to ${targetDevice.name}. Waiting...` : 'Waiting for the other device to join...'}</span>}
                    {(sessionStatus === 'paired' || sessionStatus === 'connecting') && <span className="inline-flex items-center gap-2 text-neo-blue"><Loader2 className="w-3.5 h-3.5 animate-spin" />Connecting directly to the other device...</span>}
                    {sessionStatus === 'awaiting-consent' && <span className="inline-flex items-center gap-2 text-amber-500"><ShieldCheck className="w-3.5 h-3.5" />Connected! Waiting for the other person to accept...</span>}
                    {sessionStatus === 'rejected' && <span className="text-rose-500">The other device declined this file.</span>}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-3">
                  <QrCode value={qrValue} size={172} />
                  <p className="inline-flex items-center gap-1.5 text-[11px] neo-subtle text-center"><QrIcon className="w-3.5 h-3.5 text-neo-blue" />{isExternalBackend() ? 'Scan with phone camera' : 'Scan with phone camera (same Wi-Fi)'}</p>
                  <p className="text-[11px] font-mono neo-subtle break-all text-center max-w-[230px]">{shareBaseUrl}</p>
                </div>
              </div>
            )}
            {!isHashing && pairingCode && roomMode && (
              <div className="neo-elevated rounded-xl p-4 flex flex-col gap-3 border border-neo-blue/25">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs font-semibold neo-text">
                    <Users className="w-4 h-4 text-neo-blue" />
                    Multi-Device Room ({roomReceivers.filter((r) => r.status !== 'REJECTED').length} / {maxReceivers})
                  </div>
                  {onUpdateRoomOptions && (
                    <label htmlFor="room-allow-late-join-active" className="inline-flex items-center gap-1.5 text-[11px] neo-muted cursor-pointer">
                      <input id="room-allow-late-join-active" name="allowLateJoinActive" type="checkbox" checked={allowLateJoin} onChange={(e) => onUpdateRoomOptions({ allowLateJoin: e.target.checked })} className="w-3.5 h-3.5 accent-neo-blue" />
                      Allow late join
                    </label>
                  )}
                </div>
                {roomReceivers.length === 0 ? (
                  <p className="text-xs neo-subtle">Waiting for receivers to scan the QR code or enter <strong>{formatPairingCode(pairingCode)}</strong>...</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {roomReceivers.map((rx) => (
                      <div key={rx.receiverId} className="neo-surface rounded-lg p-3 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold neo-text truncate">{rx.name}</p>
                            <p className="text-[10px] neo-subtle">{rx.platform} · <span className="font-medium neo-text">{rx.status}</span></p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {rx.status === 'PENDING' && onApproveReceiver && onRejectReceiver && (
                              <>
                                <button type="button" onClick={() => onApproveReceiver(rx.receiverId)} className="focus-neo px-2.5 py-1 rounded-md bg-emerald-500 text-white text-[11px] font-semibold">Approve</button>
                                <button type="button" onClick={() => onRejectReceiver(rx.receiverId)} className="focus-neo px-2.5 py-1 rounded-md bg-rose-500/15 text-rose-500 text-[11px] font-semibold">Decline</button>
                              </>
                            )}
                            {(rx.status === 'APPROVED' || rx.status === 'CONNECTING' || rx.status === 'TRANSFERRING') && onCancelReceiver && (
                              <button type="button" onClick={() => onCancelReceiver(rx.receiverId)} className="focus-neo p-1 rounded-md bg-rose-500/15 text-rose-500" title="Cancel this receiver"><X className="w-3.5 h-3.5" /></button>
                            )}
                          </div>
                        </div>
                        {(rx.status === 'TRANSFERRING' || rx.status === 'COMPLETED') && (
                          <div className="flex items-center gap-2 text-[10px] font-mono neo-subtle">
                            <div className="flex-1 h-1.5 rounded-full neo-elevated overflow-hidden">
                              <div className={`h-full ${rx.status === 'COMPLETED' ? 'bg-emerald-500' : 'bg-neo-blue'}`} style={{ width: `${Math.min(100, rx.percent)}%` }} />
                            </div>
                            <span>{rx.percent.toFixed(0)}%</span>
                            {rx.status === 'TRANSFERRING' && <span>{formatSpeed(rx.speedBps)}</span>}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!isHashing && !pairingCode && sessionStatus === 'creating' && <div className="flex items-center justify-center gap-2 py-4 text-sm text-neo-blue"><Loader2 className="w-4 h-4 animate-spin" />Creating your share code...</div>}
            {(error || (expiresAt !== null && countdown.remainingSec === 0)) && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-3">
                <p className="text-xs text-rose-500">{error || 'This share code expired. Create a new one to continue.'}</p>
                <button type="button" onClick={onCreateSession} className="focus-neo shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-medium"><RefreshCw className="w-3.5 h-3.5" />New Code</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
