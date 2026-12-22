import { restOf, restChoices } from '../../../shared/rest';
import { needsWarmup, warmupRamp, workingWeightOf } from '../../../shared/warmup';
import { resolveExercise } from '../../exercise-identity';
import { barKgFor } from '../../../shared/bars';
import { ladderHere } from '../../steps';
import { addWarmup, currentSet, linkWith, setRest, supersetPartners, unlinkSuperset, type TrackedExercise } from '../../session';
import { ChoiceRow, ConfirmLink, Sheet } from '../kit';
import { focusExercise, makeNext } from './live-view';
import type { ActiveWorkoutApi } from './useActiveWorkout';

/** The menu of one exercise ("Menü …"), the focus one or any other: one flat list of actions, "Entfernen" below it. Adding a set is the "+" on the focus card. */
export function ExerciseMenu({ a, e }: { a: ActiveWorkoutApi; e: TrackedExercise }) {
  const { w, store, actOn, set, toggleNote, catalog, studios, overrides, bars, studioHere, statsMuscles, history } = a;
  const { notesOpen } = a.ui;
  const partners = supersetPartners(w, e.rid);
  const own = resolveExercise(e, catalog, statsMuscles).exercise;
  const equipment = own?.equipment ?? 'other';
  const ladder = () => ladderHere(e.exerciseId, equipment, history, studioHere, overrides, studios.renames, bars).ladder;
  const barKg = barKgFor(e.exerciseId, equipment, studioHere, bars);
  const warmupOffered = needsWarmup(w, e.rid, catalog) && warmupRamp({ workingKg: workingWeightOf(e), type: own?.type, ladder: ladder(), barKg }).length > 0;
  const note = notesOpen.has(e.rid) || e.notes !== '';
  const close = { menu: null };
  const focusRid = focusExercise(w, a.ui.openRid, a.currentRid)?.rid ?? null;
  const asNext = makeNext(w, e.rid, focusRid, a.currentRid);
  const doNext = () => {
    set(close);
    const to = (x: typeof w) => a.refit(makeNext(x, e.rid, focusRid, a.currentRid));
    // The chosen exercise is the next one to train: the focus goes to it. Else the running one keeps it.
    const takesOver = asNext.exercises.find((x) => x.rid === currentSet(asNext)?.ex);
    if (!focusRid || takesOver?.rid === e.rid || (e.supersetId !== null && takesOver?.supersetId === e.supersetId)) a.act(to); else a.actFocused(focusRid, to);
  };
  const done = store.current().exercises.find((x) => x.rid === e.rid)?.sets.some((s) => s.doneMs !== null) ?? false;
  const remove = () => { set(close); a.removeOne(e.rid); };
  const item = (label: string, onClick: () => void, opts: { aria?: string; disabled?: boolean; expanded?: boolean } = {}) => (
    <li className="tk-rowitem"><button type="button" className="tk-rowbtn" aria-label={opts.aria} aria-expanded={opts.expanded} disabled={opts.disabled} onClick={onClick}><span className="tk-row-title">{label}</span></button></li>
  );
  return (
    <Sheet size="small" title={e.title} onClose={() => set(close)}>
      <ul className="tk-rows tk-menu" aria-label={`Menü ${e.title}`}>
        {asNext !== w && item('Als Nächstes machen', doNext)}
        {item('Sätze bearbeiten', () => { set({ menu: null, setsRid: e.rid }); })}
        {!note && item('Notiz', () => { set(e.rid === focusRid ? close : { menu: null, setsRid: e.rid }); toggleNote(e.rid); }, { aria: `Notiz hinzufügen ${e.title}` })}
        {item('Tauschen', () => { set({ menu: null, picker: { mode: 'swap', ex: e.rid } }); }, { aria: `${e.title} tauschen` })}
        <li className="tk-rowitem"><ChoiceRow label="Pause ändern" value={restOf(e, catalog)} onChange={(n) => actOn(e.rid, (x) => setRest(x, e.rid, n))}
          options={[...new Set([...restChoices(), restOf(e, catalog)])].sort((p, q) => p - q).map((n) => ({ value: n, label: `${n} s` }))} /></li>
        {warmupOffered && item('Aufwärmen hinzufügen', () => { set(close); actOn(e.rid, (x) => addWarmup(x, e.rid, ladder(), barKg, catalog)); }, { aria: `Aufwärmen hinzufügen ${e.title}` })}
        {partners.length > 0 && <li className="tk-rowitem"><ChoiceRow label="Supersatz mit" value="" onChange={(p) => { if (p) { set(close); actOn(e.rid, (x) => linkWith(x, e.rid, p)); } }}
          placeholder="wählen" options={[{ value: '', label: 'wählen' }, ...partners.map((p) => ({ value: p.rid, label: p.title }))]} /></li>}
        {e.supersetId !== null && item('Aus Superset lösen', () => { set(close); actOn(e.rid, (x) => unlinkSuperset(x, e.rid)); }, { aria: `${e.title} aus dem Superset lösen` })}
        {w.exercises.length > 1 && item('Reihenfolge ändern', () => { set({ ...close, reorder: { rid: e.rid, pointerId: -1, y: 0 } }); }, { aria: `Reihenfolge ändern ${e.title}` })}
      </ul>
      <div className="tk-links">{done
        ? <ConfirmLink label="Entfernen" question="Die erledigten Sätze dieser Übung gehen dabei weg. Wirklich entfernen?" onConfirm={remove} />
        : <button type="button" className="danger-link" onClick={remove}>Entfernen</button>}</div>
    </Sheet>
  );
}
