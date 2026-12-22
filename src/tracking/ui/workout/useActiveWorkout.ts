import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { bodyOf } from '../../../shared/record-bodies';
import type { LoggedWorkout } from '../../../shared/records';
import { readStats, STATS_ID } from '../../../shared/stats';
import { loadStepOverrides } from '../../../shared/loads';
import { knownStudios, studioStateOf } from '../../../shared/studio';
import type { TrackingPort } from '../../ports';
import { confirmSet, currentSet, editSet, nextInSuperset, otherStudio, removeExercise, restoreExercise, setEstimateAsk, swapExercise, type EstimateAsk, type FinishChoice, type TrackedWorkout } from '../../session';
import type { Exercise } from '../../../shared/exercises';
import { refitPlaces } from '../../placement';
import { snapDown } from '../../../shared/loads';
import { closeStore, releaseStore } from '../../registry';
import { barTypeChange, barTypeDelete, barUseChange, barWeightChange, hereKey, ladderHere, stepChange } from '../../steps';
import { newCustomBarId, readBars, type BarType } from '../../../shared/bars';
import { useCatalog, useExcluded, usePortRecords, useStoreView, useWakeLock, type WorkoutStore } from '../hooks';
import { effortQuestionsOn } from '../EffortQuestion';
import type { DragStart } from '../ReorderSheet';
import { markUsed } from './markUsed';
import { buzz } from './feedback';
import { primeSound } from './restSound';
import { useHold } from './useHold';
import { answered } from '../../estimate';
import { useLatest } from './useLatest';
import { focusExercise } from './live-view';

export type Picker = { mode: 'add' } | { mode: 'swap'; ex: string } | null;
export type Ask = { question: 'nothing-confirmed' } | { question: 'open-sets'; open: number } | null;

export type UiState = {
  picker: Picker; ask: Ask;
  /** The exercise whose menu is open. */
  menu: string | null;
  topMenu: boolean; studioOpen: boolean; coachAsk: number;
  reorder: DragStart | null;
  notesOpen: ReadonlySet<string>;
  /** The exercise whose Anleitung sheet is open. */
  infoRid: string | null;
  /** The exercise whose sets sheet (the set table) is open. */
  setsRid: string | null;
  /** The small sheet "Geschafft" (the done exercises) is open. */
  doneOpen: boolean;
  /** The exercise whose effort answer is thanked for, until the next confirmed set. */
  thanked: string | null;
  notice: string | null; effortOn: boolean;
  /** The focus exercise: it follows the next open set; a row under "Danach" makes another one the focus. */
  openRid: string | null;
  /** The one other exercise expanded under "Danach" for a look; it never becomes the focus by itself. */
  peekRid: string | null;
  /** The set confirmed last: its circle pops once. */
  justDone: string | null;
  /** The weight just typed into an open work set, with the one before: it asks whether the following sets with the old weight follow. */
  weightOffer: { exRid: string; setRid: string; oldKg: number; newKg: number } | null;
  /** Offers declined with "Nein danke", keyed by the edited set and its new weight. */
  weightOfferNo: ReadonlySet<string>;
  /** The adopted weights of an exercise, with the old ones: shown with "Rückgängig" until the next confirmed set. */
  weightTaken: { rid: string; prior: { rid: string; kg: number }[]; newKg: number } | null;
  /**
   * The step after "Zu leicht" or "Zu schwer", with the old weights and the answer state before it: shown with "Rückgängig" until
   * the next confirmed set or the next typed weight. `newKg` null: there was no lighter weight.
   */
  estimateTaken: { rid: string; prior: { rid: string; kg: number }[]; newKg: number | null; ask: EstimateAsk | undefined } | null;
  /**
   * The last removal or swap, shown with "Rückgängig" for as long as the exercises are exactly `after`: the next change or
   * confirmed set ends it. `focus` is the exercise the focus card showed before.
   */
  undo: { rid: string; freshRid: string | null; before: TrackedWorkout; after: TrackedWorkout['exercises']; focus: string | null; text: string } | null;
};

type Action = { t: 'set'; patch: Partial<UiState> } | { t: 'toggleNote'; rid: string } | { t: 'askCoach' };

const toggled = (s: ReadonlySet<string>, rid: string): ReadonlySet<string> => { const n = new Set(s); if (!n.delete(rid)) n.add(rid); return n; };

