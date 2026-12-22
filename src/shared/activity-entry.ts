import { localDayKey } from './dates';

/**
 * A training the person told Bo about that no app and no watch recorded: sport, when and how long, nothing else. It is only
 * written when the person takes Bo's proposal (record kind `entry`), and it counts like an activity of the watch.
 */
export const ENTRY_SPORTS = ['gym', 'bike', 'run', 'swim', 'other'] as const;
export type EntrySport = (typeof ENTRY_SPORTS)[number];
export const ENTRY_LABEL: Record<EntrySport, string> = { gym: 'Krafttraining', bike: 'Radfahren', run: 'Laufen', swim: 'Schwimmen', other: 'Training' };

/** What Bo proposes: the day and the minutes the person named. */
export type TrainingClaim = { sport: EntrySport; date: string; minutes: number };
export type ActivityEntry = { sport: EntrySport; startMs: number; minutes: number };

export const MAX_CLAIMS = 5;
const MAX_MINUTES = 600;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const sportOk = (x: unknown): x is EntrySport => (ENTRY_SPORTS as readonly unknown[]).includes(x);
const minutesOk = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= MAX_MINUTES;

export function readClaim(x: unknown): TrainingClaim | null {
  if (!isObj(x) || !sportOk(x.sport) || !minutesOk(x.minutes) || typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) return null;
  return Number.isNaN(new Date(`${x.date}T12:00:00`).getTime()) ? null : { sport: x.sport, date: x.date, minutes: x.minutes };
}

export function readEntry(x: unknown): ActivityEntry | null {
  if (!isObj(x) || !sportOk(x.sport) || !minutesOk(x.minutes) || typeof x.startMs !== 'number' || !Number.isFinite(x.startMs)) return null;
  return { sport: x.sport, startMs: x.startMs, minutes: x.minutes };
}

/** The time of day is unknown: noon, but never in the future and never before the day began. */
export function entryOf(c: TrainingClaim, nowMs: number): ActivityEntry {
  const noon = new Date(`${c.date}T12:00:00`).getTime();
  const earlier = nowMs - c.minutes * 60_000;
  const startMs = localDayKey(earlier) === c.date ? Math.min(noon, earlier) : localDayKey(nowMs) === c.date ? new Date(`${c.date}T00:00:00`).getTime() : noon;
  return { sport: c.sport, startMs, minutes: c.minutes };
}

export const entryId = (messageId: string, index: number): string => `e-${messageId}-${index}`;
