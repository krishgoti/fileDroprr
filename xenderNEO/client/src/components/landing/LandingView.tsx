import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, CheckCircle2, Globe, Lock, Menu, QrCode as QrIcon,
  Send, ShieldCheck, Smartphone, Wifi, X, Zap,
} from 'lucide-react';
import {
  LaptopDashboardScreen,
  LaptopFrame,
  PLATFORM_ITEMS,
  PhoneFrame,
  PhoneShareScreen,
  QrPairingMiniScreen,
  ReceiveMiniCard,
  TabletDevicesScreen,
  TabletFrame,
  TransferProgressMiniScreen,
} from './DeviceMockups.tsx';
import type { PeerDevice, TransferRecord } from '../../types/protocol.ts';

interface LandingViewProps {
  nearbyDevices: PeerDevice[];
  recentTransfers: TransferRecord[];
  onOpenApp: () => void;
  onStartSharing: () => void;
  onOpenReceive: () => void;
  onOpenConnectPc: () => void;
  onOpenAbout: () => void;
}

const FEATURES = [
  {
    icon: Zap,
    title: 'Lightning-fast transfers',
    desc: 'Direct WebRTC DataChannels move photos, 4K videos, and large folders straight between browsers with adaptive chunking and real-time throughput tracking.',
    accent: 'bg-[#5945E8]/10 text-[#5945E8]',
  },
  {
    icon: ShieldCheck,
    title: 'Secure file sharing',
    desc: 'Protected by DTLS encryption, expiring 6-digit session codes, explicit receiver consent, and end-to-end SHA-256 integrity verification.',
    accent: 'bg-[#36C8F5]/14 text-[#0E93B8]',
  },
  {
    icon: Globe,
    title: 'Seamless cross-device connectivity',
    desc: 'Open fileDroprr in any modern browser on Windows, macOS, iOS, Android, or tablet. Zero installs, zero accounts, zero cloud storage.',
    accent: 'bg-[#17152B]/8 text-[#17152B]',
  },
];

