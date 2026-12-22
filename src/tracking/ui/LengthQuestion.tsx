import { useMemo, useState } from 'react';
import { dateKey } from '../../shared/day-rating';
import { frameOf } from '../../shared/frame';
import { bodyOf } from '../../shared/record-bodies';
import { clearlyLonger, gymPlanDate, shorterMinutes, usualGymMinutes, workoutDates } from '../../shared/usual-duration';
import { readLengthAnswer, writeLengthAnswer, type LengthAnswer } from '../length-answer';
import type { DraftStorage } from '../plan-draft';
import type { TrackingPort } from '../ports';
import { useFrame } from './frame-hooks';
import { usePortRecords } from './hooks';

/**
 * On the card "Nächstes Training": when no time is set and the plan is clearly longer than the person's strength workouts
 * usually are, one question. "Kürzer planen" sets the time for the day the plan is for (the coach then plans again),
 * "Passt so" stays quiet for this plan. Nothing blocks the start.
 */
export function LengthQuestion({ port, planKey, minutes, adjusted, account, storage, now }: {
  port: TrackingPort; planKey: string; /** The estimate of what would start: the draft when there is one. */ minutes: number; adjusted: boolean;
  account: string; storage: DraftStorage | null; now: () => number;
}) {
  const workouts = usePortRecords(port, 'workout').records;
  const weekplans = usePortRecords(port, 'weekplan').records;
  const frames = usePortRecords(port, 'frame').all;
  const nowMs = now();
  const { setDay } = useFrame(port, nowMs);
  const [mem, setMem] = useState<{ key: string; answer: LengthAnswer } | null>(null);
  const [failed, setFailed] = useState(false);
  const stored = useMemo(() => (storage ? readLengthAnswer(storage, account, planKey) : null), [storage, account, planKey]);
  const answer = mem?.key === planKey ? mem.answer : stored;
  const logged = useMemo(() => (workouts ?? []).filter((r) => !r.deleted).map((r) => bodyOf('workout', r)), [workouts]);

  if (workouts === null || weekplans === null || frames === null || answer === 'keep') return null;
  const today = dateKey(nowMs);
  const date = gymPlanDate(frameOf(frames, today).mode === 'spontaneous', weekplans, workoutDates(logged), today);
  const frame = frameOf(frames, date);
  const usual = usualGymMinutes(logged, nowMs);
  const say = (a: LengthAnswer) => {
    setMem({ key: planKey, answer: a });
    if (storage) writeLengthAnswer(storage, account, planKey, a);
  };

  if (answer === 'shorter') {
    // Waiting for the new plan (it has another key, which ends this). A time taken back ends it too.
    if (frame.today?.date !== date) return null;
    return <p role="status" className="muted">Bo plant das Training gerade kürzer. Das dauert einen Moment, ohne Netz auch länger. Du kannst trotzdem jederzeit starten.</p>;
  }
  // A time is set for that day, or for today: the person has already said how long it may take. A value for today is also
  // the only dated value the frame holds, so asking now could overwrite it.
  if (frame.effectiveMinutes !== null || frame.today?.date === today) return null;
  if (usual === null || !clearlyLonger(minutes, usual)) return null;
  const shorter = () => {
    setFailed(false);
    void setDay(date, shorterMinutes(usual, weekplans, date)).then(() => say('shorter')).catch(() => setFailed(true));
  };
  return (
    <div role="group" aria-label="Länge des Trainings" className="tk-lengthask">
      <p>Dieses Training dauert etwa {minutes} Minuten. Deine Krafttrainings dauern sonst meist etwa {usual} Minuten.{adjusted ? ' Wenn Bo kürzer plant, gelten deine Anpassungen nicht mehr.' : ''}</p>
      <div className="tk-mainactions">
        <button type="button" className="secondary" onClick={shorter}>Kürzer planen</button>
        <button type="button" className="secondary" onClick={() => say('keep')}>Passt so</button>
      </div>
      {failed && <p role="alert" className="tk-note">Das ging gerade nicht. Versuch es gleich nochmal.</p>}
    </div>
  );
}
