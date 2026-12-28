// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { blockTakeWrites } from '../../src/shared/block-take';
import type { TrackedRecord } from '../../src/shared/records';
import { parseProposal, weekDates } from '../../src/shared/week-plan';
import { DaySheet } from '../../src/tracking/ui/DaySheet';
import { TodayCard } from '../../src/tracking/ui/TodayCard';
import { openProposals, weekAnswer } from '../../src/tracking/ui/chat-open';
import { chatThread } from '../../src/shared/chat';
import { moveMarkOf, moveWeekDays, undoMove, MOVE_FAILED } from '../../src/tracking/week-move';
import { takeWeekPlan, undoWeekPlan, weekUndoRefusal, TAKE_REFUSED, UNDO_REFUSED } from '../../src/tracking/week-take';
import { weekRuns } from '../../src/tracking/ui/run-view';
import { fakePort } from './fake-port';

afterEach(cleanup);

const WEEK = '2026-11-02';
const dates = weekDates(WEEK);
const NOW = new Date(2026, 10, 4, 12).getTime(); // Wednesday
const days = (sports: string[]) => dates.map((date, i) => ({ date, sport: sports[i] ?? 'rest', hardness: 'moderate', fixed: false }));
const PLAN = ['gym', 'bike', 'gym', 'rest', 'run', 'bike', 'rest'];
const stored = (sports = PLAN): TrackedRecord => ({ kind: 'weekplan', id: WEEK, updatedMs: 5, deleted: false, body: { weekStart: WEEK, days: days(sports), fromMessage: 'old', acceptedMs: 5 } });
const recordOf = (map: Map<string, TrackedRecord>) => map.get(`weekplan:${WEEK}`)!;
const sports = (map: Map<string, TrackedRecord>) => (recordOf(map).body as { days: { sport: string }[] }).days.map((d) => d.sport);
const swap = { kind: 'swap' as const, a: dates[2]!, b: dates[4]! };

