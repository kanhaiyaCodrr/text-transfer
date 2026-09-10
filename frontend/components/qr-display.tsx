'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadTextFile, transferUrl } from '@/lib/utils';

export function QrDisplay({ token }: { token: string }) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const url = transferUrl(token);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((u) => {
        if (active) setDataUrl(u);
      })
      .catch(() => toast.error('Could not generate the QR code.'));
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="rounded-2xl bg-white p-4 shadow-inner" aria-label="QR code for this transfer">
        {dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dataUrl}
            alt="Scan this QR code to open the transfer on another device"
            className="h-44 w-44 sm:h-52 sm:w-52"
            width={480}
            height={480}
          />
        ) : (
          <div className="h-44 w-44 animate-pulse-soft rounded-lg bg-slate-200 sm:h-52 sm:w-52" />
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          if (!dataUrl) return;
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `text-transfer-${token.slice(0, 8)}.png`;
          a.click();
        }}
        aria-label="Download QR code as PNG"
      >
        <Download /> Download QR
      </Button>
    </div>
  );
}

/** Convenience used by receiver to download received text. */
export function downloadReceivedText(text: string, code: string) {
  downloadTextFile(`received-${code || 'text'}.txt`, text);
}