export function uiReducer(s: UiState, a: Action): UiState {
  switch (a.t) {
    case 'set': return { ...s, ...a.patch };
    case 'toggleNote': return { ...s, notesOpen: toggled(s.notesOpen, a.rid) };
    case 'askCoach': return { ...s, coachAsk: s.coachAsk + 1 };
  }
}

/** Two taps of the same big button closer than this are one tap. */
export const TAP_GUARD_MS = 700;
export const FINISHED_MSG = 'Training gespeichert.';
export const NOT_SAVED = 'Das konnte gerade nicht gespeichert werden. Versuch es gleich nochmal.';

export type ActiveWorkoutProps = {
  port: TrackingPort; store: WorkoutStore; history: LoggedWorkout[]; now: () => number; newId: () => string; autoEnd: boolean; startNotice?: string | null; onLeave: (message: string, finishedId?: string) => void;
};

/** All state, derived data, effects and actions of the running workout screen; the components only draw it. */
export function useActiveWorkout({ port, store, history, now, newId, autoEnd, startNotice, onLeave }: ActiveWorkoutProps) {
  const { workout: w, save } = useStoreView(store);
  const current = currentSet(w);
  const currentRid = current?.ex ?? null;
  const [ui, dispatch] = useReducer(uiReducer, undefined, (): UiState => ({
    picker: null, ask: null, menu: null, topMenu: false, studioOpen: false, coachAsk: 0, reorder: null,
    notesOpen: new Set(), infoRid: null, setsRid: null, doneOpen: false, thanked: null, notice: startNotice ?? null, effortOn: effortQuestionsOn(), openRid: currentRid, peekRid: null, justDone: null, weightOffer: null, weightOfferNo: new Set(), weightTaken: null, estimateTaken: null, undo: null,
  }));
  const set = useCallback((patch: Partial<UiState>) => dispatch({ t: 'set', patch }), []);
  const toggleNote = useCallback((rid: string) => dispatch({ t: 'toggleNote', rid }), []);
  const askCoach = useCallback(() => dispatch({ t: 'askCoach' }), []);
  const setNotice = useCallback((notice: string | null) => dispatch({ t: 'set', patch: { notice } }), []);
  // Holding an exercise opens Reihenfolge with that exercise lifted; the same finger drags on.
  const { holdProps, wasHeld, release: releaseHold } = useHold((reorder) => set({ reorder }));

  const ending = useRef(false);
  const leaving = useRef(false);
  const pendingLeave = useRef<string | null>(null);
  const latest = useLatest({ w, now, onLeave });

  const remoteQ = usePortRecords(port, 'workout');
  const remote = remoteQ.all;
  // A list shared with other screens may be older than this workout's first save: only an answer read after the mount counts.
  const mountList = useRef(remote);
  const reloadRef = useLatest(remoteQ.reload);
  useEffect(() => { reloadRef.current(); }, [reloadRef]);

  const catalog = useCatalog(port);
  const excluded = useExcluded(port);
  const statsRecords = usePortRecords(port, 'stats').records;
  const loadSteps = usePortRecords(port, 'loadstep').records;
  const studioRecords = usePortRecords(port, 'studio').records;
  const studios = useMemo(() => studioStateOf(studioRecords ?? []), [studioRecords]);
  const overrides = useMemo(() => loadStepOverrides(loadSteps ?? [], studios.renames), [loadSteps, studios]);
  const barRecords = usePortRecords(port, 'bar').records;
  const bars = useMemo(() => readBars(barRecords ?? [], studios.renames), [barRecords, studios]);
  const studioHere = hereKey(w, [...history], studios);
  const chooseBarType = (exerciseId: string, type: BarType) => {
    void port.list('bar').then((stored) => port.put(barUseChange(stored, exerciseId, type, now()))).catch(() => setNotice(NOT_SAVED));
  };
  const chooseBarKg = (type: BarType, kg: number) => {
    void port.list('bar').then((stored) => port.put(barWeightChange(stored, type, studioHere, kg, now()))).catch(() => setNotice(NOT_SAVED));
  };
  const addBarType = (name: string, kg: number) => {
    void port.list('bar').then((stored) => port.put(barTypeChange(stored, newCustomBarId(), name, kg, now()))).catch(() => setNotice(NOT_SAVED));
  };
  const renameBarType = (id: string, name: string) => {
    const kg = bars.custom.get(id)?.kg;
    if (kg === undefined) return;
    void port.list('bar').then((stored) => port.put(barTypeChange(stored, id, name, kg, now()))).catch(() => setNotice(NOT_SAVED));
  };
  const deleteBarType = (id: string) => {
    const c = bars.custom.get(id);
    if (!c) return;
    void port.list('bar').then((stored) => port.put(barTypeDelete(stored, id, c.name, c.kg, now()))).catch(() => setNotice(NOT_SAVED));
  };
  const chooseStep = (exerciseId: string, stepKg: number | null) => {
    void port.list('loadstep').then((stored) => port.put(stepChange(stored, exerciseId, studioHere, stepKg, now()))).catch(() => setNotice(NOT_SAVED));
  };
  const statsMuscles = useMemo(() => {
    const r = (statsRecords ?? []).find((x) => x.id === STATS_ID && !x.deleted);
    return (r && readStats(r.body)?.muscles) || null;
  }, [statsRecords]);
  useWakeLock(true);
  // Leaving the screen: a clean store is let go, a dirty one keeps retrying in the registry until it is clean.
  useEffect(() => () => releaseStore(port, store), [store, port]);

  // The focus follows the next open set (in a superset from round to round). `followed` is the current exercise the focus has
  // already answered to: a change of another exercise sets it, so the focus stays where the rider is.
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (currentRid && currentRid !== followed.current) set({ openRid: currentRid });
    followed.current = currentRid;
  }, [currentRid, set]);

  // The rest end is armed once per rest (not per tick); skipping or leaving cancels it.
  const restEnd = w.rest ? w.rest.startMs + w.rest.durationS * 1000 : null;
  useEffect(() => { port.restAlarm?.(restEnd !== null && restEnd > latest.current.now() ? restEnd : null); }, [restEnd, port, latest]);
  useEffect(() => () => { port.restAlarm?.(null); }, [port]);

  // Unsaved work on this device always wins. Only a clean store steps aside for what happened elsewhere.
  useEffect(() => {
    if (!remote || remote === mountList.current || leaving.current) return;
    const { w: cur, onLeave: leave } = latest.current;
    const rec = remote.find((r) => r.id === cur.id);
    if (rec && rec.updatedMs <= store.updatedMs()) return; // ours, or older
    const copyNote = () => (remote.some((r) => !r.deleted && bodyOf('workout', r).keptCopyOf === cur.id) ? ' Die Fassung mit mehr Sätzen liegt als Kopie im Verlauf.' : '');
    const stepAside = (message: string, stay: string) => {
      store.flushDrafts(); // a note still being typed counts as unsaved work
      if (store.dirty()) { if (rec) store.reload(rec); setNotice(stay); return; }
      closeStore(port, store);
      leave(message);
    };
    if (!rec) {
      if (!store.everSaved()) return; // never saved yet: the list cannot know it, keep it open and keep retrying
      stepAside(`Dieses Training wurde auf einem anderen Gerät gelöscht. Die Ansicht wurde neu geladen.${copyNote()}`, 'Dieses Training wurde auf einem anderen Gerät gelöscht. Deine Änderungen hier bleiben offen und werden weitergeschrieben.');
    } else if (rec.deleted) {
      stepAside(`Dieses Training wurde auf einem anderen Gerät gelöscht. Die Ansicht wurde neu geladen.${copyNote()}`, 'Dieses Training wurde auf einem anderen Gerät gelöscht. Deine Änderungen hier bleiben offen und werden weitergeschrieben.');
    } else if (bodyOf('workout', rec).endMs !== null) {
      stepAside('Dieses Training wurde auf einem anderen Gerät beendet. Die Ansicht wurde neu geladen.', 'Dieses Training wurde auf einem anderen Gerät beendet. Deine ungespeicherten Änderungen hier bleiben offen und werden weitergeschrieben.');
    } else {
      store.reload(rec);
    }
  }, [remote, store, port, latest, setNotice]);

  // A finish that could not be saved at first leaves the screen once a retry succeeds.
  useEffect(() => {
    if (pendingLeave.current && save === 'saved' && w.endMs !== null) {
      const m = pendingLeave.current; pendingLeave.current = null;
      void markUsed(port, [w], latest.current.now()); closeStore(port, store);
      latest.current.onLeave(m, m === FINISHED_MSG ? w.id : undefined);
    }
  }, [save, w, port, store, latest]);

  const act = useCallback((fn: (x: TrackedWorkout) => TrackedWorkout) => void store.apply(fn), [store]);
  const uiNow = useLatest(ui);
  /** The exercise on the focus card, from the newest state. */
  const focusNow = useCallback(() => focusExercise(store.current(), uiNow.current.openRid, currentSet(store.current())?.ex ?? null), [store, uiNow]);
  /** Applies f and puts the focus on `rid`, wherever the next open set is afterwards. */
  const actFocused = useCallback((rid: string, fn: (x: TrackedWorkout) => TrackedWorkout) => {
    act(fn);
    followed.current = currentSet(store.current())?.ex ?? null;
    set({ openRid: rid });
  }, [act, set, store]);
  /** A change of the exercise `rid`: one that is not on the focus card never moves the focus. */
  const actOn = useCallback((rid: string, fn: (x: TrackedWorkout) => TrackedWorkout) => {
    const focus = focusNow();
    if (focus && focus.rid !== rid) actFocused(focus.rid, fn); else act(fn);
  }, [act, actFocused, focusNow]);
  /** Removes or swaps one exercise at once and offers to take it back. */
  const changeOne = (rid: string, fn: (x: TrackedWorkout) => TrackedWorkout, text: string) => {
    const before = store.current();
    const focus = focusNow()?.rid ?? null;
    actOn(rid, fn);
    const after = store.current();
    if (after === before) return;
    const freshRid = after.exercises.find((e) => !before.exercises.some((x) => x.rid === e.rid))?.rid ?? null;
    set({ undo: { rid, freshRid, before, after: after.exercises, focus, text } });
  };
  const titleOf = (rid: string) => store.current().exercises.find((e) => e.rid === rid)?.title ?? '';
  const removeOne = (rid: string) => changeOne(rid, (x) => removeExercise(x, rid), `Du hast ${titleOf(rid)} entfernt.`);
  const swapOne = (rid: string, ex: Exercise) => changeOne(rid, (x) => swapExercise(x, rid, ex, history, studios), `Du hast ${titleOf(rid)} gegen ${ex.title} getauscht.`);
  const takeBack = () => {
    const u = uiNow.current.undo;
    if (!u) return;
    set({ undo: null });
    const back = (x: TrackedWorkout) => restoreExercise(x, u.before, u.rid, u.freshRid);
    if (u.focus) actFocused(u.focus, back); else act(back);
  };
  /** After a move the weights follow the new place; in another studio than the plan's nothing is recomputed. */
  const refit = (to: TrackedWorkout): TrackedWorkout => {
    if (otherStudio(to.planStudio, studioHere, studios)) return to;
    const snap = (id: string, kg: number): number => {
      const equipment = catalog.find((c) => c.id === id)?.equipment ?? '';
      return snapDown(kg, ladderHere(id, equipment, history, studioHere, overrides, studios.renames, bars).ladder);
    };
    const r = refitPlaces(to, catalog, snap);
    if (r.changed.length > 0) setNotice(`Die Gewichte von ${r.changed.length > 1 ? `${r.changed.slice(0, -1).join(', ')} und ${r.changed[r.changed.length - 1]}` : r.changed[0]} passen jetzt zur neuen Reihenfolge.`);
    return r.workout;
  };
  /**
   * Sets the weight of one set. A new weight in an open work set starts the offer for the following sets; typing on keeps
   * the weight the set had before the first keystroke, so "4", "45" ask about the same sets.
   */
  const editWeight = useCallback((exRid: string, setRid: string, weightKg: number | null) => {
    const s = store.current().exercises.find((x) => x.rid === exRid)?.sets.find((x) => x.rid === setRid);
    act((x) => {
      const next = editSet(x, exRid, setRid, { weightKg });
      // A weight typed into an open work set of an exercise with Bo's estimate is the answer: the question ends.
      const e = next.exercises.find((y) => y.rid === exRid);
      const typed = !!s && s.doneMs === null && s.type !== 'warmup' && s.weightKg !== weightKg;
      return e && typed && e.sets.some((y) => y.estimatedKg) && !e.estimateAsk?.ended ? setEstimateAsk(next, exRid, answered(e, 'end')) : next;
    });
    set({ estimateTaken: null });
    if (!s) return;
    const cur = uiNow.current.weightOffer;
    const same = cur && cur.setRid === setRid ? cur : null;
    const oldKg = same ? same.oldKg : s.weightKg;
    const offerable = s.doneMs === null && s.type !== 'warmup';
    if (!offerable) { set({ weightOffer: null, weightTaken: null }); return; }
    if (weightKg === null) { if (!same) set({ weightOffer: null, weightTaken: null }); return; }
    set({ weightTaken: null, weightOffer: oldKg !== null && oldKg !== weightKg ? { exRid, setRid, oldKg, newKg: weightKg } : null });
  }, [store, act, set, uiNow]);

  // A double tap on a big button lands on what the first tap just put in its place (the next set, a second new set).
  // So a second tap of the same kind within a moment is ignored. Wall clock on purpose: the injected `now` may stand still.
  const lastTap = useRef<Record<'confirm' | 'add', number>>({ confirm: -Infinity, add: -Infinity });
  const tapOnce = useCallback((kind: 'confirm' | 'add'): boolean => {
    const t = performance.now();
    if (t - lastTap.current[kind] < TAP_GUARD_MS) return false;
    lastTap.current[kind] = t;
    return true;
  }, []);

  /**
   * Confirms exactly this set, and only while it is still open in the newest state. In a superset the focus moves on to the
   * group's next set (round by round, also when the group is trained ahead of earlier exercises). When it was the last open
   * set of its exercise and its group, the focus moves on to the next open set of the workout (the same exercise when none is left).
   */
  const confirmShown = useCallback((exRid: string, setRid: string) => {
    buzz();
    primeSound();
    // A set ticked in the sheet of another exercise is logged without pulling the focus away from the one being trained.
    const focus = focusNow();
    const confirmed = store.current().exercises.find((y) => y.rid === exRid);
    const elsewhere = !!focus && focus.rid !== exRid && (focus.supersetId === null || focus.supersetId !== confirmed?.supersetId);
    set({ thanked: null, justDone: setRid, weightTaken: null, weightOffer: null, estimateTaken: null });
    let finished = false;
    act((x) => {
      if (x.exercises.find((y) => y.rid === exRid)?.sets.find((y) => y.rid === setRid)?.doneMs !== null) return x;
      const next = confirmSet(x, exRid, setRid, latest.current.now(), catalog);
      finished = next.exercises.find((y) => y.rid === exRid)?.sets.every((y) => y.doneMs !== null) ?? false;
      return next;
    });
    if (elsewhere) {
      followed.current = currentSet(store.current())?.ex ?? null;
      set({ openRid: focus.rid });
      return;
    }
    const group = nextInSuperset(store.current(), exRid);
    if (group) set({ openRid: group.ex });
    else if (finished) set({ openRid: currentSet(store.current())?.ex ?? exRid });
  }, [act, set, store, latest, catalog, focusNow]);

  async function end(choice?: FinishChoice) {
    if (ending.current) return;
    ending.current = true; leaving.current = true;
    try {
      store.flushDrafts(); // a note still being typed is part of what gets finished
      const r = await store.finish(choice);
      if (r.status === 'ask') { leaving.current = false; set({ ask: r }); return; }
      set({ ask: null });
      const msg = r.status === 'discard' ? 'Das Training wurde verworfen.' : FINISHED_MSG;
      if (!r.saved) {
        if (r.status === 'finished') pendingLeave.current = msg; // stays here, calmly, until a retry works
        else leaving.current = false;
        return;
      }
      if (r.status === 'finished') await markUsed(port, [latest.current.w], now());
      closeStore(port, store);
      onLeave(msg, r.status === 'finished' ? w.id : undefined);
    } finally { ending.current = false; }
  }
  const endRef = useLatest(end);
  const autoEnded = useRef(false);
  useEffect(() => { if (autoEnd && !autoEnded.current) { autoEnded.current = true; void endRef.current(); } }, [autoEnd, endRef]);

  // Throw the workout away on purpose, after the confirm: the same one-shot delete as "Verwerfen" on the open card.
  async function discard() {
    if (ending.current) return;
    ending.current = true; leaving.current = true;
    try {
      store.flushDrafts();
      if (!(await store.remove())) { leaving.current = false; setNotice('Das konnte gerade nicht gespeichert werden. Das Training bleibt offen. Versuch es gleich nochmal.'); return; }
      closeStore(port, store);
      onLeave('Das Training wurde verworfen.');
    } finally { ending.current = false; }
  }

  const known = knownStudios([...history, w], studios.renames, studios.picks, studios.hidden);

  return {
    port, store, history, now, newId, w, save, ui, set, toggleNote, askCoach, setNotice, tapOnce, confirmShown, editWeight, holdProps, wasHeld, releaseHold,
    catalog, excluded, studios, overrides, bars, studioHere, statsMuscles, chooseStep, chooseBarType, chooseBarKg, addBarType, renameBarType, deleteBarType, currentRid, known, act, actOn, actFocused, removeOne, swapOne, takeBack, refit, end, discard,
  };
}

export type ActiveWorkoutApi = ReturnType<typeof useActiveWorkout>;
