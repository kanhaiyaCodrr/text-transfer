'use client';

import { useEffect, useRef, useState } from 'react';
import { X, ScanLine, CameraOff } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Extract a transfer token from a scanned QR payload. */
export function extractTransferToken(raw: string): string | null {
  const match = raw.match(/\/r\/([A-Za-z0-9_-]{16,128})/);
  return match ? (match[1] ?? null) : null;
}

type ScanState = 'idle' | 'starting' | 'scanning' | 'denied' | 'unavailable' | 'invalid';

const STATE_COPY: Record<ScanState, string> = {
  idle: '',
  starting: 'Starting camera…',
  scanning: 'Point your camera at the transfer QR code.',
  denied: 'Camera permission was denied. Allow camera access in your browser settings, or enter the code manually.',
  unavailable: 'No camera was found on this device, or it is already in use.',
  invalid: 'That QR code is not a Text Relay transfer link. Please scan the code shown by the sender.',
};

export function QrScanner({
  onScan,
  onClose,
}: {
  onScan: (token: string) => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<ScanState>('starting');
  const scannerRef = useRef<{ stop: () => Promise<void> } | null>(null);
  const regionId = 'qr-reader-region';

  useEffect(() => {
    let cancelled = false;

    async function stop() {
      try {
        if (scannerRef.current) {
          await scannerRef.current.stop();
          scannerRef.current = null;
        }
      } catch {
        /* already stopped */
      }
    }

    async function start() {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        const scanner = new Html5Qrcode(regionId, { verbose: false });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 240, height: 240 },
            aspectRatio: 1,
          },
          (decodedText) => {
            const token = extractTransferToken(decodedText);
            if (!token) {
              setState('invalid');
              return;
            }
            void stop().then(() => onScan(token));
          },
          () => {
            /* per-frame decode failures are normal */
          },
        );
        if (!cancelled) setState('scanning');
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name ?? '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setState('denied');
        } else {
          setState('unavailable');
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      void stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const errorState = state === 'denied' || state === 'unavailable' || state === 'invalid';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scan QR code"
        className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <ScanLine className="h-5 w-5 text-primary" aria-hidden="true" />
            Scan QR code
          </h3>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close scanner">
            <X />
          </Button>
        </div>

        <div className="relative overflow-hidden rounded-xl bg-black">
          <div id={regionId} className="mx-auto w-full [&_video]:w-full [&_video]:object-cover" />
          {state === 'starting' && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
              {STATE_COPY.starting}
            </div>
          )}
        </div>

        <div className="mt-4 min-h-[2.5rem]">
          {state === 'scanning' && (
            <p className="text-center text-sm text-muted-foreground">{STATE_COPY.scanning}</p>
          )}
          {errorState && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
            >
              <CameraOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{STATE_COPY[state]}</span>
            </div>
          )}
        </div>

        <div className="mt-2 flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
