import { describe, expect, it } from 'vitest';
import type { LoggedWorkout } from '../../src/shared/records';
import { clearlyLonger, gymPlanDate, shorterMinutes, usualGymMinutes } from '../../src/shared/usual-duration';
import { weekRecord } from '../support/week';

const DAY = 86_400_000;
const NOW = 200 * DAY;
const w = (id: string, daysAgo: number, minutes: number, extra: Partial<LoggedWorkout> & { done?: boolean } = {}): LoggedWorkout => {
  const { done = true, ...rest } = extra;
  return {
    id, title: 'A', startMs: NOW - daysAgo * DAY, endMs: NOW - daysAgo * DAY + minutes * 60_000, source: 'pandafit',
    exercises: [{ exerciseId: 'pf-squat', title: 'Kniebeuge', supersetId: null, notes: '', sets: [{ type: 'normal', weightKg: 20, reps: 8, durationS: null, doneMs: done ? 1 : null }] }],
    ...rest,
  };
};

describe('übliche Länge der Krafttrainings', () => {
  it('ist das obere Viertel, auf 5 Minuten gerundet', () => {
    expect(usualGymMinutes([w('a', 1, 40), w('b', 3, 45), w('c', 5, 52), w('d', 7, 90)], NOW)).toBe(50); // 52 is the 75th percentile
  });
  it('braucht mindestens vier Trainings', () => {
    expect(usualGymMinutes([w('a', 1, 40), w('b', 3, 45), w('c', 5, 50)], NOW)).toBeNull();
  });
  it('lässt Unplausibles, Fremdes, Altes und Offenes weg', () => {
    const three = [w('a', 1, 50), w('b', 3, 50), w('c', 5, 50)];
    const not = [
      w('short', 6, 9), w('long', 8, 241), w('empty', 9, 50, { done: false }), w('hevy', 10, 50, { source: 'hevy' }),
      w('old', 57, 50), w('open', 11, 50, { endMs: null }),
    ];
    expect(usualGymMinutes([...three, ...not], NOW)).toBeNull();
  });
  it('zählt eine behaltene Kopie nur einmal und nur die neuesten zehn', () => {
    expect(usualGymMinutes([w('a', 1, 50), w('a2', 1, 50, { keptCopyOf: 'a' }), w('b', 3, 50), w('c', 5, 50)], NOW)).toBeNull();
    const many = [...Array.from({ length: 10 }, (_, i) => w(`n${i}`, i + 1, 40)), ...Array.from({ length: 5 }, (_, i) => w(`o${i}`, 20 + i, 120))];
    expect(usualGymMinutes(many, NOW)).toBe(40);
  });
  it('fragt erst ab mehr als 15 %', () => {
    expect(clearlyLonger(69, 60)).toBe(false);
    expect(clearlyLonger(70, 60)).toBe(true);
  });
});

describe('Tag des nächsten Krafttrainings', () => {
  const plans = [weekRecord('2026-12-21', [
    { date: '2026-12-22', sport: 'gym', hardness: 'moderate' },
    { date: '2026-12-24', sport: 'gym', hardness: 'moderate', also: { sport: 'bike', hardness: 'easy', minutes: 15 } },
  ])];
  it('ist der nächste Krafttag ohne fertiges Training, spontan immer heute', () => {
    expect(gymPlanDate(false, plans, new Set(['2026-12-22']), '2026-12-22')).toBe('2026-12-24');
    expect(gymPlanDate(true, plans, new Set(['2026-12-22']), '2026-12-22')).toBe('2026-12-22');
  });
  it('rechnet die zweite Einheit des Tages zur Zeit dazu', () => {
    expect(shorterMinutes(55, plans, '2026-12-24')).toBe(70);
    expect(shorterMinutes(55, plans, '2026-12-22')).toBe(55);
  });
});
