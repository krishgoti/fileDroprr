import { Download, QrCode, Send } from 'lucide-react';

interface PrimaryActionsProps {
  onSend: () => void;
  onReceive: () => void;
  onConnectPc: () => void;
}

export default function PrimaryActions({ onSend, onReceive, onConnectPc }: PrimaryActionsProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch w-full min-w-0 font-sans">
      <button
        type="button"
        onClick={onSend}
        className="group focus-neo min-w-0 w-full min-h-[144px] px-4 xl:px-6 py-5 rounded-2xl bg-[#4935C8] hover:bg-[#3E2CB3] text-white shadow-sm hover:shadow-md transition-all duration-200 flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-3.5 xl:gap-4 text-center xl:text-left overflow-hidden"
      >
        <div
          className="w-[76px] h-[76px] rounded-[18px] shrink-0 flex items-center justify-center bg-white/[0.16] backdrop-blur-sm border border-white/25 transition-transform duration-200 group-hover:scale-[1.03]"
          style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.34), 0 4px 14px rgba(25,23,45,0.14)' }}
        >
          <Send className="w-11 h-11 text-white" strokeWidth={1.75} />
        </div>
        <span className="min-w-0 text-[15px] xl:text-[16px] font-semibold tracking-[-0.01em] leading-snug">
          Send Files
        </span>
      </button>

      <button
        type="button"
        onClick={onReceive}
        className="group focus-neo min-w-0 w-full min-h-[144px] px-4 xl:px-6 py-5 rounded-2xl bg-white hover:bg-[#FAF9FC] border border-[#E7E3F3] text-[#19172D] shadow-sm hover:shadow-md transition-all duration-200 flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-3.5 xl:gap-4 text-center xl:text-left overflow-hidden"
      >
        <div
          className="w-[76px] h-[76px] rounded-[18px] shrink-0 flex items-center justify-center bg-[#F2EFFB]/85 backdrop-blur-sm border border-[#E4DEF4] transition-transform duration-200 group-hover:scale-[1.03]"
          style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.92), 0 4px 12px rgba(73,53,200,0.08)' }}
        >
          <Download className="w-11 h-11 text-[#4935C8]" strokeWidth={1.75} />
        </div>
        <span className="min-w-0 text-[15px] xl:text-[16px] font-semibold tracking-[-0.01em] leading-snug">
          Receive Files
        </span>
      </button>

      <button
        type="button"
        onClick={onConnectPc}
        className="group focus-neo min-w-0 w-full min-h-[144px] px-4 xl:px-6 py-5 rounded-2xl bg-[#F5F3FC] hover:bg-[#ECE8F9] border border-[#E7E3F3] text-[#19172D] shadow-sm hover:shadow-md transition-all duration-200 flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-3.5 xl:gap-4 text-center xl:text-left overflow-hidden"
      >
        <div
          className="w-[76px] h-[76px] rounded-[18px] shrink-0 flex items-center justify-center bg-white/75 backdrop-blur-sm border border-[#E4DEF4] transition-transform duration-200 group-hover:scale-[1.03]"
          style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.95), 0 4px 12px rgba(73,53,200,0.08)' }}
        >
          <QrCode className="w-11 h-11 text-[#4935C8]" strokeWidth={1.75} />
        </div>
        <span className="min-w-0 text-[15px] xl:text-[16px] font-semibold tracking-[-0.01em] leading-snug">
          Pair via QR
        </span>
      </button>
    </div>
  );
}
