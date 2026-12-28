// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { TrackedRecord } from '../../src/shared/records';
import { useTodayAdvice, ratingsFromRecords } from '../../src/tracking/ui/frame-hooks';
import { fakePort } from './fake-port';
import { moveWeekDays } from '../../src/tracking/week-move';
import { planKeyOf, todayAdvice } from '../../src/shared/today';
import { weekDates, type PlanDay } from '../../src/shared/week-plan';

const NOW = new Date(2026, 10, 4, 9).getTime(); // Wednesday morning
const DAY = 86_400_000;
const ride = (id: string, ago: number, hardness: 'easy' | 'moderate' | 'hard'): TrackedRecord => ({ kind: 'ride', id, updatedMs: 1, deleted: false, body: {
  type: 'ride', startedAtMs: NOW - ago, sessionName: 'Intervalle', durationS: 3600, hardness, avgPowerW: 180, normalizedPowerW: 200, avgHrBpm: 150, maxHrBpm: 170, tss: 70, completedFraction: 1, curve: [],
} });

test('ratings include the rides the coach published', () => {
  const r = ratingsFromRecords([], [], [], ['2026-11-03', '2026-11-04'], [{ type: 'ride', startedAtMs: NOW - DAY, durationS: 3000, hardness: 'hard', avgPowerW: 1, normalizedPowerW: 1, avgHrBpm: 1, maxHrBpm: 1, tss: 1, completedFraction: 1, curve: [] }]);
  expect(r['2026-11-03']).toMatchObject({ hardness: 'hard', minutes: 50, sports: ['bike'] });
  expect(r['2026-11-04']!.hardness).toBeNull();
});

test('the own advice knows the rides: two hard days of riding make today easy', async () => {
  const { port } = fakePort([ride('a', DAY, 'hard'), ride('b', 2 * DAY, 'hard')]);
  const { result } = renderHook(() => useTodayAdvice(port, NOW));
  await waitFor(() => expect(result.current.advice.reason).toContain('harte Tage hintereinander'));
  expect(result.current.advice.hardness).toBe('easy');
});

test('without rides the same morning has no such reason', async () => {
  const { port } = fakePort([]);
  const { result } = renderHook(() => useTodayAdvice(port, NOW));
  await waitFor(() => expect(result.current.advice).toBeTruthy());
  expect(result.current.advice.reason).not.toContain('harte Tage');
});

test('a day moved by hand counts at once, also against the advice the coach published for the day before the move', async () => {
  const days = weekDates('2026-11-02').map((date): PlanDay => ({ date, sport: 'gym', hardness: 'moderate', fixed: false }));
  // Hard legs yesterday: the coach published strength without legs for today.
  const ratings = { '2026-11-03': { date: '2026-11-03', hardness: 'hard' as const, legs: true, minutes: 60, sports: ['gym' as const] } };
  const advice = { ...todayAdvice({ date: '2026-11-04', ratings, planDay: days[2]!, goal: { sports: {} }, frame: { mode: 'week' } }), date: '2026-11-04', mode: 'week', plan: planKeyOf(days[2]!) };
  const { port } = fakePort([
    { kind: 'weekplan', id: '2026-11-02', updatedMs: 1, deleted: false, body: { weekStart: '2026-11-02', days, fromMessage: 'm', acceptedMs: 1 } },
    { kind: 'stats', id: 'stats', updatedMs: 1, deleted: false, body: { type: 'stats', atMs: 1, goal: null, days: [], muscles: {}, advice } },
  ]);
  const { result } = renderHook(() => useTodayAdvice(port, NOW));
  await waitFor(() => expect(result.current.advice.label).toBe('Kraft ohne Beine'));
  await act(() => moveWeekDays(port, { weekStart: '2026-11-02', move: { kind: 'rest', date: '2026-11-04' }, now: NOW }));
  await waitFor(() => expect(result.current.advice).toMatchObject({ sport: 'rest', fromPlan: true }));
});
