import { useState } from 'react';
import Sidebar, { type NavItem } from './Sidebar.tsx';
import TopHeader from './TopHeader.tsx';
import { isStaticHostWithoutBackend } from '../../utils/endpoints.ts';
import type { AppView, DeviceType, SecurityEvent } from '../../types/protocol.ts';

interface DashboardLayoutProps {
  navItems: NavItem[];
  activeView: AppView;
  deviceName: string;
  deviceType: DeviceType;
  platform: string;
  signalingStatus: 'connecting' | 'connected' | 'offline';
  signalingTransport: 'none' | 'ws' | 'http';
  theme: 'dark' | 'light';
  notifications: SecurityEvent[];
  onToggleTheme: () => void;
  onNavigate: (view: AppView) => void;
  onRetryConnection: () => void;
  children: React.ReactNode;
}

export default function DashboardLayout({
  navItems,
  activeView,
  deviceName,
  deviceType,
  platform,
  signalingStatus,
  signalingTransport,
  theme,
  notifications,
  onToggleTheme,
  onNavigate,
  onRetryConnection,
  children,
}: DashboardLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-neo-canvas flex">
      <Sidebar
        items={navItems}
        activeView={activeView}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNavigate={onNavigate}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          deviceName={deviceName}
          deviceType={deviceType}
          platform={platform}
          signalingStatus={signalingStatus}
          signalingTransport={signalingTransport}
          theme={theme}
          notifications={notifications}
          onToggleTheme={onToggleTheme}
          onOpenSettings={() => onNavigate('settings')}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        {signalingStatus === 'offline' && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-10 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="text-amber-800 font-medium">
              {isStaticHostWithoutBackend()
                ? 'Backend server is not configured — deploy the Java server and set VITE_BACKEND_URL in Vercel.'
                : 'Connection paused — check your network and try again.'}
            </span>
            <button
              type="button"
              onClick={onRetryConnection}
              className="focus-neo px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[12px] font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0 w-full px-4 sm:px-6 lg:px-8 py-6 lg:py-9">
          {children}
        </main>
      </div>
    </div>
  );
}
