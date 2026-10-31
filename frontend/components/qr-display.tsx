'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadTextFile, transferUrl } from '@/lib/utils';

export function QrDisplay({ token }: { token: string }) {
  const [svgHtml, setSvgHtml] = useState<string>('');
  const url = transferUrl(token);

  useEffect(() => {
    let active = true;
    QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((svg) => {
        if (active) setSvgHtml(svg);
      })
      .catch(() => toast.error('Could not generate the QR code.'));

    return () => {
      active = false;
    };
  }, [url]);

  const handleDownload = async () => {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 600,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `text-transfer-${token.slice(0, 8)}.png`;
      a.click();
    } catch {
      toast.error('Could not download QR code.');
    }
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div
        className="flex items-center justify-center rounded-2xl bg-white p-3 shadow-inner"
        aria-label="QR code for this transfer"
      >
        {svgHtml ? (
          <div
            className="h-44 w-44 sm:h-52 sm:w-52 [&>svg]:h-full [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: svgHtml }}
          />
        ) : (
          <div className="h-44 w-44 animate-pulse-soft rounded-lg bg-slate-200 sm:h-52 sm:w-52" />
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={handleDownload}
        aria-label="Download QR code as PNG"
      >
        <Download className="mr-1.5 h-4 w-4" /> Download QR
      </Button>
    </div>
  );
}

/** Convenience used by receiver to download received text. */
export function downloadReceivedText(text: string, code: string) {
  downloadTextFile(`received-${code || 'text'}.txt`, text);
}
