import type { Metadata, Viewport } from 'next';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/sonner';
import { Header } from '@/components/header';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: 'Text Relay — Transfer text between devices',
  description:
    'Send text from one device to another with a secure code, QR code, or share link. Text travels directly between devices over WebRTC. No account required.',
  applicationName: 'Text Relay',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7fb' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0f1a' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen">
        <ThemeProvider>
          <div className="page-glow min-h-screen">
            <Header />
            <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-6 sm:px-6">
              {children}
            </main>
          </div>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
