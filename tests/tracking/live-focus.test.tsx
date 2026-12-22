// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { LoggedWorkout } from '../../src/shared/records';
import { WorkoutScreen } from '../../src/tracking/ui/WorkoutScreen';
import { fakePort } from './fake-port';
import { bodyOf, doneNow, ids, open2, rec, set, setsSheet } from './live-helpers';

afterEach(cleanup);
afterEach(() => localStorage.clear());

const resume = async () => fireEvent.click(await screen.findByRole('button', { name: 'Weitermachen' }));
const focusOf = (title: string) => within(screen.getByRole('region', { name: title }));
const sets = (m: Parameters<typeof bodyOf>[0], i: number) => bodyOf(m, 'workout:open1').exercises[i]!.sets;
/** Longer than the double-tap guard: the next tap is a new tap. */
const later = () => new Promise((r) => setTimeout(r, 750));
const withExercises = (exercises: LoggedWorkout['exercises']): LoggedWorkout => ({ ...open2(), exercises });

describe('the focus card', () => {
  it('the next set stands large with weight, reps and Satz geschafft; the other exercises wait quietly below', async () => {
    const { port, map } = fakePort([rec(open2())]); // Bankdrücken 2 Sätze, Rudern 3 Sätze
    render(<WorkoutScreen port={port} {...ids} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Weitermachen' }));
    const focus = screen.getByRole('region', { name: 'Bankdrücken' });
    expect(within(focus).getByText('Nächster Satz · 1 von 2')).toBeTruthy();
    expect((within(focus).getByLabelText('Gewicht Satz 1') as HTMLInputElement).value).toBe('62,5');
    expect((within(focus).getByLabelText('Wiederholungen Satz 1') as HTMLInputElement).value).toBe('8');
    fireEvent.click(within(focus).getByRole('button', { name: 'Satz geschafft' }));
    await waitFor(() => expect(bodyOf(map, 'workout:open1').exercises[0].sets[0].doneMs).not.toBeNull());
    expect(within(screen.getByRole('region', { name: 'Bankdrücken' })).getByText('Nächster Satz · 2 von 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Rudern/ }).closest('.card.soft')).toBeTruthy();
    // the second set starts fresh: empty, with the set before as its placeholder
    const w2 = focusOf('Bankdrücken').getByLabelText('Gewicht Satz 2') as HTMLInputElement;
    expect(w2.value).toBe('');
    expect(w2.placeholder).toBe('62,5');
  });

  it('a tap on a set circle opens the set table; a later set can be ticked there', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    expect(focusOf('Bankdrücken').getByRole('button', { name: 'Satz 1: dran' })).toBeTruthy();
    expect(focusOf('Bankdrücken').getByRole('button', { name: 'Satz 2: offen' })).toBeTruthy();
    const sheet = await setsSheet(2);
    expect(within(sheet).getByRole('heading', { name: 'Bankdrücken' })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Satz 2 erledigt' }));
    await waitFor(() => expect(sets(map, 0)[1]!.doneMs).toBe(100_000));
    expect(sets(map, 0)[0]!.doneMs).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(focusOf('Bankdrücken').getByRole('button', { name: 'Satz 2: geschafft' })).toBeTruthy();
  });

  it('öffnet die Sätze beim Tipp auf einen Satzpunkt bearbeitbar', async () => {
    const { port } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const sheet = await setsSheet(1);
    expect(within(sheet).getByRole('button', { name: 'Satz 1 entfernen' })).toBeTruthy();
  });

  it('fragt beim Entfernen eines erledigten Satzes nach', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const sheet = await setsSheet(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Satz 1 erledigt' }));
    await waitFor(() => expect(sets(map, 0)[0]!.doneMs).toBe(100_000));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Satz 1 entfernen' }));
    expect(await within(sheet).findByRole('button', { name: 'Ja, entfernen' })).toBeTruthy();
    expect(sets(map, 0)).toHaveLength(2);
  });

  it('hängt mit plus einen Satz an', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Satz hinzufügen Bankdrücken' }));
    await waitFor(() => expect(sets(map, 0)).toHaveLength(3));
    expect(focusOf('Bankdrücken').getByRole('button', { name: 'Satz 3: offen' })).toBeTruthy();
    await later();
    const sheet = await setsSheet(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Satz hinzufügen' }));
    await waitFor(() => expect(sets(map, 0)).toHaveLength(4));
  });

  it('in a superset the focus follows the rounds and Satz geschafft ticks only the shown set', async () => {
    const w = withExercises([
      { exerciseId: 'pf-bench-press', title: 'Bankdrücken', supersetId: 1, notes: '', sets: [set(60, 8, null), set(60, 8, null)] },
      { exerciseId: 'pf-seated-row-cable', title: 'Rudern', supersetId: 1, notes: '', sets: [set(40, 10, null), set(40, 10, null)] },
    ]);
    const { port, map } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const supers = within(focusOf('Bankdrücken').getByRole('group', { name: 'Übungen im Supersatz' }));
    expect(supers.getByRole('button', { name: /^Bankdrücken noch 2 Sätze$/, pressed: true })).toBeTruthy();
    expect(supers.getByRole('button', { name: /^Rudern noch 2 Sätze$/, pressed: false })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Danach' })).toBeNull(); // the partner is not a row under Danach
    doneNow(); // A1
    await waitFor(() => expect(sets(map, 0)[0]!.doneMs).toBe(100_000));
    expect(sets(map, 1)[0]!.doneMs).toBeNull();
    expect(await screen.findByRole('region', { name: 'Rudern' })).toBeTruthy();
    expect(focusOf('Rudern').getByText('Nächster Satz · 1 von 2')).toBeTruthy();
    await later();
    doneNow(); // B1
    await waitFor(() => expect(sets(map, 1)[0]!.doneMs).toBe(100_000));
    expect(sets(map, 0)[1]!.doneMs).toBeNull();
    expect(await screen.findByRole('region', { name: 'Bankdrücken' })).toBeTruthy();
    expect(focusOf('Bankdrücken').getByText('Nächster Satz · 2 von 2')).toBeTruthy();
    await later();
    doneNow(); // A2
    await waitFor(() => expect(sets(map, 0)[1]!.doneMs).toBe(100_000));
    expect(sets(map, 1)[1]!.doneMs).toBeNull(); // the partner stays open
  });

  it('„Supersatz mit“ closes the menu and its list in one step and the page scrolls again', async () => {
    const { port } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.click(screen.getByRole('button', { name: 'Menü Bankdrücken' }));
    fireEvent.click(screen.getByRole('button', { name: /^Supersatz mit/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Supersatz mit' })).getByRole('button', { name: 'Rudern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.style.overflow).toBe('');
  });

  it('a double tap on Satz geschafft during a slow save confirms only the shown set', async () => {
    const { port, map, state } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    state.delayMs = 40;
    const btn = screen.getByRole('button', { name: 'Satz geschafft' });
    fireEvent.click(btn); fireEvent.click(btn);
    await waitFor(() => expect(sets(map, 0)[0]!.doneMs).toBe(100_000));
    await new Promise((r) => setTimeout(r, 120));
    expect(sets(map, 0).map((s) => s.doneMs)).toEqual([100_000, null]);
  });

  it('a double tap on Satz geschafft with a fast save confirms one set; a later tap confirms the next', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    doneNow();
    await new Promise((r) => setTimeout(r, 30)); // saved, and the card already shows set 2 in the same place
    expect(focusOf('Bankdrücken').getByText('Nächster Satz · 2 von 2')).toBeTruthy();
    doneNow();
    await new Promise((r) => setTimeout(r, 30));
    expect(sets(map, 0).map((s) => s.doneMs)).toEqual([100_000, null]);
    await later();
    doneNow();
    await waitFor(() => expect(sets(map, 0).map((s) => s.doneMs)).toEqual([100_000, 100_000]));
  });

  it('finishing an exercise picked under Danach moves the focus to the next open set', async () => {
    const w = open2();
    w.exercises[1]!.sets = [set(40, 10, 5000), set(40, 10, null)];
    const { port, map } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.click(screen.getByRole('button', { name: /^Rudern/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Jetzt diese Übung machen' }));
    expect(focusOf('Rudern').getByText('Nächster Satz · 2 von 2')).toBeTruthy();
    doneNow();
    await waitFor(() => expect(sets(map, 0)[1]!.doneMs).toBe(100_000));
    expect(await screen.findByRole('region', { name: 'Bankdrücken' })).toBeTruthy();
    expect(focusOf('Bankdrücken').getByText('Nächster Satz · 1 von 2')).toBeTruthy();
    expect(screen.queryByText('Alle Sätze geschafft')).toBeNull();
  });

  it('a warm-up is circle A and comes first', async () => {
    const w = withExercises([{ exerciseId: 'pf-squat', title: 'Kniebeuge', supersetId: null, notes: '', sets: [{ ...set(20, 10, null), type: 'warmup' }, set(60, 8, null), set(60, 8, null)] }]);
    const { port, map } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const circle = focusOf('Kniebeuge').getByRole('button', { name: 'Aufwärmsatz: dran' });
    expect(circle.textContent).toBe('A');
    expect(focusOf('Kniebeuge').getByText('Aufwärmsatz')).toBeTruthy();
    expect((focusOf('Kniebeuge').getByLabelText('Gewicht Satz 1') as HTMLInputElement).value).toBe('20');
    doneNow();
    await waitFor(() => expect(sets(map, 0)[0]!.doneMs).toBe(100_000));
    expect(await screen.findByText('Nächster Satz · 1 von 2')).toBeTruthy();
    expect(focusOf('Kniebeuge').getByRole('button', { name: 'Satz 2: dran' }).textContent).toBe('1');
    expect(focusOf('Kniebeuge').getByRole('button', { name: 'Aufwärmsatz: geschafft' })).toBeTruthy();
  });

  it('erklärt beim Aufwärmen die kurzen Pausen', async () => {
    const w = withExercises([{ exerciseId: 'pf-squat', title: 'Kniebeuge', supersetId: null, notes: '', sets: [{ ...set(20, 10, null), type: 'warmup' }, set(60, 8, null)] }]);
    const { port, map } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const hint = 'Die Aufwärmsätze machst du kurz hintereinander. Vor dem ersten Arbeitssatz kommt eine richtige Pause.';
    expect(focusOf('Kniebeuge').getByText(hint)).toBeTruthy();
    doneNow();
    await waitFor(() => expect(sets(map, 0)[0]!.doneMs).toBe(100_000));
    await screen.findByText('Nächster Satz · 1 von 1');
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('bestätigt einen Satz mit einem kurzen Vibrieren, wo es geht', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    try {
      const { port, map } = fakePort([rec(open2())]);
      render(<WorkoutScreen port={port} {...ids} />);
      await resume();
      fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Satz geschafft' }));
      await waitFor(() => expect(vibrate).toHaveBeenCalledTimes(1));
      expect(vibrate.mock.calls[0]![0]).toBeLessThanOrEqual(30);
      // without vibrate (iOS): no error
      delete (navigator as unknown as { vibrate?: unknown }).vibrate;
      await later();
      fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Satz geschafft' }));
      await waitFor(() => expect(sets(map, 0)[1]!.doneMs).not.toBeNull());
    } finally {
      delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    }
  });

  it('markiert den gerade geschafften Satz', async () => {
    const { port } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    expect(focusOf('Bankdrücken').getByRole('button', { name: 'Satz 1: dran' }).className).not.toContain('tk-mark-pop');
    fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Satz geschafft' }));
    const dot = await focusOf('Bankdrücken').findByRole('button', { name: 'Satz 1: geschafft' });
    expect(dot.className).toContain('tk-mark-pop');
    expect(focusOf('Bankdrücken').getByRole('button', { name: 'Satz 2: dran' }).className).not.toContain('tk-mark-pop');
  });

  it('unreadable input blocks Satz geschafft and writes nothing', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const ok = screen.getByRole('button', { name: 'Satz geschafft' }) as HTMLButtonElement;
    const reps = focusOf('Bankdrücken').getByLabelText('Wiederholungen Satz 1');
    fireEvent.change(reps, { target: { value: 'abc' } });
    expect(ok.disabled).toBe(true);
    fireEvent.click(ok);
    fireEvent.change(reps, { target: { value: '8,5' } });
    expect(focusOf('Bankdrücken').getByText('Bitte eine ganze Zahl')).toBeTruthy();
    expect(ok.disabled).toBe(true);
    fireEvent.change(focusOf('Bankdrücken').getByLabelText('Gewicht Satz 1'), { target: { value: 'abc' } });
    fireEvent.change(reps, { target: { value: '8' } });
    expect(ok.disabled).toBe(true); // the weight is still unreadable
    await new Promise((r) => setTimeout(r, 20));
    expect(sets(map, 0)[0]).toMatchObject({ weightKg: 62.5, reps: 8, doneMs: null });
  });

  it('typing fast into a big field while saves are slow keeps every digit', async () => {
    const { port, map, state } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const f = focusOf('Bankdrücken').getByLabelText('Gewicht Satz 1') as HTMLInputElement;
    state.delayMs = 40;
    fireEvent.focus(f);
    for (const v of ['6', '65', '655']) fireEvent.change(f, { target: { value: v } });
    await new Promise((r) => setTimeout(r, 60));
    expect(state.puts.length).toBeGreaterThan(0);
    expect(f.value).toBe('655');
    await new Promise((r) => setTimeout(r, 200));
    expect(f.value).toBe('655');
    expect(sets(map, 0)[0]!.weightKg).toBe(655);
  });

  it('all sets done: no empty card, Satz hinzufügen instead; no exercise: Übung hinzufügen', async () => {
    const done = withExercises([{ exerciseId: 'pf-bench-press', title: 'Bankdrücken', supersetId: null, notes: '', sets: [set(60, 8, 5000), set(60, 8, 6000)] }]);
    const { port, map } = fakePort([rec(done)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const focus = focusOf('Bankdrücken');
    expect(focus.getByText('Alle Sätze geschafft')).toBeTruthy();
    expect(focus.getByText('Du kannst einen Satz anhängen, eine Übung hinzufügen oder das Training beenden.')).toBeTruthy(); // nothing open anywhere
    expect(focus.queryByLabelText(/^Gewicht Satz/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Satz geschafft' })).toBeNull();
    const add = focus.getByRole('button', { name: 'Satz hinzufügen' });
    fireEvent.click(add); fireEvent.click(add); // a double tap adds one set
    await waitFor(() => expect(sets(map, 0)).toHaveLength(3));
    await new Promise((r) => setTimeout(r, 30));
    expect(sets(map, 0)).toHaveLength(3);
    expect(await screen.findByText('Nächster Satz · 3 von 3')).toBeTruthy();
    cleanup();
    const empty = fakePort();
    render(<WorkoutScreen port={empty.port} {...ids} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Leeres Training starten' }));
    expect(await screen.findByText('Noch keine Übung im Training.')).toBeTruthy();
    const addEx = screen.getAllByRole('button', { name: 'Übung hinzufügen' });
    expect(addEx).toHaveLength(1);
    expect(addEx[0]!.className).toContain('primary');
    fireEvent.click(addEx[0]!);
    expect(await screen.findByLabelText('Suchen')).toBeTruthy();
  });

  it('tapping a row under Danach only expands it; the focus and the order stay', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const row = screen.getByRole('button', { name: /^Rudern/ });
    expect(row.textContent).toContain('3 Sätze');
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(screen.getByRole('button', { name: /^Rudern/ }).getAttribute('aria-expanded')).toBe('true');
    expect(focusOf('Bankdrücken').getByText('Nächster Satz · 1 von 2')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Rudern' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Rudern/ }).closest('li')!.textContent).toContain('Satz 3');
    // looking is not logging: only the focus exercise has Satz geschafft
    expect(screen.getAllByRole('button', { name: 'Satz geschafft' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Rudern/ }));
    expect(screen.getByRole('button', { name: /^Rudern/ }).getAttribute('aria-expanded')).toBe('false');
    expect(bodyOf(map, 'workout:open1').exercises.map((e) => e.title)).toEqual(['Bankdrücken', 'Rudern']);
  });

  it('at most one other exercise is expanded at a time', async () => {
    const third = { exerciseId: 'pf-squat', title: 'Kniebeuge', supersetId: null, notes: '', sets: [set(50, 5, null)] };
    const w = open2();
    const { port } = fakePort([rec({ ...w, exercises: [...w.exercises, third] })]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.click(screen.getByRole('button', { name: /^Rudern/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Kniebeuge/ }));
    expect(screen.getByRole('button', { name: /^Rudern/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /^Kniebeuge/ }).getAttribute('aria-expanded')).toBe('true');
    expect(focusOf('Bankdrücken').getByText('Nächster Satz · 1 von 2')).toBeTruthy();
  });

  it('"Jetzt diese Übung machen" makes the expanded exercise the active one and moves it to the current place', async () => {
    const { port, map } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.click(screen.getByRole('button', { name: /^Rudern/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Jetzt diese Übung machen' }));
    expect(focusOf('Rudern').getByText('Nächster Satz · 1 von 3')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Bankdrücken' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Bankdrücken/ }).textContent).toContain('2 Sätze');
    await waitFor(() => expect(bodyOf(map, 'workout:open1').exercises.map((e) => e.title)).toEqual(['Rudern', 'Bankdrücken']));
  });

  it('the effort question is its own card after the last set and thanks once', async () => {
    const plannedSet = { ...set(60, 8, null), plannedReps: 8 };
    const planned = withExercises([{ exerciseId: 'pf-bench-press', title: 'Bankdrücken', supersetId: null, notes: '', sets: [plannedSet] }]);
    const { port, map } = fakePort([rec(planned)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    const name = 'Wie liefen die letzten Wiederholungen bei Bankdrücken?';
    expect(screen.queryByRole('group', { name })).toBeNull();
    doneNow();
    const q = await screen.findByRole('group', { name });
    expect(q.closest('.card.soft')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Bankdrücken' }).contains(q)).toBe(false);
    fireEvent.click(within(q).getByRole('button', { name: 'Langsamer, aber sauber' }));
    await waitFor(() => expect(bodyOf(map, 'workout:open1').exercises[0].effort).toBe('some'));
    expect(screen.queryByRole('group', { name })).toBeNull();
    expect(screen.getByText('Danke! Das fließt in den nächsten Vorschlag ein.')).toBeTruthy();
    const sheet = await setsSheet(1);
    expect(within(sheet).getByText('Letzte Wiederholungen: Langsamer, aber sauber.')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Schließen' }));
    fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Satz hinzufügen' }));
    await waitFor(() => expect(sets(map, 0)).toHaveLength(2));
    await later();
    doneNow();
    await waitFor(() => expect(sets(map, 0)[1]!.doneMs).toBe(100_000));
    expect(screen.queryByText(/^Danke! Das fließt/)).toBeNull();
  });

  it('Anleitung and Mehr open their sheets; a note stays in the focus card', async () => {
    const w = open2();
    w.exercises[0]!.notes = 'Schulter tief';
    const { port } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    expect((focusOf('Bankdrücken').getByLabelText('Notiz zu Bankdrücken') as HTMLTextAreaElement).value).toBe('Schulter tief');
    fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Anleitung' }));
    const info = await screen.findByRole('dialog');
    expect(within(info).getByRole('note', { name: 'Anleitung Bankdrücken' })).toBeTruthy();
    fireEvent.click(within(info).getByRole('button', { name: 'Schließen' }));
    fireEvent.click(focusOf('Bankdrücken').getByRole('button', { name: 'Menü Bankdrücken' }));
    expect(screen.getByRole('list', { name: 'Menü Bankdrücken' })).toBeTruthy();
  });
});

describe('holding an exercise opens Reihenfolge with it lifted', () => {
  const down = (el: Element, y = 100) => fireEvent.pointerDown(el, { clientX: 10, clientY: y, pointerId: 1, button: 0, pointerType: 'touch' });
  const orderList = () => screen.queryByRole('list', { name: 'Reihenfolge der Übungen' });
  const start = async () => {
    const { port, map } = fakePort([rec(open2())]); // Bankdrücken (focus), Rudern (Danach)
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return map;
  };
  afterEach(() => { vi.useRealTimers(); });
  const danach = () => within(screen.getByRole('list', { name: 'Danach' })).getByRole('button', { name: /^Rudern/ });
  const title = () => focusOf('Bankdrücken').getByRole('heading', { name: 'Bankdrücken' });

  it('a long press on a row under Danach opens it; a short tap does not', async () => {
    await start();
    down(danach());
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.pointerUp(danach());
    act(() => { vi.advanceTimersByTime(600); });
    expect(orderList()).toBeNull();
    down(danach());
    act(() => { vi.advanceTimersByTime(460); });
    expect(orderList()).toBeTruthy();
    expect(within(orderList()!).getAllByRole('listitem').find((li) => li.className.includes('lifted'))?.textContent).toContain('Rudern');
  });

  it('a long press on the title of the focus exercise opens it too', async () => {
    await start();
    down(title());
    act(() => { vi.advanceTimersByTime(460); });
    expect(orderList()).toBeTruthy();
  });

  it('moving more than 8 px before the timer is a scroll, not a hold', async () => {
    await start();
    down(title());
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.pointerMove(title(), { clientX: 10, clientY: 120, pointerId: 1 });
    act(() => { vi.advanceTimersByTime(600); });
    expect(orderList()).toBeNull();
  });

  it('the same finger drags on: release higher up writes the new order', async () => {
    const map = await start();
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const i = Number((this as HTMLElement).dataset.i ?? -1);
      return { top: i * 50, height: 50, bottom: i * 50 + 50, left: 0, right: 0, width: 0, x: 0, y: i * 50, toJSON: () => ({}) };
    });
    down(danach(), 75);
    act(() => { vi.advanceTimersByTime(460); });
    const list = orderList()!;
    [...list.children].forEach((el, i) => (el as HTMLElement).setAttribute('data-i', String(i)));
    // rects are read when a drag begins: grab the grip again so they are measured with the marks
    fireEvent.pointerDown(within(list.children[1] as HTMLElement).getByText('⋮⋮'), { clientX: 10, clientY: 75, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientX: 10, clientY: 5, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 10, clientY: 5, pointerId: 1 });
    spy.mockRestore();
    vi.useRealTimers();
    await waitFor(() => expect(bodyOf(map, 'workout:open1').exercises.map((e) => e.title).join(',')).toBe('Rudern,Bankdrücken'));
  });
});

describe('the weight offer', () => {
  it('asks right after a new weight and "Übernehmen" changes the following sets with the old weight', async () => {
    const w = withExercises([{ exerciseId: 'pf-seated-row-cable', title: 'Rudern', supersetId: null, notes: '', sets: [set(40, 10, null), set(40, 10, null), set(45, 10, null)] }]);
    const { port, map } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.change(focusOf('Rudern').getByLabelText('Gewicht Satz 1'), { target: { value: '35' } });
    expect(await screen.findByText('Die restlichen Sätze auch mit 35 kg?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    expect(await screen.findByText('Die nächsten Sätze machst du jetzt auch mit 35 kg.')).toBeTruthy();
    await waitFor(() => expect(sets(map, 0).map((x) => x.weightKg)).toEqual([35, 35, 45]));
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(sets(map, 0).map((x) => x.weightKg)).toEqual([35, 40, 45]));
  });

  it('"Nein danke" hides the offer and confirming the set removes it', async () => {
    const w = withExercises([{ exerciseId: 'pf-seated-row-cable', title: 'Rudern', supersetId: null, notes: '', sets: [set(40, 10, null), set(40, 10, null)] }]);
    const { port, map } = fakePort([rec(w)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    fireEvent.change(focusOf('Rudern').getByLabelText('Gewicht Satz 1'), { target: { value: '45' } });
    await screen.findByText('Die restlichen Sätze auch mit 45 kg?');
    fireEvent.click(screen.getByRole('button', { name: 'Nein danke' }));
    expect(screen.queryByText('Die restlichen Sätze auch mit 45 kg?')).toBeNull();
    fireEvent.change(focusOf('Rudern').getByLabelText('Gewicht Satz 1'), { target: { value: '47,5' } });
    await screen.findByText('Die restlichen Sätze auch mit 47,5 kg?');
    doneNow();
    await waitFor(() => expect(sets(map, 0)[0]!.doneMs).not.toBeNull());
    expect(screen.queryByText(/Die restlichen Sätze auch mit/)).toBeNull();
    expect(sets(map, 0)[1]!.weightKg).toBe(40);
  });
});

describe("Bo's estimated start weight", () => {
  const est = (kg: number) => ({ ...set(kg, 10, null), estimatedKg: true, prefillKg: kg });
  const estimated = () => withExercises([{ exerciseId: 'pf-seated-row-cable', title: 'Rudern', supersetId: null, notes: '', sets: [est(40), est(40), est(40)] }] as LoggedWorkout['exercises']);
  const kgs = (m: Parameters<typeof bodyOf>[0]) => sets(m, 0).map((x) => x.weightKg);

  it('shows the hint, asks after the first set, "Zu leicht" moves the rest up with undo, then asks once more', async () => {
    const { port, map } = fakePort([rec(estimated())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    expect(focusOf('Rudern').getByText('Bo hat das Startgewicht geschätzt. Pass es nach Gefühl an.')).toBeTruthy();
    expect(screen.queryByText('Wie war das Gewicht?')).toBeNull();
    doneNow();
    expect(await screen.findByText('Wie war das Gewicht?')).toBeTruthy();
    expect(screen.queryByText('Bo hat das Startgewicht geschätzt. Pass es nach Gefühl an.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Zu leicht' }));
    await waitFor(() => expect(sets(map, 0)[1]!.weightKg).toBeGreaterThan(40));
    const up = sets(map, 0)[1]!.weightKg!;
    expect(kgs(map)).toEqual([40, up, up]);
    expect(screen.getByText(`Die nächsten Sätze machst du mit ${String(up).replace('.', ',')} kg.`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(kgs(map)).toEqual([40, 40, 40]));
    // undo takes the answer back too: the question is there again
    expect(await screen.findByText('Wie war das Gewicht?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zu leicht' }));
    await waitFor(() => expect(kgs(map)).toEqual([40, up, up]));
    // the step counted: once more after the next work set, then "Passt" ends it
    await later();
    doneNow();
    expect(await screen.findByText('Wie war das Gewicht?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Passt' }));
    await waitFor(() => expect(screen.queryByText('Wie war das Gewicht?')).toBeNull());
    expect(kgs(map)).toEqual([40, up, up]);
  });

  it('a typed weight clears the undo and ends the question, so the weight offer stands alone', async () => {
    const { port, map } = fakePort([rec(estimated())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    doneNow();
    fireEvent.click(await screen.findByRole('button', { name: 'Zu leicht' }));
    await screen.findByRole('button', { name: 'Rückgängig' });
    fireEvent.change(focusOf('Rudern').getByLabelText('Gewicht Satz 2'), { target: { value: '33' } });
    await waitFor(() => expect(sets(map, 0)[1]!.weightKg).toBe(33));
    expect(screen.queryByRole('button', { name: 'Rückgängig' })).toBeNull();
    expect(screen.queryByText('Wie war das Gewicht?')).toBeNull();
    cleanup();
    const second = fakePort([rec(estimated())]);
    render(<WorkoutScreen port={second.port} {...ids} />);
    await resume();
    doneNow();
    await screen.findByText('Wie war das Gewicht?');
    fireEvent.change(focusOf('Rudern').getByLabelText('Gewicht Satz 2'), { target: { value: '45' } });
    expect(await screen.findByText('Die restlichen Sätze auch mit 45 kg?')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Wie war das Gewicht?')).toBeNull());
    expect(sets(second.map, 0)[1]!.weightKg).toBe(45);
  });

  it('the answer stays with the workout: reopening never asks again', async () => {
    const first = fakePort([rec(estimated())]);
    const r = render(<WorkoutScreen port={first.port} {...ids} />);
    await resume();
    doneNow();
    fireEvent.click(await screen.findByRole('button', { name: 'Passt' }));
    await waitFor(() => expect(bodyOf(first.map, 'workout:open1').exercises[0]!).toMatchObject({ estimateAsk: { ended: true } }));
    r.unmount();
    const again = fakePort([first.map.get('workout:open1')!]);
    render(<WorkoutScreen port={again.port} {...ids} />);
    await resume();
    await later();
    expect(screen.queryByText('Wie war das Gewicht?')).toBeNull();
  });

  it('"Zu schwer" at the lightest step says so', async () => {
    const light = withExercises([{ exerciseId: 'pf-seated-row-cable', title: 'Rudern', supersetId: null, notes: '', sets: [est(2.5), est(2.5)] }] as LoggedWorkout['exercises']);
    const { port, map } = fakePort([rec(light)]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    doneNow();
    fireEvent.click(await screen.findByRole('button', { name: 'Zu schwer' }));
    expect(await screen.findByText('Leichter geht es an diesem Gerät nicht.')).toBeTruthy();
    expect(kgs(map)).toEqual([2.5, 2.5]);
  });

  it('"Zu schwer" goes down; "Passt" and "Überspringen" end it without a change', async () => {
    for (const answer of ['Passt', 'Überspringen']) {
      const { port, map } = fakePort([rec(estimated())]);
      render(<WorkoutScreen port={port} {...ids} />);
      await resume();
      doneNow();
      fireEvent.click(await screen.findByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByText('Wie war das Gewicht?')).toBeNull());
      await later();
      doneNow();
      await waitFor(() => expect(sets(map, 0)[1]!.doneMs).not.toBeNull());
      expect(screen.queryByText('Wie war das Gewicht?')).toBeNull();
      expect(kgs(map)).toEqual([40, 40, 40]);
      cleanup();
    }
    const { port, map } = fakePort([rec(estimated())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    doneNow();
    fireEvent.click(await screen.findByRole('button', { name: 'Zu schwer' }));
    await waitFor(() => expect(sets(map, 0)[1]!.weightKg).toBeLessThan(40));
    expect(sets(map, 0)[2]!.weightKg).toBe(sets(map, 0)[1]!.weightKg);
  });

  it('an exercise without an estimate is never asked', async () => {
    const { port } = fakePort([rec(open2())]);
    render(<WorkoutScreen port={port} {...ids} />);
    await resume();
    doneNow();
    await later();
    expect(screen.queryByText('Wie war das Gewicht?')).toBeNull();
    expect(screen.queryByText('Bo hat das Startgewicht geschätzt. Pass es nach Gefühl an.')).toBeNull();
  });
});
