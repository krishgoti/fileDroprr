import { ArrowLeft, ArrowUpRight, ArrowDownLeft, Copy, Check, Smartphone } from 'lucide-react';
import { useState } from 'react';
import QrCode from '../components/QrCode.tsx';
import { formatPairingCode } from '../utils/crypto.ts';

interface ConnectPcViewProps { lanUrl: string; pairingCode: string; onStartPcReceive: () => void; onStartPcSend: () => void; onBack: () => void; }

export default function ConnectPcView({ lanUrl, pairingCode, onStartPcReceive, onStartPcSend, onBack }: ConnectPcViewProps) {
  const [copied, setCopied] = useState(false);
  const baseUrl = lanUrl || window.location.origin;
  const qrUrl = pairingCode ? `${baseUrl}/?code=${pairingCode}` : baseUrl;
  const copyUrl = async () => { try { await navigator.clipboard.writeText(qrUrl); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ } };

  return (
    <div className="flex flex-col gap-6 max-w-3xl mx-auto w-full">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="focus-neo inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm neo-muted neo-hover"><ArrowLeft className="w-4 h-4" />Back</button>
        <span className="text-xs font-semibold uppercase tracking-wider text-neo-blue">NEO Connect PC</span>
      </div>
      <div className="neo-surface rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
        <div className="text-center flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-white p-1.5 shadow-sm border border-black/10 flex items-center justify-center overflow-hidden mb-3"><img src="/xender-neo-logo.png" alt="fileDroprr logo" className="w-full h-full object-contain" /></div>
          <h1 className="text-2xl font-bold neo-text">Connect Phone ↔ PC</h1>
          <p className="mt-1.5 text-sm neo-subtle max-w-lg mx-auto">Scan the QR code from Android Chrome or any device on the same Wi-Fi — no cable, no cloud, no login.</p>
        </div>
        <div className="flex flex-col items-center gap-4">
          <QrCode value={qrUrl} size={196} />
          {pairingCode && <div className="font-mono text-2xl font-bold tracking-[0.2em] neo-text">{formatPairingCode(pairingCode)}</div>}
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono neo-muted">{qrUrl}</span>
            <button type="button" onClick={copyUrl} className="focus-neo p-1.5 rounded-lg neo-elevated neo-muted" title="Copy link">{copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}</button>
          </div>
          <p className="inline-flex items-center gap-1.5 text-[11px] neo-subtle"><Smartphone className="w-3.5 h-3.5 text-neo-blue" />Make sure both devices share the same Wi-Fi or hotspot.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <button type="button" onClick={onStartPcSend} className="focus-neo flex items-center justify-center gap-2 py-4 px-5 rounded-xl bg-neo-blue hover:bg-neo-bright text-white font-semibold text-sm"><ArrowUpRight className="w-4 h-4" />PC → Phone (Send Files)</button>
          <button type="button" onClick={onStartPcReceive} className="focus-neo flex items-center justify-center gap-2 py-4 px-5 rounded-xl neo-elevated hover:border-neo-blue/40 neo-text font-semibold text-sm"><ArrowDownLeft className="w-4 h-4 text-neo-blue" />Phone → PC (Receive Code)</button>
        </div>
      </div>
    </div>
  );
}
