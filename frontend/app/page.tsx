'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, ScanLine, Clock, ShieldCheck, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SenderPanel } from '@/components/sender-panel';

const FEATURES = [
  { icon: Zap, text: 'No account required' },
  { icon: Clock, text: 'Temporary, self-expiring transfers' },
  { icon: ScanLine, text: 'Code, QR, or link — works across devices' },
  { icon: ShieldCheck, text: 'Direct device-to-device WebRTC transfer' },
];

export default function HomePage() {
  return (
    <div className="space-y-12">
      <section className="pt-6 text-center sm:pt-12">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="mx-auto max-w-2xl space-y-5"
        >
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
            Transfer text
            <br />
            <span className="gradient-text">instantly.</span>
          </h1>
          <p className="mx-auto max-w-xl text-lg text-muted-foreground">
            Send text from one device to another using a secure code, QR code, or share link —
            delivered peer-to-peer.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a href="#sender">
              <Button size="lg">
                Start transfer <ArrowRight />
              </Button>
            </a>
            <Link href="/receive">
              <Button size="lg" variant="secondary">
                <ScanLine /> Receive text
              </Button>
            </Link>
          </div>
        </motion.div>

        <motion.ul
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.25, duration: 0.4 }}
          className="mx-auto mt-10 grid max-w-2xl grid-cols-1 gap-3 text-sm text-muted-foreground sm:grid-cols-2"
        >
          {FEATURES.map(({ icon: Icon, text }) => (
            <li
              key={text}
              className="flex items-center gap-2.5 rounded-xl border border-border bg-card/60 px-4 py-3 text-left backdrop-blur"
            >
              <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              {text}
            </li>
          ))}
        </motion.ul>
      </section>

      <section id="sender" className="mx-auto max-w-2xl scroll-mt-8">
        <SenderPanel />
      </section>
    </div>
  );
}