export default function LandingView({
  nearbyDevices,
  recentTransfers,
  onOpenApp,
  onStartSharing,
  onOpenReceive,
  onOpenConnectPc,
  onOpenAbout,
}: LandingViewProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const shareUrl = typeof window !== 'undefined' ? window.location.origin : 'https://filedroprr.vercel.app';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll('.fd-reveal'));
    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' },
    );
    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
    setParallax({ x: nx, y: ny });
  };

  const scrollTo = (id: string) => {
    setMobileNavOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div ref={rootRef} className="min-h-screen w-full bg-[#FFFFFF] text-[#17152B] font-sans overflow-x-clip">
      {/* Sticky Navigation Bar */}
      <header
        className={`sticky top-0 z-40 transition-all duration-300 ${
          scrolled
            ? 'bg-white/88 backdrop-blur-xl border-b border-[#17152B]/[0.07] shadow-[0_4px_24px_rgba(23,21,43,0.04)]'
            : 'bg-white/70 backdrop-blur-md border-b border-transparent'
        }`}
      >
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-[68px] flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => scrollTo('top')}
            className="focus-neo inline-flex items-center gap-2.5 text-left shrink-0"
          >
            <div className="w-8 h-8 rounded-xl bg-[#000008] border border-black/10 overflow-hidden shadow-sm shrink-0">
              <img src="/filedroprr-logo.png" alt="fileDroprr logo" className="w-full h-full object-cover" />
            </div>
            <span className="text-[17px] font-bold tracking-[-0.025em] text-[#17152B]">
              file<span className="text-[#5945E8]">Droprr</span>
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-[14px] font-medium text-[#4A465C]" aria-label="Primary">
            <button type="button" onClick={() => scrollTo('top')} className="hover:text-[#17152B] transition-colors">Home</button>
            <button type="button" onClick={() => scrollTo('features')} className="hover:text-[#17152B] transition-colors">Features</button>
            <button type="button" onClick={() => scrollTo('how-it-works')} className="hover:text-[#17152B] transition-colors">How It Works</button>
            <button type="button" onClick={onOpenAbout} className="hover:text-[#17152B] transition-colors">About</button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenApp}
              className="focus-neo inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-full bg-[#5945E8] hover:bg-[#4935C8] text-white text-[13.5px] font-semibold shadow-[0_6px_20px_-6px_rgba(89,69,232,0.55)] transition-all duration-200 hover:-translate-y-[1px]"
            >
              Open App
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="focus-neo md:hidden p-2 rounded-xl text-[#17152B] hover:bg-[#F7F7FC]"
              aria-label="Toggle menu"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden bg-white border-t border-[#17152B]/[0.06] px-5 py-3 flex flex-col gap-1 text-[14px] font-medium text-[#17152B] shadow-lg">
            <button type="button" onClick={() => scrollTo('top')} className="py-2.5 text-left hover:text-[#5945E8]">Home</button>
            <button type="button" onClick={() => scrollTo('features')} className="py-2.5 text-left hover:text-[#5945E8]">Features</button>
            <button type="button" onClick={() => scrollTo('how-it-works')} className="py-2.5 text-left hover:text-[#5945E8]">How It Works</button>
            <button type="button" onClick={() => { setMobileNavOpen(false); onOpenAbout(); }} className="py-2.5 text-left hover:text-[#5945E8]">About</button>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section
        id="top"
        onPointerMove={handleHeroPointerMove}
        onPointerLeave={() => setParallax({ x: 0, y: 0 })}
        className="relative pt-12 sm:pt-16 lg:pt-20 pb-16 sm:pb-24 overflow-hidden"
        style={{
          background:
            'radial-gradient(62% 48% at 50% 0%, rgba(89,69,232,0.09) 0%, rgba(54,200,245,0.05) 45%, rgba(247,247,252,0) 78%), linear-gradient(180deg, #FFFFFF 0%, #F7F7FC 100%)',
        }}
      >
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
          {/* Hero copy */}
          <div className="max-w-[780px] mx-auto text-center">
            <div className="fd-fade-up inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#5945E8]/15 shadow-[0_2px_12px_rgba(89,69,232,0.08)] text-[12.5px] font-medium text-[#4A465C] mb-6">
              <span className="fd-pulse-dot w-2 h-2 rounded-full bg-[#36C8F5]" />
              Direct peer-to-peer · Zero cloud uploads
            </div>

            <h1 className="fd-fade-up-1 text-[40px] sm:text-[56px] lg:text-[68px] font-bold tracking-[-0.04em] leading-[1.04] text-[#17152B]">
              Your files. Every device.{' '}
              <span className="bg-gradient-to-r from-[#5945E8] to-[#36C8F5] bg-clip-text text-transparent">
                One connection.
              </span>
            </h1>

            <p className="fd-fade-up-2 mt-6 text-[16.5px] sm:text-[19px] leading-[1.6] text-[#5B5870] max-w-[600px] mx-auto">
              Transfer photos, videos, documents and more between your devices. Simple, seamless and effortless.
            </p>

            <div className="fd-fade-up-3 mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={onStartSharing}
                className="focus-neo w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-[#5945E8] hover:bg-[#4935C8] text-white text-[15px] font-semibold shadow-[0_14px_30px_-10px_rgba(89,69,232,0.62)] transition-all duration-200 hover:-translate-y-0.5"
              >
                <Send className="w-4 h-4" />
                Start Sharing
              </button>
              <button
                type="button"
                onClick={() => scrollTo('features')}
                className="focus-neo w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-white hover:bg-[#F7F7FC] border border-[#17152B]/12 text-[#17152B] text-[15px] font-semibold shadow-sm transition-all duration-200 hover:-translate-y-0.5"
              >
                Explore Features
              </button>
            </div>
          </div>

          {/* Centrepiece Multi-Device Overlapping Showcase */}
          <div className="fd-fade-up-3 relative mt-14 sm:mt-16 lg:mt-20 mx-auto max-w-[1060px] pb-6 sm:pb-14">
            {/* Soft ambient glow behind devices */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-10 top-6 bottom-0 rounded-full blur-3xl opacity-70"
              style={{
                background: 'radial-gradient(45% 55% at 50% 45%, rgba(89,69,232,0.18) 0%, rgba(54,200,245,0.12) 45%, transparent 78%)',
              }}
            />

            {/* Animated SVG connection arcs between laptop, tablet, and smartphone (desktop/tablet) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1000 460"
              className="hidden md:block pointer-events-none absolute inset-0 w-full h-full z-20 overflow-visible"
            >
              <defs>
                <linearGradient id="fdBeamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#5945E8" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#36C8F5" stopOpacity="0.95" />
                </linearGradient>
              </defs>
              <path
                d="M 210 265 Q 315 110 470 118"
                fill="none"
                stroke="url(#fdBeamGrad)"
                strokeWidth="2.5"
                strokeLinecap="round"
                className="fd-beam"
              />
              <path
                d="M 550 118 Q 705 100 818 245"
                fill="none"
                stroke="url(#fdBeamGrad)"
                strokeWidth="2.5"
                strokeLinecap="round"
                className="fd-beam"
              />
              <circle cx="470" cy="118" r="5" fill="#5945E8" className="fd-pulse-dot" />
              <circle cx="818" cy="245" r="5" fill="#36C8F5" className="fd-pulse-dot" />
              <circle cx="210" cy="265" r="5" fill="#36C8F5" className="fd-pulse-dot" />
            </svg>

            {/* Overlapping device composition */}
            <div className="relative z-10 flex flex-col items-center">
              {/* Laptop — positioned at the back center */}
              <div
                className="w-full max-w-[780px] transition-transform duration-300 ease-out"
                style={{ transform: `translate3d(${parallax.x * -10}px, ${parallax.y * -6}px, 0)` }}
              >
                <div className="fd-float-laptop">
                  <LaptopFrame>
                    <LaptopDashboardScreen
                      nearbyDevices={nearbyDevices}
                      recentTransfers={recentTransfers}
                      onSend={onStartSharing}
                      onReceive={onOpenReceive}
                      onConnectPc={onOpenConnectPc}
                    />
                  </LaptopFrame>
                </div>
              </div>

              {/* Tablet — front left overlapping laptop (desktop/tablet) */}
              <div
                className="hidden md:block absolute -left-2 lg:-left-6 bottom-2 lg:bottom-4 w-[31%] max-w-[330px] z-30 transition-transform duration-300 ease-out"
                style={{ transform: `translate3d(${parallax.x * 16}px, ${parallax.y * 10}px, 0)` }}
              >
                <div className="fd-float-tablet">
                  <TabletFrame>
                    <TabletDevicesScreen
                      nearbyDevices={nearbyDevices}
                      recentTransfers={recentTransfers}
                    />
                  </TabletFrame>
                </div>
              </div>

              {/* Smartphone — front right overlapping laptop (desktop/tablet) */}
              <div
                className="hidden md:block absolute right-1 lg:right-2 -bottom-2 lg:bottom-0 w-[18.5%] max-w-[196px] z-30 transition-transform duration-300 ease-out"
                style={{ transform: `translate3d(${parallax.x * 22}px, ${parallax.y * 14}px, 0)` }}
              >
                <div className="fd-float-phone">
                  <PhoneFrame>
                    <PhoneShareScreen onSend={onStartSharing} />
                  </PhoneFrame>
                </div>
              </div>

              {/* Mobile supporting pill row */}
              <div className="md:hidden mt-6 grid grid-cols-3 gap-2.5 w-full max-w-[360px]">
                {[
                  { label: 'Laptop', icon: Globe },
                  { label: 'Tablet', icon: ShieldCheck },
                  { label: 'Phone', icon: Smartphone },
                ].map(({ label, icon: Icon }) => (
                  <div key={label} className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl bg-white border border-[#E7E3F3] shadow-sm text-[12px] font-semibold text-[#17152B]">
                    <Icon className="w-4 h-4 text-[#5945E8]" />
                    {label}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section A — Why fileDroprr? */}
      <section id="features" className="py-20 sm:py-28 bg-white">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
          <div className="fd-reveal max-w-[640px] mx-auto text-center mb-14">
            <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-[#5945E8] mb-3">Why fileDroprr?</p>
            <h2 className="text-[32px] sm:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] text-[#17152B]">
              Built to move files as fast as you think.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {FEATURES.map(({ icon: Icon, title, desc, accent }) => (
              <article
                key={title}
                className="fd-reveal group rounded-3xl bg-[#F7F7FC] hover:bg-white border border-[#17152B]/[0.06] hover:border-[#5945E8]/25 p-8 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_50px_-22px_rgba(89,69,232,0.22)]"
              >
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-6 ${accent}`}>
                  <Icon className="w-6 h-6" strokeWidth={1.9} />
                </div>
                <h3 className="text-[20px] font-semibold tracking-[-0.015em] text-[#17152B] mb-2.5">{title}</h3>
                <p className="text-[15px] leading-[1.65] text-[#5B5870]">{desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Section B — How it works */}
      <section id="how-it-works" className="py-20 sm:py-28 bg-[#F7F7FC] border-y border-[#17152B]/[0.05]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
          <div className="fd-reveal max-w-[620px] mx-auto text-center mb-14">
            <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-[#5945E8] mb-3">How It Works</p>
            <h2 className="text-[32px] sm:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] text-[#17152B]">
              Three steps. Zero friction.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Step 1 */}
            <div className="fd-reveal rounded-3xl bg-white border border-[#17152B]/[0.06] p-7 flex flex-col justify-between gap-6 shadow-[0_6px_28px_-16px_rgba(23,21,43,0.08)]">
              <div>
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#5945E8] text-white text-[13px] font-bold mb-5">1</span>
                <h3 className="text-[19px] font-semibold text-[#17152B] mb-2">Connect your devices</h3>
                <p className="text-[14.5px] leading-[1.6] text-[#5B5870]">
                  Scan the QR code, enter the 6-digit pairing code, or tap a nearby device directly.
                </p>
              </div>
              <div className="rounded-2xl bg-[#F7F7FC] border border-[#E7E3F3] p-4 flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 text-[12px] font-semibold text-[#17152B]">
                  <QrIcon className="w-5 h-5 text-[#5945E8]" />
                  Pair code
                </div>
                <span className="font-mono text-[14px] font-bold tracking-[0.18em] text-[#5945E8] bg-white px-3 py-1 rounded-lg border border-[#E7E3F3]">842 195</span>
              </div>
            </div>

            {/* Step 2 */}
            <div className="fd-reveal rounded-3xl bg-white border border-[#17152B]/[0.06] p-7 flex flex-col justify-between gap-6 shadow-[0_6px_28px_-16px_rgba(23,21,43,0.08)]">
              <div>
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#5945E8] text-white text-[13px] font-bold mb-5">2</span>
                <h3 className="text-[19px] font-semibold text-[#17152B] mb-2">Select the files</h3>
                <p className="text-[14.5px] leading-[1.6] text-[#5B5870]">
                  Choose photos, HD videos, documents, APKs, or entire folders with no size limits on your plan.
                </p>
              </div>
              <ReceiveMiniCard />
            </div>

            {/* Step 3 */}
            <div className="fd-reveal rounded-3xl bg-white border border-[#17152B]/[0.06] p-7 flex flex-col justify-between gap-6 shadow-[0_6px_28px_-16px_rgba(23,21,43,0.08)]">
              <div>
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#5945E8] text-white text-[13px] font-bold mb-5">3</span>
                <h3 className="text-[19px] font-semibold text-[#17152B] mb-2">Transfer instantly</h3>
                <p className="text-[14.5px] leading-[1.6] text-[#5B5870]">
                  Accept on the receiving device and watch live progress, speed, and automatic SHA-256 verification.
                </p>
              </div>
              <div className="rounded-2xl bg-[#F7F7FC] border border-[#E7E3F3] p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[12px] font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-[#16A34A]"><CheckCircle2 className="w-4 h-4" /> Verified</span>
                  <span className="text-[#5945E8]">100%</span>
                </div>
                <div className="h-2 rounded-full bg-[#E7E3F3] overflow-hidden">
                  <div className="h-full w-full rounded-full bg-gradient-to-r from-[#5945E8] to-[#36C8F5]" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section C — Designed for every device */}
      <section className="py-20 sm:py-28 bg-white">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
          <div className="fd-reveal max-w-[660px] mx-auto text-center mb-14">
            <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-[#5945E8] mb-3">Every Platform</p>
            <h2 className="text-[32px] sm:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] text-[#17152B]">
              Designed for every device you own.
            </h2>
            <p className="mt-4 text-[16px] text-[#5B5870]">
              No app store required. Send freely between desktops, phones, and tablets straight from the browser.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {PLATFORM_ITEMS.map(({ name, subtitle, icon: Icon }) => (
              <div
                key={name}
                className="fd-reveal group rounded-2xl bg-[#F7F7FC] hover:bg-white border border-[#17152B]/[0.06] hover:border-[#5945E8]/25 p-5 text-center transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_14px_34px_-18px_rgba(89,69,232,0.22)]"
              >
                <div className="w-12 h-12 mx-auto rounded-2xl bg-white border border-[#E7E3F3] text-[#5945E8] flex items-center justify-center mb-4 shadow-sm group-hover:bg-[#5945E8] group-hover:text-white transition-colors">
                  <Icon className="w-5 h-5" strokeWidth={1.85} />
                </div>
                <p className="text-[15px] font-semibold text-[#17152B]">{name}</p>
                <p className="text-[12.5px] text-[#667085] mt-1">{subtitle}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section D — Product experience */}
      <section className="py-20 sm:py-28 bg-[#F7F7FC] border-t border-[#17152B]/[0.05] overflow-hidden">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
          <div className="fd-reveal max-w-[660px] mx-auto text-center mb-14">
            <p className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-[#5945E8] mb-3">Product Experience</p>
            <h2 className="text-[32px] sm:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] text-[#17152B]">
              Every moment of a transfer, thoughtfully crafted.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Sending + Receiving card */}
            <div className="fd-reveal lg:col-span-7 rounded-3xl bg-white border border-[#17152B]/[0.06] p-7 sm:p-9 flex flex-col justify-between gap-6 shadow-[0_10px_36px_-18px_rgba(23,21,43,0.08)]">
              <div className="max-w-[460px]">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5945E8] bg-[#EEF0FB] px-3 py-1 rounded-full mb-4">
                  <Wifi className="w-3.5 h-3.5" /> Sending &amp; Receiving
                </span>
                <h3 className="text-[24px] font-bold tracking-[-0.02em] text-[#17152B]">
                  Live progress, adaptive speed, zero clutter.
                </h3>
                <p className="mt-2 text-[15px] leading-[1.6] text-[#5B5870]">
                  See real-time throughput, remaining time, and SHA-256 verification status side-by-side on both devices.
                </p>
              </div>
              <div className="rounded-2xl overflow-hidden border border-[#E7E3F3] shadow-[0_14px_34px_-14px_rgba(23,21,43,0.12)]">
                <TransferProgressMiniScreen />
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={onStartSharing}
                  className="focus-neo inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#5945E8] hover:bg-[#4935C8] text-white text-[13px] font-semibold transition-colors"
                >
                  Try Sending <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenReceive}
                  className="focus-neo inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F7F7FC] hover:bg-[#EEF0FB] border border-[#E7E3F3] text-[#17152B] text-[13px] font-semibold transition-colors"
                >
                  Open Receiver
                </button>
              </div>
            </div>

            {/* QR Pairing card with floating PhoneFrame */}
            <div className="fd-reveal lg:col-span-5 rounded-3xl bg-gradient-to-br from-[#F2EFFB] via-white to-[#ECF9FE] border border-[#5945E8]/12 p-7 sm:p-9 flex flex-col items-center text-center justify-between gap-6 shadow-[0_10px_36px_-18px_rgba(89,69,232,0.14)]">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0E93B8] bg-[#36C8F5]/14 px-3 py-1 rounded-full mb-4">
                  <Lock className="w-3.5 h-3.5" /> QR Pairing
                </span>
                <h3 className="text-[22px] font-bold tracking-[-0.02em] text-[#17152B]">
                  Scan once. Start instantly.
                </h3>
                <p className="mt-2 text-[14.5px] leading-[1.6] text-[#5B5870] max-w-[320px] mx-auto">
                  Point any phone camera at the screen to connect directly — no typing, no sign-in.
                </p>
              </div>
              <div className="w-[172px] fd-float-tablet">
                <PhoneFrame>
                  <QrPairingMiniScreen shareUrl={shareUrl} />
                </PhoneFrame>
              </div>
              <button
                type="button"
                onClick={onOpenConnectPc}
                className="focus-neo inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#5945E8] hover:underline"
              >
                Open QR Pairing <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section E — Final CTA */}
      <section className="py-20 sm:py-28 bg-white px-5 sm:px-8">
        <div
          className="fd-reveal relative max-w-[1120px] mx-auto rounded-[32px] px-7 sm:px-14 py-16 sm:py-20 text-center text-white overflow-hidden"
          style={{
            background:
              'radial-gradient(60% 80% at 15% 0%, rgba(89,69,232,0.55) 0%, transparent 60%), radial-gradient(50% 70% at 88% 100%, rgba(54,200,245,0.34) 0%, transparent 62%), #17152B',
            boxShadow: '0 32px 70px -24px rgba(23,21,43,0.45)',
          }}
        >
          <h2 className="text-[34px] sm:text-[48px] font-bold tracking-[-0.035em] leading-[1.08]">
            Ready to share something?
          </h2>
          <p className="mt-4 text-[16px] sm:text-[18px] text-white/75 max-w-[500px] mx-auto">
            Open fileDroprr and send your first file directly between devices in seconds.
          </p>
          <div className="mt-9 flex justify-center">
            <button
              type="button"
              onClick={onStartSharing}
              className="focus-neo inline-flex items-center gap-2 px-8 py-4 rounded-full bg-[#5945E8] hover:bg-[#6B59F0] text-white text-[15.5px] font-semibold shadow-[0_14px_34px_-10px_rgba(89,69,232,0.75)] transition-all duration-200 hover:-translate-y-0.5"
            >
              Start Sharing
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="border-t border-[#17152B]/[0.07] bg-[#F7F7FC] py-10 px-5 sm:px-8">
        <div className="max-w-[1200px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-[13.5px] text-[#5B5870]">
          <div className="flex items-center gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-[#000008] overflow-hidden shrink-0">
              <img src="/filedroprr-logo.png" alt="fileDroprr" className="w-full h-full object-cover" />
            </div>
            <span className="font-bold text-[#17152B]">fileDroprr</span>
            <span className="hidden sm:inline text-[#17152B]/25">·</span>
            <span className="hidden sm:inline">Share Anything. Anywhere. Securely.</span>
          </div>
          <div className="flex items-center gap-5 font-medium">
            <button type="button" onClick={onOpenApp} className="hover:text-[#17152B] transition-colors">Open App</button>
            <button type="button" onClick={onStartSharing} className="hover:text-[#17152B] transition-colors">Send</button>
            <button type="button" onClick={onOpenReceive} className="hover:text-[#17152B] transition-colors">Receive</button>
            <button type="button" onClick={onOpenAbout} className="hover:text-[#17152B] transition-colors">About</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
