import { resolveCatalogEntry } from '../excluded';
import { executionKey } from '../execution';
import type { Exercise } from '../exercises';
import { limitsFor, type Experience } from '../experience';
import { ruleNumber } from '../training-policy';
import { sessionSetsByGroup } from './session-limits';

/** The limits of one workout that do not depend on the day: the coach's guardrails and the habit suggestions use the same. */
type Planned = { templateId: string; title: string; sets: readonly { type: string }[] };

/** The execution key of an exercise, or null without a catalog entry; the entry is resolved the way the exclusion check does it. */
export function executionKeyOf(e: { templateId: string; title: string }, o: { catalog?: readonly Exercise[]; links?: Readonly<Record<string, string>> }): string | null {
  const c = resolveCatalogEntry(e, o.catalog ?? [], o.links);
  return c ? executionKey(c) : null;
}

/** True when the workout breaks no limit: exercise and set count, one of each execution, fractional sets per muscle. */
export function withinStableLimits(exercises: readonly Planned[], o: { catalog: readonly Exercise[]; experience?: Experience }): boolean {
  if (exercises.length > ruleNumber('gym.max-exercises')) return false;
  const keys = exercises.map((e) => executionKeyOf(e, o) ?? e.templateId);
  if (new Set(keys).size < keys.length) return false;
  const work = (e: Planned): number => e.sets.filter((s) => s.type !== 'warmup').length;
  const lim = limitsFor(o.experience);
  if (exercises.reduce((n, e) => n + work(e), 0) > lim.maxSets) return false;
  const perGroup = sessionSetsByGroup(exercises.map((e) => ({ exercise: resolveCatalogEntry(e, o.catalog), sets: work(e) })));
  return Object.values(perGroup).every((n) => n <= lim.maxSessionFractionalSets);
}
