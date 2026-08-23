import { describe, expect, it } from 'vitest';
import { ADAPTATION, LADDER_FLOOR, rungAt } from '@gameroom/config';
import {
  AdaptiveQualityController,
  classifySample,
  type QualitySample,
} from '@/media/adaptive-quality';

/**
 * The adaptive controller is the piece most likely to misbehave invisibly in production:
 * a subtly wrong hysteresis rule produces quality that oscillates every few seconds, which
 * looks like "the app is broken" rather than "the network is bad". These tests pin the
 * timing behaviour precisely by injecting the clock.
 */

const GOOD: Omit<QualitySample, 'timestampMs'> = {
  connectionQuality: 'excellent',
  packetLossRatio: 0,
  roundTripTimeMs: 20,
};

const BAD: Omit<QualitySample, 'timestampMs'> = {
  connectionQuality: 'poor',
  packetLossRatio: 0.12,
  roundTripTimeMs: 400,
};

const NEUTRAL: Omit<QualitySample, 'timestampMs'> = {
  connectionQuality: 'good',
  packetLossRatio: 0.02,
  roundTripTimeMs: 200,
};

/**
 * Feed identical samples at the controller's own 2s cadence.
 *
 * Returns the first decision that actually CHANGED the rung, falling back to the last
 * decision if nothing changed. Returning the literal final decision would be useless:
 * once the controller steps, every subsequent sample in the window reports
 * "cooling down", masking the step that just happened.
 */
function feed(
  controller: AdaptiveQualityController,
  sample: Omit<QualitySample, 'timestampMs'>,
  durationMs: number,
  startMs: number,
) {
  let last = controller.observe({ ...sample, timestampMs: startMs });
  if (last.changed) return last;

  for (let t = startMs + 2_000; t <= startMs + durationMs; t += 2_000) {
    last = controller.observe({ ...sample, timestampMs: t });
    if (last.changed) return last;
  }
  return last;
}

describe('classifySample', () => {
  it('calls a clean, fast link good', () => {
    expect(classifySample({ ...GOOD, timestampMs: 0 })).toBe('good');
  });

  it('calls high packet loss bad even when the SFU reports "good"', () => {
    expect(
      classifySample({
        timestampMs: 0,
        connectionQuality: 'good',
        packetLossRatio: 0.08,
        roundTripTimeMs: 30,
      }),
    ).toBe('bad');
  });

  it('calls high RTT bad even with zero loss', () => {
    expect(
      classifySample({
        timestampMs: 0,
        connectionQuality: 'good',
        packetLossRatio: 0,
        roundTripTimeMs: 500,
      }),
    ).toBe('bad');
  });

  it('treats a CPU-limited encoder as a reason to step down', () => {
    expect(
      classifySample({
        ...GOOD,
        timestampMs: 0,
        qualityLimitationReason: 'cpu',
      }),
    ).toBe('bad');
  });

  it('leaves a dead band where neither timer accumulates', () => {
    // Between the degrade (5%) and recover (1%) thresholds.
    expect(
      classifySample({
        timestampMs: 0,
        connectionQuality: 'good',
        packetLossRatio: 0.03,
        roundTripTimeMs: 200,
      }),
    ).toBe('neutral');
  });

  it('refuses to call a link good unless the SFU agrees', () => {
    expect(
      classifySample({
        timestampMs: 0,
        connectionQuality: 'good',
        packetLossRatio: 0,
        roundTripTimeMs: 10,
      }),
    ).toBe('neutral');
  });
});

