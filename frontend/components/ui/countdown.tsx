'use client';

import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { countdown } from '@/lib/utils';

export function Countdown({ expiresAt, onExpire }: { expiresAt: string; onExpire?: () => void }) {
  const [text, setText] = useState<string | null>(() => countdown(expiresAt));

  useEffect(() => {
    const t = setInterval(() => {
      const value = countdown(expiresAt);
      setText(value);
      if (value === null) {
        clearInterval(t);
        onExpire?.();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [expiresAt, onExpire]);

  if (text === null) return null;
  const low = text <= '01:00';

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm tabular-nums ${
        low ? 'text-destructive' : 'text-muted-foreground'
      }`}
      aria-label={`Expires in ${text}`}
    >
      <Timer className="h-4 w-4" aria-hidden="true" />
      Expires in <span className="font-semibold">{text}</span>
    </span>
  );
}
