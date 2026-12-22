import { useRef, useState } from 'react';
import type { TrackedRecord } from '../../shared/records';
import { weekdayOfKey } from '../../shared/dates';
import { addDays, mondayOf, planFor, planOfWeek, type PlanDay } from '../../shared/week-plan';
import { applyMove, newViolations, type WeekMove } from '../../shared/week-move';
import type { TrackingPort } from '../ports';
import { moveMarkOf, moveWeekDays, undoMove } from '../week-move';
import type { WeekResult } from '../week-take';
import { RowCard } from './kit';
import { planDayLabel } from './plan-text';
import { SPORT_ICON } from './week-path';

const FAILED = 'Das konnte gerade nicht gespeichert werden. Versuch es gleich nochmal.';

/**
 * Moving inside the day sheet: "Verschieben" (swap with another day of the week) and "Ruhetag machen", a warning when a
 * recovery rule breaks that held before, and afterwards what happened with "Rückgängig". Works on the stored plan only.
 * `movable` says which dates are still open (today or later, nothing done).
 */
export function DayMove({ port, date, now, weekplans, movable }: { port: TrackingPort; date: string; now: () => number; weekplans: TrackedRecord[]; movable: (date: string) => boolean }) {
  const [picking, setPicking] = useState(false);
  const [warn, setWarn] = useState<{ move: WeekMove; lines: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One write at a time: a fast double tap must not move twice.
  const busy = useRef(false);

  const weekStart = mondayOf(date);
  const plan = planOfWeek(weekplans, weekStart);
  const day = plan?.days.find((d) => d.date === date);
  if (!plan || !day) return null;
  const mark = moveMarkOf(weekplans.find((r) => r.id === weekStart));
  const undoable = mark && mark.dates.includes(date) && mark.dates.every(movable) ? mark : null;

  const run = async (write: () => Promise<WeekResult>) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const res = await write();
      if (!res.ok) setError(res.reason);
    } catch { setError(FAILED); } finally { busy.current = false; setPicking(false); setWarn(null); }
  };
  const save = (move: WeekMove) => void run(() => moveWeekDays(port, { weekStart, move, now: now() }));
  const ask = (move: WeekMove) => {
    const lines = newViolations(plan.days, applyMove(plan.days, move), { before: planFor(weekplans, addDays(weekStart, -1)), after: planFor(weekplans, addDays(weekStart, 7)) });
    if (lines.length === 0) save(move);
    else { setPicking(false); setWarn({ move, lines }); }
  };

  const targets = plan.days.filter((d: PlanDay) => d.date !== date && movable(d.date));
  const open = movable(date) && day.sport !== 'rest';

  return (
    <>
      {undoable && !picking && !warn && (
        <div className="tk-histline" role="status">
          <span className="muted">{undoable.dates.length > 1 ? `Du hast ${undoable.dates.map(weekdayOfKey).join(' und ')} getauscht.` : `Der ${weekdayOfKey(date)} ist jetzt ein Ruhetag.`}</span>
          <button type="button" className="link" onClick={() => void run(() => undoMove(port, { weekStart, atMs: undoable.atMs, now: now() }))}>Rückgängig</button>
        </div>
      )}
      {open && !picking && !warn && (
        <div className="tk-daymove">
          {targets.length > 0 && <button type="button" className="secondary" onClick={() => { setError(null); setPicking(true); }}>Verschieben</button>}
          <button type="button" className="secondary" onClick={() => ask({ kind: 'rest', date })}>Ruhetag machen</button>
        </div>
      )}
      {picking && (
        <div role="group" aria-label="Mit welchem Tag tauschen?" className="tk-daytargets">
          <p>Mit welchem Tag möchtest du tauschen?</p>
          {targets.map((t) => <RowCard key={t.date} icon={SPORT_ICON[t.sport]} kicker={weekdayOfKey(t.date)} title={planDayLabel(t)} onClick={() => ask({ kind: 'swap', a: date, b: t.date })} />)}
          <button type="button" className="link muted" onClick={() => setPicking(false)}>Abbrechen</button>
        </div>
      )}
      {warn && (
        <div role="group" aria-label="Hinweis zur Erholung" className="tk-daytargets">
          {warn.lines.map((l) => <p key={l}>{l}</p>)}
          <div className="tk-daymove">
            <button type="button" className="primary" onClick={() => save(warn.move)}>Trotzdem verschieben</button>
            <button type="button" className="secondary" onClick={() => setWarn(null)}>Abbrechen</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="tk-note">{error}</p>}
    </>
  );
}
