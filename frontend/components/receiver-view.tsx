'use client';

import { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Copy,
  Check,
  Download,
  AlertTriangle,
  Clock,
  RotateCcw,
  FileText,
  Inbox,
  ArrowRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { copyToClipboard, downloadTextFile, formatChars } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusPill } from '@/components/ui/status-pill';
import { Countdown } from '@/components/ui/countdown';
import { useReceiverTransfer } from '@/hooks/use-receiver-transfer';

export function ReceiverView({ token }: { token: string }) {
  const { state, retry, markExpired } = useReceiverTransfer(token);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!state.text) return;
    const ok = await copyToClipboard(state.text);
    if (ok) {
      setCopied(true);
      toast.success('Copied!');
      setTimeout(() => setCopied(false), 1800);
    } else {
      toast.error('Copy failed — your browser blocked clipboard access.');
    }
  };

  const handleDownload = () => {
    if (!state.text || !state.transfer) return;
    downloadTextFile(`received-${state.transfer.code}.txt`, state.text);
    toast.success('Text file downloaded.');
  };

  const failed = state.phase === 'error';
  const ended = state.phase === 'expired' || state.phase === 'consumed';

  return (
    <div className="mx-auto max-w-2xl">
      <Card>
        {state.phase === 'complete' && state.text !== null ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            <CardHeader className="mb-0">
              <CardTitle className="flex items-center gap-2 text-success">
                <FileText className="h-5 w-5" aria-hidden="true" />
                Text received
              </CardTitle>
              <CardDescription>
                {formatChars(state.text.length)} characters · code {state.transfer?.code}
              </CardDescription>
            </CardHeader>

            <pre
              className="max-h-[45vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-background/70 p-4 font-mono text-sm leading-relaxed"
              aria-label="Received text"
            >
              {state.text}
            </pre>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Button className="flex-1" onClick={handleCopy}>
                {copied ? <Check /> : <Copy />}
                {copied ? 'Copied!' : 'Copy text'}
              </Button>
              <Button variant="secondary" className="flex-1" onClick={handleDownload}>
                <Download />
                Download TXT
              </Button>
            </div>

            <div className="border-t border-border pt-4 text-center">
              <Link href="/">
                <Button variant="ghost" size="sm">
                  Send your own text <ArrowRight />
                </Button>
              </Link>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-6">
            <CardHeader className="mb-0 text-center">
              <CardTitle className="flex items-center justify-center gap-2">
                <Inbox className="h-5 w-5 text-primary" aria-hidden="true" />
                {ended
                  ? state.phase === 'expired'
                    ? 'Transfer expired'
                    : 'Transfer already received'
                  : 'Ready to receive text'}
              </CardTitle>
              <CardDescription>
                {state.transfer ? `Transfer code ${state.transfer.code}` : 'Connecting to the transfer…'}
              </CardDescription>
            </CardHeader>

            {ended ? (
              <div role="alert" className="space-y-4 rounded-xl bg-muted p-6 text-center">
                <p className="text-sm text-muted-foreground">
                  {state.phase === 'expired'
                    ? 'This transfer is no longer available. Ask the sender to create a new one.'
                    : state.error ??
                      'This one-time transfer has already been received and cannot be opened again.'}
                </p>
                <Link href="/">
                  <Button variant="secondary">
                    Start a new transfer <ArrowRight />
                  </Button>
                </Link>
              </div>
            ) : failed ? (
              <div className="space-y-4">
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-destructive/10 p-4 text-sm text-destructive"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {state.error ?? 'Connection failed.'}
                </div>
                <Button variant="secondary" className="w-full" onClick={() => void retry()}>
                  <RotateCcw /> Retry connection
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4 py-4">
                <StatusPill phase={state.phase} />
                {state.phase === 'sender-unavailable' && (
                  <p className="flex max-w-sm items-start gap-2 text-center text-sm text-muted-foreground">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    The sender hasn&apos;t opened this transfer on their device yet. Keep this page
                    open — it will connect automatically.
                  </p>
                )}
                {state.transfer &&
                  !['complete', 'expired', 'consumed'].includes(state.phase) && (
                    <Countdown expiresAt={state.transfer.expiresAt} onExpire={markExpired} />
                  )}
                <p className="text-xs text-muted-foreground">
                  The text will appear here the moment it arrives — it never touches the server.
                </p>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
