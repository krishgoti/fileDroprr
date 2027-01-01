import { useState } from 'react';
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, ClipboardCopy,
  Clock, Laptop, Lock, Pause, Play, RotateCcw, Send, Smartphone, Trash2, X,
} from 'lucide-react';
import { formatBytes, formatDuration, formatSpeed } from '../utils/crypto.ts';
import type { ResumeManifest } from '../transfer/resumeStore.ts';
import type { ActiveQueueItem, TransferRecord } from '../types/protocol.ts';

const TABS = ['sent', 'active', 'failed'] as const;
type Tab = (typeof TABS)[number];

function getExt(name: string): string {
  const parts = name.split('.');
  return parts.length < 2 ? 'FILE' : parts.pop()!.toUpperCase().slice(0, 6);
}

interface TransfersViewProps {
  activeQueue: ActiveQueueItem[];
  history: TransferRecord[];
  resumableManifests?: ResumeManifest[];
  isPaused: boolean;
  pauseSupported?: boolean;
  hasOpenChannel: boolean;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onResumeManifest?: (manifest: ResumeManifest) => void;
  onDiscardManifest?: (transferId: string) => void;
  onSendClipboard: (text: string) => boolean;
  onClearHistory: () => void;
  onGoSend: () => void;
  onGoReceive: () => void;
}

