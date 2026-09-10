import { notFound } from 'next/navigation';
import { ReceiverView } from '@/components/receiver-view';

export default function TransferPage({ params }: { params: { token: string } }) {
  // Tokens are 43-char base64url strings; reject obviously malformed links.
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(params.token)) {
    notFound();
  }
  return (
    <div className="pt-4 sm:pt-10">
      <ReceiverView token={params.token} />
    </div>
  );
}
