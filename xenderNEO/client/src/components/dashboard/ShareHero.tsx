import PrimaryActions from './PrimaryActions.tsx';

interface ShareHeroProps {
  deviceName: string;
  onSend: () => void;
  onReceive: () => void;
  onConnectPc: () => void;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export default function ShareHero({ deviceName, onSend, onReceive, onConnectPc }: ShareHeroProps) {
  const greeting = getTimeGreeting();
  return (
    <section className="flex flex-col gap-6 pt-1 pb-2 min-w-0 w-full">
      <h1 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.18] neo-text break-words">
        {greeting}, {deviceName}!
      </h1>
      <PrimaryActions onSend={onSend} onReceive={onReceive} onConnectPc={onConnectPc} />
    </section>
  );
}
