// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GymWorkout } from '../../src/shared/gym/types';
import { frameRecord, readFrame } from '../../src/shared/frame';
import type { LoggedWorkout, TrackedRecord } from '../../src/shared/records';
import { WorkoutScreen } from '../../src/tracking/ui/WorkoutScreen';
import { weekRecord } from '../support/week';
import { fakePort } from '../tracking/fake-port';

afterEach(() => { cleanup(); localStorage.clear(); });

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 10).getTime(); // a Tuesday
const past: TrackedRecord[] = [1, 3, 5, 7].map((d) => {
  const startMs = NOW - d * DAY;
  const body: LoggedWorkout = { id: `w${d}`, title: 'A', startMs, endMs: startMs + 40 * 60_000, source: 'pandafit',
    exercises: [{ exerciseId: 'pf-squat', title: 'Kniebeuge', supersetId: null, notes: '', sets: [{ type: 'normal', weightKg: 20, reps: 8, durationS: null, doneMs: 1 }] }] };
  return { kind: 'workout', id: body.id, updatedMs: 1, deleted: false, body };
});
const weekplan = weekRecord('2026-12-21', [{ date: '2026-12-24', sport: 'gym', hardness: 'moderate' }]);
const sets = Array.from({ length: 5 }, () => ({ type: 'normal' as const, weightKg: null, reps: 8 }));
const plan: GymWorkout = { name: 'Beine A', exercises: ['pf-squat', 'pf-leg-press', 'pf-deadlift', 'pf-bench-press'].map((templateId) => ({ templateId, title: templateId, restS: null, supersetId: null, notes: '', sets })) };

const show = (seed: TrackedRecord[], atMs = 5) => {
  const f = fakePort(seed);
  const view = render(<WorkoutScreen port={f.port} plan={plan} planMeta={{ atMs, reason: null, note: null, outlook: null }} now={() => NOW} />);
  return { f, view };
};
const question = () => screen.queryByRole('group', { name: 'Länge des Trainings' });
const card = () => screen.findByRole('button', { name: 'Training starten' });
const frame = (minutes: number | null, today?: { date: string; minutes: number }) => frameRecord({ mode: 'week', minutes, ...(today ? { today } : {}) }, 10);

test('a plan clearly longer than usual asks, with both numbers', async () => {
  show([...past, weekplan]);
  expect(await screen.findByText(/Deine Krafttrainings dauern sonst meist etwa 40 Minuten/)).toBeTruthy();
});

test('no question without enough workouts, with a usual time set, or with a time for today or the plan date', async () => {
  for (const seed of [
    [...past.slice(1), weekplan], [...past, weekplan, frame(60)],
    [...past, weekplan, frame(null, { date: '2026-12-22', minutes: 30 })], [...past, weekplan, frame(null, { date: '2026-12-24', minutes: 90 })],
  ]) {
    show(seed);
    await card();
    await new Promise((r) => setTimeout(r, 0));
    expect(question()).toBeNull();
    cleanup();
  }
});

test('a time for a day that is over does not count', async () => {
  show([...past, weekplan, frame(null, { date: '2026-12-20', minutes: 30 })]);
  expect(await screen.findByRole('group', { name: 'Länge des Trainings' })).toBeTruthy();
});

test('"Passt so" stays quiet for this plan, a new plan asks again', async () => {
  show([...past, weekplan]);
  fireEvent.click(await screen.findByRole('button', { name: 'Passt so' }));
  expect(question()).toBeNull();
  cleanup();
  show([...past, weekplan]);
  await card();
  await new Promise((r) => setTimeout(r, 0));
  expect(question()).toBeNull();
  cleanup();
  show([...past, weekplan], 6);
  expect(await screen.findByRole('group', { name: 'Länge des Trainings' })).toBeTruthy();
});

test('"Kürzer planen" sets the time for the plan date only and says that Bo is planning', async () => {
  const { f } = show([...past, weekplan]);
  fireEvent.click(await screen.findByRole('button', { name: 'Kürzer planen' }));
  expect(await screen.findByText(/Bo plant das Training gerade kürzer/)).toBeTruthy();
  const saved = f.state.puts.find((r) => r.kind === 'frame')!;
  expect(readFrame(saved.body)).toMatchObject({ mode: 'week', minutes: null, today: { date: '2026-12-24', minutes: 40 } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Training starten' })).toBeTruthy()); // nothing blocks
});
