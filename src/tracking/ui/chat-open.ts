import { chatThread, proposalAnswer, type ChatEntry } from '../../shared/chat';
import { changesOf } from '../../shared/changes';
import { rulesOf } from '../../shared/personal';
import type { TrackedRecord } from '../../shared/records';
import { readBlock } from '../../shared/block';
import { resumedBlockId } from '../../shared/block-take';
import { weekTaken } from '../week-take';

export type Thread = ReturnType<typeof chatThread>;

export const storedWeek = (plans: TrackedRecord[], weekStart: string): TrackedRecord | undefined => plans.find((x) => x.kind === 'weekplan' && x.id === weekStart);

/** What the stored data says wins over what the chat remembers: a plan written by this proposal is taken, even if the chat note was lost. */
export const weekAnswer = (chat: 'taken' | 'declined' | 'undone' | null, undone: boolean, stored: TrackedRecord | undefined, id: string): 'taken' | 'declined' | 'undone' | null =>
  weekTaken(stored, id) ? 'taken' : undone ? 'undone' : chat;

/**
 * How a week proposal stands. `replaced`: nobody answered it, but Bo made a newer proposal for the same week or the rider took
 * another plan for that week after it (another proposal or a fixed section). Only one week proposal per week ever waits.
 */
export function weekProposalState(thread: Thread, m: ChatEntry, plans: TrackedRecord[]): 'open' | 'taken' | 'declined' | 'undone' | 'replaced' {
  const weekStart = m.proposal?.weekStart ?? '';
  const stored = storedWeek(plans, weekStart);
  const answer = weekAnswer(proposalAnswer(thread, m.id), thread.some((x) => x.undoes === m.id), stored, m.id);
  if (answer !== null) return answer;
  if (thread.slice(thread.findIndex((x) => x.id === m.id) + 1).some((x) => x.proposal?.weekStart === weekStart)) return 'replaced';
  const body = stored && !stored.deleted ? stored.body as { takenFrom?: unknown; acceptedMs?: unknown } | null : null;
  return typeof body?.takenFrom === 'string' && typeof body.acceptedMs === 'number' && body.acceptedMs > m.atMs ? 'replaced' : 'open';
}

/** The messages with a proposal that still waits for an answer: a week plan (not for a week that is over), a next change, a rule, a fixed section, the question whether the section still fits, the push and the experience question. They are pinned above the input. */
/** The answer to the question whether the section still fits. The stored sections win over the chat, like `weekAnswer`: a section ended by this message is taken, one that runs on in its `-b` record is undone. */
export function driftAnswer(thread: Thread, m: ChatEntry, blockRecs: readonly TrackedRecord[]): 'taken' | 'declined' | 'undone' | null {
  if (blockRecs.some((x) => x.id === resumedBlockId(m.drift ?? '') && !x.deleted)) return 'undone';
  const r = blockRecs.find((x) => x.id === m.drift && !x.deleted);
  if (r && readBlock(r.body)?.endedBy === m.id) return 'taken';
  return proposalAnswer(thread, m.id);
}

export function openProposals(thread: Thread, plans: TrackedRecord[], changeRecs: TrackedRecord[], ruleRecs: TrackedRecord[], monday: string, blockRecs: TrackedRecord[] = []): ChatEntry[] {
  const changes = changesOf(changeRecs);
  const rules = rulesOf(ruleRecs);
  return thread.filter((m) => {
    if (m.takes || m.declines || m.undoes) return false;
    if (m.proposal) return m.proposal.weekStart >= monday && weekProposalState(thread, m, plans) === 'open';
    if (m.nextChange) return changes.find((c) => c.id === m.nextChange)?.state === 'proposed';
    if (m.rule) return rules.find((r) => r.id === m.rule)?.state === 'proposed';
    if (m.block) { const r = blockRecs.find((x) => x.id === m.block && !x.deleted); return !!r && readBlock(r.body)?.state === 'proposed'; }
    if (m.drift) { const r = blockRecs.find((x) => x.id === m.drift && !x.deleted); return !!r && readBlock(r.body)?.state === 'active' && driftAnswer(thread, m, blockRecs) === null; }
    if (m.askPush) return proposalAnswer(thread, m.id) === null;
    if (m.askExperience) return proposalAnswer(thread, m.id) === null;
    if (m.trainings) return proposalAnswer(thread, m.id) === null;
    return false;
  });
}
