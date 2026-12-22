import { EXERCISES } from '../../src/shared/exercises';
import type { LoggedExercise, LoggedWorkout, RecordKind, TrackedRecord, WorkoutStart } from '../../src/shared/records';

/** Neutral made-up workouts for the habit tests. */
export const T0 = new Date(2026, 10, 1, 18).getTime();
const DAY = 86_400_000;

export const exercise = (id: string, { sets = 3, done = true }: { sets?: number; done?: boolean } = {}): LoggedExercise => ({
  exerciseId: id, title: EXERCISES.find((e) => e.id === id)!.title, supersetId: null, notes: '',
  sets: Array.from({ length: sets }, () => ({ type: 'normal' as const, weightKg: 40, reps: 10, durationS: null, doneMs: done ? T0 : null })),
});
export const workout = (id: string, day: number, exercises: LoggedExercise[], patch: Partial<LoggedWorkout> = {}): LoggedWorkout =>
  ({ id, title: 'Training', startMs: T0 + day * DAY, endMs: T0 + day * DAY + 3_600_000, source: 'pandafit', exercises, ...patch });
export const habitDay = (id: string, day: number, start: WorkoutStart, ids: string[]): LoggedWorkout => workout(id, day, ids.map((x) => exercise(x)), { start });
export const free = (id: string, day: number, ids: string[]): LoggedWorkout => habitDay(id, day, { from: 'empty', ids: [] }, ids);
export const record = (kind: RecordKind, id: string, body: unknown): TrackedRecord => ({ kind, id, updatedMs: T0, deleted: false, body });
export const routine = (id: string, name: string, ids: string[]): TrackedRecord => record('routine', id, {
  name, exercises: ids.map((x) => ({ templateId: x, title: EXERCISES.find((e) => e.id === x)!.title, restS: null, supersetId: null, notes: '', sets: [{ type: 'normal', weightKg: null, reps: null }] })),
});
