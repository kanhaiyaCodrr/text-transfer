'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Copy,
  Check,
  Link2,
  RefreshCw,
  QrCode,
  Hash,
  ShieldCheck,
  Send,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AppConfig } from '@text-transfer/shared';
import { TTL_OPTIONS } from '@text-transfer/shared';
import { api } from '@/lib/api';
import { copyToClipboard, formatChars, transferUrl } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusPill } from '@/components/ui/status-pill';
import { Countdown } from '@/components/ui/countdown';
import { QrDisplay } from '@/components/qr-display';
import { useSenderTransfer } from '@/hooks/use-sender-transfer';

export function SenderPanel() {
  const { state, createTransfer, reset, markExpired } = useSenderTransfer();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [text, setText] = useState('');
  const [ttl, setTtl] = useState(600);
  const [oneTime, setOneTime] = useState(true);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    api
      .config()
      .then((c) => {
        setConfig(c);
        if (c.ttlOptions[1]) setTtl(c.ttlOptions[1].value);
      })
      .catch(() => undefined);
  }, []);

  const maxChars = config?.maxChars ?? 50_000;
  const ttlOptions = config?.ttlOptions ?? TTL_OPTIONS;
  const overLimit = text.length > maxChars;
  const canSubmit = text.trim().length > 0 && !overLimit;
  const created = state.transfer !== null;

  const handleCopy = async (kind: 'code' | 'link') => {
    const value =
      kind === 'code' ? (state.transfer?.code ?? '') : transferUrl(state.transfer?.token ?? '');
    if (!value) return;
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(kind);
      toast.success(kind === 'code' ? 'Code copied!' : 'Link copied!');
      setTimeout(() => setCopied(null), 1800);
    } else {
      toast.error('Copy failed — your browser blocked clipboard access.');
    }
  };

  const terminal = state.phase === 'complete' || state.phase === 'expired' || state.phase === 'consumed';

  return (
    <Card>
      <AnimatePresence mode="wait">
        {!created ? (
          <motion.div
            key="form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -8 }}
          >
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Send className="h-5 w-5 text-primary" aria-hidden="true" />
                Start a transfer
              </CardTitle>
              <CardDescription>
                Paste any text — it travels directly to the receiving device.
              </CardDescription>
            </CardHeader>

            <div className="space-y-5">
              <div>
                <label htmlFor="transfer-text" className="mb-2 block text-sm font-medium">
                  Paste your text
                </label>
                <textarea
                  id="transfer-text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={
                    'Type or paste the text you want to transfer…\n\nNotes, code snippets, links, messages — anything up to 50,000 characters.'
                  }
                  rows={9}
                  maxLength={maxChars + 1000}
                  className="w-full resize-y rounded-xl border border-input bg-background/60 p-4 font-mono text-sm leading-relaxed placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring"
                  aria-describedby="char-count"
                />
                <div
                  id="char-count"
                  className={`mt-1.5 flex items-center justify-between text-sm ${
                    overLimit ? 'font-medium text-destructive' : 'text-muted-foreground'
                  }`}
                >
                  <span aria-live="polite">
                    {formatChars(text.length)} / {formatChars(maxChars)} characters
                  </span>
                  {overLimit && <span role="alert">Text is too large to transfer.</span>}
                  {text.trim().length === 0 && text.length > 0 && (
                    <span role="alert">Text cannot be empty.</span>
                  )}
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="ttl" className="mb-2 block text-sm font-medium">
                    Expiration
                  </label>
                  <select
                    id="ttl"
                    value={ttl}
                    onChange={(e) => setTtl(Number(e.target.value))}
                    className="h-11 w-full rounded-xl border border-input bg-background/60 px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {ttlOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end pb-1">
                  <label className="flex cursor-pointer items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={oneTime}
                      onChange={(e) => setOneTime(e.target.checked)}
                      className="h-5 w-5 shrink-0 rounded-md border-input accent-[hsl(var(--primary))]"
                    />
                    <span>
                      <span className="font-medium">Delete after first transfer</span>
                      <span className="block text-xs text-muted-foreground">
                        One-time use — the link dies once received.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              {state.phase === 'error' && state.error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3.5 text-sm text-destructive"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {state.error}
                </div>
              )}

              <Button
                size="lg"
                className="w-full"
                loading={state.phase === 'creating'}
                disabled={!canSubmit}
                onClick={() => createTransfer(text, { ttlSeconds: ttl, oneTime })}
              >
                {state.phase === 'creating' ? 'Creating transfer…' : 'Create transfer'}
              </Button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="ready"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardHeader className="mb-0 p-0">
                <CardTitle>
                  {state.phase === 'complete' ? 'Transfer complete' : 'Your transfer is ready'}
                </CardTitle>
                <CardDescription>
                  {state.phase === 'complete'
                    ? 'The text was delivered successfully.'
                    : 'Share the code, scan the QR, or open the link on the other device.'}
                </CardDescription>
              </CardHeader>
              {state.transfer && !terminal && (
                <Countdown expiresAt={state.transfer.expiresAt} onExpire={markExpired} />
              )}
            </div>

            {state.phase === 'expired' ? (
              <div role="alert" className="rounded-xl bg-muted p-6 text-center">
                <p className="text-lg font-semibold">Transfer expired</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  This transfer is no longer available.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start sm:gap-8">
                  <div className="flex-1 space-y-5">
                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <Hash className="h-3.5 w-3.5" aria-hidden="true" /> Transfer code
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <code className="rounded-xl border border-border bg-background/70 px-4 py-3 text-center font-mono text-3xl font-bold tracking-[0.3em] text-primary">
                          {state.transfer?.code}
                        </code>
                        <Button variant="outline" onClick={() => handleCopy('code')} className="shrink-0">
                          {copied === 'code' ? <Check /> : <Copy />}
                          {copied === 'code' ? 'Copied!' : 'Copy code'}
                        </Button>
                      </div>
                    </div>

                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> Share link
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          readOnly
                          value={transferUrl(state.transfer?.token ?? '')}
                          onFocus={(e) => e.currentTarget.select()}
                          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 font-mono text-xs text-muted-foreground"
                          aria-label="Shareable transfer link"
                        />
                        <Button variant="outline" onClick={() => handleCopy('link')} className="shrink-0">
                          {copied === 'link' ? <Check /> : <Copy />}
                          {copied === 'link' ? 'Copied!' : 'Copy link'}
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl bg-muted/70 p-3 text-xs text-muted-foreground">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                      Text is sent directly between devices over an encrypted WebRTC connection — it
                      is never stored on the server.
                    </div>
                  </div>

                  <div className="shrink-0">
                    <p className="mb-2 flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:justify-start">
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" /> Scan to open
                    </p>
                    <QrDisplay token={state.transfer?.token ?? ''} />
                  </div>
                </div>

                <div className="flex flex-col items-center gap-3 border-t border-border pt-5">
                  <StatusPill phase={state.phase} />
                  {state.phase === 'error' && state.error && (
                    <p role="alert" className="text-center text-sm text-destructive">
                      {state.error}
                    </p>
                  )}
                  <Button variant="ghost" size="sm" onClick={reset}>
                    <RefreshCw /> Cancel &amp; start over
                  </Button>
                </div>
              </>
            )}

            {terminal && (
              <Button variant="secondary" onClick={reset} className="w-full">
                <RefreshCw /> Start a new transfer
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
