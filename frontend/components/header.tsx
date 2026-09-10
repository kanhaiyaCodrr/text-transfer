'use client';

import Link from 'next/link';
import { ArrowLeftRight, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { Button } from './ui/button';

export function Header() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
      <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight" aria-label="Text Relay home">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="text-lg">
          Text<span className="text-primary">Relay</span>
        </span>
      </Link>

      <nav className="flex items-center gap-1.5">
        <Link href="/receive" className="hidden sm:block">
          <Button variant="ghost" size="sm">
            Receive text
          </Button>
        </Link>
        {mounted && (
          <Button
            variant="outline"
            size="icon"
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        )}
      </nav>
    </header>
  );
}
