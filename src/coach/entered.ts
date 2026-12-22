import { readEntry, type EntrySport } from '../shared/activity-entry';
import type { TrackedRecord } from '../shared/records';
import { dateKey } from './day-load';
import { CYCLING, STRENGTH, type TrainingSession } from './all-training';

/** The sport names the watch uses, so an entered training is read everywhere like a recorded one. */
const WATCH_SPORT: Record<EntrySport, string> = { gym: 'strength_training', bike: 'cycling', run: 'running', swim: 'swimming', other: 'other' };
const SAME: Record<EntrySport, ((s: TrainingSession) => boolean) | null> = {
  gym: (s) => s.source === 'kraft' || STRENGTH.test(s.sport ?? ''),
  bike: (s) => s.source === 'rad' || CYCLING.test(s.sport ?? ''),
  run: (s) => /run/i.test(s.sport ?? ''),
  swim: (s) => /swim/i.test(s.sport ?? ''),
  // "Training" can be anything, so no recorded activity stands for it.
  other: null,
};

export type Entered = { id: string; entry: EntrySport; sport: string; startMs: number; durationS: number };

/** Whether a training of this sport is already recorded on that local date. */
export const isRecorded = (sessions: readonly TrainingSession[], sport: EntrySport, date: string): boolean => {
  const same = SAME[sport];
  return !!same && sessions.some((s) => dateKey(s.startMs) === date && same(s));
};

/** The entered trainings that nothing else recorded (a later sync of the watch wins). */
export function enteredOf(records: readonly TrackedRecord[], recorded: readonly TrainingSession[]): Entered[] {
  return records.flatMap((r) => {
    const e = r.kind === 'entry' && !r.deleted ? readEntry(r.body) : null;
    if (!e || isRecorded(recorded, e.sport, dateKey(e.startMs))) return [];
    return [{ id: r.id, entry: e.sport, sport: WATCH_SPORT[e.sport], startMs: e.startMs, durationS: e.minutes * 60 }];
  });
}

export const enteredSessions = (entered: readonly Entered[]): TrainingSession[] =>
  entered.map((e) => ({ key: `eintrag-${e.id}`, source: 'andere', title: null, sport: e.sport, startMs: e.startMs, minutes: e.durationS / 60 }));
