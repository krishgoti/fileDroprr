import { Globe, Info, X } from 'lucide-react';
import type { AppView } from '../../types/protocol.ts';

export interface NavItem {
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface SidebarProps {
  items: NavItem[];
  activeView: AppView;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onNavigate: (view: AppView) => void;
}

export default function Sidebar({
  items,
  activeView,
  mobileOpen = false,
  onCloseMobile,
  onNavigate,
}: SidebarProps) {
  const isItemActive = (id: AppView) =>
    activeView === id
    || (id === 'home' && ['connect-pc', 'send', 'receive'].includes(activeView))
    || (id === 'transfers' && ['transfer', 'complete'].includes(activeView));

  const mainItems = items.filter((i) => i.id !== 'about');
  const aboutItem = items.find((i) => i.id === 'about');

  const content = (
    <div className="flex flex-col h-full neo-sidebar">
      {/* Brand */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-[var(--neo-border)] shrink-0">
        <button
          type="button"
          onClick={() => { onNavigate('home'); onCloseMobile?.(); }}
          className="focus-neo inline-flex items-center gap-2.5 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-[#000008] border border-black/15 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
            <img src="/filedroprr-logo.png" alt="fileDroprr logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-[16px] font-bold tracking-[-0.02em] neo-text">
            file<span className="text-[#3730A3] dark:text-[#A78BFA]">Droprr</span>
          </span>
        </button>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="focus-neo lg:hidden p-1.5 rounded-lg neo-subtle neo-hover"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-5 flex flex-col gap-1 overflow-y-auto" aria-label="Main navigation">
        {mainItems.map(({ id, label, icon: Icon }) => {
          const active = isItemActive(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => { onNavigate(id); onCloseMobile?.(); }}
              className={`focus-neo flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[14px] transition-colors ${
                active
                  ? 'bg-[#3730A3] text-white font-semibold shadow-sm'
                  : 'neo-muted font-medium neo-hover hover:neo-text'
              }`}
            >
              <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-white' : 'text-[#6D5CAE]'}`} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Subtle footer links keeping Overview & About Us accessible without crowding primary nav */}
      <div className="px-3 py-3 border-t border-[var(--neo-border)] shrink-0 flex flex-col gap-0.5">
        <button
          type="button"
          onClick={() => { onNavigate('landing'); onCloseMobile?.(); }}
          className="focus-neo w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] neo-subtle font-medium neo-hover hover:neo-text transition-colors"
        >
          <Globe className="w-[16px] h-[16px] shrink-0" />
          <span>Overview</span>
        </button>
        {aboutItem && (
          <button
            type="button"
            onClick={() => { onNavigate('about'); onCloseMobile?.(); }}
            className={`focus-neo w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] transition-colors ${
              activeView === 'about'
                ? 'bg-[#EEF0FB] text-[#3730A3] font-semibold'
                : 'neo-subtle font-medium neo-hover hover:neo-text'
            }`}
          >
            <Info className="w-[16px] h-[16px] shrink-0" />
            <span>About Us</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed full-height sidebar with sticky inner nav */}
      <aside className="hidden lg:block w-[240px] shrink-0 self-stretch neo-sidebar border-r border-[var(--neo-border)]">
        <div className="sticky top-0 h-screen">
          {content}
        </div>
      </aside>

      {/* Tablet / mobile collapsible drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-[#1E1B2E]/35 backdrop-blur-[2px]"
          onClick={onCloseMobile}
        >
          <aside
            className="w-[260px] max-w-[82vw] h-full shadow-2xl border-r border-[var(--neo-border)]"
            onClick={(e) => e.stopPropagation()}
          >
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
