'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Camera, CameraOff, Mic, MicOff, Users, Loader2 } from 'lucide-react';
import { usePreferences } from '@/hooks/use-preferences';
import { useMicrophoneTest } from '@/hooks/use-microphone-test';
import { detectCapabilities, describeLimitations } from '@/media/capabilities';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Logo } from '@/components/brand/logo';
import { CameraPreview } from './camera-preview';
import { DeviceSelect } from './device-select';
import { MicMeter } from './mic-meter';

/**
 * Pre-join screen (brief §29).
 *
 * The point is to fail BEFORE the call, not during it: choose devices, watch the meter
 * move, see what this browser cannot do — all while nobody else is waiting for you. It is
 * also the only moment we can request permissions without interrupting a conversation,
 * which is why the microphone test starts as soon as the page opens.
 */

interface PreJoinProps {
  roomName: string;
  memberCount: number;
  onlineCount: number;
  username: string;
  onJoin: (options: { micEnabled: boolean; cameraEnabled: boolean }) => void;
  joining: boolean;
}

export function PreJoin({
  roomName,
  memberCount,
  onlineCount,
  username,
  onJoin,
  joining,
}: PreJoinProps) {
  const { preferences, update } = usePreferences();
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(false);

  const capabilities = detectCapabilities();
  const limitations = describeLimitations(capabilities);
  // Run the meter whenever the mic is armed — seeing the bar move is the test.
  const { level, error: micError } = useMicrophoneTest(preferences.audioInputId, micEnabled);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border/60 px-5">
        <Link href="/dashboard" className="transition-opacity hover:opacity-80">
          <Logo />
        </Link>
        <Button asChild variant="ghost" size="sm">
          <Link href="/dashboard">
            <ArrowLeft /> Back
          </Link>
        </Button>
      </header>

      <main className="mx-auto grid w-full max-w-4xl flex-1 items-start gap-8 px-5 py-10 lg:grid-cols-[1.1fr_1fr]">
        {/* Preview column */}
        <section className="space-y-4">
          <CameraPreview deviceId={preferences.videoInputId} enabled={cameraEnabled} />

          <div className="flex items-center justify-center gap-3">
            <Button
              type="button"
              variant={micEnabled ? 'controlActive' : 'controlDanger'}
              size="control"
              onClick={() => setMicEnabled((value) => !value)}
              aria-pressed={micEnabled}
              aria-label={micEnabled ? 'Turn microphone off' : 'Turn microphone on'}
            >
              {micEnabled ? <Mic /> : <MicOff />}
            </Button>
            <Button
              type="button"
              variant={cameraEnabled ? 'controlActive' : 'control'}
              size="control"
              onClick={() => setCameraEnabled((value) => !value)}
              aria-pressed={cameraEnabled}
              aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
            >
              {cameraEnabled ? <Camera /> : <CameraOff />}
            </Button>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Microphone level</span>
              <span className="text-xs text-muted-foreground">
                {micEnabled ? 'Say something' : 'Microphone off'}
              </span>
            </div>
            <MicMeter level={micEnabled ? level : 0} />
            {micError && <p className="text-xs text-destructive">{micError.message}</p>}
          </div>
        </section>

        {/* Settings column */}
        <section className="space-y-6">
          <div>
            <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
              Joining
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{roomName}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="gap-1.5">
                <Users className="size-3" aria-hidden />
                {memberCount} {memberCount === 1 ? 'member' : 'members'}
              </Badge>
              {onlineCount > 0 && (
                <Badge variant="live" className="gap-1.5">
                  <span className="size-1.5 animate-live-pulse rounded-full bg-live" />
                  {onlineCount} here now
                </Badge>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <DeviceSelect
              kind="audioinput"
              label="Microphone"
              value={preferences.audioInputId}
              onChange={(deviceId) => update({ audioInputId: deviceId })}
            />
            <DeviceSelect
              kind="videoinput"
              label="Camera"
              value={preferences.videoInputId}
              onChange={(deviceId) => update({ videoInputId: deviceId })}
            />
            <DeviceSelect
              kind="audiooutput"
              label="Speaker"
              value={preferences.audioOutputId}
              onChange={(deviceId) => update({ audioOutputId: deviceId })}
              {...(capabilities.speakerSelection
                ? {}
                : {
                    unsupportedNote: `${capabilities.browserName} cannot choose an output device from a web page. Change it in your system sound settings.`,
                  })}
            />
          </div>

          {limitations.length > 0 && (
            <Alert variant="warning">
              <AlertDescription>
                <ul className="space-y-1">
                  {limitations.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-3">
            <Button
              size="lg"
              className="w-full"
              onClick={() => onJoin({ micEnabled, cameraEnabled })}
              disabled={joining}
            >
              {joining && <Loader2 className="animate-spin" />}
              Join as {username}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              You can change any of this once you are inside.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
