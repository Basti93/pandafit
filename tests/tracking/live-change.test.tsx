// @vitest-environment jsdom
// Changing the running workout without disturbing it: the superset switcher, "⋯" under Danach, and "Rückgängig".
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { LoggedExercise, LoggedWorkout } from '../../src/shared/records';
import { confirmSet, ensureIds, removeExercise, restoreExercise, swapExercise, type TrackedWorkout } from '../../src/tracking/session';
import { makeNext } from '../../src/tracking/ui/workout/live-view';
import { EXERCISES } from '../../src/shared/exercises';
import { WorkoutScreen } from '../../src/tracking/ui/WorkoutScreen';
import { fakePort } from './fake-port';
import { bodyOf, doneNow, ids, open2, rec, set } from './live-helpers';

afterEach(cleanup);
afterEach(() => localStorage.clear());

const ex = (exerciseId: string, title: string, supersetId: number | null, done: number, open: number): LoggedExercise =>
  ({ exerciseId, title, supersetId, notes: '', sets: [...Array.from({ length: done }, (_, i) => set(40, 8, 10 + i)), ...Array.from({ length: open }, () => set(40, 8, null))] });
const bench = (s: number | null, done: number, open: number) => ex('pf-bench-press', 'Bankdrücken', s, done, open);
const row = (s: number | null, done: number, open: number) => ex('pf-seated-row-cable', 'Rudern', s, done, open);
const squat = (s: number | null, done: number, open: number) => ex('pf-squat', 'Kniebeuge', s, done, open);
const workout = (...exercises: LoggedExercise[]): LoggedWorkout => ({ ...open2(), exercises });
const tracked = (...exercises: LoggedExercise[]): TrackedWorkout => ensureIds(workout(...exercises));
const titles = (w: { exercises: { title: string }[] }) => w.exercises.map((e) => e.title);
const rid = (w: TrackedWorkout, title: string) => w.exercises.find((e) => e.title === title)!.rid;
const press = EXERCISES.find((e) => e.id === 'pf-leg-press')!;

describe('restoreExercise', () => {
  it('brings a removed exercise back at its place, with the superset the removal dissolved', () => {
    const before = tracked(bench(null, 0, 1), row(3, 0, 2), squat(3, 0, 2));
    const after = removeExercise(before, rid(before, 'Rudern'));
    expect(after.exercises[1]!.supersetId).toBeNull();
    const back = restoreExercise(after, before, rid(before, 'Rudern'));
    expect(back.exercises).toEqual(before.exercises);
  });

  it('keeps sets confirmed on other exercises in the meantime', () => {
    const before = tracked(bench(null, 0, 2), row(null, 0, 2));
    const gone = removeExercise(before, rid(before, 'Rudern'));
    const e = gone.exercises[0]!;
    const back = restoreExercise(confirmSet(gone, e.rid, e.sets[0]!.rid, 500), before, rid(before, 'Rudern'));
    expect(titles(back)).toEqual(['Bankdrücken', 'Rudern']);
    expect(back.exercises[0]!.sets[0]!.doneMs).toBe(500);
  });

  it('takes a swap back without losing or doubling the done sets', () => {
    const before = tracked(bench(null, 0, 1), row(null, 2, 1));
    const old = rid(before, 'Rudern');
    const after = swapExercise(before, old, press, []);
    expect(after.exercises).toHaveLength(3);
    const fresh = after.exercises.find((e) => e.title === press.title)!.rid;
    const back = restoreExercise(after, before, old, fresh);
    expect(back.exercises).toEqual(before.exercises);
  });

  it('takes a swap inside a superset back', () => {
    const before = tracked(bench(1, 1, 1), row(1, 1, 1), squat(null, 0, 1));
    const old = rid(before, 'Rudern');
    const after = swapExercise(before, old, press, []);
    const back = restoreExercise(after, before, old, after.exercises.find((e) => e.title === press.title)!.rid);
    expect(back.exercises).toEqual(before.exercises);
  });

  it('never drops a set done on the new exercise', () => {
    const before = tracked(row(null, 0, 2));
    const old = rid(before, 'Rudern');
    let after = swapExercise(before, old, press, []);
    const fresh = after.exercises[0]!;
    after = confirmSet(after, fresh.rid, fresh.sets[0]!.rid, 900);
    const back = restoreExercise(after, before, old, fresh.rid);
    expect(titles(back)).toEqual(['Rudern', press.title]);
    expect(back.exercises[1]!.sets.map((s) => s.doneMs)).toEqual([900]);
  });
});

