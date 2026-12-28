import type { TrackedRecord } from '../shared/records';
import { parseProposal, type PlanDay, type WeekProposal } from '../shared/week-plan';
import type { TrackingPort } from './ports';

export const TAKE_REFUSED = 'Das geht nicht, weil der Wochenplan inzwischen geändert wurde. Frag Bo nochmal.';
export const UNDO_REFUSED = 'Das geht nicht, weil der Wochenplan danach geändert wurde.';

export type WeekResult = { ok: true } | { ok: false; reason: string };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const storedOf = async (port: TrackingPort, weekStart: string): Promise<TrackedRecord | undefined> =>
  (await port.list('weekplan')).find((r) => r.id === weekStart);
/** The fields a take adds; a plan restored from `prior` carries none of them. */
const plain = (body: Record<string, unknown>): Record<string, unknown> => {
  const { takenFrom: _t, prior: _p, baseMs: _b, move: _m, ...rest } = body;
  return rest;
};

/** The proposal's days as they are stored. Bo does not know the section's templates: a strength day keeps the one the plan before held on that date. */
const takenDays = (proposal: WeekProposal, prior: unknown): PlanDay[] => {
  const had = parseProposal(prior)?.days;
  return proposal.days.map((d, i) => {
    const template = d.sport === 'gym' && d.template === undefined ? had?.[i]?.template : undefined;
    return template === undefined ? d : { ...d, template };
  });
};

/** `shownMs`: when the proposal was made, i.e. the time of its chat message. */
export type WeekTake = { proposal: WeekProposal; changeId: string; shownMs: number; now: number };

/**
 * The write that takes a week proposal, the same for the button and for a yes in the chat. null when the stored plan changed after
 * the proposal was made; a plan that was removed since then (its section ended) holds nothing to protect and does not refuse.
 */
export function weekTakeWrite(have: TrackedRecord | undefined, p: WeekTake): TrackedRecord | null {
  if (have && !have.deleted && have.updatedMs > p.shownMs) return null;
  const prior = have && !have.deleted && isObj(have.body) ? plain(have.body) : undefined;
  const body = { ...p.proposal, days: takenDays(p.proposal, prior), fromMessage: p.changeId, acceptedMs: p.now, takenFrom: p.changeId, ...(prior ? { prior } : {}), baseMs: have?.updatedMs ?? 0 };
  return { kind: 'weekplan', id: p.proposal.weekStart, updatedMs: Math.max(p.now, (have?.updatedMs ?? 0) + 1), deleted: false, body };
}

/** Whether the stored plan already trains the same as the proposal; notes, fixed marks and templates do not count. */
export function sameTraining(have: TrackedRecord | undefined, proposal: WeekProposal): boolean {
  const stored = have && !have.deleted ? parseProposal(have.body) : null;
  const key = (days: PlanDay[]) => JSON.stringify(days.map((d) => [d.date, d.sport, d.hardness, d.legs === true, d.long === true, d.also ? [d.also.sport, d.also.hardness, d.also.minutes ?? null] : null]));
  return !!stored && key(stored.days) === key(proposal.days);
}

/**
 * Takes a week proposal: the stored plan is kept as `prior` so the take can be undone. Refused when the stored plan changed
 * after the proposal was made.
 */
export async function takeWeekPlan(port: TrackingPort, p: WeekTake): Promise<WeekResult> {
  const write = weekTakeWrite(await storedOf(port, p.proposal.weekStart), p);
  if (!write) return { ok: false, reason: TAKE_REFUSED };
  const r = await port.put(write);
  return r.kept ? { ok: true } : { ok: false, reason: TAKE_REFUSED };
}

/** Whether the stored plan of that week is the one this take wrote (the stored data decides, nothing remembered by the screen). */
export const weekTaken = (have: TrackedRecord | undefined, changeId: string): boolean => !!have && !have.deleted && isObj(have.body) && have.body.takenFrom === changeId;

/** Whether the stored days are still the ones the take wrote; a plan taken before the days kept their template has the proposal's own. */
const sameDays = (body: Record<string, unknown>, proposal: WeekProposal): boolean =>
  [takenDays(proposal, body.prior), proposal.days].some((days) => JSON.stringify(days) === JSON.stringify(body.days));

/** null when the take can be undone, else the reason in words. */
export const weekUndoRefusal = (have: TrackedRecord | undefined, proposal: WeekProposal, changeId: string): string | null =>
  weekTaken(have, changeId) && sameDays(have!.body as Record<string, unknown>, proposal) ? null : UNDO_REFUSED;

/** Undoes a take: restores `prior`, or removes the plan if there was none. Only while the stored plan is still the one this take wrote (same take and same days as the proposal). */
export async function undoWeekPlan(port: TrackingPort, p: { proposal: WeekProposal; changeId: string; now: number }): Promise<WeekResult> {
  const weekStart = p.proposal.weekStart;
  const have = await storedOf(port, weekStart);
  if (weekUndoRefusal(have, p.proposal, p.changeId) || !have) return { ok: false, reason: UNDO_REFUSED };
  if (!isObj(have.body)) return { ok: false, reason: UNDO_REFUSED };
  const prior = isObj(have.body.prior) ? plain(have.body.prior) : null;
  const next: TrackedRecord = { kind: 'weekplan', id: weekStart, updatedMs: Math.max(p.now, have.updatedMs + 1), deleted: prior === null, body: prior ?? have.body };
  const r = await port.put(next);
  return r.kept ? { ok: true } : { ok: false, reason: UNDO_REFUSED };
}
