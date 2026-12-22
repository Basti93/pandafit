import { activeBlock } from '../block';
import { titleHash } from '../exercise-links';
import { isExcluded, resolveCatalogEntry } from '../excluded';
import type { Exercise } from '../exercises';
import type { Experience } from '../experience';
import { dedupeSessions, onePerSession } from '../history';
import { LEG_COMPLAINT, LEG_MUSCLES } from '../legs';
import { RULE_TEXT_MAX, ruleId } from '../personal';
import type { LoggedExercise, LoggedWorkout, TrackedRecord } from '../records';
import { tidyGroups } from '../superset';
import { ruleNumber } from '../training-policy';
import { withinStableLimits } from './limits-check';
import type { GymExercise, GymWorkout } from './types';

/**
 * Routines from habits: what the person does again and again by their own hand becomes a suggestion they confirm. Pure and
 * deterministic, without AI or network. Bo's own plans and coach changes never make a habit, and left out sets never make
 * a routine smaller. Ids come from what is suggested, so two devices end with the same records.
 */

const DAY_MS = 86_400_000;

export type HabitKind = 'new' | 'adjust' | 'wish';
export type HabitState = 'taken' | 'declined' | 'undone';
/**
 * The answer to a suggestion, record kind `habit`, id = the suggestion's id. `ids`: the exercises of a suggested new routine, so
 * a near twin is not asked again. `prior`/`after`: the routine before and after a take, for Rückgängig.
 */
export type HabitBody = {
  state: HabitState; kind: HabitKind; text: string; ids: string[]; workoutId: string; atMs: number;
  routineId?: string; ruleId?: string; prior?: GymWorkout; after?: GymWorkout;
};

type Base = { id: string; text: string; ids: string[] };
export type HabitSuggestion = Base & (
  | { kind: 'new'; routineId: string; routine: GymWorkout }
  | { kind: 'adjust'; routineId: string; before: GymWorkout; after: GymWorkout }
  | { kind: 'wish'; ruleId: string; wish: string });

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isWorkout = (x: unknown): x is GymWorkout => isObj(x) && typeof x.name === 'string' && Array.isArray(x.exercises)
  && x.exercises.every((e) => isObj(e) && typeof e.templateId === 'string' && typeof e.title === 'string' && Array.isArray(e.sets));

/** The body of a `habit` record, or null for anything else. */
export function readHabit(body: unknown): HabitBody | null {
  if (!isObj(body) || !['taken', 'declined', 'undone'].includes(body.state as string) || !['new', 'adjust', 'wish'].includes(body.kind as string)) return null;
  if (typeof body.text !== 'string' || typeof body.workoutId !== 'string' || typeof body.atMs !== 'number') return null;
  if (!Array.isArray(body.ids) || !body.ids.every((x) => typeof x === 'string')) return null;
  if ([body.routineId, body.ruleId].some((x) => x !== undefined && typeof x !== 'string')) return null;
  if ([body.prior, body.after].some((x) => x !== undefined && !isWorkout(x))) return null;
  return body as unknown as HabitBody;
}

/** The newest answer given in the summary of this workout: there is one question per workout. */
export function answerFor(habits: readonly TrackedRecord[], workoutId: string): { id: string; body: HabitBody } | null {
  const all = habits.flatMap((r) => { const body = r.deleted ? null : readHabit(r.body); return body && body.workoutId === workoutId ? [{ id: r.id, body }] : []; });
  return all.sort((a, b) => b.body.atMs - a.body.atMs || (a.id < b.id ? -1 : 1))[0] ?? null;
}

type Change = { op: 'add'; to: string } | { op: 'swap'; from: string; to: string } | { op: 'remove'; from: string };
const keyOf = (c: Change): string => `${c.op}|${'from' in c ? c.from : ''}|${'to' in c ? c.to : ''}`;

type Row = LoggedExercise & { swappedIn?: boolean };
const rowsOf = (w: LoggedWorkout): Row[] => (Array.isArray(w.exercises) ? w.exercises : []);
const doneSets = (e: LoggedExercise) => e.sets.filter((s) => s.doneMs !== null);
const doneIds = (w: LoggedWorkout): Set<string> => new Set(rowsOf(w).filter((e) => doneSets(e).length > 0).map((e) => e.exerciseId));
/** A set that came from a plan or routine carries the planned weight, even an empty one; a set added by hand has no such field. */
const planned = (e: LoggedExercise): boolean => e.sets.some((s) => 'plannedKg' in s);

/**
 * Started free: an empty start. A workout without a `start` (older) counts only when nothing in it can come from a plan,
 * a routine or a coach change.
 */
