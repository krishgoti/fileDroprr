import {
  CheckCircle2, Download, FileImage, FileText, FileVideo, FolderOpen,
  HardDrive, History, Home, Laptop, Plus, Send, Settings, ShieldCheck,
  Smartphone, Tablet, Wifi,
} from 'lucide-react';
import PrimaryActions from '../dashboard/PrimaryActions.tsx';
import NearbyDevices from '../dashboard/NearbyDevices.tsx';
import RecentTransfers from '../dashboard/RecentTransfers.tsx';
import QrCode from '../QrCode.tsx';
import type { ActiveQueueItem, PeerDevice, TransferRecord } from '../../types/protocol.ts';

const SHOWCASE_PEERS: PeerDevice[] = [
  { id: 'sc-1', deviceId: 'sc-1', name: 'Pixel 9 Pro', deviceType: 'mobile', platform: 'Android · Chrome' },
  { id: 'sc-2', deviceId: 'sc-2', name: 'iPad Air', deviceType: 'tablet', platform: 'iPadOS · Safari' },
  { id: 'sc-3', deviceId: 'sc-3', name: 'MacBook Pro', deviceType: 'desktop', platform: 'macOS · Chrome' },
];

const SHOWCASE_ACTIVE: ActiveQueueItem[] = [
  { id: 'qa-1', name: 'Product-Launch-4K.mp4', size: 1280 * 1024 * 1024, direction: 'sent', status: 'transferring', percent: 74 },
];

const SHOWCASE_HISTORY: TransferRecord[] = [
  { id: 'tr-1', name: 'Design-System.fig', size: 48 * 1024 * 1024, fileType: 'application/octet-stream', direction: 'sent', status: 'completed', verified: true, updatedAt: Date.now() - 120_000 },
  { id: 'tr-2', name: 'IMG_4029.HEIC', size: 6.4 * 1024 * 1024, fileType: 'image/heic', direction: 'received', status: 'completed', verified: true, updatedAt: Date.now() - 480_000 },
  { id: 'tr-3', name: 'Launch-Notes.pdf', size: 2.1 * 1024 * 1024, fileType: 'application/pdf', direction: 'sent', status: 'completed', verified: true, updatedAt: Date.now() - 900_000 },
];

const noop = () => {};

/** Realistic laptop hardware frame (aluminum lid, thin dark glass bezel, notch, base deck). */
export function LaptopFrame({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative select-none ${className}`}>
      {/* Screen lid */}
      <div
        className="relative mx-auto w-[92%] rounded-t-[18px] p-[9px] sm:p-[11px] bg-[#141322] border border-white/15"
        style={{
          boxShadow: '0 32px 70px -18px rgba(23,21,43,0.34), 0 12px 26px -10px rgba(89,69,232,0.16), inset 0 1px 0 rgba(255,255,255,0.22)',
        }}
      >
        {/* Top webcam notch */}
        <div className="pointer-events-none absolute top-[9px] sm:top-[11px] left-1/2 -translate-x-1/2 z-20 w-[68px] h-[10px] rounded-b-lg bg-[#141322] flex items-center justify-center">
          <span className="w-1.5 h-1.5 rounded-full bg-[#2B2D42] ring-1 ring-white/10" />
        </div>
        {/* Display area */}
        <div className="relative overflow-hidden rounded-[9px] bg-[#FAF9F6] aspect-[16/10] w-full">
          {children}
          {/* Subtle diagonal glass reflection */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              background: 'linear-gradient(128deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.03) 34%, transparent 35%)',
            }}
          />
        </div>
      </div>
      {/* Metallic base deck */}
      <div className="relative mx-auto w-full h-[11px] sm:h-[14px] rounded-b-[12px] rounded-t-[2px] bg-gradient-to-b from-[#E7E7F0] via-[#CFCFE0] to-[#B0B1C7] border border-white/60 shadow-[0_18px_36px_-10px_rgba(23,21,43,0.30)]">
        <div className="mx-auto w-[16%] h-[4px] sm:h-[5px] rounded-b-md bg-gradient-to-b from-[#9EA0B8] to-[#BFC1D4]" />
      </div>
    </div>
  );
}

/** Realistic tablet hardware frame (hairline anodized border, rounded glass bezel, front camera). */
export function TabletFrame({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`relative select-none rounded-[22px] p-[8px] sm:p-[10px] bg-gradient-to-br from-[#232136] via-[#17152B] to-[#0D0C19] border border-white/20 ${className}`}
      style={{
        boxShadow: '0 28px 60px -14px rgba(23,21,43,0.40), 0 10px 24px -8px rgba(89,69,232,0.22), inset 0 1px 0 rgba(255,255,255,0.25)',
      }}
    >
      {/* Front camera dot */}
      <span className="pointer-events-none absolute top-[18px] left-1/2 -translate-x-1/2 z-20 w-1.5 h-1.5 rounded-full bg-white/15 ring-1 ring-white/10" />
      <div className="relative overflow-hidden rounded-[14px] bg-[#FAF9F6] aspect-[4/3] w-full">
        {children}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background: 'linear-gradient(122deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.02) 38%, transparent 39%)',
          }}
        />
      </div>
    </div>
  );
}

