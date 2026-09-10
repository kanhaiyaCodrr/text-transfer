'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, Clock, Loader2, AlertTriangle, XCircle, Users, Link2, Send } from 'lucide-react';
import type { TransferPhase } from '@text-transfer/shared';
import { cn } from '@/lib/utils';

const PHASE_UI: Partial<
  Record<
    TransferPhase,
    { label: string; tone: 'muted' | 'primary' | 'success' | 'warning' | 'danger'; icon: React.ElementType; spin?: boolean; pulse?: boolean }
  >
> = {
  creating: { label: 'Creating transfer…', tone: 'primary', icon: Loader2, spin: true },
  waiting: { label: 'Waiting for receiver…', tone: 'muted', icon: Clock, pulse: true },
  'receiver-connected': { label: 'Receiver connected', tone: 'primary', icon: Users },
  connecting: { label: 'Establishing secure connection…', tone: 'primary', icon: Link2, spin: true },
  connected: { label: 'Connected', tone: 'primary', icon: Link2 },
  transferring: { label: 'Transferring…', tone: 'primary', icon: Send, spin: true },
  complete: { label: 'Transfer complete', tone: 'success', icon: CheckCircle2 },
  expired: { label: 'Transfer expired', tone: 'danger', icon: XCircle },
  consumed: { label: 'Transfer already received', tone: 'warning', icon: AlertTriangle },
  error: { label: 'Connection failed', tone: 'danger', icon: AlertTriangle },
  'sender-unavailable': { label: 'Waiting for sender…', tone: 'warning', icon: Clock, pulse: true },
  idle: { label: 'Ready', tone: 'muted', icon: Clock },
};

const toneClasses: Record<string, string> = {
  muted: 'bg-muted text-muted-foreground',
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  danger: 'bg-destructive/10 text-destructive',
};

export function StatusPill({ phase, className }: { phase: TransferPhase; className?: string }) {
  const ui = PHASE_UI[phase] ?? PHASE_UI.idle!;
  const Icon = ui.icon;
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={phase}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18 }}
        role="status"
        aria-live="polite"
        className={cn(
          'inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium',
          toneClasses[ui.tone],
          ui.pulse && 'animate-pulse-soft',
          className,
        )}
      >
        <Icon className={cn('h-4 w-4', ui.spin && 'animate-spin')} aria-hidden="true" />
        {ui.label}
      </motion.div>
    </AnimatePresence>
  );
}