const startedFree = (w: LoggedWorkout): boolean =>
  w.start ? w.start.from === 'empty' : !w.changes?.length && rowsOf(w).every((e) => !planned(e) && !e.swappedIn);

/** `'plan'`: Bo's plan (also an older workout with planned weights, whose origin is unknown); else the routine's id. */
function targetOf(w: LoggedWorkout): string | null {
  if (startedFree(w)) return null;
  if (!w.start) return rowsOf(w).some(planned) ? 'plan' : null;
  return w.start.from === 'routine' ? w.start.routineId ?? null : 'plan';
}

/** The person's own changes in one workout. Older workouts only tell additions; removals and swaps are not known there. */
function ownChanges(w: LoggedWorkout): Change[] {
  const done = doneIds(w);
  const rows = rowsOf(w);
  const added = (known: ReadonlySet<string>, skip: (e: Row) => boolean): Change[] =>
    [...done].filter((id) => !known.has(id) && rows.every((e) => e.exerciseId !== id || (!e.swappedIn && !skip(e)))).map((to) => ({ op: 'add', to }));
  if (!w.start) return added(new Set(), planned);
  const start = new Set(w.start.ids);
  // A → B → C is one swap, A → C; back to A is none.
  const swaps = new Map<string, string>();
  for (const s of w.swaps ?? []) {
    const from = [...swaps].find(([, to]) => to === s.from)?.[0] ?? s.from;
    if (from === s.to) swaps.delete(from); else swaps.set(from, s.to);
  }
  const swapped = [...swaps].filter(([from, to]) => start.has(from) && !start.has(to) && done.has(to) && !done.has(from));
  const present = new Set(rows.map((e) => e.exerciseId));
  const removed = [...new Set(w.removed ?? [])].filter((id) => start.has(id) && !present.has(id) && !swaps.has(id));
  return [
    ...added(new Set([...start, ...swaps.values()]), () => false),
    ...swapped.map(([from, to]): Change => ({ op: 'swap', from, to })),
    ...removed.map((from): Change => ({ op: 'remove', from })),
  ];
}

/**
 * The exercises the person chose for Bo's plan themselves, added or swapped in: the same choice counts whatever it replaced.
 * An older workout does not say who swapped, so its swaps count only without any coach change in it.
 */
function picks(w: LoggedWorkout): Change[] {
  const own = ownChanges(w).flatMap((c) => ('to' in c ? [c.to] : []));
  const old = w.start || w.changes?.length ? [] : rowsOf(w).filter((e) => e.swappedIn && !planned(e) && doneSets(e).length > 0).map((e) => e.exerciseId);
  return [...new Set([...own, ...old])].map((to) => ({ op: 'add', to }));
}
/** What counts as repeated: for Bo's plan the exercise chosen, for a routine the exact change. */
const changesFor = (w: LoggedWorkout, target: string): Change[] =>
  target === 'plan' ? [...ownChanges(w).filter((c) => c.op !== 'add'), ...picks(w)] : ownChanges(w);

const similarity = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  const both = [...a].filter((x) => b.has(x)).length;
  return both === 0 ? 0 : both / (a.size + b.size - both);
};
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : (s[Math.floor((s.length - 1) / 2)]! + s[Math.ceil((s.length - 1) / 2)]!) / 2;
};
const workSets = (e: LoggedExercise): number => doneSets(e).filter((s) => s.type !== 'warmup').length;
/** A routine exercise without weights or reps: the start fills them from the history. */
const fresh = (templateId: string, title: string, sets: number): GymExercise =>
  ({ templateId, title, restS: null, supersetId: null, notes: '', sets: Array.from({ length: Math.max(1, Math.floor(sets)) }, () => ({ type: 'normal' as const, weightKg: null, reps: null })) });
/** The exercise with the usual number of done work sets of the workouts that have it. */
function usual(id: string, workouts: readonly LoggedWorkout[]): GymExercise {
  const mine = workouts.map((w) => rowsOf(w).filter((e) => e.exerciseId === id)).filter((es) => es.length > 0);
  return fresh(id, mine[0]?.[0]?.title ?? id, median(mine.map((es) => es.reduce((n, e) => n + workSets(e), 0)).filter((n) => n > 0)));
}

const times = (n: number): string => (n === 2 ? 'zweimal' : n === 3 ? 'dreimal' : `${n}-mal`);
const idFor = (signature: string): string => `habit-${titleHash(signature)}`;