describe('makeNext', () => {
  it('lands directly behind the exercise in progress', () => {
    const w = tracked(bench(null, 1, 1), row(null, 0, 2), squat(null, 0, 2));
    const r = rid(w, 'Bankdrücken');
    expect(titles(makeNext(w, rid(w, 'Kniebeuge'), r, r))).toEqual(['Bankdrücken', 'Kniebeuge', 'Rudern']);
  });

  it('keeps an exercise trained ahead in front, so the chosen one really is next', () => {
    const w = tracked(bench(null, 0, 2), row(null, 1, 1), squat(null, 0, 2));
    expect(titles(makeNext(w, rid(w, 'Kniebeuge'), rid(w, 'Rudern'), rid(w, 'Bankdrücken')))).toEqual(['Rudern', 'Kniebeuge', 'Bankdrücken']);
  });

  it('becomes the current one when nothing is in progress', () => {
    const w = tracked(bench(null, 0, 2), row(null, 0, 2));
    const r = rid(w, 'Bankdrücken');
    expect(titles(makeNext(w, rid(w, 'Rudern'), r, r))).toEqual(['Rudern', 'Bankdrücken']);
  });

  it('changes nothing for the focus, the one already next and a finished one', () => {
    const w = tracked(bench(null, 1, 1), row(null, 0, 2), squat(null, 2, 0));
    const r = rid(w, 'Bankdrücken');
    for (const t of ['Bankdrücken', 'Rudern', 'Kniebeuge']) expect(makeNext(w, rid(w, t), r, r)).toBe(w);
  });
});

