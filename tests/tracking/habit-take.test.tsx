// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EXERCISES } from '../../src/shared/exercises';
import { suggestHabit, type HabitInput } from '../../src/shared/gym/habits';
import { rulesOf } from '../../src/shared/personal';
import type { TrackedRecord } from '../../src/shared/records';
import { bodyOf } from '../../src/shared/record-bodies';
import { declineHabit, HABIT_UNDO_REFUSED, takeHabit, undoHabit } from '../../src/tracking/habit-take';
import { addExercise, finish, removeByPerson, restoreExercise, startEmpty, startFromPlan, swapByPerson } from '../../src/tracking/session';
import { HabitCard } from '../../src/tracking/ui/HabitCard';
import { free, habitDay, record, routine, T0, workout, exercise } from '../support/habit-data';
import { fakePort } from './fake-port';

afterEach(cleanup);

const PRESS = 'pf-bench-press', FLY = 'pf-pec-deck', ROW = 'pf-seated-row-cable';
const byId = (id: string) => EXERCISES.find((e) => e.id === id)!;
const three = [free('a', 1, [PRESS, ROW]), free('b', 4, [PRESS, ROW]), free('c', 8, [PRESS, ROW])];
const input = (patch: Partial<HabitInput>): HabitInput => ({ workout: three[2]!, workouts: three, routines: [], rules: [], habits: [], blocks: [], complaints: [], catalog: EXERCISES, excluded: new Set(), today: '2026-11-30', ...patch });
const live = async (port: ReturnType<typeof fakePort>['port'], kind: 'routine' | 'habit') => (await port.list(kind)).filter((r) => !r.deleted);

describe('take and undo', () => {
  it('saves a new routine once, and undo deletes it and keeps it from coming back', async () => {
    const { port } = fakePort();
    const s = suggestHabit(input({}))!;
    expect(await takeHabit(port, s, 'c', T0)).toEqual({ ok: true });
    expect((await live(port, 'routine')).map((r) => r.id)).toEqual([`routine-${s.id}`]);
    expect(await undoHabit(port, s.id, T0)).toEqual({ ok: true });
    expect(await live(port, 'routine')).toEqual([]);
    expect(suggestHabit(input({ workout: free('d', 9, [PRESS, ROW]), habits: await port.list('habit'), routines: await port.list('routine') }))).toBeNull();
  });

  it('restores an adjusted routine, and refuses when it was edited since', async () => {
    const mine = routine('r1', 'Oberkörper', [PRESS]);
    const ws = ['a', 'b'].map((id, i) => habitDay(id, 1 + i * 3, { from: 'routine', routineId: 'r1', ids: [PRESS] }, [PRESS, ROW]));
    const s = suggestHabit(input({ workout: ws[1]!, workouts: ws, routines: [mine] }))!;
    const { port } = fakePort([mine]);
    await takeHabit(port, s, 'b', T0 + 10);
    expect(bodyOf('routine', (await live(port, 'routine'))[0]!).exercises).toHaveLength(2);
    expect(await undoHabit(port, s.id, T0 + 20)).toEqual({ ok: true });
    expect((await live(port, 'routine'))[0]!.body).toEqual(mine.body);

    const second = fakePort([mine]).port;
    await takeHabit(second, s, 'b', T0 + 10);
    const changed = (await second.list('routine'))[0]!;
    await second.put({ ...changed, updatedMs: T0 + 99, body: { ...(changed.body as object), name: 'Anders' } });
    expect(await undoHabit(second, s.id, T0 + 100)).toEqual({ ok: false, reason: HABIT_UNDO_REFUSED });
  });

  it('turns an addition to Bo\'s plan into a visible wish and takes it back', async () => {
    const ws = ['a', 'b'].map((id, i) => habitDay(id, 1 + i * 3, { from: 'plan', ids: [PRESS] }, [PRESS, ROW]));
    const s = suggestHabit(input({ workout: ws[1]!, workouts: ws }))!;
    const { port } = fakePort();
    await takeHabit(port, s, 'b', T0);
    expect(rulesOf(await port.list('rule'))).toMatchObject([{ kind: 'wish', sport: 'gym', state: 'active', text: 'Gern öfter einplanen: Rudern am Kabel sitzend' }]);
    await undoHabit(port, s.id, T0);
    expect(rulesOf(await port.list('rule'))).toEqual([]);
  });

  it('stores a no as a synced record', async () => {
    const { port } = fakePort();
    await declineHabit(port, suggestHabit(input({}))!, 'c', T0);
    expect((await live(port, 'habit'))[0]!.body).toMatchObject({ state: 'declined', workoutId: 'c' });
  });
});

describe('what a workout remembers', () => {
  const plan = { name: 'Plan', exercises: [PRESS, FLY].map((id) => ({ templateId: id, title: byId(id).title, restS: null, supersetId: null, notes: '', sets: [{ type: 'normal' as const, weightKg: 40, reps: 10 }] })) };

  it('notes where it started and with which exercises, through finishing', () => {
    expect(startFromPlan(plan, [], T0, 'x').start).toEqual({ from: 'plan', ids: [PRESS, FLY] });
    expect(startFromPlan({ ...plan, routineId: 'r1' }, [], T0, 'x').start).toEqual({ from: 'routine', routineId: 'r1', ids: [PRESS, FLY] });
    const w = removeByPerson(startFromPlan(plan, [], T0, 'x'), startFromPlan(plan, [], T0, 'x').exercises[0]!.rid);
    expect(startEmpty(T0, 'y').start).toEqual({ from: 'empty', ids: [] });
    const done = finish(addExercise(w, byId(ROW), []), T0 + 1000, 'complete');
    expect(done.status === 'finished' && done.workout.start?.ids).toEqual([PRESS, FLY]);
  });

  it('forgets a removal and a swap that are taken back', () => {
    const w = startFromPlan(plan, [], T0, 'x');
    const fly = w.exercises[1]!.rid;
    const removed = removeByPerson(w, fly);
    expect(removed.removed).toEqual([FLY]);
    expect(restoreExercise(removed, w, fly).removed).toEqual([]);
    const swapped = swapByPerson(w, fly, byId(ROW), []);
    expect(swapped.swaps).toEqual([{ from: FLY, to: ROW }]);
    const fresh = swapped.exercises.find((e) => e.exerciseId === ROW)!.rid;
    expect(restoreExercise(swapped, w, fly, fresh).swaps).toEqual([]);
  });
});

describe('the card in the summary', () => {
  const rec = (w: (typeof three)[number]): TrackedRecord => record('workout', w.id, w);
  const now = () => new Date(2026, 10, 30, 12).getTime();

  it('asks, saves, and offers to take it back', async () => {
    const { port } = fakePort(three.map(rec));
    render(<HabitCard port={port} workout={three[2]!} now={now} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Übernehmen' }));
    expect(await screen.findByText(/Die Routine ist gespeichert/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
    expect(await screen.findByText('Du hast das rückgängig gemacht.')).toBeTruthy();
  });

  it('keeps a no, and shows nothing when there is no habit', async () => {
    const { port } = fakePort(three.map(rec));
    render(<HabitCard port={port} workout={three[2]!} now={now} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nein danke' }));
    expect(await screen.findByText('Du hast den Vorschlag abgelehnt.')).toBeTruthy();
    cleanup();
    const alone = workout('z', 1, [exercise(PRESS)]);
    const { container } = render(<HabitCard port={fakePort([record('workout', 'z', alone)]).port} workout={alone} now={now} />);
    await Promise.resolve();
    expect(container.textContent).toBe('');
  });
});