export default function TransfersView({
  activeQueue, history, resumableManifests = [], isPaused, pauseSupported = true, hasOpenChannel,
  onPause, onResume, onCancel, onResumeManifest, onDiscardManifest, onSendClipboard, onClearHistory, onGoSend, onGoReceive,
}: TransfersViewProps) {
  const [tab, setTab] = useState<Tab>('sent');
  const [clipboardText, setClipboardText] = useState('');
  const [clipStatus, setClipStatus] = useState('');

  // Show ONLY sending history (with receiver device details & shared file info)
  const sentHistory = history.filter((item) => item.direction === 'sent' && item.status === 'completed');
  const failedSentHistory = history.filter((item) => item.direction === 'sent' && (item.status === 'failed' || item.status === 'cancelled'));

  const displayedList = tab === 'sent' ? sentHistory : tab === 'failed' ? failedSentHistory : [];

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold neo-text">Sending History</h1>
          <p className="text-sm neo-subtle">
            Files you sent, along with the receiver&apos;s device details. Received files are stored in <strong>My Files</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onGoSend} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neo-blue hover:bg-neo-bright text-white text-xs font-semibold">
            <ArrowUpRight className="w-3.5 h-3.5" />Send
          </button>
          <button type="button" onClick={onGoReceive} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neo-elevated neo-text text-xs font-semibold">
            <ArrowDownLeft className="w-3.5 h-3.5 text-neo-blue" />Receive
          </button>
        </div>
      </div>

      {resumableManifests.length > 0 && (
        <section className="neo-surface rounded-2xl p-4 sm:p-5 border border-amber-500/30 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-amber-500" />
            <div>
              <h2 className="text-sm font-semibold neo-text">Interrupted &amp; Resumable Transfers ({resumableManifests.length})</h2>
              <p className="text-[11px] neo-subtle">Applies to Standard Direct (WebRTC) transfers only. Turbo HTTP LAN streams are not resumable.</p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {resumableManifests.map((m) => {
              const pct = m.fileSize > 0 ? Math.min(100, (m.bytesConfirmed / m.fileSize) * 100) : 0;
              return (
                <div key={m.transferId} className="neo-elevated rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold neo-text truncate">{m.fileName}</p>
                    <p className="text-xs neo-subtle mt-0.5">
                      {formatBytes(m.bytesConfirmed)} / {formatBytes(m.fileSize)} saved ({pct.toFixed(1)}%) · Code <span className="font-mono neo-text">{m.sessionCode || '--'}</span>
                    </p>
                    {m.storageWarning && <p className="text-[11px] text-amber-500 mt-1">{m.storageWarning}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onResumeManifest && (
                      <button type="button" onClick={() => onResumeManifest(m)} className="focus-neo inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neo-blue hover:bg-neo-bright text-white text-xs font-semibold">
                        <RotateCcw className="w-3.5 h-3.5" />Resume
                      </button>
                    )}
                    {onDiscardManifest && (
                      <button type="button" onClick={() => onDiscardManifest(m.transferId)} className="focus-neo inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/12 text-rose-500 text-xs font-medium">
                        <Trash2 className="w-3.5 h-3.5" />Discard
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex p-1 rounded-xl neo-surface gap-1">
          {TABS.map((t) => {
            const label = t === 'sent' ? 'Sent Files' : t === 'active' ? 'In Progress' : 'Cancelled / Failed';
            const count = t === 'sent' ? sentHistory.length : t === 'active' ? activeQueue.length : failedSentHistory.length;
            return (
              <button key={t} type="button" onClick={() => setTab(t)} className={`focus-neo px-3.5 py-1.5 rounded-lg text-xs font-semibold ${tab === t ? 'bg-neo-blue text-white' : 'neo-muted neo-hover'}`}>
                {label} ({count})
              </button>
            );
          })}
        </div>
        {tab !== 'active' && displayedList.length > 0 && (
          <button type="button" onClick={onClearHistory} className="focus-neo inline-flex items-center gap-1.5 text-xs text-rose-500 hover:underline">
            <Trash2 className="w-3.5 h-3.5" />Clear History
          </button>
        )}
      </div>

      {tab === 'active' ? (
        <section className="flex flex-col gap-3">
          {activeQueue.length === 0 ? (
            <div className="neo-surface rounded-2xl p-10 text-center">
              <p className="text-sm font-semibold neo-text">No active transfers</p>
              <p className="text-xs neo-subtle mt-1">Start sending or receiving files to see live progress here.</p>
            </div>
          ) : activeQueue.map((item) => {
            const pct = Math.min(100, Math.max(0, item.percent || 0));
            const isActive = item.status === 'transferring' || item.status === 'paused';
            return (
              <div key={item.id} className="neo-surface rounded-2xl p-5 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-neo-blue/15 text-neo-blue flex items-center justify-center shrink-0">
                      {item.direction === 'sent' ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownLeft className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold neo-text truncate">{item.name}</p>
                      <p className="text-xs neo-subtle">{formatBytes(item.transferredBytes || 0)} / {formatBytes(item.size)}{item.quality ? ` · ${item.quality}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isActive && item.direction === 'sent' && pauseSupported && (
                      <button type="button" onClick={isPaused ? onResume : onPause} className="focus-neo p-2 rounded-lg neo-elevated neo-text">
                        {isPaused ? <Play className="w-4 h-4 text-emerald-500" /> : <Pause className="w-4 h-4" />}
                      </button>
                    )}
                    <button type="button" onClick={onCancel} className="focus-neo p-2 rounded-lg bg-rose-500/12 text-rose-500"><X className="w-4 h-4" /></button>
                  </div>
                </div>
                <div>
                  <div className="w-full h-2.5 rounded-full neo-elevated overflow-hidden">
                    <div className={`h-full transition-all duration-150 ${isPaused ? 'bg-amber-500' : 'bg-neo-blue'}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] neo-subtle">
                    <span className="inline-flex items-center gap-1.5"><Lock className="w-3 h-3 text-emerald-500" />{isPaused ? 'Paused' : item.status === 'verifying' ? 'Checking file...' : 'Encrypted Direct Transfer'}</span>
                    <span className="font-mono">{pct.toFixed(1)}% · {formatSpeed(item.speedBps || 0)} · ETA {formatDuration(item.etaSec)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          {displayedList.length === 0 ? (
            <div className="neo-surface rounded-2xl p-10 text-center">
              <p className="text-sm font-semibold neo-text">{tab === 'sent' ? 'No sent files yet' : 'No cancelled or failed sends'}</p>
              <p className="text-xs neo-subtle mt-1">
                {tab === 'sent' ? 'When you send files to another device, they will appear here with the receiver device details.' : 'Cancelled or interrupted outgoing transfers will show up here.'}
              </p>
            </div>
          ) : displayedList.map((item) => {
            const receiverLabel = item.peerName || 'Paired Device';
            const receiverPlatform = item.peerPlatform || '';
            const isMobile = /android|ios|iphone|phone|mobile/i.test(`${receiverLabel} ${receiverPlatform}`);
            return (
              <div key={item.id} className="neo-surface rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                    item.verified ? 'bg-emerald-500/15 text-emerald-500' : item.status === 'failed' || item.status === 'cancelled' ? 'bg-rose-500/15 text-rose-500' : 'bg-neo-blue/15 text-neo-blue'
                  }`}>
                    {item.verified ? <CheckCircle2 className="w-5 h-5" /> : item.status === 'completed' ? <Clock className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold neo-text truncate">{item.name}</p>
                    <p className="text-xs neo-subtle mt-0.5">
                      <span className="font-mono font-semibold neo-muted">{getExt(item.name)}</span>
                      {' · '}
                      {formatBytes(item.size)}
                      {item.durationSec ? ` · ${formatDuration(item.durationSec)}` : ''}
                      {' · '}
                      {new Date(item.updatedAt || Date.now()).toLocaleString()}
                    </p>
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg neo-elevated text-[11px]">
                      {isMobile ? <Smartphone className="w-3.5 h-3.5 text-neo-blue shrink-0" /> : <Laptop className="w-3.5 h-3.5 text-neo-blue shrink-0" />}
                      <span className="neo-subtle">Sent to</span>
                      <strong className="neo-text font-semibold">{receiverLabel}</strong>
                      {receiverPlatform && <span className="neo-subtle">({receiverPlatform})</span>}
                    </div>
                  </div>
                </div>
                <span className={`self-start sm:self-center text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                  item.verified ? 'bg-emerald-500/15 text-emerald-500' : item.status === 'failed' || item.status === 'cancelled' ? 'bg-rose-500/15 text-rose-500' : 'bg-slate-500/15 neo-muted'
                }`}>
                  {item.verified ? 'Delivered & Verified' : item.status === 'cancelled' ? 'Cancelled' : item.status}
                </span>
              </div>
            );
          })}
        </section>
      )}

      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><ClipboardCopy className="w-4 h-4 text-neo-blue" /><h2 className="text-sm font-semibold neo-text">Secure Clipboard Share</h2></div>
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${hasOpenChannel ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-500/15 neo-subtle'}`}>{hasOpenChannel ? 'Peer Connected' : 'Connect a device first'}</span>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); const t = clipboardText.trim(); if (!t) return; if (onSendClipboard(t)) { setClipboardText(''); setClipStatus('Text sent directly to the other device.'); setTimeout(() => setClipStatus(''), 3000); } }} className="flex gap-2">
          <input id="clipboard-share-text" name="clipboardText" type="text" value={clipboardText} onChange={(e) => setClipboardText(e.target.value)} disabled={!hasOpenChannel} placeholder={hasOpenChannel ? 'Paste text or a link to send privately...' : 'Connect a device first to share text.'} className="neo-input flex-1 px-3.5 py-2.5 rounded-xl text-sm disabled:opacity-50" />
          <button type="submit" disabled={!hasOpenChannel || !clipboardText.trim()} className="focus-neo inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-neo-blue hover:bg-neo-bright disabled:opacity-40 text-white text-xs font-semibold shrink-0"><Send className="w-3.5 h-3.5" />Share</button>
        </form>
        {clipStatus && <p className="text-xs text-emerald-500">{clipStatus}</p>}
      </section>
    </div>
  );
}