const show = async (w: LoggedWorkout) => {
  const f = fakePort([rec(w)]);
  render(<WorkoutScreen port={f.port} {...ids} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Weitermachen' }));
  return f;
};
const body = (m: Parameters<typeof bodyOf>[0]) => bodyOf(m, 'workout:open1') as TrackedWorkout;
const focused = () => screen.getByRole('button', { name: 'Satz geschafft' }).closest('[aria-label]')!.getAttribute('aria-label');
const openMenu = (title: string) => fireEvent.click(screen.getByRole('button', { name: `Menü ${title}` }));
const item = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const later = () => new Promise((r) => setTimeout(r, 750));

describe('the superset switcher', () => {
  it('shows the partner without moving the order or the rest, and the rounds go on from there', async () => {
    const { map } = await show(workout(bench(1, 0, 2), row(1, 0, 2)));
    const supers = () => within(screen.getByRole('group', { name: 'Übungen im Supersatz' }));
    fireEvent.click(supers().getByRole('button', { name: /^Rudern/ }));
    expect(focused()).toBe('Rudern');
    expect(supers().getByRole('button', { name: /^Rudern/, pressed: true })).toBeTruthy();
    doneNow(); // B1 first
    await waitFor(() => expect(body(map).exercises[1]!.sets[0]!.doneMs).toBe(100_000));
    expect(titles(body(map))).toEqual(['Bankdrücken', 'Rudern']);
    await waitFor(() => expect(focused()).toBe('Bankdrücken'));
  });
});

describe('changing another exercise', () => {
  const three = () => workout(bench(null, 1, 2), row(null, 0, 2), squat(null, 0, 2));

  it('has "⋯" on every row under Danach, per exercise in a superset, and it does not open the row', async () => {
    await show(workout(bench(null, 0, 1), row(2, 0, 2), squat(2, 0, 2)));
    openMenu('Kniebeuge');
    expect(screen.getByRole('dialog', { name: 'Kniebeuge' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Rudern/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Menü Rudern' })).toBeTruthy();
  });

  it('removes at once, keeps the focus and takes it back', async () => {
    const { map } = await show(three());
    openMenu('Rudern');
    item('Entfernen');
    await waitFor(() => expect(titles(body(map))).toEqual(['Bankdrücken', 'Kniebeuge']));
    expect(focused()).toBe('Bankdrücken');
    expect(screen.getByRole('status').textContent).toContain('Du hast Rudern entfernt.');
    item('Rückgängig');
    await waitFor(() => expect(titles(body(map))).toEqual(['Bankdrücken', 'Rudern', 'Kniebeuge']));
    expect(screen.queryByRole('button', { name: 'Rückgängig' })).toBeNull();
    expect(focused()).toBe('Bankdrücken');
  });

  it('ends the offer with the next confirmed set', async () => {
    await show(three());
    openMenu('Rudern');
    item('Entfernen');
    await screen.findByRole('button', { name: 'Rückgängig' });
    await later();
    doneNow();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Rückgängig' })).toBeNull());
  });

  it('keeps a focus that was trained ahead, and the running rest, when the current exercise goes', async () => {
    const { map } = await show(three());
    fireEvent.click(screen.getByRole('button', { name: /^Kniebeuge/ }));
    item('Jetzt diese Übung machen');
    await waitFor(() => expect(focused()).toBe('Kniebeuge'));
    doneNow();
    await waitFor(() => expect(body(map).rest).toBeTruthy());
    const rest = body(map).rest;
    openMenu('Rudern');
    item('Entfernen');
    await waitFor(() => expect(titles(body(map))).toEqual(['Kniebeuge', 'Bankdrücken']));
    expect(focused()).toBe('Kniebeuge');
    expect(body(map).rest).toEqual(rest);
  });

  it('swaps another exercise at once, keeps the focus and takes it back', async () => {
    const { map } = await show(three());
    openMenu('Rudern');
    item('Rudern tauschen');
    const picker = within(await screen.findByRole('dialog', { name: 'Übung wählen' }));
    fireEvent.change(picker.getByLabelText('Suchen'), { target: { value: press.title } });
    fireEvent.click((await picker.findAllByRole('button', { name: new RegExp(`^${press.title}`) }))[0]!);
    await waitFor(() => expect(titles(body(map))[1]).toBe(press.title));
    expect(focused()).toBe('Bankdrücken');
    expect(screen.getByRole('status').textContent).toContain(`Du hast Rudern gegen ${press.title} getauscht.`);
    item('Rückgängig');
    await waitFor(() => expect(titles(body(map))).toEqual(['Bankdrücken', 'Rudern', 'Kniebeuge']));
    expect(focused()).toBe('Bankdrücken');
  });

  it('"Als Nächstes machen" lands behind the exercise in progress and leaves the focus there', async () => {
    const { map } = await show(three());
    openMenu('Kniebeuge');
    item('Als Nächstes machen');
    await waitFor(() => expect(titles(body(map))).toEqual(['Bankdrücken', 'Kniebeuge', 'Rudern']));
    expect(focused()).toBe('Bankdrücken');
    openMenu('Kniebeuge');
    expect(screen.queryByRole('button', { name: 'Als Nächstes machen' })).toBeNull(); // already next
  });

  it('"Sätze bearbeiten" and "Notiz" work on the other exercise without moving the focus', async () => {
    const { map } = await show(three());
    openMenu('Rudern');
    item('Notiz hinzufügen Rudern');
    const sheet = within(await screen.findByRole('dialog', { name: 'Rudern' }));
    const note = sheet.getByLabelText('Notiz zu Rudern');
    fireEvent.change(note, { target: { value: 'Griff eng' } });
    fireEvent.blur(note);
    await later();
    fireEvent.click(sheet.getByRole('button', { name: 'Satz hinzufügen' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Satz 1 erledigt' }));
    await waitFor(() => expect(body(map).exercises[1]!.sets[0]!.doneMs).toBe(100_000));
    expect(body(map).exercises[1]!.notes).toBe('Griff eng');
    expect(body(map).exercises[1]!.sets).toHaveLength(3);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(focused()).toBe('Bankdrücken');
  });
});
