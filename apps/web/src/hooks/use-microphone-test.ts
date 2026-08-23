'use client';

import { useEffect, useRef, useState } from 'react';
import { describeMediaError, type DescribedMediaError } from '@/media/errors';

/**
 * Live microphone level meter.
 *
 * Opens its OWN capture stream rather than reading the published LiveKit track, because
 * the whole point is to test a microphone BEFORE joining, when no room exists. It is torn
 * down completely on deactivate — leaving a getUserMedia stream open would keep the
 * browser's recording indicator lit, which users reasonably find alarming.
 *
 * Level is RMS of the time-domain signal, not the FFT bin magnitude most examples use.
 * RMS tracks perceived loudness; a bin peak jumps around on tonal sounds and makes the
 * meter look broken.
 */

export interface MicrophoneTestState {
  /** 0-1, smoothed and gain-compensated for display. */
  level: number;
  error: DescribedMediaError | null;
  active: boolean;
}

export function useMicrophoneTest(deviceId: string | null, active: boolean): MicrophoneTestState {
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<DescribedMediaError | null>(null);
  const [running, setRunning] = useState(false);
  const smoothedRef = useRef(0);

  useEffect(() => {
    // No state reset here on purpose. Clearing `level`/`running` synchronously in the
    // effect body would cascade an extra render; the values are derived at the return
    // statement instead, which produces identical output for free.
    if (!active) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let frame = 0;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }

        context = new AudioContext();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        // Small window: we want responsiveness, not frequency resolution.
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.2;
        source.connect(analyser);

        const samples = new Float32Array(analyser.fftSize);
        setRunning(true);
        setError(null);

        const tick = () => {
          analyser.getFloatTimeDomainData(samples);

          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          const rms = Math.sqrt(sum / samples.length);

          // Speech RMS sits around 0.02-0.15, so raw values barely move a meter. Scale,
          // then clamp.
          const scaled = Math.min(1, rms * 6);

          // Fast attack, slow release: the bar jumps to a syllable immediately but decays
          // smoothly, which reads as a level meter rather than a strobe.
          const previous = smoothedRef.current;
          smoothedRef.current = scaled > previous ? scaled : previous * 0.85 + scaled * 0.15;

          setLevel(smoothedRef.current);
          frame = requestAnimationFrame(tick);
        };

        frame = requestAnimationFrame(tick);
      } catch (cause) {
        if (!cancelled) {
          setError(describeMediaError(cause, 'microphone'));
          setRunning(false);
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (stream) for (const track of stream.getTracks()) track.stop();
      void context?.close().catch(() => {});
      smoothedRef.current = 0;
    };
  }, [deviceId, active]);

  // Derived rather than stored: when the test is off, the meter reads zero and reports no
  // error regardless of whatever the last live sample happened to be.
  return {
    level: active ? level : 0,
    error: active ? error : null,
    active: active && running,
  };
}
