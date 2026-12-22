import { describe, expect, it } from 'vitest';
import { EXERCISES } from '../../src/shared/exercises';
import { readHabit, routineHints, suggestHabit, type HabitInput } from '../../src/shared/gym/habits';
import type { LoggedExercise, LoggedWorkout, TrackedRecord, WorkoutStart } from '../../src/shared/records';
import { buildGymPrompt } from '../../src/coach/gym/prompt';
import { initialGymState } from '../../src/coach/gym/state';
import { validBody } from '../../src/web/validate';
import { exercise, free, habitDay, record, routine, T0, workout } from '../support/habit-data';

const ROW = 'pf-seated-row-cable', PRESS = 'pf-bench-press', FLY = 'pf-pec-deck', PUSH = 'pf-triceps-pushdown', LAT = 'pf-lat-pulldown';

const input = (workouts: LoggedWorkout[], patch: Partial<HabitInput> = {}): HabitInput => ({
  workout: workouts[workouts.length - 1]!, workouts, routines: [], rules: [], habits: [], blocks: [], complaints: [],
  catalog: EXERCISES, excluded: new Set(), today: '2026-11-30', ...patch,
});

describe('a new routine from similar free workouts', () => {
  const three = [free('a', 1, [PRESS, ROW, LAT]), free('b', 4, [PRESS, ROW, LAT, PUSH]), free('c', 8, [PRESS, ROW, LAT])];

  it('suggests the majority exercises with the median set count and no weights', () => {
    const s = suggestHabit(input(three))!;
    expect(s.kind).toBe('new');
    if (s.kind !== 'new') return;
    expect(s.routine.exercises.map((e) => e.templateId)).toEqual([PRESS, ROW, LAT]);
    expect(s.routine.exercises[0]!.sets).toEqual(Array(3).fill({ type: 'normal', weightKg: null, reps: null }));
    expect(s.text).toBe('Du hast zuletzt dreimal ein ähnliches Training gemacht. Soll ich daraus eine Routine speichern?');
    expect(suggestHabit(input([...three]))).toEqual(s);
  });

  it('stays quiet below the threshold, outside the window and with different workouts', () => {
    expect(suggestHabit(input(three.slice(1)))).toBeNull();
    expect(suggestHabit(input([free('a', -50, [PRESS, ROW, LAT]), ...three.slice(1)]))).toBeNull();
    expect(suggestHabit(input([free('a', 1, [LAT, FLY]), ...three.slice(1)]))).toBeNull();
  });

  it('counts only starts of the person: neither Bo\'s plan nor a routine', () => {
    const plan = three.map((w) => ({ ...w, start: { from: 'plan' as const, ids: [PRESS, ROW, LAT] } }));
    expect(suggestHabit(input(plan))).toBeNull();
  });

  it('counts old workouts only when nothing in them came from a plan', () => {
    const old = three.map(({ start: _s, ...w }) => w);
    expect(suggestHabit(input(old))?.kind).toBe('new');
    const planned = old.map((w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, plannedKg: null })) })) }));
    expect(suggestHabit(input(planned))).toBeNull();
  });

  it('is not made when a routine covers it, an exercise is excluded or a section runs', () => {
    expect(suggestHabit(input(three, { routines: [routine('r1', 'Oberkörper', [PRESS, ROW, LAT])] }))).toBeNull();
    expect(suggestHabit(input(three, { excluded: new Set([ROW]) }))).toBeNull();
    const block = record('block', 'block-1', { state: 'active', templates: [{ name: 'A', core: [PRESS, ROW, LAT] }], rhythm: Array.from({ length: 7 }, (_, i) => (i === 0 ? { sport: 'gym', hardness: 'moderate', template: 0 } : { sport: 'rest', hardness: 'easy' })), start: '2026-11-02', end: '2026-12-27', atMs: T0 });
    expect(validBody('block', block.body)).toBe(true);
    expect(suggestHabit(input(three, { blocks: [block] }))).toBeNull();
  });

  it('remembers a no, also for a near twin, but asks about something clearly different', () => {
    const s = suggestHabit(input(three))!;
    const no = record('habit', s.id, { state: 'declined', kind: 'new', text: s.text, ids: s.ids, workoutId: 'c', atMs: T0 });
    expect(validBody('habit', no.body)).toBe(true);
    expect(suggestHabit(input([...three, free('d', 11, [PRESS, ROW, LAT])], { habits: [no] }))).toBeNull();
    const other = [free('e', 12, [PUSH, FLY]), free('f', 15, [PUSH, FLY]), free('g', 18, [PUSH, FLY])];
    expect(suggestHabit(input([...three, ...other], { habits: [no] }))?.kind).toBe('new');
  });
});

