'use client';

import { Toaster as Sonner } from 'sonner';

export function Toaster() {
  return (
    <Sonner
      position="top-center"
      toastOptions={{
        classNames: {
          toast:
            'group rounded-xl border border-border bg-card text-card-foreground shadow-lg',
          description: 'text-muted-foreground',
          success: 'text-success',
          error: 'text-destructive',
        },
      }}
    />
  );
}
