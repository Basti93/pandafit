import { dateKey } from './day-rating';
import { dedupeSessions, onePerSession } from './history';
import type { LoggedWorkout, TrackedRecord } from './records';
import { ruleNumber } from './training-policy';
import { nextPlanDate, planFor } from './week-plan';

const DAY_MS = 86_400_000;

/**
 * The usual length of the person's own strength workouts in minutes, or null when there are too few: the upper quarter
 * (nearest rank) of the newest ones of the last weeks, by their real time, rounded to 5. A session without a done set, or
 * implausibly short or long (a forgotten one), does not count. An orientation, never a limit.
 */
export function usualGymMinutes(workouts: readonly LoggedWorkout[], nowMs: number): number | null {
  const from = nowMs - ruleNumber('duration.usual-weeks') * 7 * DAY_MS;
  const min = ruleNumber('duration.usual-workout-min'), max = ruleNumber('duration.usual-workout-max');
  const own = workouts.filter((w) => w.source === 'pandafit');
  const minutes = onePerSession(dedupeSessions(own))
    .filter((w) => w.startMs >= from && w.startMs <= nowMs && w.exercises.some((e) => e.sets.some((s) => s.doneMs !== null)))
    .map((w) => ({ startMs: w.startMs, min: (w.endMs! - w.startMs) / 60_000 }))
    .filter((w) => w.min >= min && w.min <= max)
    .sort((a, b) => b.startMs - a.startMs)
    .slice(0, ruleNumber('duration.usual-count'))
    .map((w) => w.min)
    .sort((a, b) => a - b);
  if (minutes.length < ruleNumber('duration.usual-min-count')) return null;
  const at = Math.ceil((ruleNumber('duration.usual-percentile') / 100) * minutes.length) - 1;
  return Math.round(minutes[at]! / 5) * 5;
}

/** A plan this long is worth a question. */
export const clearlyLonger = (planMinutes: number, usual: number): boolean => planMinutes > usual * (1 + ruleNumber('duration.usual-longer-pct') / 100);

/**
 * The date the next strength plan is for: today in spontaneous mode, else the next gym day of the week plan without a
 * finished gym session, else today. The coach and the card ask the same.
 */
export function gymPlanDate(spontaneous: boolean, weekplans: TrackedRecord[], done: ReadonlySet<string>, today: string): string {
  if (spontaneous) return today;
  return nextPlanDate(weekplans, today, 'gym', (d) => done.has(d)) ?? today;
}

/** The dates that have a finished workout. */
export const workoutDates = (workouts: readonly LoggedWorkout[]): Set<string> => new Set(workouts.filter((w) => w.endMs !== null).map((w) => dateKey(w.startMs)));

/** Longest time a frame record may hold (see shared/frame). */
const FRAME_MAX = 240;

/**
 * The frame minutes that give the strength session `usual` minutes on that date: a second session with minutes on the same
 * day takes its time from the same frame value (see `gymBudgetOf`), so it is added on top.
 */
export function shorterMinutes(usual: number, weekplans: TrackedRecord[], date: string): number {
  const day = planFor(weekplans, date);
  const extra = day && day.sport === 'gym' && day.also && day.also.sport !== 'gym' ? day.also.minutes ?? 0 : 0;
  return Math.min(FRAME_MAX, Math.round(usual + extra));
}