describe('moveWeekDays', () => {
  it('writes a readable plan, and the undo restores the days', async () => {
    const { port, map } = fakePort([stored()]);
    expect(await moveWeekDays(port, { weekStart: WEEK, move: swap, now: NOW })).toEqual({ ok: true });
    expect(sports(map)).toEqual(['gym', 'bike', 'run', 'rest', 'gym', 'bike', 'rest']);
    expect(parseProposal(recordOf(map).body)).not.toBeNull();
    expect(recordOf(map).updatedMs).toBe(NOW);
    expect(await undoMove(port, { weekStart: WEEK, atMs: NOW, now: NOW })).toEqual({ ok: true });
    expect(recordOf(map).body).toEqual(stored().body);
  });
  it('hides the run of a moved day until the run coach planned again, and shows it after the undo', async () => {
    const { port, map } = fakePort([stored()]);
    const run = (atMs: number): TrackedRecord => ({ kind: 'run', id: `week-${WEEK}`, updatedMs: atMs, deleted: false, body: {
      type: 'week', week: WEEK, announce: true, atMs, phase: 1, source: 'rules', reason: 'r', note: null, garmin: null,
      runs: [dates[4]!, dates[5]!].map((date) => ({ date, kind: 'easy', minutes: 30, hrCap: null, counts: 'c', note: null, fp: 'x', done: null })),
    } });
    const shown = (atMs: number) => weekRuns([run(atMs)], [recordOf(map)], NOW).map((r) => r.date);
    expect(shown(NOW - 1)).toEqual([dates[4], dates[5]]);
    await moveWeekDays(port, { weekStart: WEEK, move: swap, now: NOW });
    expect(shown(NOW - 1)).toEqual([dates[5]]);
    expect(shown(NOW + 1)).toEqual([dates[4], dates[5]]);
    await undoMove(port, { weekStart: WEEK, atMs: NOW, now: NOW });
    expect(shown(NOW - 1)).toEqual([dates[4], dates[5]]);
  });
  it('refuses without a plan', async () => {
    expect(await moveWeekDays(fakePort().port, { weekStart: WEEK, move: swap, now: NOW })).toEqual({ ok: false, reason: MOVE_FAILED });
  });
  it('refuses the undo once the plan was written again', async () => {
    const { port, map } = fakePort([stored()]);
    await moveWeekDays(port, { weekStart: WEEK, move: swap, now: NOW });
    await takeWeekPlan(port, { proposal: { weekStart: WEEK, days: days(['run']) } as never, changeId: 'c9', shownMs: recordOf(map).updatedMs, now: NOW + 1 });
    expect(await undoMove(port, { weekStart: WEEK, atMs: NOW, now: NOW + 2 })).toEqual({ ok: false, reason: UNDO_REFUSED });
    // The kept plan of the take carries no move mark, so undoing the take does not bring back a stale one.
    await undoWeekPlan(port, { proposal: { weekStart: WEEK, days: days(['run']) } as never, changeId: 'c9', now: NOW + 3 });
    expect(moveMarkOf(recordOf(map))).toBeNull();
  });
  it('refuses an older open proposal, and a taken one stays answered without undo until the move is undone', async () => {
    const proposal = { weekStart: WEEK, days: days(PLAN) } as never;
    const open = fakePort([stored()]);
    await moveWeekDays(open.port, { weekStart: WEEK, move: swap, now: NOW });
    expect(await takeWeekPlan(open.port, { proposal, changeId: 'c1', shownMs: NOW - 100, now: NOW + 1 })).toEqual({ ok: false, reason: TAKE_REFUSED });

    const taken = fakePort();
    await takeWeekPlan(taken.port, { proposal, changeId: 'c1', shownMs: 0, now: NOW });
    await moveWeekDays(taken.port, { weekStart: WEEK, move: swap, now: NOW + 1 });
    const msg: TrackedRecord = { kind: 'chat', id: 'c1', updatedMs: 1, deleted: false, body: { role: 'coach', text: 'So?', atMs: NOW - 1, proposal } };
    expect(weekAnswer(null, false, recordOf(taken.map), 'c1')).toBe('taken');
    expect(openProposals(chatThread([msg]), [recordOf(taken.map)], [], [], WEEK)).toEqual([]);
    expect(weekUndoRefusal(recordOf(taken.map), proposal, 'c1')).toBe(UNDO_REFUSED);
    await undoMove(taken.port, { weekStart: WEEK, atMs: NOW + 1, now: NOW + 2 });
    expect(weekUndoRefusal(recordOf(taken.map), proposal, 'c1')).toBeNull();
  });
  it('a section taken after a move keeps the moved days as the plan to go back to, without the move mark', async () => {
    const { port, map } = fakePort([stored()]);
    await moveWeekDays(port, { weekStart: WEEK, move: swap, now: NOW });
    const block: TrackedRecord = { kind: 'block', id: 'b1', updatedMs: 1, deleted: false, body: { state: 'proposed', templates: [{ name: 'A', core: ['a', 'b', 'c', 'd'] }], rhythm: Array.from({ length: 7 }, (_, i) => (i === 0 ? { sport: 'gym', hardness: 'moderate', template: 0 } : { sport: 'rest', hardness: 'easy' })), atMs: 1 } };
    const week = blockTakeWrites({ block, frame: [], plans: [recordOf(map)], msgId: 'm', today: '2026-10-29', nowMs: NOW + 1 })?.find((r) => r.kind === 'weekplan' && r.id === WEEK);
    expect(week).toBeDefined();
    expect((week!.body as { prior: Record<string, unknown> }).prior).not.toHaveProperty('move');
  });
});

const rec = (kind: string, id: string, body: unknown): TrackedRecord => ({ kind: kind as TrackedRecord['kind'], id, updatedMs: 5, deleted: false, body });
const doneRide = (day: number) => rec('activities', 'activities', { type: 'activities', atMs: NOW, items: [{ key: 'rad-1', kind: 'rad', title: null, sport: 'cycling', startMs: new Date(2026, 10, day, 9).getTime(), minutes: 45, distanceM: null, avgHr: null, ref: null }] });

function show(seed: TrackedRecord[], date: string, spontaneous = false) {
  const f = fakePort(seed);
  render(<DaySheet port={f.port} date={date} now={() => NOW} spontaneous={spontaneous} onClose={() => {}} />);
  return { ...f, sheet: screen.getByRole('dialog') };
}
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