export type HabitInput = {
  /** The workout whose summary shows. Only a suggestion it is part of is made. */
  workout: LoggedWorkout;
  workouts: readonly LoggedWorkout[];
  /** All records of these kinds, deleted ones included: a deleted routine or rule is never made again. */
  routines: readonly TrackedRecord[]; rules: readonly TrackedRecord[]; habits: readonly TrackedRecord[]; blocks: readonly TrackedRecord[]; complaints: readonly TrackedRecord[];
  catalog: readonly Exercise[]; excluded: ReadonlySet<string>; experience?: Experience;
  /** YYYY-MM-DD */
  today: string;
};

/**
 * At most one suggestion for this workout, or null: none while a section runs (its core exercises win), after an answer for this
 * workout, or when the suggestion breaks a rule. A repeated change comes before a new routine, the newest habit first.
 */
export function suggestHabit(i: HabitInput): HabitSuggestion | null {
  const me = i.workout;
  if (me.endMs === null || me.source !== 'pandafit' || activeBlock(i.blocks, i.today) || answerFor(i.habits, me.id)) return null;
  const since = me.endMs - ruleNumber('habit.window-days') * DAY_MS;
  const earlier = onePerSession(dedupeSessions([...i.workouts]))
    .filter((w) => w.source === 'pandafit' && w.id !== me.id && w.keptCopyOf !== me.id && w.endMs !== null && w.endMs >= since && w.endMs <= me.endMs!);
  const legsHurt = i.complaints.some((r) => {
    const b = r.body as { text?: unknown; status?: unknown } | null;
    return !r.deleted && typeof b?.text === 'string' && b.status !== 'over' && LEG_COMPLAINT.test(b.text);
  });
  /** An exercise that may be suggested as something new. */
  const mayAdd = (id: string, title: string): boolean => {
    if (isExcluded({ templateId: id, title }, i.excluded, i.catalog)) return false;
    return !legsHurt || !LEG_MUSCLES.includes(resolveCatalogEntry({ templateId: id, title }, i.catalog)?.primaryMuscle ?? '');
  };
  return changeSuggestion(i, earlier, mayAdd) ?? newRoutine(i, earlier);
}

const liveRoutines = (records: readonly TrackedRecord[]) => records.filter((r) => !r.deleted && isWorkout(r.body)).map((r) => ({ id: r.id, body: r.body as GymWorkout }));

function changeSuggestion(i: HabitInput, earlier: LoggedWorkout[], mayAdd: (id: string, title: string) => boolean): HabitSuggestion | null {
  const me = i.workout;
  const target = targetOf(me);
  if (!target) return null;
  const same = earlier.filter((w) => targetOf(w) === target).map((w) => ({ w, keys: new Set(changesFor(w, target).map(keyOf)) }));
  // The exact swap says more than the exercise alone.
  const order = { swap: 0, add: 1, remove: 2 };
  const candidates = changesFor(me, target)
    .map((c) => ({ c, seen: same.filter((s) => s.keys.has(keyOf(c))).map((s) => s.w) }))
    .filter((x) => x.seen.length + 1 >= ruleNumber('habit.change-repeats'))
    .sort((a, b) => (b.seen[0]?.endMs ?? 0) - (a.seen[0]?.endMs ?? 0) || order[a.c.op] - order[b.c.op] || keyOf(a.c).localeCompare(keyOf(b.c)));
  const titleOf = (id: string): string =>
    [me, ...earlier].flatMap(rowsOf).find((e) => e.exerciseId === id)?.title ?? i.catalog.find((e) => e.id === id)?.title ?? id;
  const answered = new Set(i.habits.map((r) => r.id));
  for (const { c, seen } of candidates) {
    const id = idFor(target === 'plan' ? `wish|${keyOf(c)}` : `adjust|${target}|${keyOf(c)}`);
    if (answered.has(id)) continue;
    // Answered as a swap: the same exercise is not asked about again.
    if (target === 'plan' && c.op === 'add' && ownChanges(me).some((x) => x.op === 'swap' && x.to === c.to && answered.has(idFor(`wish|${keyOf(x)}`)))) continue;
    const to = 'to' in c ? { id: c.to, title: titleOf(c.to) } : null;
    const from = 'from' in c ? { id: c.from, title: titleOf(c.from) } : null;
    if (to && !mayAdd(to.id, to.title)) continue;
    const n = times(seen.length + 1);
    const added = c.op === 'add' && [me, ...seen].every((w) => ownChanges(w).some((x) => keyOf(x) === keyOf(c)));
    const said = c.op === 'add' ? `Du hast zuletzt ${n} ${to!.title} ${added ? 'ergänzt' : 'selbst ausgesucht'}.` : c.op === 'swap' ? `Du hast zuletzt ${n} ${from!.title} gegen ${to!.title} getauscht.` : `Du hast zuletzt ${n} ${from!.title} entfernt.`;
    if (target === 'plan') {
      // Leaving something out of Bo's plan stays between the person and the chat.
      if (c.op === 'remove') continue;
      const rid = ruleId(id);
      if (i.rules.some((r) => r.id === rid)) continue;
      const wish = (c.op === 'add' ? `Gern öfter einplanen: ${to!.title}` : `Lieber ${to!.title} statt ${from!.title}`).slice(0, RULE_TEXT_MAX);
      return { kind: 'wish', id, ids: [], ruleId: rid, wish, text: `${said} ${c.op === 'add' ? 'Soll Bo das öfter einplanen?' : `Soll Bo künftig lieber ${to!.title} planen?`}` };
    }
    const routine = liveRoutines(i.routines).find((r) => r.id === target);
    if (!routine) continue;
    const have = routine.body.exercises;
    const at = from ? have.findIndex((e) => e.templateId === from.id) : -1;
    if ((from && at < 0) || (to && have.some((e) => e.templateId === to.id)) || (c.op === 'remove' && have.length < 2)) continue;
    const exercises = c.op === 'add' ? [...have, usual(to!.id, [me, ...seen])]
      : c.op === 'swap' ? have.map((e, k) => (k === at ? { ...fresh(to!.id, to!.title, e.sets.length), supersetId: e.supersetId } : e))
        : tidyGroups(have.filter((_, k) => k !== at));
    if (to && !withinStableLimits(exercises, i)) continue;
    const name = routine.body.name;
    const ask = c.op === 'add' ? `Soll das in deine Routine „${name}“?` : c.op === 'swap' ? `Soll ich das in deiner Routine „${name}“ ändern?` : `Soll ich die Übung aus deiner Routine „${name}“ nehmen?`;
    return { kind: 'adjust', id, ids: [], routineId: routine.id, before: routine.body, after: { ...routine.body, exercises }, text: `${said} ${ask}` };
  }
  return null;
}

