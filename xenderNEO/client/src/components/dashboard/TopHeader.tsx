import { useEffect, useRef, useState } from 'react';
import { Bell, Laptop, Menu, Moon, Smartphone, Sun, Tablet } from 'lucide-react';
import type { DeviceType, SecurityEvent } from '../../types/protocol.ts';

interface TopHeaderProps {
  deviceName: string;
  deviceType: DeviceType;
  platform: string;
  signalingStatus: 'connecting' | 'connected' | 'offline';
  signalingTransport: 'none' | 'ws' | 'http';
  theme: 'dark' | 'light';
  notifications: SecurityEvent[];
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenMobileMenu: () => void;
}

function DeviceGlyph({ type }: { type: DeviceType }) {
  if (type === 'mobile') return <Smartphone className="w-[17px] h-[17px]" />;
  if (type === 'tablet') return <Tablet className="w-[17px] h-[17px]" />;
  return <Laptop className="w-[17px] h-[17px]" />;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'XN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function TopHeader({
  deviceName,
  deviceType,
  platform,
  signalingStatus,
  signalingTransport,
  theme,
  notifications,
  onToggleTheme,
  onOpenSettings,
  onOpenMobileMenu,
}: TopHeaderProps) {
  const isConnected = signalingStatus === 'connected';
  const [notifOpen, setNotifOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return undefined;
    const onDocClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setNotifOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNotifOpen(false); };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [notifOpen]);

  const recentAlerts = notifications.slice(0, 5);

  return (
    <header className="sticky top-0 z-20 neo-header border-b h-16 px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4 shrink-0">
      {/* Left: Mobile menu + current device */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="focus-neo lg:hidden p-2 -ml-1 rounded-lg neo-muted neo-hover"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="w-9 h-9 rounded-xl bg-[#EEF0FB] text-[#3730A3] flex items-center justify-center shrink-0">
          <DeviceGlyph type={deviceType} />
        </div>
        <div className="min-w-0 leading-tight">
          <p className="text-[14px] font-semibold neo-text truncate">{deviceName}</p>
          <p className="text-[12px] neo-subtle truncate hidden sm:block">{platform}</p>
        </div>
      </div>

      {/* Right: Online status, Notification icon, Theme switch, User profile */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full neo-elevated text-[12px] font-medium"
          title={
            isConnected
              ? `Connected via ${signalingTransport === 'http' ? 'HTTP fallback' : 'WebSocket'}`
              : 'Reconnecting...'
          }
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isConnected ? 'bg-[#16A34A]' : 'bg-amber-500 animate-pulse'
            }`}
          />
          <span className={`hidden sm:inline ${isConnected ? 'text-[#16A34A]' : 'text-amber-600'}`}>
            {isConnected ? 'Online' : 'Reconnecting'}
          </span>
        </span>

        {/* Real notifications popover (recent app/security events) */}
        <div className="relative" ref={popRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            className="focus-neo p-2 rounded-xl neo-subtle neo-hover transition-colors relative"
            aria-label="Notifications"
            title="Recent activity"
          >
            <Bell className="w-[18px] h-[18px]" />
            {recentAlerts.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#6D5CAE]" />
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-72 neo-surface rounded-xl overflow-hidden z-40">
              <div className="px-4 py-3 border-b border-[var(--neo-border)] flex items-center justify-between">
                <span className="text-[13px] font-semibold neo-text">Notifications</span>
                <span className="text-[11px] neo-subtle">{recentAlerts.length} recent</span>
              </div>
              {recentAlerts.length === 0 ? (
                <p className="px-4 py-6 text-center text-[13px] neo-subtle">No recent notifications.</p>
              ) : (
                <ul className="divide-y divide-[var(--neo-border)] max-h-72 overflow-y-auto">
                  {recentAlerts.map((ev) => (
                    <li key={ev.id} className="px-4 py-2.5">
                      <p className="text-[12px] font-semibold neo-text truncate">{ev.title}</p>
                      {ev.detail && <p className="text-[11px] neo-subtle truncate mt-0.5">{ev.detail}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="focus-neo p-2 rounded-xl neo-subtle neo-hover transition-colors"
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label="Toggle color theme"
        >
          {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="focus-neo w-9 h-9 rounded-full bg-[#3730A3] text-white text-[12px] font-semibold flex items-center justify-center hover:opacity-90 transition-opacity ml-0.5"
          title={`${deviceName} — Profile & Settings`}
          aria-label="Open device profile and settings"
        >
          {getInitials(deviceName)}
        </button>
      </div>
    </header>
  );
}
