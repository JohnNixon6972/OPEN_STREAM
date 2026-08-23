import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'], display: 'swap' });
const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'GameRoom — private gaming rooms',
    template: '%s · GameRoom',
  },
  description:
    'Self-hosted private voice rooms with high-quality, low-latency screen sharing for you and your friends.',
  // Private by design: nothing here should ever appear in a search index.
  robots: { index: false, follow: false },
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  themeColor: '#0b0d12',
  width: 'device-width',
  initialScale: 1,
  // The room UI is a fixed-height app shell; letting it zoom breaks the layout on mobile.
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // `dark` is set here rather than by script so the default experience never flashes.
    // suppressHydrationWarning covers the class being adjusted client-side for the
    // minority who chose light or system.
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