function newRoutine(i: HabitInput, earlier: LoggedWorkout[]): HabitSuggestion | null {
  const me = i.workout;
  if (!startedFree(me)) return null;
  const like = ruleNumber('habit.similarity');
  const mine = doneIds(me);
  const cluster = [me, ...earlier.filter((w) => startedFree(w) && similarity(doneIds(w), mine) >= like)];
  if (cluster.length < ruleNumber('habit.routine-sessions')) return null;
  const count = new Map<string, number>();
  for (const w of cluster) for (const id of doneIds(w)) count.set(id, (count.get(id) ?? 0) + 1);
  // In the order of this workout, then of the earlier ones.
  const exercises = [...count].filter(([, n]) => n > cluster.length / 2).map(([id]) => usual(id, cluster));
  if (exercises.length < 2) return null;
  const ids = exercises.map((e) => e.templateId).sort();
  const set = new Set(ids);
  const id = idFor(`new|${ids.join('|')}`);
  const routineId = `routine-${id}`;
  if (i.routines.some((r) => r.id === routineId) || liveRoutines(i.routines).some((r) => similarity(new Set(r.body.exercises.map((e) => e.templateId)), set) >= like)) return null;
  const asked = i.habits.some((r) => { const b = r.deleted ? null : readHabit(r.body); return r.id === id || (b?.kind === 'new' && similarity(new Set(b.ids), set) >= like); });
  if (asked) return null;
  if (exercises.some((e) => isExcluded(e, i.excluded, i.catalog)) || !withinStableLimits(exercises, i)) return null;
  const names = new Set(liveRoutines(i.routines).map((r) => r.body.name));
  let name = 'Meine Routine';
  for (let k = 2; names.has(name); k++) name = `Meine Routine ${k}`;
  return { kind: 'new', id, ids, routineId, routine: { name, exercises }, text: `Du hast zuletzt ${times(cluster.length)} ein ähnliches Training gemacht. Soll ich daraus eine Routine speichern?` };
}

/** The person's routines as a short hint for Bo: newest first, without excluded exercises. */
export function routineHints(records: readonly TrackedRecord[], catalog: readonly Exercise[], excluded: ReadonlySet<string>, links?: Readonly<Record<string, string>>): { name: string; uebungen: string[] }[] {
  return records.filter((r) => !r.deleted && isWorkout(r.body))
    .sort((a, b) => b.updatedMs - a.updatedMs || (a.id < b.id ? -1 : 1))
    .map((r) => {
      const w = r.body as GymWorkout;
      return { name: w.name, uebungen: w.exercises.filter((e) => !isExcluded(e, excluded, catalog, links)).map((e) => e.title) };
    })
    .filter((r) => r.uebungen.length > 0)
    .slice(0, ruleNumber('habit.prompt-routines'));
}
