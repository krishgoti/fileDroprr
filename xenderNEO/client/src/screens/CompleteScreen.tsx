import { AlertTriangle, ArrowUpRight, CheckCircle2, Download, FolderOpen, Home, ShieldCheck } from 'lucide-react';
import { formatBytes, formatDuration } from '../utils/crypto.ts';
import type { TransferFileResult } from '../types/protocol.ts';

interface CompleteScreenProps {
  role: 'sender' | 'receiver' | null; results: TransferFileResult[];
  onDownload: (item: TransferFileResult) => void; onViewFiles: () => void; onSendAnother: () => void; onHome: () => void;
}

export default function CompleteScreen({ role, results, onDownload, onViewFiles, onSendAnother, onHome }: CompleteScreenProps) {
  const allVerified = results.length > 0 && results.every((r) => r.verified && r.verifyStatus !== 'unverified');
  const hasMismatch = results.some((r) => r.verifyStatus === 'mismatch' || (!r.verified && r.verifyStatus !== 'unverified'));
  const hasUnverified = !hasMismatch && results.some((r) => r.verifyStatus === 'unverified');
  const single = results.length === 1 ? results[0] : null;
  const totalBytes = results.reduce((s, r) => s + (r.metadata?.size || 0), 0);
  const totalDuration = results.reduce((s, r) => s + (r.durationSec || 0), 0);

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-end"><span className="text-xs font-semibold tracking-wider uppercase text-neo-blue">Transfer Completed</span></div>
      <div className="neo-surface rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
        <div className="text-center">
          <div className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-4 border ${allVerified ? 'bg-emerald-500/15 border-emerald-500/35' : hasUnverified ? 'bg-neo-blue/15 border-neo-blue/35' : 'bg-amber-500/15 border-amber-500/35'}`}>
            {allVerified ? <CheckCircle2 className="w-8 h-8 text-emerald-500" /> : hasUnverified ? <CheckCircle2 className="w-8 h-8 text-neo-blue" /> : <AlertTriangle className="w-8 h-8 text-amber-500" />}
          </div>
          <h2 className="text-2xl font-bold neo-text">
            {allVerified
              ? (results.length > 1 ? `${results.length} Files ${role === 'sender' ? 'Delivered' : 'Received'} & Verified` : role === 'sender' ? 'File Delivered & Verified' : 'File Received & Verified')
              : hasUnverified
                ? (results.length > 1 ? `${results.length} Files ${role === 'sender' ? 'Sent' : 'Saved'} (Unverified Stream)` : role === 'sender' ? 'File Sent (Direct Stream)' : 'File Saved to Downloads')
                : 'Transfer Integrity Mismatch'}
          </h2>
          <p className="mt-1.5 text-sm neo-subtle">
            {allVerified
              ? 'All files passed full SHA-256 verification over your connection.'
              : hasUnverified
                ? 'Streamed directly to your Downloads folder to keep memory low. Browser-managed downloads cannot be re-hashed after saving.'
                : 'One or more files may be incomplete. Try sending again.'}
          </p>
        </div>
        <div className="neo-elevated rounded-xl p-4 flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-4"><span className="neo-subtle">{single ? 'File Name' : 'Files'}</span><span className="neo-text font-medium truncate max-w-[65%]">{single ? single.metadata.name : `${results.length} files`}</span></div>
          <div className="flex items-center justify-between gap-4"><span className="neo-subtle">Total Size</span><span className="neo-text font-mono">{formatBytes(totalBytes)}</span></div>
          <div className="flex items-center justify-between gap-4"><span className="neo-subtle">Transfer Time</span><span className="neo-text font-mono">{formatDuration(totalDuration)}</span></div>
          <div className="flex items-center justify-between gap-4"><span className="neo-subtle">Status</span><span className={`inline-flex items-center gap-1 font-semibold ${allVerified ? 'text-emerald-500' : hasUnverified ? 'text-neo-blue' : 'text-amber-500'}`}><ShieldCheck className="w-3.5 h-3.5" />{allVerified ? 'Verified & Intact' : hasUnverified ? 'Saved (Hash Skipped)' : 'Check Needed'}</span></div>
        </div>
        {results.length > 1 && (
          <div className="neo-elevated rounded-xl p-3.5 flex flex-col gap-2 max-h-48 overflow-y-auto text-xs">
            {results.map((r) => (
              <div key={r.metadata.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1"><p className="neo-text font-medium truncate">{r.metadata.name}</p><p className={`text-[10px] ${r.verified ? 'text-emerald-500' : r.verifyStatus === 'unverified' ? 'text-neo-blue' : 'text-amber-500'}`}>{formatBytes(r.metadata.size)} · {r.verified ? 'Verified' : r.verifyStatus === 'unverified' ? 'Saved (Unverified)' : 'Mismatch'}</p></div>
                {role === 'receiver' && r.downloadUrl && <button type="button" onClick={() => onDownload(r)} className="focus-neo p-1.5 rounded-lg bg-neo-blue/15 text-neo-blue shrink-0" title={`Download ${r.metadata.name}`}><Download className="w-3.5 h-3.5" /></button>}
              </div>
            ))}
          </div>
        )}
        {single && (single.expectedHash || single.actualHash) && (
          <div className="rounded-xl neo-elevated p-4 flex flex-col gap-2.5 text-[11px]">
            <div><p className="uppercase tracking-wider neo-subtle font-medium">Original File Code</p><p className="mt-0.5 font-mono neo-muted break-all">{single.expectedHash || '--'}</p></div>
            <div><p className="uppercase tracking-wider neo-subtle font-medium">Received File Code</p><p className={`mt-0.5 font-mono break-all ${single.verified ? 'text-emerald-500' : 'text-amber-500'}`}>{single.actualHash || '--'}</p></div>
          </div>
        )}
        <div className="flex flex-col sm:flex-row gap-3">
          {role === 'receiver' && single?.downloadUrl && <button type="button" onClick={() => onDownload(single)} className="focus-neo flex-1 flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-neo-blue hover:bg-neo-bright text-white font-semibold text-sm min-h-[50px]"><Download className="w-4 h-4" />Download File</button>}
          <button type="button" onClick={onViewFiles} className="focus-neo flex-1 flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl neo-elevated hover:border-neo-blue/40 neo-text font-semibold text-sm min-h-[50px]"><FolderOpen className="w-4 h-4 text-neo-blue" />View in My Files</button>
          <button type="button" onClick={onSendAnother} className="focus-neo flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl neo-elevated hover:border-neo-blue/40 neo-text font-semibold text-sm min-h-[50px]"><ArrowUpRight className="w-4 h-4 text-neo-blue" />Send More</button>
          <button type="button" onClick={onHome} className="focus-neo flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl neo-elevated hover:neo-hover neo-muted font-semibold text-sm min-h-[50px]"><Home className="w-4 h-4" />Home</button>
        </div>
      </div>
    </div>
  );
}