describe('DaySheet moving', () => {
  it('lists the other open days, swaps on a tap and offers Rückgängig', async () => {
    const { map } = show([stored()], dates[4]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Verschieben' }));
    const group = screen.getByRole('group', { name: 'Mit welchem Tag tauschen?' });
    // Not Monday and Tuesday (past), not the day itself.
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Mittwoch'), expect.stringContaining('Donnerstag'), expect.stringContaining('Samstag'), expect.stringContaining('Sonntag'), 'Abbrechen',
    ]);
    fireEvent.click(within(group).getByRole('button', { name: /Donnerstag/ }));
    await waitFor(() => expect(sports(map)[3]).toBe('run'));
    expect(await screen.findByText('Du hast Freitag und Donnerstag getauscht.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(sports(map)).toEqual(PLAN));
    expect(button('Rückgängig')).toBeNull();
  });
  it('warns before a move that breaks a recovery rule', async () => {
    const plan = stored(['gym', 'rest', 'gym', 'rest', 'bike']);
    const body = plan.body as { days: Record<string, unknown>[] };
    body.days[2] = { ...body.days[2], hardness: 'hard', legs: true };
    body.days[4] = { ...body.days[4], hardness: 'hard' };
    const { map } = show([plan], dates[4]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Verschieben' }));
    fireEvent.click(screen.getByRole('button', { name: /Donnerstag/ }));
    expect(screen.getByText('Am Donnerstag folgt ein harter Rad- oder Lauftag auf einen harten Beintag.')).toBeTruthy();
    expect(sports(map)[4]).toBe('bike');
    fireEvent.click(screen.getByRole('button', { name: 'Trotzdem verschieben' }));
    await waitFor(() => expect(sports(map)[3]).toBe('bike'));
  });
  it('makes today a rest day', async () => {
    const { map } = show([stored()], dates[2]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Ruhetag machen' }));
    await waitFor(() => expect(sports(map)[2]).toBe('rest'));
    expect(await screen.findByText('Der Mittwoch ist jetzt ein Ruhetag.')).toBeTruthy();
    expect(button('Ruhetag machen')).toBeNull();
  });
  it('a done day is neither source nor target', async () => {
    const today = show([stored(), doneRide(4)], dates[2]!);
    await waitFor(() => expect(today.sheet.textContent).toContain('Rad 45 Min'));
    expect(button('Verschieben')).toBeNull();
    expect(button('Ruhetag machen')).toBeNull();
    cleanup();
    show([stored(), doneRide(4)], dates[4]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Verschieben' }));
    expect(screen.queryByRole('button', { name: /Mittwoch/ })).toBeNull();
  });
  it('a day with a running workout is neither source nor target', async () => {
    const running = rec('workout', 'w1', { id: 'w1', title: 'Oberkörper', startMs: NOW - 600_000, endMs: null, source: 'pandafit', exercises: [] });
    // Friday first: once its button is there, everything is loaded.
    show([stored(), running], dates[4]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Verschieben' }));
    expect(screen.queryByRole('button', { name: /Mittwoch/ })).toBeNull();
    cleanup();
    show([stored(), running], dates[2]!);
    await new Promise((r) => setTimeout(r, 20));
    expect(button('Verschieben')).toBeNull();
    expect(button('Ruhetag machen')).toBeNull();
  });
  it('a past day, Spontan mode and a week without a plan have no buttons', async () => {
    for (const [seed, date, spontaneous] of [[[stored()], dates[1]!, false], [[stored()], dates[4]!, true], [[], dates[4]!, false]] as const) {
      const { sheet } = show([...seed], date, spontaneous);
      await waitFor(() => expect(sheet.textContent).not.toBe(''));
      await new Promise((r) => setTimeout(r, 20));
      expect(button('Verschieben')).toBeNull();
      expect(button('Ruhetag machen')).toBeNull();
      cleanup();
    }
  });
});

describe('Heute entry', () => {
  it('names a swap of today, and offers the way back only while both days are still ahead', async () => {
    for (const [other, label] of [[dates[3]!, 'Zurücknehmen oder verschieben'], [dates[1]!, 'Verschieben oder Ruhetag machen']] as const) {
      const plan = stored();
      plan.body = { ...(plan.body as object), move: { dates: [dates[2]!, other], days: days(PLAN), atMs: 5 } };
      const { container } = render(<TodayCard port={fakePort().port} weekplans={[plan]} runs={[]} nowMs={NOW} onMove={() => {}} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Etwas anderes heute?' }));
      expect(container.textContent).toMatch(/Du hast Mittwoch und (Donnerstag|Dienstag) getauscht\./);
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
      cleanup();
    }
  });
  it('"Etwas anderes heute?" leads to the move flow', async () => {
    let moved = 0;
    render(<TodayCard port={fakePort().port} weekplans={[stored()]} runs={[]} nowMs={NOW} onMove={() => { moved++; }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Etwas anderes heute?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Verschieben oder Ruhetag machen' }));
    expect(moved).toBe(1);
  });
});
