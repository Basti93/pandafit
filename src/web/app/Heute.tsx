import { bodyOf } from '../../shared/record-bodies';
import { useEffect, useMemo, useState } from 'react';
import { readStats, STATS_ID } from '../../shared/stats';
import { WorkoutSummary, pendingSummary, summaryLine, setPendingSummary } from '../../tracking/ui/WorkoutSummary';
import { dayMonthLongOfKey, localDayKey, timeLabel, weekdayOfKey } from '../../shared/dates';
import { addDays, planFor } from '../../shared/week-plan';
import { bikeOf } from '../../tracking/ui';
import { TodayCard, strengthNow, todayPlan, type GymPart } from '../../tracking/ui/TodayCard';
import { DaySheet } from '../../tracking/ui/DaySheet';
import { useOpenProposals } from '../../tracking/ui/proposals';
import { useWeekDays } from '../../tracking/ui/week-days';
import { SPORT_ICON } from '../../tracking/ui/week-path';
import { planDayLabel, planGymLine } from '../../tracking/ui/plan-text';
import { tomorrowTarget } from '../today/tomorrow';
import { BoBubble, MainCard, RowCard, WeekPath } from '../../tracking/ui/kit';
import { Finisher } from '../../tracking/ui/FinisherCard';
import { GarminWorkoutUploadFor } from '../../tracking/ui/GarminWorkoutUpload';
import { complaintsOpenIn, FINISHER_WINDOW_MS, finisherOf, latestFinishedStrength } from '../../tracking/ui/finisher';
import { mergedActivities, dayDone } from '../../tracking/ui/done-days';
import { MobilityOffer } from '../../tracking/ui/MobilityOffer';
import { useCatalog, useExcluded, usePortRecords } from '../../tracking/ui/hooks';
import { useApp } from '../AppContext';
import { planKeyOf, readDraft } from '../../tracking/plan-draft';
import { mobilityToShow, planIsStale, readPlan } from '../logic';
import { DayMeals } from '../MealsScreen';
import type { MealAt } from '../essen/meals-view';
import { BoMessages, type BoMessage } from '../today/BoMessages';
import { CoachLine } from '../today/CoachLine';
import { dayClip } from '../../tracking/ui/panda-day';
import { dayLine, dayPlanKey } from '../../shared/day-text';
import { ridesOf } from '../../tracking/ui/bike-view';
import { lastFeedback } from '../../tracking/ui/last-feedback';
import { HabitCard, useHabit } from '../../tracking/ui/HabitCard';
import { ComplaintCard, silentComplaint } from '../../tracking/ui/ComplaintCard';

