import { useEffect, useState } from 'react';
import { ArrowLeft, Check, File as FileIcon, Loader2, Lock, ShieldAlert, X } from 'lucide-react';
import { formatBytes, normalizePairingCodeInput } from '../utils/crypto.ts';
import type { FileMeta } from '../types/protocol.ts';

interface ReceiveScreenProps {
  initialCode: string; receiveState: string; incomingFiles: FileMeta[]; incomingMetadata: FileMeta | null;
  error: string; onJoin: (code: string) => void; onAccept: () => void; onReject: () => void; onBack: () => void; onReset: () => void;
}

export default function ReceiveScreen({ initialCode, receiveState, incomingFiles, incomingMetadata, error, onJoin, onAccept, onReject, onBack, onReset }: ReceiveScreenProps) {
  const [code, setCode] = useState(normalizePairingCodeInput(initialCode));
  useEffect(() => { if (initialCode) setCode(normalizePairingCodeInput(initialCode)); }, [initialCode]);

  const files = incomingFiles.length > 0 ? incomingFiles : incomingMetadata ? [incomingMetadata] : [];
  const totalBytes = files.reduce((s, f) => s + f.size, 0);

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="focus-neo inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm neo-muted neo-hover"><ArrowLeft className="w-4 h-4" />Back</button>
        <span className="text-xs font-semibold tracking-wider uppercase text-neo-blue">Receive Files</span>
      </div>
      <div className="neo-surface rounded-2xl p-6 sm:p-8">
        {receiveState === 'consent' && files.length > 0 ? (
          <div className="flex flex-col gap-6">
            <div className="text-center">
              <div className="w-12 h-12 mx-auto rounded-xl bg-neo-blue/15 border border-neo-blue/35 flex items-center justify-center mb-3"><Lock className="w-6 h-6 text-neo-blue" /></div>
              <h2 className="text-xl font-semibold neo-text">{files.length === 1 ? 'Incoming File Request' : `Incoming Batch (${files.length} files)`}</h2>
              <p className="mt-1 text-sm neo-subtle">Check the file details below before saving to your device.</p>
            </div>
            <div className="neo-elevated rounded-xl p-5 flex flex-col gap-3">
              {files.length === 1 ? (
                <>
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-lg bg-neo-blue/15 flex items-center justify-center shrink-0"><FileIcon className="w-5 h-5 text-neo-blue" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold neo-text break-all">{files[0].name}</p>
                      <p className="text-xs neo-subtle mt-1">Size: <strong className="neo-text">{formatBytes(files[0].size)}</strong> · Type: <strong className="neo-text">{files[0].type || 'Binary'}</strong></p>
                    </div>
                  </div>
                  {files[0].sha256 && (
                    <div className="pt-3 border-t border-[var(--neo-border)]">
                      <p className="text-[10px] uppercase tracking-wider neo-subtle font-medium">File Verification Code</p>
                      <p className="mt-1 font-mono text-[11px] neo-muted break-all">{files[0].sha256}</p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="text-xs neo-muted">Total size: <strong className="neo-text font-mono">{formatBytes(totalBytes)}</strong> across <strong className="neo-text">{files.length}</strong> files</p>
                  <div className="max-h-40 overflow-y-auto flex flex-col gap-1.5 pt-2 border-t border-[var(--neo-border)] text-xs">
                    {files.map((f) => <div key={f.id} className="flex justify-between gap-3"><span className="neo-text truncate">{f.relativePath || f.name}</span><span className="font-mono neo-subtle shrink-0">{formatBytes(f.size)}</span></div>)}
                  </div>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={onReject} className="focus-neo flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl neo-elevated hover:bg-rose-500/15 neo-muted hover:text-rose-500 font-semibold text-sm min-h-[52px]"><X className="w-4 h-4" />Reject</button>
              <button type="button" onClick={onAccept} className="focus-neo flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-neo-blue hover:bg-neo-bright text-white font-semibold text-sm min-h-[52px]"><Check className="w-4 h-4" />Accept &amp; Save</button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) onJoin(code); }} className="flex flex-col gap-6">
            <div className="text-center">
              <h2 className="text-xl font-semibold neo-text">Enter Share Code</h2>
              <p className="mt-1.5 text-sm neo-subtle">Type the 6-character code shown on the sender&apos;s screen, or scan their QR code.</p>
            </div>
            <div>
              <label htmlFor="pairing-code" className="sr-only">6-character share code</label>
              <input id="pairing-code" name="pairingCode" type="text" inputMode="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABC234" value={code} onChange={(e) => setCode(normalizePairingCodeInput(e.target.value))} disabled={receiveState === 'joining' || receiveState === 'connecting'} className="focus-neo neo-input w-full py-4 px-5 rounded-xl text-center font-mono text-2xl sm:text-3xl font-bold tracking-[0.28em] uppercase" />
              <p className="mt-2 text-center text-[11px] neo-subtle">Upper or lowercase works. Confusing letters (0, O, 1, I) are skipped.</p>
            </div>
            {error && (
              <div className="flex items-start gap-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-500">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1"><p>{error}</p>{receiveState === 'error' && <button type="button" onClick={onReset} className="mt-1.5 underline font-medium">Try again</button>}</div>
              </div>
            )}
            <button type="submit" disabled={code.length !== 6 || receiveState === 'joining' || receiveState === 'connecting'} className="focus-neo flex items-center justify-center gap-2 w-full py-4 px-6 rounded-xl bg-neo-blue hover:bg-neo-bright disabled:opacity-45 text-white font-semibold text-base min-h-[54px]">
              {receiveState === 'joining' && <><Loader2 className="w-4 h-4 animate-spin" />Finding device...</>}
              {receiveState === 'connecting' && <><Loader2 className="w-4 h-4 animate-spin" />Connecting directly to sender...</>}
              {receiveState !== 'joining' && receiveState !== 'connecting' && 'Connect'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
