import { useRef, useState } from 'react';
import { chatThread, proposalAnswer, type ChatEntry, type ChatMessage } from '../../shared/chat';
import { ENTRY_LABEL, entryId, entryOf, type TrainingClaim } from '../../shared/activity-entry';
import { dayMonthLongOfKey, weekdayOfKey } from '../../shared/dates';
import { DECLINE, DECLINED, TAKE, UNDO } from '../../shared/wording';
import type { TrackingPort } from '../ports';
import { usePortRecords } from './hooks';

const FAILED = 'Das konnte gerade nicht gespeichert werden. Versuch es gleich nochmal.';
const line = (c: TrainingClaim): string => `${ENTRY_LABEL[c.sport]} am ${weekdayOfKey(c.date)}, ${dayMonthLongOfKey(c.date)}, ${c.minutes} Minuten`;

/** Trainings the person told Bo about: nothing is written before "Übernehmen", and Rückgängig removes it again. */
export function EntryCard({ port, now, newId, m }: { port: TrackingPort; now: () => number; newId: () => string; m: ChatEntry }) {
  const chat = usePortRecords(port, 'chat').all;
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const claims = m.trainings ?? [];
  const answer = proposalAnswer(chatThread(chat ?? []), m.id);

  const once = (f: () => Promise<void>) => async () => {
    if (busy.current) return;
    busy.current = true;
    try { await f(); setFailed(false); } catch { setFailed(true); } finally { busy.current = false; }
  };
  const say = (body: ChatMessage) => port.put({ kind: 'chat', id: newId(), updatedMs: now(), deleted: false, body });
  const write = async (deleted: boolean) => {
    const have = await port.list('entry');
    for (const [i, c] of claims.entries()) {
      const id = entryId(m.id, i);
      const cur = have.find((r) => r.id === id);
      await port.put({ kind: 'entry', id, updatedMs: Math.max(now(), (cur?.updatedMs ?? 0) + 1), deleted, body: entryOf(c, now()) });
    }
  };
  const take = once(async () => { await write(false); await say({ role: 'rider', text: 'Übernommen.', atMs: now(), takes: m.id }); });
  const undo = once(async () => { await write(true); await say({ role: 'rider', text: 'Eintrag rückgängig gemacht.', atMs: now(), undoes: m.id }); });
  const decline = once(async () => { await say({ role: 'rider', text: 'Nein danke.', atMs: now(), declines: m.id }); });

  const failNote = failed && <p role="status" className="tk-note">{FAILED}</p>;
  if (answer === 'declined') return <div className="tk-nextchange"><p className="muted">{DECLINED}.</p></div>;
  if (answer === 'undone') return <div className="tk-nextchange"><p className="muted">Du hast das rückgängig gemacht.</p></div>;
  return (
    <div className="tk-nextchange" role="group" aria-label="Training eintragen">
      {claims.map((c, i) => <p key={i}>{line(c)}</p>)}
      {answer === 'taken' ? (
        <div className="tk-row">
          <span className="muted">Das ist jetzt eingetragen.</span>
          <button type="button" className="link" onClick={() => void undo()}>{UNDO}</button>
        </div>
      ) : (
        <div className="tk-mainactions">
          <button type="button" className="primary" onClick={() => void take()}>{TAKE}</button>
          <button type="button" className="secondary" onClick={() => void decline()}>{DECLINE}</button>
        </div>
      )}
      {failNote}
    </div>
  );
}