/** Realistic smartphone hardware frame (titanium bezel, Dynamic Island, side buttons, home pill). */
export function PhoneFrame({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative select-none ${className}`}>
      {/* Subtle hardware side buttons */}
      <span aria-hidden="true" className="hidden sm:block absolute -left-[2.5px] top-[22%] w-[3px] h-7 rounded-l bg-[#2F2D46]" />
      <span aria-hidden="true" className="hidden sm:block absolute -left-[2.5px] top-[34%] w-[3px] h-10 rounded-l bg-[#2F2D46]" />
      <span aria-hidden="true" className="hidden sm:block absolute -right-[2.5px] top-[28%] w-[3px] h-12 rounded-r bg-[#2F2D46]" />

      <div
        className="relative rounded-[30px] p-[6px] sm:p-[7px] bg-gradient-to-br from-[#2B2842] via-[#17152B] to-[#0B0A14] border border-white/25"
        style={{
          boxShadow: '0 30px 64px -14px rgba(23,21,43,0.44), 0 12px 28px -10px rgba(54,200,245,0.22), inset 0 1px 0 rgba(255,255,255,0.32)',
        }}
      >
        {/* Dynamic Island */}
        <div className="pointer-events-none absolute top-[12px] left-1/2 -translate-x-1/2 z-20 w-[56px] h-[14px] rounded-full bg-[#090810] ring-1 ring-white/10" />
        <div className="relative overflow-hidden rounded-[24px] bg-[#FAF9F6] aspect-[9/19.2] w-full flex flex-col">
          {children}
          {/* Home indicator */}
          <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 z-20 w-[34%] h-[3.5px] rounded-full bg-[#17152B]/25" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              background: 'linear-gradient(132deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.02) 32%, transparent 33%)',
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** Real fileDroprr desktop dashboard rendered inside the Laptop showcase. */
export function LaptopDashboardScreen({
  onSend,
  onReceive,
  onConnectPc,
  nearbyDevices,
  recentTransfers,
}: {
  onSend: () => void;
  onReceive: () => void;
  onConnectPc: () => void;
  nearbyDevices: PeerDevice[];
  recentTransfers: TransferRecord[];
}) {
  const peers = nearbyDevices.length > 0 ? nearbyDevices : SHOWCASE_PEERS;
  const transfers = recentTransfers.length > 0 ? recentTransfers : SHOWCASE_HISTORY;

  return (
    <div className="w-full h-full flex bg-[#FAF9F6] text-[#17152B] overflow-hidden text-left">
      {/* Mini sidebar matching actual Sidebar.tsx */}
      <aside className="hidden sm:flex w-[142px] shrink-0 flex-col bg-[#F4F3EF] border-r border-[#E6E4DD] p-2.5">
        <div className="flex items-center gap-2 px-1.5 py-2 mb-3">
          <div className="w-6 h-6 rounded-md bg-[#000008] overflow-hidden shrink-0">
            <img src="/filedroprr-logo.png" alt="fileDroprr" className="w-full h-full object-cover" />
          </div>
          <span className="text-[12px] font-bold tracking-tight text-[#17152B]">
            file<span className="text-[#5945E8]">Droprr</span>
          </span>
        </div>
        <div className="flex flex-col gap-0.5 text-[10.5px]">
          {[
            { label: 'Home', icon: Home, active: true },
            { label: 'Devices', icon: Laptop, active: false },
            { label: 'Transfers', icon: History, active: false },
            { label: 'My Files', icon: HardDrive, active: false },
            { label: 'NEO Shield', icon: ShieldCheck, active: false },
            { label: 'Settings', icon: Settings, active: false },
          ].map(({ label, icon: Icon, active }) => (
            <div
              key={label}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg font-medium ${
                active ? 'bg-[#5945E8] text-white shadow-sm' : 'text-[#4A465C]'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span className="truncate">{label}</span>
            </div>
          ))}
        </div>
      </aside>

      {/* Main dashboard pane reusing actual PrimaryActions + NearbyDevices + RecentTransfers */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className="h-9 px-3.5 border-b border-[#E6E4DD] bg-white/90 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#4A465C] truncate">
            <Laptop className="w-3 h-3 text-[#5945E8] shrink-0" />
            <span className="truncate">Workstation · Windows</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-[#16A34A] bg-[#16A34A]/10 px-2 py-0.5 rounded-full shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
            Online
          </span>
        </div>

        <div className="flex-1 p-3 overflow-hidden flex flex-col gap-2.5">
          <div className="text-[13px] sm:text-[15px] font-bold tracking-[-0.02em] text-[#17152B] px-0.5">
            Ready to share
          </div>

          {/* Scale real PrimaryActions neatly to laptop viewport */}
          <div className="origin-top-left w-[154%] scale-[0.65] -mb-[54px]">
            <PrimaryActions onSend={onSend} onReceive={onReceive} onConnectPc={onConnectPc} />
          </div>

          <div className="grid grid-cols-2 gap-2 origin-top-left w-[154%] scale-[0.65] flex-1">
            <NearbyDevices
              devices={peers.slice(0, 2)}
              onRefresh={noop}
              onManage={noop}
              onSendToDevice={onSend}
            />
            <RecentTransfers
              activeQueue={SHOWCASE_ACTIVE}
              transfers={transfers.slice(0, 2)}
              onViewAll={noop}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Real Nearby Devices + Transfer History view rendered inside the Tablet showcase. */
export function TabletDevicesScreen({
  nearbyDevices,
  recentTransfers,
}: {
  nearbyDevices: PeerDevice[];
  recentTransfers: TransferRecord[];
}) {
  const peers = nearbyDevices.length > 0 ? nearbyDevices : SHOWCASE_PEERS;
  const transfers = recentTransfers.length > 0 ? recentTransfers : SHOWCASE_HISTORY;

  return (
    <div className="w-full h-full flex flex-col bg-[#FAF9F6] text-left overflow-hidden">
      <div className="h-8 px-3 pt-1.5 border-b border-[#E6E4DD] bg-white flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="w-4 h-4 rounded bg-[#000008] overflow-hidden">
            <img src="/filedroprr-logo.png" alt="fileDroprr" className="w-full h-full object-cover" />
          </div>
          <span className="text-[10px] font-bold text-[#17152B]">fileDroprr</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[8.5px] font-semibold text-[#5945E8] bg-[#EEF0FB] px-1.5 py-0.5 rounded-full">
          <Wifi className="w-2.5 h-2.5" /> Connected
        </span>
      </div>
      <div className="flex-1 p-2 overflow-hidden">
        <div className="origin-top-left w-[178%] scale-[0.56] flex flex-col gap-3">
          <NearbyDevices
            devices={peers.slice(0, 2)}
            onRefresh={noop}
            onManage={noop}
            onSendToDevice={noop}
          />
          <RecentTransfers
            activeQueue={SHOWCASE_ACTIVE}
            transfers={transfers.slice(0, 2)}
            onViewAll={noop}
          />
        </div>
      </div>
    </div>
  );
}

/** Real mobile file-sharing and selection interface rendered inside the Smartphone showcase. */
export function PhoneShareScreen({ onSend }: { onSend: () => void }) {
  const files = [
    { name: 'Sunset_4K.mp4', size: '184 MB', icon: FileVideo, color: 'bg-[#5945E8]/12 text-[#5945E8]' },
    { name: 'Trip_Album.jpg', size: '12.4 MB', icon: FileImage, color: 'bg-[#36C8F5]/15 text-[#0E93B8]' },
    { name: 'Project_Deck.pdf', size: '4.2 MB', icon: FileText, color: 'bg-emerald-500/12 text-emerald-600' },
  ];

  return (
    <div className="w-full h-full flex flex-col bg-[#FFFFFF] text-[#17152B] pt-7 pb-4 px-3 text-left overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <div className="w-5 h-5 rounded-md bg-[#000008] overflow-hidden shrink-0">
            <img src="/filedroprr-logo.png" alt="fileDroprr" className="w-full h-full object-cover" />
          </div>
          <span className="text-[11px] font-bold tracking-tight">fileDroprr</span>
        </div>
        <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
      </div>

      <p className="text-[12px] font-bold tracking-tight leading-tight">Send Files</p>
      <p className="text-[9px] text-[#667085] mt-0.5 mb-2.5">3 selected · 200.6 MB</p>

      {/* File picker zone */}
      <div className="flex flex-col gap-1.5 flex-1 min-h-0">
        {files.map(({ name, size, icon: Icon, color }) => (
          <div key={name} className="flex items-center gap-2 p-1.5 rounded-xl bg-[#F7F7FC] border border-[#E7E3F3]">
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
              <Icon className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[9.5px] font-semibold truncate text-[#17152B]">{name}</p>
              <p className="text-[8px] text-[#667085]">{size}</p>
            </div>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#5945E8] shrink-0" />
          </div>
        ))}

        <div className="mt-0.5 flex items-center justify-center gap-1 py-1.5 rounded-xl border border-dashed border-[#5945E8]/40 bg-[#5945E8]/[0.03] text-[9px] font-medium text-[#5945E8]">
          <Plus className="w-3 h-3" /> Add files or folder
        </div>
      </div>

      {/* Connected target chip */}
      <div className="mt-2 p-2 rounded-xl bg-[#EEF0FB] border border-[#5945E8]/15 flex items-center gap-2">
        <Laptop className="w-3.5 h-3.5 text-[#5945E8] shrink-0" />
        <div className="min-w-0 flex-1 leading-none">
          <p className="text-[9px] font-semibold text-[#17152B] truncate">MacBook Pro</p>
          <p className="text-[7.5px] text-[#16A34A] mt-0.5 font-medium">Direct link ready</p>
        </div>
      </div>

      <button
        type="button"
        onClick={onSend}
        className="mt-2 w-full py-2 rounded-xl bg-[#5945E8] hover:bg-[#4935C8] text-white text-[10px] font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
      >
        <Send className="w-3 h-3" /> Send Now
      </button>
    </div>
  );
}

/** Compact real QR pairing screen used in Product Experience section. */
export function QrPairingMiniScreen({ shareUrl }: { shareUrl: string }) {
  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-white p-3 pt-7 text-center">
      <p className="text-[10px] font-bold text-[#17152B] mb-1">Scan to Connect</p>
      <div className="p-1.5 rounded-xl border border-[#E7E3F3] bg-white shadow-sm">
        <QrCode value={shareUrl} size={92} />
      </div>
      <div className="mt-2 px-2.5 py-1 rounded-lg bg-[#F7F7FC] border border-[#E7E3F3] font-mono text-[10px] font-bold tracking-[0.18em] text-[#5945E8]">
        842 195
      </div>
      <p className="text-[8px] text-[#667085] mt-1.5">Direct encrypted pairing</p>
    </div>
  );
}

/** Compact live progress screen used in Product Experience section. */
export function TransferProgressMiniScreen() {
  return (
    <div className="w-full h-full flex flex-col justify-center bg-[#FAF9F6] p-4 text-left">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#5945E8]/12 text-[#5945E8] flex items-center justify-center">
            <Download className="w-3.5 h-3.5" />
          </div>
          <div className="leading-tight">
            <p className="text-[11px] font-bold text-[#17152B]">Demo_Reel_4K.mp4</p>
            <p className="text-[9px] text-[#667085]">948 MB of 1.28 GB</p>
          </div>
        </div>
        <span className="text-[11px] font-bold text-[#5945E8]">74%</span>
      </div>
      <div className="h-2 w-full rounded-full bg-[#E7E3F3] overflow-hidden">
        <div className="h-full w-[74%] rounded-full bg-gradient-to-r from-[#5945E8] to-[#36C8F5]" />
      </div>
      <div className="mt-2.5 flex items-center justify-between text-[9px] text-[#667085]">
        <span className="font-semibold text-[#17152B]">WebRTC Direct</span>
        <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
          <ShieldCheck className="w-3 h-3" /> SHA-256 live check
        </span>
      </div>
    </div>
  );
}

/** Compact folder / receive cards for "How it works" mini visuals. */
export function ReceiveMiniCard() {
  return (
    <div className="w-full rounded-xl bg-white border border-[#E7E3F3] p-3 flex items-center gap-3 shadow-sm">
      <div className="w-9 h-9 rounded-xl bg-[#36C8F5]/15 text-[#0E93B8] flex items-center justify-center shrink-0">
        <FolderOpen className="w-4 h-4" />
      </div>
      <div className="min-w-0 flex-1 text-left">
        <p className="text-[12px] font-semibold text-[#17152B] truncate">3 files · 200.6 MB</p>
        <p className="text-[10px] text-[#667085]">Photos, video &amp; PDF</p>
      </div>
      <span className="px-2.5 py-1 rounded-lg bg-[#5945E8] text-white text-[10px] font-semibold shrink-0">Ready</span>
    </div>
  );
}

export const PLATFORM_ITEMS = [
  { name: 'Windows', subtitle: 'Chrome, Edge & Brave', icon: Laptop },
  { name: 'macOS', subtitle: 'Safari, Chrome & Arc', icon: Laptop },
  { name: 'iOS', subtitle: 'iPhone Safari', icon: Smartphone },
  { name: 'Android', subtitle: 'Chrome & Firefox', icon: Smartphone },
  { name: 'Tablets', subtitle: 'iPadOS & Android Tab', icon: Tablet },
];
