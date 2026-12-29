import ShareHero from '../components/dashboard/ShareHero.tsx';
import NearbyDevices from '../components/dashboard/NearbyDevices.tsx';
import RecentTransfers from '../components/dashboard/RecentTransfers.tsx';
import type { ActiveQueueItem, PeerDevice, TransferRecord } from '../types/protocol.ts';

interface HomeViewProps {
  deviceName: string;
  nearbyDevices: PeerDevice[];
  activeQueue: ActiveQueueItem[];
  recentTransfers: TransferRecord[];
  onRefreshNearby: () => void | Promise<void>;
  onSend: () => void;
  onReceive: () => void;
  onConnectPc: () => void;
  onGoDevices: () => void;
  onGoTransfers: () => void;
  onInviteDevice: (dev: PeerDevice) => void;
}

export default function HomeView({
  deviceName,
  nearbyDevices,
  activeQueue,
  recentTransfers,
  onRefreshNearby,
  onSend,
  onReceive,
  onConnectPc,
  onGoDevices,
  onGoTransfers,
  onInviteDevice,
}: HomeViewProps) {
  return (
    <div className="flex flex-col gap-7 max-w-[1120px] mx-auto w-full min-w-0">
      <ShareHero
        deviceName={deviceName}
        onSend={onSend}
        onReceive={onReceive}
        onConnectPc={onConnectPc}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch min-w-0 w-full">
        <NearbyDevices
          devices={nearbyDevices}
          onRefresh={onRefreshNearby}
          onManage={onGoDevices}
          onSendToDevice={onInviteDevice}
        />
        <RecentTransfers
          activeQueue={activeQueue}
          transfers={recentTransfers}
          onViewAll={onGoTransfers}
        />
      </div>
    </div>
  );
}
