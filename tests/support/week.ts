import type { TrackedRecord } from '../../src/shared/records';
import { weekDates, type PlanDay } from '../../src/shared/week-plan';

/** A week plan record: rest days, with the given days laid over it. */
export const weekRecord = (monday: string, days: (Partial<PlanDay> & { date: string })[]): TrackedRecord => ({
  kind: 'weekplan', id: monday, updatedMs: 1, deleted: false,
  body: { weekStart: monday, fromMessage: 'm', acceptedMs: 1, days: weekDates(monday).map((date) => ({ date, sport: 'rest', hardness: 'easy', fixed: false, ...days.find((d) => d.date === date) })) },
});
