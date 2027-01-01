export default function Logo({ size = 40, compact = false }: { size?: number; compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div style={{ width: size, height: size }} className="shrink-0 rounded-xl bg-[#000008] shadow-sm border border-black/15 flex items-center justify-center overflow-hidden">
        <img src="/filedroprr-logo.png" alt="fileDroprr logo" className="w-full h-full object-cover" />
      </div>
      <div className="leading-none text-left">
        <span className="font-bold tracking-tight text-lg neo-text">file<span className="text-[#FF6A00]">Droprr</span></span>
        {!compact && <p className="text-[10px] tracking-[0.12em] uppercase neo-subtle font-medium mt-0.5">Share Securely</p>}
      </div>
    </div>
  );
}
