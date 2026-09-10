import type { Metadata } from 'next';
import { ReceivePanel } from '@/components/receive-panel';

export const metadata: Metadata = {
  title: 'Receive text — Text Relay',
};

export default function ReceivePage() {
  return (
    <div className="pt-4 sm:pt-10">
      <div className="mx-auto max-w-2xl">
        <ReceivePanel />
      </div>
    </div>
  );
}
