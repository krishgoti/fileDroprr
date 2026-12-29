import { ArrowDownLeft, ArrowUpRight, Lock, Loader2, Pause, Play, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { formatBytes, formatDuration, formatSpeed } from '../utils/crypto.ts';
import { LIFECYCLE_LABELS, type TransferLifecycleState } from '../transfer/transferState.ts';
import type { ActiveQueueItem, FileMeta, TransferProgress } from '../types/protocol.ts';

interface TransferScreenProps {
  role: 'sender' | 'receiver' | null; metadata: FileMeta | null; progress: TransferProgress;
  queue: ActiveQueueItem[]; isPaused: boolean; isVerifying: boolean; pauseSupported?: boolean;
  lifecycleState?: TransferLifecycleState; onRetry?: () => void;
  onPause: () => void; onResume: () => void; onCancel: () => void;
}

export default function TransferScreen({ role, metadata, progress, queue, isPaused, isVerifying, pauseSupported = true, lifecycleState, onRetry, onPause, onResume, onCancel }: TransferScreenProps) {
  const percent = Math.min(100, Math.max(0, progress.percent || 0));
  const connLabel = progress.connectionLabel || 'Direct Link';
  const rttSuffix = typeof progress.rttMs === 'number' ? ` · ${progress.rttMs} ms` : '';
  const stateLabel = lifecycleState ? LIFECYCLE_LABELS[lifecycleState] : (isVerifying ? 'Checking File' : isPaused ? 'Paused' : role === 'sender' ? 'Sending Directly' : 'Receiving Directly');
  const canRetry = (lifecycleState === 'INTERRUPTED' || lifecycleState === 'FAILED') && Boolean(onRetry);
  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500"><Lock className="w-3.5 h-3.5" />Encrypted Direct Transfer</span>
        <span className="text-xs font-semibold tracking-wider uppercase text-neo-blue">Active Transfer {queue.length > 1 ? `(${queue.filter((q) => q.status === 'completed').length}/${queue.length})` : ''}</span>
      </div>
      <div className="neo-surface rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-neo-blue/15 flex items-center justify-center shrink-0">{role === 'sender' ? <ArrowUpRight className="w-6 h-6 text-neo-blue" /> : <ArrowDownLeft className="w-6 h-6 text-neo-blue" />}</div>
          <div className="min-w-0 flex-1">
            <p className="text-xs neo-subtle uppercase tracking-wider font-medium">{stateLabel}</p>
            <h2 className="text-base sm:text-lg font-semibold neo-text truncate mt-0.5">{metadata?.name || 'File'}</h2>
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <span className="font-mono text-3xl font-bold neo-text">{percent.toFixed(1)}%</span>
            <span className="text-xs neo-subtle font-mono">{formatBytes(progress.transferredBytes || 0)} / {formatBytes(progress.totalBytes || metadata?.size || 0)}</span>
          </div>
          <div className="w-full h-3 rounded-full neo-elevated overflow-hidden"><div className={`h-full transition-all duration-150 ${isPaused ? 'bg-amber-500' : 'bg-neo-blue'}`} style={{ width: `${percent}%` }} /></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="neo-elevated rounded-xl p-3.5 text-center"><p className="text-[10px] uppercase tracking-wider neo-subtle font-medium">Speed</p><p className="mt-1 font-mono text-sm font-semibold neo-text">{formatSpeed(progress.speedBps)}</p></div>
          <div className="neo-elevated rounded-xl p-3.5 text-center"><p className="text-[10px] uppercase tracking-wider neo-subtle font-medium">ETA</p><p className="mt-1 font-mono text-sm font-semibold neo-text">{formatDuration(progress.etaSec)}</p></div>
          <div className="neo-elevated rounded-xl p-3.5 text-center"><p className="text-[10px] uppercase tracking-wider neo-subtle font-medium">Connection</p><p className="mt-1 text-sm font-semibold text-emerald-500 truncate">{connLabel}{rttSuffix}</p></div>
        </div>
        {queue.length > 1 && (
          <div className="neo-elevated rounded-xl p-3 max-h-36 overflow-y-auto flex flex-col gap-1.5 text-xs">
            {queue.map((q) => <div key={q.id} className="flex items-center justify-between gap-3"><span className="neo-text truncate">{q.name}</span><span className={`font-mono shrink-0 ${q.status === 'completed' ? 'text-emerald-500' : 'neo-subtle'}`}>{q.status === 'completed' ? 'Done' : `${Math.round(q.percent || 0)}%`}</span></div>)}
          </div>
        )}
        {isVerifying ? (
          <div className="flex items-center justify-center gap-2 py-2 text-xs text-neo-blue"><Loader2 className="w-4 h-4 animate-spin" />Double-checking your file arrived safely...</div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-xs neo-subtle"><ShieldCheck className="w-4 h-4 text-neo-blue" />Nothing uploaded to the cloud</span>
            <div className="flex items-center gap-2">
              {canRetry && <button type="button" onClick={onRetry} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-neo-blue hover:bg-neo-bright text-white text-xs font-medium"><RotateCcw className="w-3.5 h-3.5" />Retry / Resume</button>}
              {role === 'sender' && pauseSupported && !canRetry && <button type="button" onClick={isPaused ? onResume : onPause} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg neo-elevated neo-text text-xs font-medium hover:border-neo-blue/40">{isPaused ? <Play className="w-3.5 h-3.5 text-emerald-500" /> : <Pause className="w-3.5 h-3.5" />}{isPaused ? 'Resume' : 'Pause'}</button>}
              <button type="button" onClick={onCancel} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-medium text-rose-500"><X className="w-3.5 h-3.5" />Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
