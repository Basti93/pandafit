import { bodyOf } from '../../shared/record-bodies';
import { ACTIVITIES_ID, readActivities, type ActivityItem, type ActivityKind } from '../../shared/activities';
import { localDayKey } from '../../shared/dates';
import { dedupeSessions, onePerSession } from '../../shared/history';
import { overlapsByHalf } from '../../shared/overlap';
import type { TrackedRecord } from '../../shared/records';
import { dayParts, type PlanDay, type Sport } from '../../shared/week-plan';

type Merged = { items: ActivityItem[]; known: boolean };

/** Server list plus locally finished workouts, every activity once, newest first. known is false without an activities record.
 * countOnce (the week) counts a session and its kept copies once; the history list shows the copies too. */
export function mergedActivities(activities: TrackedRecord[] | null, workouts: TrackedRecord[] | null, countOnce = false): Merged {
  const record = (activities ?? []).find((r) => r.id === ACTIVITIES_ID && !r.deleted);
  const server = record ? readActivities(record.body) : null;
  const deleted = new Set((workouts ?? []).filter((r) => r.deleted).map((r) => r.id));
  const alive = (workouts ?? []).filter((r) => !r.deleted).map((r) => ({ ...bodyOf('workout', r), id: r.id }));
  const local = (countOnce ? onePerSession(dedupeSessions(alive)) : dedupeSessions(alive)).map((w): ActivityItem => ({
    key: `kraft-${w.id}`, kind: 'kraft', title: w.title || null, sport: 'strength', startMs: w.startMs,
    minutes: Math.max(0, ((w.endMs ?? w.startMs) - w.startMs) / 60000), distanceM: null, avgHr: null, ref: w.id,
  }));
  const spans = local.map((l) => ({ startMs: l.startMs, durationS: l.minutes * 60 }));
  const keys = new Set(local.map((l) => l.key));
  const rest = (server?.items ?? []).filter((s) => {
    if (keys.has(s.key)) return false;
    if (s.kind === 'kraft' && s.ref !== null && deleted.has(s.ref)) return false;
    return !(s.kind === 'kraft' && spans.some((p) => overlapsByHalf(p, { startMs: s.startMs, durationS: s.minutes * 60 })));
  });
  return { items: [...local, ...rest].sort((a, b) => b.startMs - a.startMs), known: server !== null };
}

const SPORT_NAME: [RegExp, string][] = [
  [/running|run\b/i, 'Lauf'], [/cycling|biking|bike/i, 'Rad'], [/strength/i, 'Kraft'], [/yoga/i, 'Yoga'],
  [/walking/i, 'Gehen'], [/hiking/i, 'Wandern'], [/swimming/i, 'Schwimmen'],
];
const KIND_NAME: Record<ActivityKind, string> = { kraft: 'Kraft', rad: 'Rad', lauf: 'Lauf', andere: 'Aktivität' };

const km = (m: number): string => {
  const k = m / 1000;
  return (k < 10 ? String(Math.round(k * 10) / 10) : String(Math.round(k))).replace('.', ',');
};

/** Short day text: "Lauf 6 km", "Kraft Oberkörper", "Rad 45 Min", "Yoga 30 Min". */
export function activityText(a: ActivityItem): string {
  if (a.kind === 'kraft') return a.title ? `Kraft ${a.title}` : 'Kraft';
  const name = (a.sport && SPORT_NAME.find(([re]) => re.test(a.sport!))?.[1]) ?? (a.sport ? 'Aktivität' : KIND_NAME[a.kind]);
  if (name === 'Lauf' && a.distanceM !== null && a.distanceM > 0) return `Lauf ${km(a.distanceM)} km`;
  return `${name} ${Math.max(1, Math.round(a.minutes))} Min`;
}

export type DayRow = { date: string; done: string[]; kinds: ActivityKind[]; plan: PlanDay | null; rest: boolean };

const SPORT_KIND: Record<Sport, ActivityKind | null> = { bike: 'rad', gym: 'kraft', run: 'lauf', mobility: 'andere', rest: null };

/** The plan day without the parts already done today (same kind of activity); null when nothing is left. */
function openParts(d: PlanDay, items: ActivityItem[]): PlanDay | null {
  const parts = dayParts(d);
  const open = parts.filter((p) => { const k = SPORT_KIND[p.sport]; return k === null || !items.some((a) => a.kind === k); });
  // Rest has nothing to hide: a rest day stays as it is.
  if (open.length === parts.length) return d;
  const real = open.filter((p) => p.sport !== 'rest');
  if (real.length === 0) return null;
  const { also: _also, long, ...base } = d;
  const keepsFirst = real[0] === parts[0];
  return { ...base, ...(keepsFirst && long ? { long } : {}), sport: real[0]!.sport, hardness: real[0]!.hardness, ...(real[1] ? { also: real[1] } : {}) };
}

/** Past days show only what was done (or Ruhetag), today the done part plus the rest of the plan, later days the plan. */
export function doneDays(dates: string[], today: string, plan: PlanDay[] | null, merged: Merged): DayRow[] {
  return dates.map((date): DayRow => {
    const planDay = plan?.find((p) => p.date === date) ?? null;
    if (date > today) return { date, done: [], kinds: [], plan: planDay, rest: false };
    const items = activitiesOn(merged, date) ?? [];
    const done = items.map(activityText);
    const kinds = items.map((a) => a.kind);
    if (date < today) return { date, done, kinds, plan: null, rest: done.length === 0 && merged.known };
    return { date, done, kinds, plan: planDay ? openParts(planDay, items) : null, rest: false };
  });
}

/** Rows that only show the plan, for weeks that have not started. */
export const planRows = (days: PlanDay[]): DayRow[] => days.map((d) => ({ date: d.date, done: [], kinds: [], plan: d, rest: false }));

/** The items of one local date, oldest first; null when the activities are unknown and no local item is there. */
export function activitiesOn(merged: { items: ActivityItem[]; known: boolean }, date: string): ActivityItem[] | null {
  const items = merged.items.filter((a) => localDayKey(a.startMs) === date).sort((a, b) => a.startMs - b.startMs);
  if (!merged.known && items.length === 0) return null;
  return items;
}

/** Whether something was already done on a date (a training, also a running one, or mobility): such a day is not moved any more. */
export function dayDone(date: string, merged: Merged, workouts: TrackedRecord[] | null, mobility: TrackedRecord[] | null): boolean {
  if ((activitiesOn(merged, date)?.length ?? 0) > 0) return true;
  // merged holds finished workouts only.
  if ((workouts ?? []).some((r) => { const w = bodyOf('workout', r); return !r.deleted && w.endMs === null && localDayKey(w.startMs) === date; })) return true;
  return (mobility ?? []).some((r) => {
    const ms = (r.body as { doneMs?: unknown } | null)?.doneMs;
    return !r.deleted && typeof ms === 'number' && localDayKey(ms) === date;
  });
}