describe('the same change made twice', () => {
  const planStart = (ids: string[]): WorkoutStart => ({ from: 'plan', ids });
  const routineStart = (ids: string[]): WorkoutStart => ({ from: 'routine', routineId: 'r1', ids });
  const mine = routine('r1', 'Oberkörper', [PRESS, FLY]);

  it('counts the exercise chosen for Bo\'s plan, whatever it replaced, also in older workouts without a coach change', () => {
    const swapDay = (id: string, day: number, from: string): LoggedWorkout => ({ ...habitDay(id, day, planStart([PRESS, from]), [PRESS, ROW]), swaps: [{ from, to: ROW }] });
    const s = suggestHabit(input([swapDay('a', 1, LAT), swapDay('b', 4, FLY)]))!;
    expect(s).toMatchObject({ kind: 'wish', wish: expect.stringContaining('Gern öfter einplanen') });
    expect(s.text).toContain('zweimal');
    expect(s.text).toContain('selbst ausgesucht');
    const old = (id: string, day: number, patch: Partial<LoggedWorkout> = {}): LoggedWorkout => {
      const press = exercise(PRESS);
      return workout(id, day, [{ ...press, sets: press.sets.map((x) => ({ ...x, plannedKg: 40 })) }, { ...exercise(ROW), swappedIn: true } as LoggedExercise], patch);
    };
    expect(suggestHabit(input([old('a', 1), old('b', 4)]))?.kind).toBe('wish');
    const coach = { changes: [{ id: 'c', atMs: T0, prior: [], pos: [], after: [] }] };
    expect(suggestHabit(input([old('a', 1, coach), old('b', 4)]))).toBeNull();
  });

  it('adds an exercise to the routine it was added to, only from the second time', () => {
    const ws = [habitDay('a', 1, routineStart([PRESS, FLY]), [PRESS, FLY, ROW]), habitDay('b', 4, routineStart([PRESS, FLY]), [PRESS, FLY, ROW])];
    expect(suggestHabit(input(ws.slice(1), { routines: [mine] }))).toBeNull();
    const s = suggestHabit(input(ws, { routines: [mine] }))!;
    expect(s.kind).toBe('adjust');
    if (s.kind !== 'adjust') return;
    expect(s.after.exercises.map((e) => e.templateId)).toEqual([PRESS, FLY, ROW]);
    expect(s.text).toBe('Du hast zuletzt zweimal Rudern am Kabel sitzend ergänzt. Soll das in deine Routine „Oberkörper“?');
  });

  it('offers an addition to Bo\'s plan as a wish', () => {
    const ws = ['a', 'b'].map((id, i) => habitDay(id, 1 + i * 3, planStart([PRESS]), [PRESS, ROW]));
    const s = suggestHabit(input(ws))!;
    expect(s.kind).toBe('wish');
    expect(s.kind === 'wish' && s.wish).toBe('Gern öfter einplanen: Rudern am Kabel sitzend');
  });

  it('reads an old workout: an exercise without planned weights was added by hand', () => {
    const old = (id: string, day: number) => {
      const w = workout(id, day, [{ ...exercise(PRESS), sets: exercise(PRESS).sets.map((s) => ({ ...s, plannedKg: 40 })) }, exercise(ROW)]);
      return w;
    };
    expect(suggestHabit(input([old('a', 1), old('b', 4)]))?.kind).toBe('wish');
  });

  it('never takes Bo\'s plan, an open added set or a skipped exercise for a habit', () => {
    const asPlanned = ['a', 'b'].map((id, i) => habitDay(id, 1 + i * 3, planStart([PRESS, ROW]), [PRESS, ROW]));
    expect(suggestHabit(input(asPlanned))).toBeNull();
    const notDone = ['a', 'b'].map((id, i) => workout(id, 1 + i * 3, [exercise(PRESS), exercise(ROW, { done: false })], { start: planStart([PRESS]) }));
    expect(suggestHabit(input(notDone))).toBeNull();
    const skipped = ['a', 'b'].map((id, i) => workout(id, 1 + i * 3, [exercise(PRESS), exercise(FLY, { done: false })], { start: routineStart([PRESS, FLY]) }));
    expect(suggestHabit(input(skipped, { routines: [mine] }))).toBeNull();
  });

  it('takes an explicit removal out of a routine, but says nothing about one from Bo\'s plan', () => {
    const gone = (start: WorkoutStart) => ['a', 'b'].map((id, i) => workout(id, 1 + i * 3, [exercise(PRESS)], { start, removed: [FLY] }));
    const s = suggestHabit(input(gone(routineStart([PRESS, FLY])), { routines: [mine] }))!;
    expect(s.kind === 'adjust' && s.after.exercises.map((e) => e.templateId)).toEqual([PRESS]);
    expect(suggestHabit(input(gone(planStart([PRESS, FLY]))))).toBeNull();
  });

  it('knows a swap, in the routine and as a wish', () => {
    const swapped = (start: WorkoutStart) => ['a', 'b'].map((id, i) => workout(id, 1 + i * 3, [exercise(PRESS), { ...exercise(PUSH), swappedIn: true } as LoggedExercise], { start, swaps: [{ from: FLY, to: LAT }, { from: LAT, to: PUSH }] }));
    const s = suggestHabit(input(swapped(routineStart([PRESS, FLY])), { routines: [mine] }))!;
    expect(s.kind === 'adjust' && s.after.exercises.map((e) => e.templateId)).toEqual([PRESS, PUSH]);
    const w = suggestHabit(input(swapped(planStart([PRESS, FLY]))))!;
    expect(w.kind === 'wish' && w.wish).toBe('Lieber Trizepsdrücken am Kabel statt Butterfly');
  });

  it('keeps to exclusions, open leg complaints and existing wishes', () => {
    const ws = ['a', 'b'].map((id, i) => habitDay(id, 1 + i * 3, planStart([PRESS]), [PRESS, 'pf-leg-press']));
    const s = suggestHabit(input(ws))!;
    expect(s.kind).toBe('wish');
    expect(suggestHabit(input(ws, { excluded: new Set(['pf-leg-press']) }))).toBeNull();
    const knee = record('complaint', 'k', { text: 'Knie zwickt', status: 'active', atMs: T0 });
    expect(suggestHabit(input(ws, { complaints: [knee] }))).toBeNull();
    expect(s.kind === 'wish' && suggestHabit(input(ws, { rules: [{ ...record('rule', s.ruleId, {}), deleted: true }] }))).toBeNull();
  });

  it('asks only once per workout', () => {
    const ws = ['a', 'b'].map((id, i) => habitDay(id, 1 + i * 3, planStart([PRESS]), [PRESS, ROW, PUSH]));
    const s = suggestHabit(input(ws))!;
    const no = record('habit', s.id, { state: 'declined', kind: 'wish', text: s.text, ids: [], workoutId: 'b', atMs: T0 });
    expect(suggestHabit(input(ws, { habits: [no] }))).toBeNull();
    const later = habitDay('c', 8, planStart([PRESS]), [PRESS, ROW, PUSH]);
    const next = suggestHabit(input([...ws, later], { habits: [no] }))!;
    expect(next.id).not.toBe(s.id);
  });
});

