import { WEEKDAY_LABEL, checkWeekPlan, type PlanDay } from './week-plan';

/** A change by hand: two days swap what they hold, or a day becomes a rest day. */
export type WeekMove = { kind: 'swap'; a: string; b: string } | { kind: 'rest'; date: string };

export const movedDates = (m: WeekMove): string[] => (m.kind === 'swap' ? [m.a, m.b] : [m.date]);

/**
 * What another day held, on this date. The note stays behind: it often names the weekday or the reason of the old place
 * ("nach dem Beintag locker") and would be wrong on the new one.
 */
const onDate = ({ note: _note, date: _date, fixed: _fixed, ...content }: PlanDay, date: string): PlanDay => ({ date, ...content, fixed: true });

/** The week after the move. Changed days keep their date and become fixed; the others stay as they are. */
export function applyMove(days: PlanDay[], move: WeekMove): PlanDay[] {
  if (move.kind === 'rest') return days.map((d) => (d.date === move.date ? { date: d.date, sport: 'rest', hardness: 'easy', fixed: true } : d));
  const a = days.find((d) => d.date === move.a);
  const b = days.find((d) => d.date === move.b);
  if (!a || !b) return days;
  return days.map((d) => (d.date === a.date ? onDate(b, a.date) : d.date === b.date ? onDate(a, b.date) : d));
}

/** The plan days right before and after the week, where there is a plan. */
export type Neighbours = { before?: PlanDay | null; after?: PlanDay | null };

/** All broken rules of a week, with those across the Sunday/Monday borders. A pair of two days can only break the rules about following days. */
function violations(days: PlanDay[], n: Neighbours): string[] {
  const first = days[0];
  const last = days[days.length - 1];
  const day = `Am ${WEEKDAY_LABEL[0]} `;
  return [
    ...checkWeekPlan(days),
    ...(n.before && first ? checkWeekPlan([n.before, first]) : []),
    ...(n.after && last ? checkWeekPlan([last, n.after]).map((t) => t.replace(day, `Am nächsten ${WEEKDAY_LABEL[0]} `)) : []),
  ];
}

/** Only the rules the new week breaks and the old one did not. */
export function newViolations(before: PlanDay[], after: PlanDay[], neighbours: Neighbours = {}): string[] {
  const had = new Set(violations(before, neighbours));
  return [...new Set(violations(after, neighbours))].filter((t) => !had.has(t));
}
