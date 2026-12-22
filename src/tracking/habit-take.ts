import { readHabit, type HabitBody, type HabitSuggestion } from '../shared/gym/habits';
import { deleteRule, ruleRecord } from '../shared/personal';
import type { RecordKind, TrackedRecord } from '../shared/records';
import type { TrackingPort } from './ports';

export const HABIT_TAKE_REFUSED = 'Das geht nicht, weil die Routine inzwischen geändert wurde.';
export const HABIT_UNDO_REFUSED = 'Das geht nicht, weil die Routine danach geändert wurde.';

export type HabitResult = { ok: true } | { ok: false; reason: string };

const storedOf = async (port: TrackingPort, kind: RecordKind, id: string): Promise<TrackedRecord | undefined> =>
  (await port.list(kind)).find((r) => r.id === id);
const after = (now: number, have?: TrackedRecord): number => Math.max(now, (have?.updatedMs ?? 0) + 1);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

async function answer(port: TrackingPort, id: string, body: HabitBody): Promise<void> {
  const have = await storedOf(port, 'habit', id);
  await port.put({ kind: 'habit', id, updatedMs: after(body.atMs, have), deleted: false, body });
}
const bodyFor = (s: HabitSuggestion, state: HabitBody['state'], workoutId: string, now: number): HabitBody =>
  ({ state, kind: s.kind, text: s.text, ids: s.ids, workoutId, atMs: now });

export const declineHabit = (port: TrackingPort, s: HabitSuggestion, workoutId: string, now: number): Promise<void> =>
  answer(port, s.id, bodyFor(s, 'declined', workoutId, now));

/** Takes a suggestion: writes the routine or the wish, then the answer with what Rückgängig needs. */
export async function takeHabit(port: TrackingPort, s: HabitSuggestion, workoutId: string, now: number): Promise<HabitResult> {
  const body = bodyFor(s, 'taken', workoutId, now);
  if (s.kind === 'wish') {
    const rec = ruleRecord(s.ruleId, { kind: 'wish', text: s.wish, sport: 'gym' }, 'active', 'person', now);
    if (!(await port.put(rec)).kept) return { ok: false, reason: 'Das geht nicht, weil es diesen Wunsch schon gab.' };
    await answer(port, s.id, { ...body, ruleId: s.ruleId });
    return { ok: true };
  }
  const have = await storedOf(port, 'routine', s.routineId);
  const unchanged = s.kind === 'new' ? !have : !!have && !have.deleted && same(have.body, s.before);
  if (!unchanged) return { ok: false, reason: HABIT_TAKE_REFUSED };
  const next = s.kind === 'new' ? s.routine : s.after;
  const r = await port.put({ kind: 'routine', id: s.routineId, updatedMs: after(now, have), deleted: false, body: next });
  if (!r.kept) return { ok: false, reason: HABIT_TAKE_REFUSED };
  await answer(port, s.id, { ...body, routineId: s.routineId, ...(s.kind === 'adjust' ? { prior: s.before } : {}), after: next });
  return { ok: true };
}

/**
 * Takes a take back: a new routine or wish goes, an adjusted routine gets `prior` again. Refused when the routine was edited
 * since. The answer stays as `undone`, so the suggestion does not come back.
 */
export async function undoHabit(port: TrackingPort, id: string, now: number): Promise<HabitResult> {
  const rec = await storedOf(port, 'habit', id);
  const b = rec && !rec.deleted ? readHabit(rec.body) : null;
  if (!b || b.state !== 'taken') return { ok: false, reason: HABIT_UNDO_REFUSED };
  if (b.ruleId) {
    const rule = await storedOf(port, 'rule', b.ruleId);
    if (rule && !rule.deleted) await port.put(deleteRule(rule, now));
  } else if (b.routineId) {
    const have = await storedOf(port, 'routine', b.routineId);
    // A new routine the person already deleted is gone, which is what undo wants.
    if (!(b.kind === 'new' && have?.deleted)) {
      if (!have || have.deleted || !same(have.body, b.after)) return { ok: false, reason: HABIT_UNDO_REFUSED };
      const r = await port.put({ kind: 'routine', id: have.id, updatedMs: after(now, have), deleted: b.kind === 'new', body: b.prior ?? have.body });
      if (!r.kept) return { ok: false, reason: HABIT_UNDO_REFUSED };
    }
  }
  await answer(port, id, { ...b, state: 'undone', atMs: now });
  return { ok: true };
}
