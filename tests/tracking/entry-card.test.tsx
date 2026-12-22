// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EntryCard } from '../../src/tracking/ui/EntryCard';
import { openProposals } from '../../src/tracking/ui/chat-open';
import { allActivities } from '../../src/coach/activity-feed';
import { chatThread, type ChatEntry } from '../../src/shared/chat';
import type { TrackedRecord } from '../../src/shared/records';
import { fakePort } from './fake-port';

afterEach(cleanup);

const trainings = [{ sport: 'swim' as const, date: '2026-11-03', minutes: 40 }];
const msg: ChatEntry = { id: 'c1', role: 'coach', text: 'Soll ich das eintragen?', atMs: 1000, trainings };
const msgRec: TrackedRecord = { kind: 'chat', id: 'c1', updatedMs: 1000, deleted: false, body: { role: 'coach', text: msg.text, atMs: 1000, trainings } };
const NOW = new Date(2026, 10, 4, 18).getTime();
const open = (map: Map<string, TrackedRecord>) => openProposals(chatThread([...map.values()]), [], [], [], '2026-11-02').map((m) => m.id);
const activities = (map: Map<string, TrackedRecord>) => allActivities({ entries: [...map.values()].filter((r) => r.kind === 'entry') });

it('trägt das Training erst bei Übernehmen ein und nimmt es mit Rückgängig wieder heraus', async () => {
  const f = fakePort([msgRec]);
  let n = 0;
  render(<EntryCard port={f.port} now={() => NOW + n} newId={() => `id${++n}`} m={msg} />);
  expect(screen.getByText(/Schwimmen am Dienstag.*40 Minuten/)).toBeTruthy();
  expect(open(f.map)).toEqual(['c1']);
  expect(activities(f.map)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
  await screen.findByText('Das ist jetzt eingetragen.');
  expect(activities(f.map)).toMatchObject([{ sport: 'swimming', minutes: 40 }]);
  expect(open(f.map)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
  await waitFor(() => expect(activities(f.map)).toEqual([]));
  expect(screen.getByText('Du hast das rückgängig gemacht.')).toBeTruthy();
});
