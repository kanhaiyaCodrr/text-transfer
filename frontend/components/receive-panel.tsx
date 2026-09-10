'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ScanLine, Inbox, AlertTriangle } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { QrScanner } from '@/components/qr-scanner';

export function ReceivePanel() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const goToTransfer = (token: string) => router.push(`/r/${token}`);

  const submit = async () => {
    setError(null);
    const clean = code.trim().toUpperCase();
    if (clean.length < 4) {
      setError('Please enter the 6-character transfer code.');
      return;
    }
    setLoading(true);
    try {
      const { transfer } = await api.lookupCode(clean);
      goToTransfer(transfer.token);
    } catch (err) {
      setLoading(false);
      if (err instanceof ApiError) setError(err.message);
      else setError('Could not look up that code. Please try again.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Inbox className="h-5 w-5 text-primary" aria-hidden="true" />
          Receive text
        </CardTitle>
        <CardDescription>
          Enter the transfer code from the sender, or scan their QR code.
        </CardDescription>
      </CardHeader>

      <div className="space-y-4">
        <div>
          <label htmlFor="code" className="mb-2 block text-sm font-medium">
            Transfer code
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8));
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !loading) void submit();
            }}
            placeholder="e.g. X7K92P"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="h-14 w-full rounded-xl border border-input bg-background/60 text-center font-mono text-2xl font-bold tracking-[0.35em] placeholder:text-sm placeholder:tracking-normal placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring"
            maxLength={8}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3.5 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </div>
        )}

        <Button
          size="lg"
          className="w-full"
          loading={loading}
          onClick={submit}
          disabled={code.trim().length < 4}
        >
          {loading ? 'Looking up…' : 'Receive text'}
        </Button>

        <div className="flex items-center gap-3 py-1" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            or
          </span>
          <span className="h-px flex-1 bg-border" />
        </div>

        <Button variant="secondary" size="lg" className="w-full" onClick={() => setScannerOpen(true)}>
          <ScanLine />
          Scan QR code
        </Button>
      </div>

      {scannerOpen && (
        <QrScanner onScan={(token) => goToTransfer(token)} onClose={() => setScannerOpen(false)} />
      )}
    </Card>
  );
}
