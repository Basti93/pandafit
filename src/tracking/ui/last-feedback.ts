import { bodyOf } from '../../shared/record-bodies';
import type { PlanBody } from '../../shared/plan-body';
import type { TrackedRecord } from '../../shared/records';
import type { BikeRide } from './bike-view';

/** Product choice: Bo's feedback on the last training stays on Heute for three days. */
export const FEEDBACK_SHOW_MS = 3 * 24 * 60 * 60 * 1000;

/** More sports (run, other Garmin activities) add their value here and one candidate function below. */
export type FeedbackSport = 'gym' | 'bike';
export type Feedback = { id: string; text: string; sport: FeedbackSport; atMs: number };

const filled = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== '';

/** The gym note belongs to the newest finished strength workout at or before the plan; else to the plan itself. */
function gymCandidate(plan: PlanBody | null, workouts: TrackedRecord[] | null): Feedback | null {
  if (!plan || !filled(plan.note)) return null;
  let at = plan.atMs;
  let best = -Infinity;
  for (const r of workouts ?? []) {
    if (r.deleted) continue;
    const end = bodyOf('workout', r).endMs;
    if (end !== null && end <= plan.atMs && end > best) best = end;
  }
  if (best !== -Infinity) at = best;
  return { id: `gym:${plan.atMs}`, text: plan.note.trim(), sport: 'gym', atMs: at };
}

/** The newest ride with a debrief; its end is the start plus the duration. */
function rideCandidate(rides: readonly BikeRide[]): Feedback | null {
  let best: Feedback | null = null;
  for (const r of rides) {
    if (!filled(r.body.debrief)) continue;
    const atMs = r.body.startedAtMs + r.body.durationS * 1000;
    if (!best || atMs > best.atMs) best = { id: `ride:${r.id}`, text: r.body.debrief.trim(), sport: 'bike', atMs };
  }
  return best;
}

/** Bo's newest feedback on a finished training, whatever the sport; null when there is none or it is older than FEEDBACK_SHOW_MS. */
export function lastFeedback(i: { plan: PlanBody | null; rides: readonly BikeRide[]; workouts: TrackedRecord[] | null; nowMs: number }): Feedback | null {
  const all = [gymCandidate(i.plan, i.workouts), rideCandidate(i.rides)].filter((c): c is Feedback => c !== null);
  const newest = all.sort((a, b) => b.atMs - a.atMs)[0];
  return newest && i.nowMs - newest.atMs <= FEEDBACK_SHOW_MS ? newest : null;
}
