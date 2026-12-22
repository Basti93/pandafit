import type { DraftStorage } from './plan-draft';

/**
 * What the person answered to "this training is longer than usual", per plan (same key as the draft) and account, on this
 * device: `pandafit.planlength.<account>` = `{ planKey, answer }`. A new plan has another key, so it is asked afresh.
 * A storage that throws never blocks anything: the answer then only lives as long as the screen.
 */
export type LengthAnswer = 'keep' | 'shorter';

const keyFor = (account: string): string => `pandafit.planlength.${account}`;

export function readLengthAnswer(storage: DraftStorage, account: string, planKey: string): LengthAnswer | null {
  try {
    const v = JSON.parse(storage.getItem(keyFor(account)) ?? 'null') as { planKey?: unknown; answer?: unknown } | null;
    return v?.planKey === planKey && (v.answer === 'keep' || v.answer === 'shorter') ? v.answer : null;
  } catch { return null; }
}

export function writeLengthAnswer(storage: DraftStorage, account: string, planKey: string, answer: LengthAnswer): void {
  try { storage.setItem(keyFor(account), JSON.stringify({ planKey, answer })); } catch { /* kept in memory only */ }
}
