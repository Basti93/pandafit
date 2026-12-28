import type { Meal, Slot } from '../../shared/meals';

/** A dish of the plan as the variety check sees it. */
export type Planned = { title: string; slot: Slot };
export const plannedOf = (m: Pick<Meal, 'slot' | 'dish'>): Planned => ({ title: m.dish.title, slot: m.slot });

/** Kinds of dishes as German titles end on them. A stew counts as a soup. */
const KINDS: readonly (readonly [string, string])[] = [
  ['suppe', 'suppe'], ['eintopf', 'suppe'], ['salat', 'salat'], ['curry', 'curry'], ['pfanne', 'pfanne'], ['auflauf', 'auflauf'], ['bowl', 'bowl'],
  ['nudeln', 'nudeln'], ['pasta', 'nudeln'], ['bolognese', 'bolognese'], ['risotto', 'risotto'], ['frittata', 'frittata'], ['wraps', 'wrap'], ['wrap', 'wrap'],
];
/** Words that do not tell two dishes of one kind apart. */
const PLAIN = /^(?:(?:rot|grün|gelb|weiß|bunt|cremig|schnell|einfach|warm|kalt|würzig|leicht|klein)(?:e|er|es|en)?|gemüse)$/;

const words = (s: string): string[] => s.toLowerCase().replace(/möhre/g, 'karotte').split(/[^a-zäöüß0-9]+/).filter(Boolean);

/** What a title names before "mit …": its kind (when known) and the main ingredients. */
function core(title: string): { kind: string | null; main: string[]; head: string } {
  const all = words(title.split(/\s(?:mit|auf)\s/i)[0]!);
  const last = all[all.length - 1] ?? '';
  const hit = KINDS.find(([end]) => last.endsWith(end));
  const rest = hit ? [...all.slice(0, -1), last.slice(0, -hit[0].length)] : all;
  return { kind: hit?.[1] ?? null, main: rest.filter((w) => w.length >= 4 && !PLAIN.test(w)), head: all.join(' ') };
}

/**
 * Whether two dishes are the same to someone eating them, also under a varied name: "Rote-Linsen-Suppe mit Möhren" and
 * "Rote-Linsen-Möhren-Suppe mit Joghurt". The same kind with a shared main ingredient counts. Breakfasts are alike by nature
 * (oats with this or that), so there only the same title counts.
 */
export function sameDish(a: Planned, b: Planned): boolean {
  if (words(a.title).join(' ') === words(b.title).join(' ')) return true;
  if (a.slot === 'fruehstueck' || b.slot === 'fruehstueck') return false;
  const x = core(a.title), y = core(b.title);
  // Without a known kind a single word says too little: "Tofu mit Reis" is not "Tofu mit Nudeln", "Gefüllte Paprika mit …" is.
  if (x.kind === null || x.kind !== y.kind) return x.head.includes(' ') && x.head === y.head;
  return x.head === y.head || x.main.some((v) => y.main.some((w) => v.startsWith(w) || w.startsWith(v)));
}
