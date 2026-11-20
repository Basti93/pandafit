import { describe, expect, it } from 'vitest';
import type { PlanBody } from '../../src/shared/plan-body';
import type { TrackedRecord } from '../../src/shared/records';
import type { BikeRide } from '../../src/tracking/ui/bike-view';
import { FEEDBACK_SHOW_MS, lastFeedback } from '../../src/tracking/ui/last-feedback';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const plan = (note: string | null, atMs: number): PlanBody => ({ workout: null, reason: null, source: null, note, questions: [], atMs, mobility: null, outlook: null });
const ride = (id: string, endMs: number, debrief?: string): BikeRide => ({
  id, body: { type: 'ride', startedAtMs: endMs - 3600_000, durationS: 3600, hardness: 'moderate', avgPowerW: null, normalizedPowerW: null, avgHrBpm: null, maxHrBpm: null, tss: 50, completedFraction: 1, ...(debrief ? { debrief } : {}), curve: [] },
});
const workout = (id: string, endMs: number | null): TrackedRecord => ({ kind: 'workout', id, updatedMs: endMs ?? 0, deleted: false, body: { id, title: 'Beine', source: 'pandafit', startMs: (endMs ?? 0) - H, endMs, exercises: [] } } as unknown as TrackedRecord);

describe('lastFeedback', () => {
  it('returns null without anything', () => {
    expect(lastFeedback({ plan: null, rides: [], workouts: [], nowMs: NOW })).toBeNull();
  });
  it('uses the gym note with the end of the newest finished workout before the plan', () => {
    const f = lastFeedback({ plan: plan('Gut so.', NOW - H), rides: [], workouts: [workout('a', NOW - 5 * H), workout('b', NOW - 3 * H), workout('c', NOW + H), workout('open', null)], nowMs: NOW });
    expect(f).toEqual({ id: `gym:${NOW - H}`, text: 'Gut so.', sport: 'gym', atMs: NOW - 3 * H });
  });
  it('falls back to the plan time without a workout', () => {
    expect(lastFeedback({ plan: plan('Gut so.', NOW - H), rides: [], workouts: null, nowMs: NOW })?.atMs).toBe(NOW - H);
  });
  it('ignores an empty note and a ride without debrief', () => {
    expect(lastFeedback({ plan: plan('  ', NOW - H), rides: [ride('r1', NOW - H)], workouts: [], nowMs: NOW })).toBeNull();
  });
  it('the newest wins: ride over gym', () => {
    const f = lastFeedback({ plan: plan('Kraft', NOW - 10 * H), rides: [ride('r1', NOW - 2 * H, 'Rad gut'), ride('r0', NOW - 30 * H, 'alt')], workouts: [], nowMs: NOW });
    expect(f).toMatchObject({ id: 'ride:r1', sport: 'bike', text: 'Rad gut', atMs: NOW - 2 * H });
  });
  it('the newest wins: gym over ride', () => {
    const f = lastFeedback({ plan: plan('Kraft', NOW - H), rides: [ride('r1', NOW - 5 * H, 'Rad gut')], workouts: [], nowMs: NOW });
    expect(f?.sport).toBe('gym');
  });
  it('shows nothing after three days, but exactly at the limit', () => {
    expect(lastFeedback({ plan: null, rides: [ride('r1', NOW - FEEDBACK_SHOW_MS, 'x')], workouts: [], nowMs: NOW })).not.toBeNull();
    expect(lastFeedback({ plan: null, rides: [ride('r1', NOW - FEEDBACK_SHOW_MS - 1, 'x')], workouts: [], nowMs: NOW })).toBeNull();
  });
});
