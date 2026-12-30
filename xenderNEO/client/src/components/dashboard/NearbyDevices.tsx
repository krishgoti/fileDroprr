import { useState } from 'react';
import { Laptop, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import type { DeviceType, PeerDevice } from '../../types/protocol.ts';

function DeviceIcon({ type }: { type: DeviceType }) {
  if (type === 'mobile') return <Smartphone className="w-[18px] h-[18px]" />;
  if (type === 'tablet') return <Tablet className="w-[18px] h-[18px]" />;
  return <Laptop className="w-[18px] h-[18px]" />;
}

interface NearbyDevicesProps {
  devices: PeerDevice[];
  onRefresh: () => void | Promise<void>;
  onManage: () => void;
  onSendToDevice: (device: PeerDevice) => void;
}

export default function NearbyDevices({ devices, onRefresh, onManage, onSendToDevice }: NearbyDevicesProps) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  return (
    <section className="neo-surface rounded-2xl flex flex-col overflow-hidden min-w-0 w-full">
      <div className="px-5 py-4 border-b border-[var(--neo-border)] flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em] neo-text">
          Nearby Devices
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            className="focus-neo inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg neo-elevated neo-muted hover:text-[#3730A3] text-[12px] font-medium transition-colors"
            title="Refresh nearby devices"
            aria-label="Refresh nearby devices"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={onManage}
            className="focus-neo text-[13px] font-medium text-[#3730A3] hover:underline px-1"
          >
            Manage
          </button>
        </div>
      </div>

      <div className="p-4 flex-1 flex flex-col">
        {devices.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 rounded-xl neo-elevated">
            <div className="w-10 h-10 rounded-full bg-[#EEF0FB] text-[#6D5CAE] flex items-center justify-center mb-3">
              <Smartphone className="w-5 h-5" />
            </div>
            <p className="text-[14px] font-medium neo-text">No nearby devices</p>
            <p className="text-[13px] neo-subtle mt-1">Open fileDroprr on another device to connect.</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--neo-border)]">
            {devices.slice(0, 5).map((dev) => (
              <li key={dev.id} className="py-3 first:pt-1 last:pb-1 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF0FB] text-[#3730A3] flex items-center justify-center shrink-0">
                  <DeviceIcon type={dev.deviceType} />
                </div>

                <div className="min-w-0 flex-1 leading-snug">
                  <div className="flex items-center gap-2">
                    <p className="text-[14px] font-semibold neo-text truncate">{dev.name}</p>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16A34A] shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                      Online
                    </span>
                  </div>
                  <p className="text-[12px] neo-subtle truncate">{dev.platform || 'Browser'}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onSendToDevice(dev)}
                  className="focus-neo px-3.5 py-1.5 rounded-lg bg-[#3730A3] hover:bg-[#312E81] text-white text-[13px] font-medium transition-colors shrink-0"
                >
                  Send
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
