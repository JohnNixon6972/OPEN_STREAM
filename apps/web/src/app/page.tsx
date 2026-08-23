import Link from 'next/link';
import { Gauge, Lock, MonitorPlay, Server, ShieldOff, Mic, ArrowRight } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { getCurrentUser } from '@/server/auth/current-user';

/**
 * Landing page.
 *
 * Rendered on the server so a signed-in visitor gets a "Back to your rooms" call to
 * action instead of being told to sign up for something they already have.
 */

const FEATURES = [
  {
    icon: Gauge,
    title: 'Low latency',
    body: 'Media goes straight to your own SFU — never through the web app. Voice lands in tens of milliseconds, not seconds.',
  },
  {
    icon: MonitorPlay,
    title: 'Screen sharing that holds up',
    body: '1080p60 as the baseline and 1440p60 where your hardware and uplink allow, with AV1 or VP9 when your browser can encode it.',
  },
  {
    icon: Lock,
    title: 'Private rooms',
    body: 'Every room is invite-only. Links are revocable, expiring, single-purpose tokens — not guessable ids.',
  },
  {
    icon: ShieldOff,
    title: 'No public broadcasting',
    body: 'There is no directory, no discovery, no recommendation feed. If you were not invited, the room does not exist for you.',
  },
  {
    icon: Server,
    title: 'Self-hosted',
    body: 'One docker compose file. Your database, your media server, your machine. Nothing phones home.',
  },
  {
    icon: Mic,
    title: 'Built for talking',
    body: 'Push-to-talk, per-person volume, device switching and a microphone test — before you join, not after.',
  },
];

export default async function LandingPage() {
  const user = await getCurrentUser();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="flex items-center gap-2">
            {user ? (
              <Button asChild size="sm">
                <Link href="/dashboard">
                  Your rooms <ArrowRight className="size-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/login">Log in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link href="/register">Get started</Link>
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          {/* Soft mint bloom behind the headline — the only decorative gradient in the app. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-40 h-[28rem] bg-[radial-gradient(ellipse_50%_60%_at_50%_50%,color-mix(in_oklch,var(--primary)_16%,transparent),transparent_70%)]"
          />
          <div className="relative mx-auto w-full max-w-6xl px-5 py-20 md:py-28">
            <Badge variant="outline" className="mb-5 gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" />
              Self-hosted · WebRTC · LiveKit
            </Badge>

            <h1 className="max-w-3xl text-4xl leading-[1.08] font-semibold tracking-tight text-balance md:text-6xl">
              Private gaming rooms for you and your friends.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-pretty text-muted-foreground md:text-lg">
              Talk, share your game, and hang out together with low-latency high-quality streaming.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href={user ? '/dashboard' : '/register'}>
                  Create a room <ArrowRight className="size-4" />
                </Link>
              </Button>
              {!user && (
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">Log in</Link>
                </Button>
              )}
            </div>

            <p className="mt-5 text-xs text-muted-foreground">
              Actual quality depends on your upload bandwidth, GPU and browser. Nothing here is
              capped at 720p.
            </p>
          </div>
        </section>

        {/* Features */}
        <section className="mx-auto w-full max-w-6xl px-5 pb-24">
          <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="bg-card p-6">
                <feature.icon className="size-5 text-primary" aria-hidden />
                <h2 className="mt-4 text-sm font-semibold tracking-tight">{feature.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <Logo showText={false} className="opacity-70" />
          <p>Run it yourself. No accounts on anyone else&rsquo;s servers.</p>
        </div>
      </footer>
    </div>
  );
}