const readClosed = (storage: { getItem(k: string): string | null }, key: string): string[] => {
  try { const v: unknown = JSON.parse(storage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
};

/** "14:44" today, "gestern 13:34" the day before, "Sa., 13:34" earlier: an old open workout shows as old. */
export const sinceText = (ms: number, now: number): string => {
  if (localDayKey(ms) === localDayKey(now)) return timeLabel(ms);
  const day = new Date(now); day.setDate(day.getDate() - 1);
  if (localDayKey(ms) === localDayKey(day.getTime())) return `gestern ${timeLabel(ms)}`;
  return `${new Date(ms).toLocaleDateString('de-DE', { weekday: 'short' })}, ${timeLabel(ms)}`;
};

export function Heute({ goTraining, goRun, goBike, goCoach, goQuestion, skipQuestion, goneQuestions = [], goProfile, goMeal, meals, planning }: { goTraining: (entry?: 'resume' | 'plan') => void; goRun?: () => void; goBike?: () => void; goCoach: () => void; /** A question of Bo's plan was tapped: the chat opens with it. */ goQuestion?: (question: string) => void; /** "Überspringen" under a question; false when it could not be sent. */ skipQuestion?: (question: string) => Promise<boolean>; /** Questions already answered or skipped on this device. */ goneQuestions?: readonly string[]; goProfile: () => void; goMeal?: (at: MealAt) => void; meals: boolean; /** Something is switched on (strength plan, meals, running, a bike plan): then the "what can I plan" card goes. */ planning: boolean }) {
  const { port, env, account } = useApp();
  const plans = usePortRecords(port, 'plan').records;
  const mobility = usePortRecords(port, 'mobility').records;
  const weekplans = usePortRecords(port, 'weekplan').records;
  const runs = usePortRecords(port, 'run').records;
  const bikePlan = bikeOf(usePortRecords(port, 'bike').records)?.next ?? null;
  const [sheetDate, setSheetDate] = useState<string | null>(null);
  const daytexts = usePortRecords(port, 'daytext').records;
  const plan = (plans ?? []).find((r) => r.id === 'current');
  const p = readPlan(plan);
  const now = env.now();
  const catalog = useCatalog(port);
  const excluded = useExcluded(port);
  const dayKey = localDayKey(now);
  const week = useWeekDays(port, now);
  const session = useMemo(() => mobilityToShow(plan, mobility ?? [], now), [plan, mobility, now]);
  const today = todayPlan(weekplans, now);
  const proposals = useOpenProposals(port, now);
  // A workout still open (here or on another device) is the next thing to do: the newest one.
  const workouts = usePortRecords(port, 'workout').records;
  const activities = usePortRecords(port, 'activities').records;
  const open = (workouts ?? []).filter((r) => bodyOf('workout', r).endMs === null).sort((x, y) => bodyOf('workout', y).startMs - bodyOf('workout', x).startMs)[0];

  // Bo's newest feedback on the last training (strength or ride); "Schließen" hides that one until a new one arrives.
  const rideRecords = usePortRecords(port, 'ride').records;
  const feedbackKey = `pandafit.feedback.closed.${account}`;
  const [closedFeedback, setClosedFeedback] = useState<string[]>(() => readClosed(env.storage, feedbackKey));
  // Only once workouts and rides are loaded, so the bubble does not flip from one feedback to another.
  const feedback = !open && workouts !== null && rideRecords !== null ?lastFeedback({ plan: p, rides: ridesOf(rideRecords), workouts, nowMs: now }) : null;
  const closeFeedback = (id: string) => {
    const next = [...closedFeedback, id].slice(-20);
    setClosedFeedback(next);
    try { env.storage.setItem(feedbackKey, JSON.stringify(next)); } catch { /* then it only stays hidden until the page reloads */ }
  };

  const complaints = usePortRecords(port, 'complaint').records;
  const finished = latestFinishedStrength(workouts, now);
  // A workout still open is the one thing to do: no finish card for an earlier one beside it.
  const finisher = finished && !open ? finisherOf({ workout: finished, nowMs: now, today, activities: mergedActivities(activities, workouts).items, complaintsOpen: complaintsOpenIn(complaints) }) : null;

  // A workout just ended on this device: its summary (with the finisher) stands in "Jetzt dran" until it is closed.
  const [summaryId, setSummaryId] = useState<string | null>(pendingSummary);
  const statsRecords = usePortRecords(port, 'stats').records;
  const nextSteps = useMemo(() => {
    const r = (statsRecords ?? []).find((x) => x.id === STATS_ID && !x.deleted);
    return (r && readStats(r.body)?.next) || [];
  }, [statsRecords]);
  // The summary stays only while it is recent (like the finish card); an unknown, deleted or old one is dropped.
  const summaryWorkout = summaryId && !open ? (workouts ?? []).filter((r) => !r.deleted && r.id === summaryId).map((r) => bodyOf('workout', r)).find((w) => w.endMs !== null) ?? null : null;
  const summary = summaryWorkout && summaryWorkout.endMs !== null && now - summaryWorkout.endMs >= 0 && now - summaryWorkout.endMs <= FINISHER_WINDOW_MS ? summaryWorkout : null;
  const staleSummary = !!summaryId && !open && workouts !== null && !summary;
  useEffect(() => { if (staleSummary) { setPendingSummary(null); setSummaryId(null); } }, [staleSummary]);
  const closeSummary = () => { setPendingSummary(null); setSummaryId(null); };

  const markDone = async () => {
    if (!session) return;
    try { await port.put({ kind: 'mobility', id: session.id, updatedMs: env.now(), deleted: false, body: { doneMs: env.now(), forSession: session.forSession } }); } catch { /* shown again next time */ }
  };

  const mobilityRow = session ? <MobilityOffer key={session.id} session={session} hideKey={`pandafit.mobility.notToday.${account}`} storage={env.storage} now={env.now} onDone={() => void markDone()} /> : undefined;

  // The strength plan: name and one line here, the exercises, the reason and the sets in the sheet "Nächstes Training" in Kraft.
  // A draft of this plan on this device (see plan-draft): the strength part says so.
  const [skipFailed, setSkipFailed] = useState(false);
  const openQuestions = (p?.questions ?? []).filter((q) => !goneQuestions.includes(q));
  const skip = (q: string) => { setSkipFailed(false); void (skipQuestion?.(q) ?? Promise.resolve(false)).then((ok) => { if (!ok) setSkipFailed(true); }); };
  const adjusted = !!p?.workout && readDraft(env.storage, account, planKeyOf({ atMs: p.atMs, workout: p.workout })) !== null;
  const exercises = p?.workout?.exercises.length ?? 0;
  const gymLineText = p?.workout ? planGymLine(p.workout, catalog, excluded) : null;
  const gym: GymPart = {
    name: p?.workout?.name ?? null,
    line: gymLineText,
    start: () => goTraining(),
    view: gymLineText !== null ? () => goTraining('plan') : undefined,
    notes: p && (
      <>
        {adjusted && <p className="muted">Angepasst</p>}
        {planIsStale(p.atMs, now) && <p className="muted">Der Plan ist schon etwas älter. Bo macht einen neuen, sobald er dazu kommt.</p>}
        {exercises === 0 && p.reason && <p className="muted">{p.reason}</p>}
      </>
    ),
  };
  // On a bike day: the planned session, and a way to look at it. The ride itself starts on the Mac.
  const bike = bikePlan && goBike ? { line: `${bikePlan.name}, ${bikePlan.minutes} Min`, view: goBike } : undefined;

  const tomorrow = addDays(dayKey, 1);
  // In Spontan mode the plan rests, as on Woche: no Morgen card.
  const tomorrowPlan = week.spontaneous ? null : planFor(weekplans ?? [], tomorrow);
  // Strength, a ride or a run: the card opens the training itself; rest and mobility keep the day sheet.
  const openTomorrow = () => {
    if (!tomorrowPlan) return;
    const target = tomorrowTarget({ tomorrow: tomorrowPlan, planWorkout: !!p?.workout, canBike: !!goBike, canRun: !!goRun });
    if (target === 'plan') goTraining('plan');
    else if (target === 'kraft') goTraining();
    else if (target === 'rad') goBike?.();
    else if (target === 'lauf') goRun?.();
    else setSheetDate(tomorrow);
  };
  // Nothing planned and nothing switched on: the one card offers to plan.
  // Bo picks his one pose only once the day is known, so he does not change it a moment after the page opens.
  const dayReady = weekplans !== null && workouts !== null && activities !== null && mobility !== null && plans !== null && complaints !== null;
  const setup = !open && weekplans !== null && plans !== null && !today && !planning && !p;

  // Everything Bo has to say, the most pressing first: what waits for an answer, then the sentence of the day, then what is only to read.
  const habit = useHabit(port, open ? null : summary, env.now);
  const doneItems = mergedActivities(activities, workouts).items;
  const complaintsNow = complaintsOpenIn(complaints);
  const afterLine = summary && !open ? summaryLine({ workout: summary, nowMs: now, today, activities: doneItems, complaintsOpen: complaintsNow }) : null;
  const asksPlan = !open && !summary && !finisher && !setup && strengthNow(week.frame, today, dayKey);
  const messages: BoMessage[] = [];
  if (summary && !open && (habit.answered || habit.suggestion)) messages.push({ key: `habit-${summary.id}`, show: (more) => <HabitCard port={port} workout={summary} now={env.now} more={more} /> });
  // Not beside a running workout: there is one thing to do then.
  if (!open && workouts !== null && silentComplaint(complaints ?? [], now)) messages.push({ key: 'complaint', show: (more) => <ComplaintCard port={port} now={env.now} records={complaints ?? []} more={more} /> });
  if (asksPlan) for (const q of openQuestions) messages.push({ key: `question-${q}`, show: (more) => (
    <div role="group" aria-label="Frage von Bo">
      <BoBubble portrait="mini" more={more} actions={<>
        <button type="button" className="secondary" aria-label={`Antworten: ${q}`} onClick={() => (goQuestion ?? goCoach)(q)}>Antworten</button>
        <button type="button" className="link muted" aria-label={`Überspringen: ${q}`} onClick={() => skip(q)}>Überspringen</button>
      </>}>{q}</BoBubble>
    </div>
  ) });
  messages.push({ key: 'day', show: (more) => (
    <CoachLine still={!!open} text={dayLine(daytexts, account, dayKey, weekplans === null ? undefined : dayPlanKey(today)).text} onAsk={goCoach} onProposal={proposals.length > 0 ? goCoach : undefined} more={more}
      pose={dayReady ? dayClip({ today, dateKey: dayKey, mobility: !!session, finisher: !!finisher, open: !!open, offset: 0 }) ?? 'greet' : undefined} />
  ) });
  if (afterLine) messages.push({ key: 'after', show: (more) => <BoBubble portrait="mini" more={more}>{afterLine}</BoBubble> });
  if (feedback && !closedFeedback.includes(feedback.id)) messages.push({ key: 'feedback', show: (more) => (
    <section aria-label="Zu deinem letzten Training" className="tk-feedback">
      <p className="tk-kicker">Zu deinem letzten Training</p>
      <BoBubble portrait="mini" more={more} actions={<button type="button" className="link muted" onClick={() => closeFeedback(feedback.id)}>Schließen</button>}>{feedback.text}</BoBubble>
    </section>
  ) });

  return (
    <div className="tk-screen tk-heute">
      <header className="tk-datehead">
        <h1 className="tk-sr">Heute</h1>
        <p className="tk-dateline">{weekdayOfKey(dayKey)}, {dayMonthLongOfKey(dayKey)}</p>
      </header>
      {week.loaded && <WeekPath days={week.path} kicker="Dein Weg diese Woche" count={week.count} onPick={setSheetDate} />}
      {/* One "Jetzt dran": an open workout, then the summary of the one just ended, then the finish card, then the day of the plan. */}
      {open ? (
        <MainCard kicker="Läuft noch" title={bodyOf('workout', open).title} text={`Seit ${sinceText(bodyOf('workout', open).startMs, now)}`} label="Training läuft noch"
          primary={{ label: 'Weitermachen', onClick: () => goTraining('resume') }} more={mobilityRow} />
      ) : summary ? (
        <><WorkoutSummary workout={summary} next={nextSteps} onDone={closeSummary} nowMs={now} today={today} activities={doneItems} complaintsOpen={complaintsNow} extra={mobilityRow} bo={false} /><GarminWorkoutUploadFor workout={summary} /></>
      ) : finisher ? <><Finisher f={finisher} mobility={mobilityRow} /><GarminWorkoutUploadFor workout={finished} /></>
        : setup ? (
          <MainCard kicker="Jetzt dran" title="Dein Plan" label="Was Pandafit planen kann"
            text="Krafttraining, Laufen und Essen schaltest du im Profil ein. Die Woche planst du dann mit Bo."
            primary={{ label: 'Woche planen', onClick: goCoach }} secondary={{ label: 'Im Profil auswählen', onClick: goProfile }} more={mobilityRow} />
        ) : <TodayCard port={port} weekplans={weekplans} runs={runs} nowMs={now} gym={gym} onRun={goRun} bike={bike} extra={mobilityRow}
          onMove={week.spontaneous || dayDone(dayKey, mergedActivities(activities, workouts), workouts, mobility) ? undefined : () => setSheetDate(dayKey)} />}
      {skipFailed && <p role="alert" className="tk-note">Das ging gerade nicht. Versuch es gleich nochmal.</p>}
      <BoMessages messages={messages} />
      {meals && goMeal && <DayMeals port={port} now={env.now} onOpen={goMeal} />}
      {tomorrowPlan && <RowCard icon={SPORT_ICON[tomorrowPlan.sport]} kicker="Morgen" title={planDayLabel(tomorrowPlan)} onClick={openTomorrow} />}
      {sheetDate && <DaySheet port={port} date={sheetDate} now={env.now} spontaneous={week.spontaneous} onClose={() => setSheetDate(null)} />}
    </div>
  );
}