describe('AdaptiveQualityController', () => {
  it('starts at the requested ceiling', () => {
    const controller = new AdaptiveQualityController(1);
    expect(controller.currentRung).toBe(1);
    expect(controller.currentTarget.label).toBe('1440p60');
  });

  it('does not react to a single bad sample', () => {
    const controller = new AdaptiveQualityController(1);
    const decision = controller.observe({ ...BAD, timestampMs: 0 });
    expect(decision.changed).toBe(false);
    expect(controller.currentRung).toBe(1);
  });

  it('steps down once trouble is sustained past the dwell time', () => {
    const controller = new AdaptiveQualityController(1);
    const decision = feed(controller, BAD, ADAPTATION.degradeAfterMs + 2_000, 0);
    expect(decision.changed).toBe(true);
    expect(decision.direction).toBe('down');
    expect(controller.currentRung).toBe(2);
    expect(decision.target.label).toBe('1080p60');
  });

  it('steps down one rung at a time, never several at once', () => {
    const controller = new AdaptiveQualityController(1);
    feed(controller, BAD, ADAPTATION.degradeAfterMs + 2_000, 0);
    expect(controller.currentRung).toBe(2);
  });

  it('honours the cooldown before stepping down again', () => {
    const controller = new AdaptiveQualityController(1);
    let now = 0;
    feed(controller, BAD, ADAPTATION.degradeAfterMs, now);
    expect(controller.currentRung).toBe(2);

    // Immediately after the change, more bad news must not move it again.
    now += ADAPTATION.degradeAfterMs + 2_000;
    controller.observe({ ...BAD, timestampMs: now });
    expect(controller.currentRung).toBe(2);
  });

  it('eventually walks all the way to the floor under sustained failure', () => {
    const controller = new AdaptiveQualityController(0);
    let now = 0;
    // Plenty of time for every step, each gated by cooldown + dwell.
    for (let i = 0; i < 40; i += 1) {
      now += ADAPTATION.cooldownMs + ADAPTATION.degradeAfterMs + 4_000;
      feed(controller, BAD, ADAPTATION.degradeAfterMs + 2_000, now);
      now += ADAPTATION.degradeAfterMs + 2_000;
    }
    expect(controller.currentRung).toBe(LADDER_FLOOR);
    expect(controller.currentTarget.label).toBe(rungAt(LADDER_FLOOR).label);
  });

  it('never drops below the floor', () => {
    const controller = new AdaptiveQualityController(LADDER_FLOOR);
    const decision = feed(controller, BAD, ADAPTATION.degradeAfterMs + 4_000, 0);
    expect(decision.changed).toBe(false);
    expect(controller.currentRung).toBe(LADDER_FLOOR);
  });

  it('recovers upward, but only after a much longer clean period', () => {
    const controller = new AdaptiveQualityController(1);
    let now = 0;

    feed(controller, BAD, ADAPTATION.degradeAfterMs, now);
    expect(controller.currentRung).toBe(2);

    now += ADAPTATION.degradeAfterMs + ADAPTATION.cooldownMs + 2_000;

    // A clean period as long as the DEGRADE dwell must NOT be enough to climb back.
    feed(controller, GOOD, ADAPTATION.degradeAfterMs, now);
    expect(controller.currentRung).toBe(2);

    // The full upgrade dwell is.
    now += ADAPTATION.degradeAfterMs + 2_000;
    const decision = feed(controller, GOOD, ADAPTATION.upgradeAfterMs + 2_000, now);
    expect(decision.direction).toBe('up');
    expect(controller.currentRung).toBe(1);
  });

  it('never climbs above the quality the user asked for', () => {
    const controller = new AdaptiveQualityController(2); // user chose 1080p60
    const decision = feed(controller, GOOD, ADAPTATION.upgradeAfterMs * 3, 0);
    expect(decision.changed).toBe(false);
    expect(controller.currentRung).toBe(2);
  });

  it('does not oscillate when the link alternates between good and bad', () => {
    const controller = new AdaptiveQualityController(1);
    let now = 0;
    let changes = 0;

    // Flap every 2 seconds for two minutes. Neither dwell timer should ever complete,
    // because each sample resets the opposite timer.
    for (let i = 0; i < 60; i += 1) {
      const sample = i % 2 === 0 ? BAD : GOOD;
      const decision = controller.observe({ ...sample, timestampMs: now });
      if (decision.changed) changes += 1;
      now += 2_000;
    }

    expect(changes).toBe(0);
    expect(controller.currentRung).toBe(1);
  });

  it('stalls both timers in the neutral dead band', () => {
    const controller = new AdaptiveQualityController(1);
    const decision = feed(controller, NEUTRAL, ADAPTATION.upgradeAfterMs * 2, 0);
    expect(decision.changed).toBe(false);
    expect(controller.currentRung).toBe(1);
  });

  it('jumps immediately when the user picks a new preset', () => {
    const controller = new AdaptiveQualityController(2);
    const decision = controller.setCeiling(0, 1_000);
    expect(decision.changed).toBe(true);
    expect(controller.currentRung).toBe(0);
    expect(controller.ceilingRung).toBe(0);
  });

  it('explains why it stepped down', () => {
    const lossController = new AdaptiveQualityController(1);
    const lossDecision = feed(
      lossController,
      { connectionQuality: 'good', packetLossRatio: 0.2, roundTripTimeMs: 20 },
      ADAPTATION.degradeAfterMs + 2_000,
      0,
    );
    expect(lossDecision.reason).toContain('Packet loss');

    const cpuController = new AdaptiveQualityController(1);
    const cpuDecision = feed(
      cpuController,
      { ...GOOD, qualityLimitationReason: 'cpu' },
      ADAPTATION.degradeAfterMs + 2_000,
      0,
    );
    expect(cpuDecision.reason).toContain('CPU');
  });
});
