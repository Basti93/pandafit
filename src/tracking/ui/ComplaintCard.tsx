import { useRef, useState, type ReactNode } from 'react';
import type { TrackedRecord } from '../../shared/records';
import { ruleNumber } from '../../shared/training-policy';
import type { TrackingPort } from '../ports';
import { BoBubble } from './kit';

const FAILED = 'Das konnte gerade nicht gespeichert werden. Versuch es gleich nochmal.';
const DAY_MS = 86_400_000;

type Body = { text: string; status: 'active' | 'healing'; atMs: number };
const bodyOfOpen = (r: TrackedRecord): Body | null => {
  const b = r.body as Partial<Record<keyof Body, unknown>> | null;
  return !r.deleted && b && typeof b.text === 'string' && (b.status === 'active' || b.status === 'healing') ? b as Body : null;
};

/** The open complaint with no news for the longest time, once that is `complaint.silent-days`; null when none is due. */
export function silentComplaint(records: readonly TrackedRecord[], nowMs: number): { id: string; text: string } | null {
  const due = records.filter((r) => bodyOfOpen(r) && nowMs - r.updatedMs >= ruleNumber('complaint.silent-days') * DAY_MS)
    .sort((a, b) => a.updatedMs - b.updatedMs)[0];
  return due ? { id: due.id, text: bodyOfOpen(due)!.text } : null;
}

/**
 * Bo asks about one quiet complaint. Only the person ends it; every answer writes the record anew, which starts the days again
 * (the coaching side takes a changed status from the record, see mac-sync).
 */
export function ComplaintCard({ port, now, records, more }: { more?: ReactNode; port: TrackingPort; now: () => number; records: readonly TrackedRecord[] }) {
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const due = silentComplaint(records, now());
  if (!due) return null;
  const answer = (status: Body['status'] | 'over' | null) => async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const cur = (await port.list('complaint')).find((r) => r.id === due.id);
      const body = cur && bodyOfOpen(cur);
      if (cur && body) await port.put({ ...cur, updatedMs: Math.max(now(), cur.updatedMs + 1), body: { ...body, status: status ?? body.status } });
      setFailed(false);
    } catch { setFailed(true); } finally { busy.current = false; }
  };
  return (
    <section aria-label="Nachfrage von Bo" className="tk-feedback">
      <BoBubble portrait="mini" more={more} actions={<>
        <button type="button" className="secondary" onClick={() => void answer('over')()}>Ist weg</button>
        <button type="button" className="secondary" onClick={() => void answer('healing')()}>Wird besser</button>
        <button type="button" className="secondary" onClick={() => void answer(null)()}>Noch da</button>
      </>}>{`Du hattest „${due.text}“ erwähnt. Wie geht es dir damit inzwischen?`}</BoBubble>
      {failed && <p role="status" className="tk-note">{FAILED}</p>}
    </section>
  );
}