it('gives Bo at most four routines, newest first, without excluded exercises', () => {
  const list: TrackedRecord[] = Array.from({ length: 6 }, (_, i) => ({ ...routine(`r${i}`, `R${i}`, [PRESS, FLY]), updatedMs: i }));
  const hints = routineHints(list, EXERCISES, new Set([FLY]));
  expect(hints.map((h) => h.name)).toEqual(['R5', 'R4', 'R3', 'R2']);
  expect(hints[0]!.uebungen).toEqual(['Bankdrücken']);
});

it('rejects a broken habit body', () => {
  expect(readHabit({ state: 'taken' })).toBeNull();
});

it('puts the routines into the gym prompt as a hint, not as a duty', () => {
  const base = { state: initialGymState('p'), workouts: [], templates: [], nowMs: T0, summaries: [], complaints: [], previous: null, wantNote: false };
  const p = buildGymPrompt({ ...base, routines: routineHints([routine('r1', 'Oberkörper', [PRESS])], EXERCISES, new Set()) });
  expect(p).toContain('<routinen-nur-daten>\n[{"name":"Oberkörper","uebungen":["Bankdrücken"]}]');
  expect(p).toContain('Das ist ein Hinweis, keine Pflicht');
  expect(buildGymPrompt(base)).not.toContain('routinen-nur-daten');
});
