import {
  Archive, File as FileIcon, FileImage, FileText, FileVideo, Music, Package,
} from 'lucide-react';
import { formatBytes } from '../../utils/crypto.ts';
import type { ActiveQueueItem, TransferRecord } from '../../types/protocol.ts';

function FileTypeIcon({ name, mime }: { name: string; mime?: string }) {
  const m = (mime || '').toLowerCase();
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'heic'].includes(ext)) {
    return <FileImage className="w-[18px] h-[18px]" />;
  }
  if (m.startsWith('video/') || ['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(ext)) {
    return <FileVideo className="w-[18px] h-[18px]" />;
  }
  if (m.startsWith('audio/') || ['mp3', 'wav', 'flac', 'aac', 'm4a'].includes(ext)) {
    return <Music className="w-[18px] h-[18px]" />;
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return <Archive className="w-[18px] h-[18px]" />;
  }
  if (['apk', 'xapk', 'exe', 'msi', 'dmg', 'ipa'].includes(ext)) {
    return <Package className="w-[18px] h-[18px]" />;
  }
  if (m.includes('pdf') || m.startsWith('text/') || ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt'].includes(ext)) {
    return <FileText className="w-[18px] h-[18px]" />;
  }
  return <FileIcon className="w-[18px] h-[18px]" />;
}

interface RecentTransfersProps {
  activeQueue: ActiveQueueItem[];
  transfers: TransferRecord[];
  onViewAll: () => void;
}

export default function RecentTransfers({ activeQueue, transfers, onViewAll }: RecentTransfersProps) {
  const recentActive = activeQueue.slice(0, 3);
  const recentHistory = transfers.slice(0, Math.max(0, 5 - recentActive.length));
  const isEmpty = recentActive.length === 0 && recentHistory.length === 0;

  return (
    <section className="neo-surface rounded-2xl flex flex-col overflow-hidden min-w-0 w-full">
      <div className="px-5 py-4 border-b border-[var(--neo-border)] flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em] neo-text">
          Recent Transfers
        </h2>
        <button
          type="button"
          onClick={onViewAll}
          className="focus-neo text-[13px] font-medium text-[#3730A3] hover:underline"
        >
          View All
        </button>
      </div>

      <div className="p-4 flex-1 flex flex-col">
        {isEmpty ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 rounded-xl neo-elevated">
            <div className="w-10 h-10 rounded-full bg-[#EEF0FB] text-[#6D5CAE] flex items-center justify-center mb-3">
              <FileIcon className="w-5 h-5" />
            </div>
            <p className="text-[14px] font-medium neo-text">No transfers yet</p>
            <p className="text-[13px] neo-subtle mt-1">Your recent activity will appear here.</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--neo-border)]">
            {recentActive.map((item) => {
              const pct = Math.min(100, Math.max(0, item.percent || 0));
              return (
                <li key={`active-${item.id}`} className="py-3 first:pt-1 last:pb-1 flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-[#EEF0FB] text-[#3730A3] flex items-center justify-center shrink-0">
                    <FileTypeIcon name={item.name} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[14px] font-semibold neo-text truncate">{item.name}</p>
                      <span className="text-[12px] font-medium text-[#3730A3] shrink-0">
                        {pct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="mt-1.5 w-full h-1.5 rounded-full neo-elevated overflow-hidden">
                      <div className="h-full bg-[#3730A3] transition-all duration-150" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}

            {recentHistory.map((item) => {
              const isCompleted = item.status === 'completed';
              const isFailed = item.status === 'failed' || item.status === 'cancelled';
              return (
                <li key={item.id} className="py-3 first:pt-1 last:pb-1 flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl neo-elevated text-[#6D5CAE] flex items-center justify-center shrink-0">
                    <FileTypeIcon name={item.name} mime={item.fileType} />
                  </div>

                  <div className="min-w-0 flex-1 leading-snug">
                    <p className="text-[14px] font-semibold neo-text truncate">{item.name}</p>
                    <p className="text-[12px] neo-subtle mt-0.5 truncate">
                      {formatBytes(item.size)} · {item.direction === 'sent' ? 'Sent' : 'Received'}
                    </p>
                  </div>

                  <span
                    className={`text-[12px] font-medium px-2.5 py-0.5 rounded-full shrink-0 capitalize ${
                      isCompleted
                        ? 'bg-[#16A34A]/10 text-[#16A34A]'
                        : isFailed
                          ? 'bg-rose-500/10 text-rose-600'
                          : 'bg-[#EEF0FB] text-[#3730A3]'
                    }`}
                  >
                    {isCompleted ? 'Completed' : item.status}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
