// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackedRecord } from '../../../src/shared/records';
import { boot, NOW, plan } from './helpers';

afterEach(cleanup);

const NOTE = 'Gut gemacht diese Woche';
const HOUR = 3_600_000;
const workout = (id: string, endMs: number | null): TrackedRecord => ({ kind: 'workout', id, updatedMs: NOW, deleted: false, body: { id, title: 'Beine A', source: 'pandafit', startMs: (endMs ?? NOW - 2 * HOUR) - HOUR, endMs, exercises: [] } } as unknown as TrackedRecord);
const ride = (id: string, debrief: string): TrackedRecord => ({
  kind: 'ride', id, updatedMs: NOW, deleted: false,
  body: { type: 'ride', startedAtMs: NOW - 2 * HOUR, durationS: 3600, hardness: 'moderate', avgPowerW: null, normalizedPowerW: null, avgHrBpm: null, maxHrBpm: null, tss: 50, completedFraction: 1, debrief, curve: [] },
});

/** The feedback is only to read, so it waits behind the sentence of the day. */
const openMore = async () => fireEvent.click(await screen.findByRole('button', { name: 'Noch 1 Nachricht' }));

describe('Bo\'s feedback on Heute', () => {
  it('shows the gym note as a bubble', async () => {
    await boot({ account: 'anna', seed: [plan(NOW - 1000), workout('w1', NOW - 5 * HOUR)] });
    await openMore();
    expect(await screen.findByText('Zu deinem letzten Training')).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it('shows a newer ride debrief instead of the older gym note', async () => {
    await boot({ account: 'anna', seed: [plan(NOW - 1000), workout('w1', NOW - 30 * HOUR), ride('r1', 'Die Fahrt war sauber.')] });
    await openMore();
    expect(await screen.findByText('Die Fahrt war sauber.')).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('is hidden while a workout is open', async () => {
    await boot({ account: 'anna', seed: [plan(NOW - 1000), workout('open', null)] });
    await screen.findByText('Läuft noch');
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('Schließen hides it and remembers that', async () => {
    const first = await boot({ account: 'anna', seed: [plan(NOW - 1000), workout('w1', NOW - 5 * HOUR)] });
    await openMore();
    await screen.findByText(NOTE);
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    await waitFor(() => expect(screen.queryByText(NOTE)).toBeNull());
    expect(first.storage.get('pandafit.feedback.closed.anna')).toContain(`gym:${NOW - 1000}`);
  });

  it('stays closed after a reload with the same storage', async () => {
    const closed = JSON.stringify([`gym:${NOW - 1000}`]);
    await boot({ account: 'anna', seed: [plan(NOW - 1000), workout('w1', NOW - 5 * HOUR)], flags: { 'pandafit.feedback.closed.anna': closed } });
    await screen.findByText('Dein Weg diese Woche');
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('shows a new feedback although an older one was closed', async () => {
    await boot({ account: 'anna', seed: [plan(NOW - 1000), workout('w1', NOW - 5 * HOUR), ride('r2', 'Neue Rückmeldung.')], flags: { 'pandafit.feedback.closed.anna': JSON.stringify([`gym:${NOW - 1000}`]) } });
    await openMore();
    expect(await screen.findByText('Neue Rückmeldung.')).toBeTruthy();
  });
});
