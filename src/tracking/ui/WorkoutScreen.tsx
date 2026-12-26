import { bodyOf } from '../../shared/record-bodies';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GymWorkout } from '../../shared/gym/types';

import { readStats, STATS_ID } from '../../shared/stats';

import { dateKey } from '../../shared/day-rating';

import { mergedActivities } from './done-days';
import { complaintsOpenIn } from './finisher';
import { planFor } from '../../shared/week-plan';

import type { TrackingPort } from '../ports';
import { startEmpty, type StartPlan, type TrackedWorkout } from '../session';
import { acquireStore } from '../registry';
import { createWorkoutStore } from '../store';

import { finishedWorkouts, useCatalog, useExcluded, usePortRecords, type WorkoutStore } from './hooks';

import { SyncNote } from './SyncNote';
import { StudioSheet } from './StudioSheet';
import { BoBubble, MainCard, PillButton, Row, RowList, Sheet } from './kit';
import { planGymLine, planMinutes } from './plan-text';
import { WorkoutSummary, pendingSummary, setPendingSummary } from './WorkoutSummary';
import { defaultStudio, knownStudios, resolveStudio, studioStateOf } from '../../shared/studio';
import { hideStudio, rememberStudio, removeStudio, renameStudio } from '../studios';

import type { GymOutlook as Outlook } from '../../shared/gym-outlook';
import { clearDraft, deviceStorage, draftDropped, planKeyOf, readDraft, startFromDraft, writeDraft, type DraftStorage } from '../plan-draft';
import { PlanSheet } from './PlanSheet';
import { HabitCard } from './HabitCard';
import { LengthQuestion } from './LengthQuestion';

import { prepareStart } from './workout/prepareStart';
import { ActiveWorkout } from './workout/ActiveWorkout';
import { OpenCard } from './workout/OpenCard';
import { markUsedNow } from './workout/markUsed';
import { useLatest } from './workout/useLatest';
export { planLine, prepareStart } from './workout/prepareStart';

