import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun, Trash2 } from 'lucide-react';
import { formatBytes } from '../utils/crypto.ts';
import type { AppSettings } from '../types/protocol.ts';

interface SettingsViewProps {
  theme: 'dark' | 'light'; onToggleTheme: () => void; settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  lanUrl: string; fileStorageBytes: number; fileCount: number; onClearAllFiles: () => void; onClearHistory: () => void;
}

export default function SettingsView({ theme, onToggleTheme, settings, onUpdateSetting, lanUrl, fileStorageBytes, fileCount, onClearAllFiles, onClearHistory }: SettingsViewProps) {
  const [nameInput, setNameInput] = useState(settings.deviceName);
  const [savedNotice, setSavedNotice] = useState(false);
  useEffect(() => { setNameInput(settings.deviceName); }, [settings.deviceName]);

  return (
    <div className="flex flex-col gap-6 max-w-3xl mx-auto w-full">
      <div><h1 className="text-2xl font-bold neo-text">Settings</h1><p className="text-sm neo-subtle">Personalize appearance, device name, transfer speed options, and saved files.</p></div>
      <section className="neo-surface rounded-2xl p-5 flex items-center justify-between gap-4">
        <div><h2 className="text-sm font-semibold neo-text">Appearance</h2><p className="text-xs neo-subtle mt-0.5">Switch between Dark Navy and clean Light mode.</p></div>
        <button type="button" onClick={onToggleTheme} className="focus-neo inline-flex items-center gap-2 px-4 py-2 rounded-xl neo-elevated neo-text text-xs font-semibold">{theme === 'dark' ? <><Sun className="w-4 h-4 text-amber-400" />Light Mode</> : <><Moon className="w-4 h-4 text-neo-blue" />Dark Mode</>}</button>
      </section>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2"><Monitor className="w-4 h-4 text-neo-blue" /><h2 className="text-sm font-semibold neo-text">Device Name</h2></div>
        <form onSubmit={(e) => { e.preventDefault(); const c = nameInput.trim().slice(0, 40); if (!c) return; onUpdateSetting('deviceName', c); setSavedNotice(true); setTimeout(() => setSavedNotice(false), 1800); }} className="flex gap-2">
          <input id="settings-device-name" name="deviceName" type="text" value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={40} className="neo-input flex-1 px-3.5 py-2.5 rounded-xl text-sm" placeholder="e.g., Arjun's Windows PC" />
          <button type="submit" className="focus-neo px-4 py-2.5 rounded-xl bg-neo-blue hover:bg-neo-bright text-white text-xs font-semibold">Save</button>
        </form>
        {savedNotice && <p className="text-xs text-emerald-500">Device name updated.</p>}
      </section>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-4">
        <h2 className="text-sm font-semibold neo-text">Transfer Preferences</h2>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium neo-text">Transfer Speed Mode</p>
            <p className="text-xs neo-subtle">Use Standard Direct (WebRTC) on cloud deploys for fastest peer-to-peer transfers. Turbo Wi-Fi streams through the server (best on local LAN).</p>
          </div>
          <select id="settings-transfer-mode" name="transferMode" value={settings.transferMode} onChange={(e) => onUpdateSetting('transferMode', e.target.value as 'turbo' | 'webrtc')} className="neo-input pl-3 pr-7 py-2 rounded-xl text-xs font-medium">
            <option value="webrtc">Standard Direct (WebRTC · Best on Internet)</option>
            <option value="turbo">Turbo Wi-Fi (Best on Local LAN)</option>
          </select>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div><p className="text-sm font-medium neo-text">Transfer Piece Size</p><p className="text-xs neo-subtle">Used in Standard Direct mode (capped automatically for device compatibility).</p></div>
          <select id="settings-chunk-size" name="chunkSize" value={settings.chunkSize} onChange={(e) => onUpdateSetting('chunkSize', Number(e.target.value))} className="neo-input pl-3 pr-7 py-2 rounded-xl text-xs font-mono"><option value={65536}>64 KB (Safe / iOS)</option><option value={131072}>128 KB (Balanced)</option><option value={262144}>256 KB (Fast LAN)</option><option value={524288}>512 KB (Experimental)</option></select>
        </div>
        <label htmlFor="settings-adaptive-chunks" className="flex items-center justify-between gap-4 cursor-pointer"><div><p className="text-sm font-medium neo-text">Adaptive transfer buffer</p><p className="text-xs neo-subtle">Automatically adjusts in-flight buffer based on live link speed and latency.</p></div><input id="settings-adaptive-chunks" name="adaptiveChunks" type="checkbox" checked={settings.adaptiveChunks} onChange={(e) => onUpdateSetting('adaptiveChunks', e.target.checked)} className="w-4 h-4 accent-neo-blue" /></label>
        <label htmlFor="settings-auto-download" className="flex items-center justify-between gap-4 cursor-pointer"><div><p className="text-sm font-medium neo-text">Auto-save after file check</p><p className="text-xs neo-subtle">Automatically download received files once verified intact.</p></div><input id="settings-auto-download" name="autoDownload" type="checkbox" checked={settings.autoDownload} onChange={(e) => onUpdateSetting('autoDownload', e.target.checked)} className="w-4 h-4 accent-neo-blue" /></label>
      </section>
      <section className="neo-surface rounded-2xl p-5 flex flex-col gap-3">
        <h2 className="text-sm font-semibold neo-text">Saved Files on This Device</h2>
        <p className="text-xs neo-subtle">Currently storing <strong className="neo-text font-mono">{fileCount}</strong> file(s) using <strong className="neo-text font-mono">{formatBytes(fileStorageBytes)}</strong> privately in this browser.</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" onClick={onClearHistory} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neo-elevated neo-text text-xs font-medium">Clear Transfer History</button>
          <button type="button" onClick={onClearAllFiles} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/12 text-rose-500 text-xs font-medium"><Trash2 className="w-3.5 h-3.5" />Clear Indexed Files</button>
        </div>
      </section>
      <section className="neo-surface rounded-2xl p-5 flex items-start gap-4 text-xs neo-subtle">
        <div className="w-14 h-14 shrink-0 rounded-xl bg-white p-1 border border-black/10 flex items-center justify-center overflow-hidden"><img src="/xender-neo-logo.png" alt="fileDroprr logo" className="w-full h-full object-contain" /></div>
        <div className="flex flex-col gap-1.5">
          <h2 className="text-sm font-semibold neo-text">About fileDroprr</h2>
          <p>Open on another device (same Wi-Fi): <span className="font-mono neo-text">{lanUrl || window.location.origin}</span></p>
          <p>Built for private, direct Wi-Fi file sharing — no cloud uploads, no account needed.</p>
        </div>
      </section>
    </div>
  );
}
