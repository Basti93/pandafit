import { useMemo, useState, type ReactNode } from 'react';
import { dateKey } from '../../shared/day-rating';
import { answerFor, suggestHabit } from '../../shared/gym/habits';
import type { LoggedWorkout } from '../../shared/records';
import { bodyOf } from '../../shared/record-bodies';
import { DECLINE, DECLINED, TAKE, UNDO } from '../../shared/wording';
import { declineHabit, takeHabit, undoHabit, type HabitResult } from '../habit-take';
import type { TrackingPort } from '../ports';
import { BoBubble } from './kit';
import { useCatalog, useExcluded, useGoal, usePortRecords } from './hooks';

const TAKEN = { new: 'Die Routine ist gespeichert. Du findest sie bei deinen Routinen.', adjust: 'Deine Routine ist angepasst.', wish: 'Bo weiß jetzt Bescheid. Du findest den Wunsch bei deinen Regeln.' };

/** The question about a habit of this workout, or what was answered; both empty while the records load or without one. */
export function useHabit(port: TrackingPort, workout: LoggedWorkout | null, now: () => number) {
  const workouts = usePortRecords(port, 'workout').records;
  const routines = usePortRecords(port, 'routine').all;
  const rules = usePortRecords(port, 'rule').all;
  const habits = usePortRecords(port, 'habit').all;
  const blocks = usePortRecords(port, 'block').records;
  const complaints = usePortRecords(port, 'complaint').records;
  const catalog = useCatalog(port);
  const excluded = useExcluded(port);
  const goal = useGoal(port, now());
  const today = dateKey(now());
  const answered = workout ? answerFor(habits ?? [], workout.id) : null;
  const suggestion = useMemo(() => (workout && workouts && routines && rules && habits && blocks && complaints
    ? suggestHabit({ workout, workouts: workouts.map((r) => bodyOf('workout', r)), routines, rules, habits, blocks, complaints, catalog, excluded, experience: goal.experience, today })
    : null), [workout, workouts, routines, rules, habits, blocks, complaints, catalog, excluded, goal.experience, today]);
  return { answered, suggestion };
}

/**
 * In the summary of a finished workout: at most one question about a habit, then what was answered. The state lives in the
 * `habit` record, so a reload or a second device shows the same. Nothing here holds up the workout; it works offline.
 */
export function HabitCard({ port, workout, now, more }: { more?: ReactNode; port: TrackingPort; workout: LoggedWorkout; now: () => number }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { answered, suggestion } = useHabit(port, workout, now);
  if (!answered && !suggestion) return null;

  const run = async (act: () => Promise<HabitResult | void>) => {
    setBusy(true);
    try {
      const r = await act();
      setProblem(r && !r.ok ? r.reason : null);
    } catch { setProblem('Das konnte gerade nicht gespeichert werden. Versuch es gleich nochmal.'); } finally { setBusy(false); }
  };
  const state = answered?.body.state;
  return (
    <section className="tk-feedback" aria-label="Aus deinen Gewohnheiten">
      <BoBubble portrait="mini" more={more} actions={!answered ? (
        <>
          <button type="button" className="primary" disabled={busy} onClick={() => void run(() => takeHabit(port, suggestion!, workout.id, now()))}>{TAKE}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => declineHabit(port, suggestion!, workout.id, now()))}>{DECLINE}</button>
        </>
      ) : state === 'taken' ? <button type="button" className="link" disabled={busy} onClick={() => void run(() => undoHabit(port, answered.id, now()))}>{UNDO}</button> : undefined}>
        {answered ? answered.body.text : suggestion!.text}
        {!answered && suggestion?.kind === 'new' && (
          <span className="muted tk-habit-list">{suggestion.routine.exercises.map((e) => `${e.title} (${e.sets.length === 1 ? '1 Satz' : `${e.sets.length} Sätze`})`).join(', ')}</span>
        )}
        {state && <span className="muted tk-habit-list">{state === 'taken' ? TAKEN[answered!.body.kind] : state === 'declined' ? `${DECLINED}.` : 'Du hast das rückgängig gemacht.'}</span>}
      </BoBubble>
      {problem && <p role="status" className="tk-note">{problem}</p>}
    </section>
  );
}
