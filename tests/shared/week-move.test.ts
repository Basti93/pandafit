import { describe, expect, it } from 'vitest';
import { applyMove, newViolations } from '../../src/shared/week-move';
import { weekDates, type PlanDay } from '../../src/shared/week-plan';

const dates = weekDates('2026-11-02');
const week = (days: Record<number, Partial<PlanDay>> = {}): PlanDay[] => dates.map((date, i) => ({ date, sport: 'rest', hardness: 'easy', fixed: false, ...days[i] }));
const legDay: Partial<PlanDay> = { sport: 'gym', hardness: 'hard', legs: true };
const hardRide: Partial<PlanDay> = { sport: 'bike', hardness: 'hard' };

describe('applyMove', () => {
  it('swaps the content, keeps the dates, fixes both days and drops the notes', () => {
    const before = week({ 2: { ...legDay, note: 'Am Mittwoch ist Zeit.', also: { sport: 'bike', hardness: 'easy', minutes: 15 } }, 4: { sport: 'run', hardness: 'moderate', long: true, note: 'Nach den Beinen ruhig.' } });
    const after = applyMove(before, { kind: 'swap', a: dates[2]!, b: dates[4]! });
    expect(after[2]).toEqual({ date: dates[2], sport: 'run', hardness: 'moderate', long: true, fixed: true });
    expect(after[4]).toEqual({ date: dates[4], sport: 'gym', hardness: 'hard', legs: true, also: { sport: 'bike', hardness: 'easy', minutes: 15 }, fixed: true });
    expect(after[0]).toBe(before[0]);
  });
  it('makes a day a fixed rest day without anything left over', () => {
    const after = applyMove(week({ 2: { ...legDay, long: true, note: 'x' } }), { kind: 'rest', date: dates[2]! });
    expect(after[2]).toEqual({ date: dates[2], sport: 'rest', hardness: 'easy', fixed: true });
  });
});

describe('newViolations', () => {
  const swap = (days: PlanDay[], a: number, b: number) => applyMove(days, { kind: 'swap', a: dates[a]!, b: dates[b]! });
  it('names a rule the move breaks', () => {
    const before = week({ 0: legDay, 3: hardRide });
    expect(newViolations(before, swap(before, 3, 1))).toEqual(['Am Dienstag folgt ein harter Rad- oder Lauftag auf einen harten Beintag.']);
  });
  it('stays quiet about rules that were broken before and about a rest day', () => {
    const before = week({ 0: legDay, 1: hardRide, 5: hardRide });
    expect(newViolations(before, swap(before, 5, 6))).toEqual([]);
    expect(newViolations(before, applyMove(before, { kind: 'rest', date: dates[5]! }))).toEqual([]);
  });
  it('looks across both Sunday to Monday borders', () => {
    const before = week({ 3: hardRide });
    const sunday: PlanDay = { date: '2026-11-01', sport: 'gym', hardness: 'hard', legs: true, fixed: false };
    expect(newViolations(before, swap(before, 3, 0), { before: sunday })).toEqual(['Am Montag folgt ein harter Rad- oder Lauftag auf einen harten Beintag.']);
    const legs = week({ 3: legDay });
    const monday: PlanDay = { date: '2026-11-09', sport: 'bike', hardness: 'hard', fixed: false };
    expect(newViolations(legs, swap(legs, 3, 6), { after: monday })).toEqual(['Am nächsten Montag folgt ein harter Rad- oder Lauftag auf einen harten Beintag.']);
  });
});