export function WorkoutScreen({ port, plan = null, planMeta = null, account = 'local', storage = deviceStorage(), openPlan = false, onOpened, routine = null, resume = false, onActive, onDone, now = Date.now, newId = () => crypto.randomUUID() }: {
  port: TrackingPort; plan?: GymWorkout | null; routine?: StartPlan | null;
  /** The plan record around `plan`: its time (the draft's key) and the coach's words for the sheet "Nächstes Training". */
  planMeta?: { atMs: number; dateText?: string; reason: string | null; note: string | null; outlook: Outlook | null } | null;
  /** The draft of the next workout lives on this device, per account (see plan-draft). Null: only in memory. */
  account?: string; storage?: DraftStorage | null;
  /** Open the sheet "Nächstes Training" at once (from Heute), once. */
  openPlan?: boolean;
  /** Told when the sheet from `openPlan` has opened, so the page around it clears the request and a remount does not open it again. */
  onOpened?: () => void;
  /** Open the newest open workout at once (from "Weitermachen" on Heute), once. */
  resume?: boolean;
  /** Told whether a workout is running on this screen, so the page around it can drop its own navigation. */
  onActive?: (active: boolean) => void;
  /** A saved finish: the page around it leads on at once (to Heute, which shows the summary), and "Schließen" on a summary shown here leads on too. */
  onDone?: () => void;
  now?: () => number; newId?: () => string;
}) {
  const workoutsQ = usePortRecords(port, 'workout');
  const routinesQ = usePortRecords(port, 'routine');
  const workouts = workoutsQ.records;
  const catalog = useCatalog(port);
  const excluded = useExcluded(port);
  const [store, setStore] = useState<{ s: WorkoutStore; autoEnd: boolean; notice?: string | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [summaryId, setSummaryId] = useState<string | null>(() => (onDone ? null : pendingSummary())); // with a page around, Heute shows the summary
  const statsQ = usePortRecords(port, 'stats').records;
  const weekplansQ = usePortRecords(port, 'weekplan').records;
  const activitiesQ = usePortRecords(port, 'activities').records;
  const complaintsQ = usePortRecords(port, 'complaint').records;
  const starting = useRef(false);
  const started = useRef<StartPlan | null>(null);
  const history = finishedWorkouts(workouts);
  const openRecs = useMemo(() => (workouts ?? []).filter((r) => bodyOf('workout', r).endMs === null).sort((a, b) => bodyOf('workout', b).startMs - bodyOf('workout', a).startMs), [workouts]);
  // What the effects below read when they fire; they fire on their own triggers, not when these change.
  const cur = useLatest({ store, openRecs, port, now, plan, routine, onOpened, onActive });

  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [studioOpen, setStudioOpen] = useState(false);
  const [others, setOthers] = useState(false);
  const resumed = useRef(false);
  const running = store !== null;
  // Before paint: the app frame steps aside in the same frame the workout shows.
  useLayoutEffect(() => { cur.current.onActive?.(running); return () => cur.current.onActive?.(false); }, [running, cur]);
  useEffect(() => {
    const c = cur.current;
    if (!resume || resumed.current || c.store || !workouts || c.openRecs.length === 0) return;
    resumed.current = true;
    setStore({ s: acquireStore(c.port, c.openRecs[0]!, c.now), autoEnd: false });
  }, [resume, workouts, cur]);
  const logged = (workouts ?? []).filter((r) => !r.deleted).map((r) => bodyOf('workout', r));
  const studioRecords = usePortRecords(port, 'studio').records;
  const studios = useMemo(() => studioStateOf(studioRecords ?? []), [studioRecords]);
  const studio = chosen ?? defaultStudio(logged, studios.renames, studios.picks);
  const summary = summaryId ? logged.find((x) => x.id === summaryId && x.endMs !== null) ?? null : null;
  const nextSteps = useMemo(() => {
    const r = (statsQ ?? []).find((x) => x.id === STATS_ID && !x.deleted);
    return (r && readStats(r.body)?.next) || [];
  }, [statsQ]);
  const saveFailed = () => setMessage('Das konnte gerade nicht gespeichert werden. Versuch es gleich nochmal.');
  // A studio with workouts is hidden (they keep it), one without is removed. Another known studio takes its place.
  const awayStudio = (name: string, used: boolean) => {
    const gone = resolveStudio(name, studios.renames).toLowerCase();
    const other = knownStudios(logged, studios.renames, studios.picks, studios.hidden).find((n) => n.toLowerCase() !== gone);
    setChosen(other);
    void (used ? hideStudio(port, name, now()) : removeStudio(port, name, now()))
      .then(() => (other ? rememberStudio(port, other, now() + 1) : undefined)).catch(saveFailed);
  };

  async function begin(w: TrackedWorkout, startNotice: string | null = null): Promise<boolean> {
    if (starting.current) return false; // a double tap makes one workout
    starting.current = true;
    try {
      const s = acquireStore(port, studio ? { ...w, studio } : w, now);
      await s.apply((x) => x); // saved (or flagged) before the screen shows it
      setMessage(null); setPendingSummary(null); setSummaryId(null);
      setStore({ s, autoEnd: false, notice: startNotice });
      return true;
    } finally { starting.current = false; }
  }
  // The reads before a start hold the same lock as begin: a second tap while they run makes no second workout.
  // Null: a start is already under way. The lock is handed straight on to begin (no await in between).
  async function prepareLocked(g: StartPlan) {
    if (starting.current) return null;
    starting.current = true;
    try { return await prepareStart(port, g, { now, newId, catalog, studio, studios }); } finally { starting.current = false; }
  }
  // A start from a plan: prepareStart, then begin; a finished workout whose change mark got lost is made up here.
  const startPlan = async (g: StartPlan): Promise<boolean> => {
    const prepared = await prepareLocked(g);
    if (!prepared) return false;
    const { workout, notice } = prepared;
    if (!(await begin(workout, notice))) return false;
    await markUsedNow(port, now);
    return true;
  };

  // The next workout, changed before it starts: kept per plan (a new coach plan drops it), in memory as well, so a storage that
  // throws only loses it when the screen goes. Starting with a draft takes the draft; without one the start is as above.
  const planKey = plan ? planKeyOf({ atMs: planMeta?.atMs ?? 0, workout: plan }) : null;
  const [mem, setMem] = useState<{ key: string; w: TrackedWorkout | null } | null>(null);
  const storedDraft = useMemo(() => (planKey && storage ? readDraft(storage, account, planKey) : null), [planKey, storage, account]);
  const kept = planKey === null ? null : mem?.key === planKey ? mem.w : storedDraft;
  // A draft holds the weights of the studio it was made for: in another studio it never starts (it is dropped once all is read).
  const sameStudio = (a?: string, b?: string): boolean => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  const draft = kept && sameStudio(kept.studio, studio) ? kept : null;
  const [dropped, setDropped] = useState(false);
  useEffect(() => { if (planKey && storage && draftDropped(storage, account, planKey)) setDropped(true); }, [planKey, storage, account]);
  const [sheet, setSheet] = useState<{ key: string; base: TrackedWorkout; notice: string | null; also: string | null } | null>(null);
  const changeDraft = (w: TrackedWorkout) => {
    if (!planKey) return;
    setMem({ key: planKey, w });
    if (storage) writeDraft(storage, account, planKey, w);
  };
  const dropDraft = useCallback(() => {
    if (!planKey) return;
    setMem({ key: planKey, w: null });
    if (storage) clearDraft(storage, account);
  }, [planKey, storage, account]);
  useEffect(() => {
    if (!kept || draft || workouts === null || studioRecords === null) return; // still reading: the studio is not known yet
    dropDraft();
    setDropped(true);
  }, [kept, draft, workouts, studioRecords, dropDraft]);
  const lookAt = async (g: GymWorkout) => {
    if (!planKey) return;
    const key = planKey;
    const { workout, notice, also } = await prepareStart(port, g, { now, newId, catalog, studio, studios });
    setSheet({ key, base: workout, notice, also });
  };
  // A draft without exercises never starts (the sheet's button is off then): the plan starts instead, and the draft goes.
  const startNext = async (g: GymWorkout, also?: string | null) => {
    const d = draft;
    if (!d || d.exercises.length === 0) { if ((await startPlan(g)) && d) dropDraft(); return; }
    let said = also;
    if (said === undefined) { const prepared = await prepareLocked(g); if (!prepared) return; said = prepared.also; }
    if (!(await begin(startFromDraft(d, now(), newId()), said))) return;
    setSheet(null);
    dropDraft();
    await markUsedNow(port, now);
  };
  const actions = useLatest({ lookAt, startPlan });
  const openedPlan = useRef(false);
  useEffect(() => {
    const c = cur.current;
    if (!openPlan || openedPlan.current || !c.plan || !workouts || c.openRecs.length > 0 || c.store) return;
    openedPlan.current = true;
    void actions.current.lookAt(c.plan).then(() => cur.current.onOpened?.());
  }, [openPlan, workouts, planKey, cur, actions]);

  useEffect(() => {
    const c = cur.current;
    if (routine && workouts && c.openRecs.length === 0 && !c.store && started.current !== routine) { started.current = routine; void actions.current.startPlan(routine); }
  }, [routine, workouts, cur, actions]);

  if (store) return <ActiveWorkout port={port} store={store.s} history={history} now={now} newId={newId} autoEnd={store.autoEnd} startNotice={store.notice} onMinimize={() => setStore(null)} onLeave={(m, finishedId) => {
    setStore(null);
    if (!finishedId) { setMessage(m); return; }
    setPendingSummary(finishedId); setMessage(null);
    if (onDone) onDone(); // saved: straight on to Heute, where the summary stands
    else setSummaryId(finishedId);
  }} />;
  if (workoutsQ.failed) {
    return (
      <div className="tk-screen">
        <p role="status" className="tk-note">Deine Trainings konnten gerade nicht gelesen werden. Es ist nichts verloren, versuch es gleich nochmal.</p>
        <button type="button" className="secondary" onClick={workoutsQ.retry}>Nochmal versuchen</button>
      </div>
    );
  }
  if (workouts === null) return <div className="tk-screen"><p className="muted">Einen Moment …</p></div>;

  if (resume && !resumed.current && openRecs.length > 0) return <div className="tk-screen"><p className="muted">Einen Moment …</p></div>; // opening it at once, no card in between
  if (openRecs.length > 0) {
    return (
      <div className="tk-screen">
        {message && <p role="status" className="tk-note">{message}</p>}
        {openRecs.map((rec, i) => (
          <OpenCard key={rec.id} rec={rec} primary={i === 0}
            onResume={() => setStore({ s: acquireStore(port, rec, now), autoEnd: false })}
            onEnd={() => setStore({ s: acquireStore(port, rec, now), autoEnd: true })}
            onDiscard={async () => {
              // One-shot: a throwaway store, disposed at once, so a failed delete is never retried.
              const once = createWorkoutStore(port, rec, now);
              const ok = await once.remove().finally(() => once.dispose());
              if (!ok) setMessage('Das konnte gerade nicht gespeichert werden. Das Training bleibt offen. Versuch es gleich nochmal.');
            }} />
        ))}
      </div>
    );
  }

  const routines = routinesQ.records ?? [];
  const boText = planMeta?.reason || planMeta?.note;
  const studioKnown = knownStudios(logged, studios.renames, studios.picks, studios.hidden);
  return (
    <div className="tk-screen">
      {message && <p role="status" className="tk-note">{message}</p>}
      {summary && <WorkoutSummary workout={summary} next={nextSteps} onDone={() => { setPendingSummary(null); setSummaryId(null); onDone?.(); }}
        nowMs={now()} today={planFor(weekplansQ ?? [], dateKey(now()))} activities={mergedActivities(activitiesQ, workouts).items} complaintsOpen={complaintsOpenIn(complaintsQ)}
        habit={<HabitCard key={summary.id} port={port} workout={summary} now={now} />} />}
      <SyncNote port={port} />
      {!summary && (
        <>
          {plan ? (
            <MainCard kicker="Nächstes Training" title={plan.name} text={planGymLine(draft ?? plan, catalog, excluded)}
              primary={{ label: 'Training starten', onClick: () => void startNext(plan) }} secondary={{ label: 'Ansehen', onClick: () => void lookAt(plan) }}
              more={<>
                {draft
                  ? <div className="tk-links"><span className="muted">Du hast den Plan angepasst.</span><button type="button" className="link" onClick={dropDraft}>Zurücksetzen</button></div>
                  : dropped && <p className="muted">Deine Anpassungen passen nicht mehr zum aktuellen Plan oder Studio. Darum gilt wieder der Plan von Bo.</p>}
                <LengthQuestion port={port} planKey={planKey!} minutes={planMinutes(draft ?? plan, catalog, excluded)} adjusted={draft !== null} account={account} storage={storage} now={now} />
              </>} />
          ) : (
            <MainCard kicker="Freies Training" title="Kraft" text="Bo hat gerade kein Training für dich geplant. Du kannst frei trainieren oder eine Routine starten."
              primary={{ label: 'Leeres Training starten', onClick: () => void begin(startEmpty(now(), newId())) }} />
          )}
          <div className="tk-pills">
            <PillButton icon="studio" label={studio ?? 'Studio wählen'} name={`Studio ${studio ?? 'wählen'}`} onClick={() => setStudioOpen(true)} />
            {(plan || routines.length > 0) && <PillButton icon="wechsel" label="Anderes Training" onClick={() => setOthers(true)} />}
          </div>
          {plan && boText && <BoBubble portrait="mini">{boText}</BoBubble>}
        </>
      )}
      {studioOpen && (
        <StudioSheet value={studio} known={studioKnown} onClose={() => setStudioOpen(false)}
          onAway={studio ? { used: logged.some((x) => x.studio && resolveStudio(x.studio, studios.renames).toLowerCase() === resolveStudio(studio, studios.renames).toLowerCase()), run: awayStudio } : undefined}
          onChange={(n) => { setChosen(n); if (n) void rememberStudio(port, n, now()).catch(saveFailed); }}
          onRename={(from, to) => { setChosen(to); void renameStudio(port, from, to, now()).catch(saveFailed); }} />
      )}
      {plan && sheet && sheet.key === planKey && (
        <PlanSheet port={port} workout={draft ?? sheet.base} dateText={planMeta?.dateText ?? null} reason={planMeta?.reason ?? null} note={planMeta?.note ?? null} notice={sheet.notice} outlook={planMeta?.outlook ?? null}
          history={history} studios={studios} catalog={catalog} now={now} newId={newId}
          onChange={changeDraft} onClose={() => setSheet(null)}
          onStart={() => { const d = draft; if (d) void startNext(plan, sheet.also); else { setSheet(null); void startPlan(plan); } }} />
      )}
      {others && (
        <Sheet size="small" title="Anderes Training" onClose={() => setOthers(false)}>
          <RowList>
            {routines.map((r) => {
              const body = bodyOf('routine', r);
              return <Row key={r.id} title={`${body.name} starten`} onClick={() => { setOthers(false); void startPlan({ ...body, routineId: r.id }); }} />;
            })}
            <Row title="Leeres Training starten" onClick={() => { setOthers(false); void begin(startEmpty(now(), newId())); }} />
          </RowList>
        </Sheet>
      )}
    </div>
  );
}
