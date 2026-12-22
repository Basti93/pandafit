import { repRangeOf } from '../../../shared/muscle-targets';
import { resolveExercise } from '../../exercise-identity';
import { barKgFor } from '../../../shared/bars';
import { plateLine } from '../../steps';
import { addSet, editNotes, editSet, lastValues, presetOf, removeSet, unconfirmSet, type TrackedWorkout } from '../../session';
import { EFFORT_ANSWER } from '../EffortQuestion';
import { NotesField } from '../NotesField';
import { SetHead, SetRow } from '../SetRow';
import { lastTimeLine, setLabels, setTargetHint } from '../setGrid';
import { Sheet } from '../kit';
import { WeightOffer } from './WeightOffer';
import { focusExercise } from './live-view';
import type { ActiveWorkoutApi } from './useActiveWorkout';

/** The set table of one exercise in a sheet: every set to fill in, tick or remove. The same SetRow as everywhere. The note of an exercise that is not on the focus card is here too. */
export function SetsSheet({ a, rid }: { a: ActiveWorkoutApi; rid: string }) {
  const { w, store, actOn, set, catalog, studios, studioHere, statsMuscles, history, confirmShown } = a;
  const e = w.exercises.find((x) => x.rid === rid);
  if (!e) return null;
  const change = (f: (x: TrackedWorkout) => TrackedWorkout) => actOn(e.rid, f);
  const note = focusExercise(w, a.ui.openRid, a.currentRid)?.rid !== e.rid && (a.ui.notesOpen.has(e.rid) || e.notes !== '');
  /** Unticking ends the running rest only when this set started it, or it is on the focus card. */
  const untick = (setRid: string) => change((x) => {
    const at = x.exercises.find((y) => y.rid === e.rid)?.sets.find((y) => y.rid === setRid)?.doneMs;
    const next = unconfirmSet(x, e.rid, setRid);
    return focusExercise(x, a.ui.openRid, a.currentRid)?.rid !== e.rid && x.rest && x.rest.startMs !== at ? { ...next, rest: x.rest } : next;
  });
  const timed = !!e.timed;
  const labels = setLabels(e.sets);
  const nextOpen = e.sets.findIndex((x) => x.doneMs === null);
  const firstWork = e.sets.findIndex((x) => x.type !== 'warmup');
  const own = resolveExercise(e, catalog, statsMuscles).exercise;
  const range = repRangeOf({ primaryMuscle: own?.primaryMuscle });
  const plateRid = own?.equipment === 'barbell' ? e.sets.find((x) => x.doneMs === null && x.weightKg !== null && x.weightKg > 0)?.rid : undefined;
  const lastTime = lastTimeLine(lastValues(e.exerciseId, history, catalog, studioHere, studios), timed);
  const confirmedNow = (setRid: string) => store.current().exercises.find((x) => x.rid === e.rid)?.sets.find((x) => x.rid === setRid)?.doneMs != null;
  return (
    <Sheet title={e.title} onClose={() => set({ setsRid: null })}>
      <div className="tk-sets">
        {lastTime && <p className="muted tk-sub">{`Zuletzt ${lastTime}`}</p>}
        {e.sets.length > 0 && <SetHead timed={timed} editing />}
        {e.sets.map((s, si) => (
          <SetRow key={s.rid} index={si} set={s} timed={timed} label={labels[si]} editing preset={presetOf(e.sets, si)} target={si === nextOpen && si === firstWork ? setTargetHint(s, timed, range) : null}
            plates={s.rid === plateRid ? plateLine(s.weightKg as number, barKgFor(e.exerciseId, 'barbell', studioHere, a.bars)) : null}
            confirmedNow={() => confirmedNow(s.rid)}
            onEdit={(patch) => ('weightKg' in patch ? a.editWeight(e.rid, s.rid, patch.weightKg ?? null) : change((x) => editSet(x, e.rid, s.rid, patch)))}
            onToggle={() => (s.doneMs === null ? confirmShown(e.rid, s.rid) : untick(s.rid))}
            onRemove={() => change((x) => removeSet(x, e.rid, s.rid))} />
        ))}
        <WeightOffer a={a} e={e} />
        <button type="button" className="secondary" onClick={() => { if (a.tapOnce('add')) change((x) => addSet(x, e.rid)); }}>Satz hinzufügen</button>
        {note && <NotesField key={e.rid} store={store} label={`Notiz zu ${e.title}`} value={e.notes} onCommit={(text) => change((x) => editNotes(x, e.rid, text))} />}
        {e.effort && e.effort !== 'skip' && <p className="muted tk-sub">Letzte Wiederholungen: {EFFORT_ANSWER[e.effort]}.</p>}
      </div>
    </Sheet>
  );
}
