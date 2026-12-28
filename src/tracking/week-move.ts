import type { TrackedRecord } from '../shared/records';
import { parseProposal, type PlanDay } from '../shared/week-plan';
import { weekdayOfKey } from '../shared/dates';
import { applyMove, movedDates, type WeekMove } from '../shared/week-move';
import { UNDO_REFUSED, type WeekResult } from './week-take';
import type { TrackingPort } from './ports';

export const MOVE_FAILED = 'Das geht nicht, weil der Wochenplan inzwischen geändert wurde.';

/** The last change by hand, kept in the week plan record: the changed dates and the days before. Any other write of the plan drops it. */
export type MoveMark = { dates: string[]; days: unknown[]; atMs: number };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const storedOf = async (port: TrackingPort, weekStart: string): Promise<TrackedRecord | undefined> =>
  (await port.list('weekplan')).find((r) => r.id === weekStart && !r.deleted);

export function moveMarkOf(record: TrackedRecord | undefined): MoveMark | null {
  const m = record && !record.deleted && isObj(record.body) ? record.body.move : null;
  return isObj(m) && Array.isArray(m.dates) && Array.isArray(m.days) && typeof m.atMs === 'number' ? (m as MoveMark) : null;
}

/** What the last change by hand did, as a sentence. */
export const moveText = (m: MoveMark): string =>
  m.dates.length > 1 ? `Du hast ${m.dates.map(weekdayOfKey).join(' und ')} getauscht.` : `Der ${weekdayOfKey(m.dates[0]!)} ist jetzt ein Ruhetag.`;

const write = async (port: TrackingPort, have: TrackedRecord, body: unknown, now: number, reason: string): Promise<WeekResult> => {
  const r = await port.put({ kind: 'weekplan', id: have.id, updatedMs: Math.max(now, have.updatedMs + 1), deleted: false, body });
  return r.kept ? { ok: true } : { ok: false, reason };
};

/**
 * Moves days of the stored plan. What the record says about a taken proposal (`takenFrom`, `prior`) stays, so an answered
 * proposal stays answered; its undo is refused while the days differ. The new stamp refuses older open proposals.
 */
export async function moveWeekDays(port: TrackingPort, p: { weekStart: string; move: WeekMove; now: number }): Promise<WeekResult> {
  const have = await storedOf(port, p.weekStart);
  const plan = have ? parseProposal(have.body) : null;
  if (!have || !plan || !isObj(have.body)) return { ok: false, reason: MOVE_FAILED };
  const stored = have.body.days as PlanDay[];
  const mark: MoveMark = { dates: movedDates(p.move), days: stored, atMs: p.now };
  return write(port, have, { ...have.body, days: applyMove(stored, p.move), move: mark }, p.now, MOVE_FAILED);
}

/** Restores the days from before the move, only while the plan is still the one that move wrote (`atMs`). */
export async function undoMove(port: TrackingPort, p: { weekStart: string; atMs: number; now: number }): Promise<WeekResult> {
  const have = await storedOf(port, p.weekStart);
  const mark = moveMarkOf(have);
  if (!have || !mark || mark.atMs !== p.atMs || !isObj(have.body)) return { ok: false, reason: UNDO_REFUSED };
  const { move: _m, ...body } = have.body;
  return write(port, have, { ...body, days: mark.days }, p.now, UNDO_REFUSED);
}
