import { CHAT_SYSTEM_PROMPT, ChatCoach, answerSchema } from '../../../src/coach/chat/chat-coach';
import { blockTakeWrites } from '../../../src/shared/block-take';
import { chatThread } from '../../../src/shared/chat';
import type { RecordKind, TrackedRecord } from '../../../src/shared/records';
import { weekDates } from '../../../src/shared/week-plan';
import { openProposals, weekProposalState } from '../../../src/tracking/ui/chat-open';

const NOW = new Date(2026, 10, 4, 18).getTime(); // Wednesday 2026-11-04
const MONDAY = '2026-11-02';
const store = (seed: TrackedRecord[]) => {
  const recs = new Map<string, TrackedRecord>(seed.map((r) => [`${r.kind}:${r.id}`, r]));
  return {
    recs,
    all: (_id: string, kind: RecordKind) => [...recs.values()].filter((r) => r.kind === kind),
    put: (_id: string, r: TrackedRecord) => { recs.set(`${r.kind}:${r.id}`, r); return r; },
  };
};
type Store = ReturnType<typeof store>;
const week = (bikeOn: number, note?: string) => ({ weekStart: MONDAY, days: weekDates(MONDAY).map((date, i) => ({ date, sport: i === bikeOn ? 'bike' as const : 'rest' as const, hardness: 'easy' as const, fixed: false, ...(note ? { note } : {}) })) });
const chat = (id: string, role: 'rider' | 'coach', ago: number, extra: object = {}, text = id): TrackedRecord => ({ kind: 'chat', id, updatedMs: NOW - ago, deleted: false, body: { role, text, atMs: NOW - ago, ...extra } });
let n = 0;
const answer = (over: object = {}) => ({ text: 'Alles klar.', proposal: null, riderAskedForMore: false, acceptsRule: false, acceptsProposal: false, endsBlock: false, tasks: [], ...over });
const tick = async (s: Store, out: object, during?: () => void) => {
  const prompts: string[] = [];
  const c = new ChatCoach({ store: s as never, ask: (async (p: { prompt: string }) => { prompts.push(p.prompt); during?.(); return out; }) as never, nowMs: () => NOW, newId: () => `n${++n}` });
  await c.tick('p');
  return prompts;
};
const thread = (s: Store) => chatThread(s.all('p', 'chat'));
const reply = (s: Store) => thread(s).find((m) => m.role === 'coach' && m.replyTo)!;
const plan = (s: Store) => s.recs.get(`weekplan:${MONDAY}`);
const open = (s: Store) => openProposals(thread(s), s.all('p', 'weekplan'), [], [], MONDAY, s.all('p', 'block')).map((m) => m.id);

const RHYTHM = [
  { sport: 'rest', hardness: 'easy' }, { sport: 'gym', hardness: 'hard', legs: true, template: 0 }, { sport: 'run', hardness: 'easy' },
  { sport: 'gym', hardness: 'moderate', legs: false, template: 1 }, { sport: 'rest', hardness: 'easy' }, { sport: 'bike', hardness: 'easy' }, { sport: 'rest', hardness: 'easy' },
];
const block = (): TrackedRecord => ({ kind: 'block', id: 'block-b', updatedMs: 1, deleted: false, body: { state: 'proposed', atMs: 1, rhythm: RHYTHM, templates: [{ name: 'Beine', core: ['a', 'b', 'c'] }, { name: 'Oberkörper', core: ['d', 'e', 'f'] }] } });
const takeBlock = (s: Store, today: string, nowMs: number) => {
  for (const w of blockTakeWrites({ block: s.recs.get('block:block-b')!, frame: [], plans: s.all('p', 'weekplan'), msgId: 'b', today, nowMs })!) s.put('p', w);
};

describe('only one week proposal per week waits', () => {
  it('a newer proposal replaces the unanswered one, also after the newer one was answered', () => {
    const s = store([chat('old', 'coach', 5000, { proposal: week(1) }), chat('new', 'coach', 4000, { proposal: week(2) })]);
    expect(open(s)).toEqual(['new']);
    s.put('p', chat('d', 'rider', 3000, { declines: 'new' }));
    expect(open(s)).toEqual([]);
    expect(weekProposalState(thread(s), thread(s)[0]!, [])).toBe('replaced');
  });
  it('proposals for two different weeks both wait', () => {
    const next = { weekStart: '2026-11-09', days: weekDates('2026-11-09').map((date) => ({ date, sport: 'rest', hardness: 'easy', fixed: false })) };
    expect(open(store([chat('a', 'coach', 5000, { proposal: week(1) }), chat('b', 'coach', 4000, { proposal: next })]))).toEqual(['a', 'b']);
  });
  it('a fixed section taken for the same week replaces it', () => {
    const s = store([chat('b', 'coach', 9000, { block: 'block-b' }), chat('w', 'coach', 5000, { proposal: week(1) }), block()]);
    takeBlock(s, MONDAY, NOW - 1000);
    expect(open(s)).toEqual([]);
  });
});

describe('a yes in the chat takes the week proposal', () => {
  const seed = (extra: TrackedRecord[] = []) => store([chat('w', 'coach', 5000, { proposal: week(1) }), chat('r', 'rider', 1000, {}, 'Ja'), ...extra]);
  it('writes the plan like the button and leaves no card', async () => {
    const s = seed();
    await tick(s, answer({ acceptsProposal: true }));
    expect(plan(s)!.body).toMatchObject({ takenFrom: 'w', fromMessage: 'w', days: week(1).days });
    expect(reply(s).text).toBe('Alles klar.');
    expect(reply(s).proposal).toBeUndefined();
    expect(thread(s).filter((m) => m.takes === 'w')).toHaveLength(1);
    expect(open(s)).toEqual([]);
  });
  it('also when the model calls the yes to a week a yes to a rule', async () => {
    const s = seed();
    await tick(s, answer({ acceptsRule: true }));
    expect(plan(s)!.body).toMatchObject({ takenFrom: 'w' });
    expect(reply(s).text).toBe('Alles klar.');
  });
  it('a tap on the button while Bo thinks counts once, and the repeated proposal is left out', async () => {
    const s = seed();
    const tap = () => { s.put('p', { kind: 'weekplan', id: MONDAY, updatedMs: NOW - 500, deleted: false, body: { ...week(1), takenFrom: 'w', acceptedMs: NOW - 500 } }); s.put('p', chat('t', 'rider', 500, { takes: 'w' })); };
    await tick(s, answer({ acceptsProposal: true, proposal: week(1, 'andere Notiz') }), tap);
    expect(plan(s)!.updatedMs).toBe(NOW - 500);
    expect(reply(s).proposal).toBeUndefined();
    expect(reply(s).text).toContain('gilt schon so');
    expect(open(s)).toEqual([]);
  });
  it('never takes a plan the message right before did not propose', async () => {
    const s = seed([chat('evening', 'coach', 2000, {}, 'Morgen: Laufen. Passt das?')]);
    await tick(s, answer({ acceptsProposal: true }));
    expect(plan(s)).toBeUndefined();
    expect(reply(s).text).toContain('keinen offenen Wochenvorschlag');
  });
  it('never overwrites a plan changed after the proposal', async () => {
    const s = seed([{ kind: 'weekplan', id: MONDAY, updatedMs: NOW - 2000, deleted: false, body: week(3) }]);
    await tick(s, answer({ acceptsProposal: true }));
    expect(plan(s)!.updatedMs).toBe(NOW - 2000);
    expect(reply(s).text).toContain('keinen offenen Wochenvorschlag');
  });
  it('without a yes nothing is taken', async () => {
    const s = seed();
    await tick(s, answer());
    expect(plan(s)).toBeUndefined();
  });
  it('is part of the schema and the prompt', () => {
    expect(answerSchema.required).toContain('acceptsProposal');
    expect(CHAT_SYSTEM_PROMPT).toContain('setze acceptsProposal true');
  });
});

describe('a section taken by mistake', () => {
  const seed = () => store([chat('b', 'coach', 9000, { block: 'block-b' }), chat('w', 'coach', 8000, { proposal: week(1) }), chat('no', 'rider', 7000, { declines: 'w' }), block(), chat('r', 'rider', 1000, {}, 'Ich hab das Falsche bestätigt')]);
  it('Bo sees the tap on the section in the order it happened, and how the proposals stand', async () => {
    const s = seed();
    takeBlock(s, MONDAY, NOW - 6000);
    const [prompt] = await tick(s, answer());
    expect(prompt).toContain('"stand":"abgelehnt"');
    expect(prompt!.indexOf('Festen Abschnitt bis')).toBeGreaterThan(prompt!.indexOf('hatAbgelehnt'));
    expect(prompt!.indexOf('Festen Abschnitt bis')).toBeLessThan(prompt!.indexOf('das Falsche bestätigt'));
  });
  it('a section that starts next week can be ended too', async () => {
    const s = seed();
    takeBlock(s, '2026-11-04', NOW - 6000);
    const [prompt] = await tick(s, answer({ endsBlock: true }));
    expect(prompt).toContain('"beginntAm":"2026-11-09"');
    expect(reply(s).endBlock).toBe('block-b');
  });
  it('beside a section that ends this week, the card ends the one taken next, and Bo sees it', async () => {
    const ending: TrackedRecord = { kind: 'block', id: 'block-a', updatedMs: 1, deleted: false, body: { ...(block().body as object), state: 'active', start: '2026-10-05', end: '2026-11-08', priorMode: 'week' } };
    const s = seed();
    s.put('p', ending);
    const writes = blockTakeWrites({ block: s.recs.get('block:block-b')!, frame: [], plans: s.all('p', 'weekplan'), blocks: s.all('p', 'block'), msgId: 'b', today: '2026-11-04', nowMs: NOW - 6000 });
    expect(writes).not.toBeNull();
    for (const w of writes!) s.put('p', w);
    const [prompt] = await tick(s, answer({ endsBlock: true }));
    expect(reply(s).endBlock).toBe('block-b');
    expect(prompt).toContain('"beginntAm":"2026-11-09"');
  });
  it('the prompt says what to do', () => expect(CHAT_SYSTEM_PROMPT).toContain('sie habe das Falsche bestätigt'));
});

it('Bo sees the tasks he already handed on', async () => {
  const task: TrackedRecord = { kind: 'task', id: 'task-1', updatedMs: 1, deleted: false, body: { from: 'chat', to: 'gym', text: 'Heute Oberkörper', lasting: false, atMs: NOW - 5000, forDate: '2026-11-04' } };
  const [prompt] = await tick(store([chat('r', 'rider', 1000), task]), answer());
  expect(prompt).toContain('Heute Oberkörper');
});

describe('the week conversation beside a section that waits', () => {
  const run = async (blockAgo: number) => {
    const s = store([chat('b', 'coach', blockAgo, { block: 'block-b' }), block()]);
    let prompt = '';
    const c = new ChatCoach({ store: s as never, ask: (async (p: { prompt: string }) => { prompt = p.prompt; return answer({ proposal: week(1) }); }) as never, nowMs: () => NOW, newId: () => `n${++n}` });
    await c.openWeek('p');
    return { prompt, m: thread(s).at(-1)! };
  };
  it('brings no second plan on the day of the review', async () => {
    const { prompt, m } = await run(1800_000);
    expect(prompt).toContain('wartet ein fester Abschnitt');
    expect(m.proposal).toBeUndefined();
  });
  it('proposes a week again when the section was left unanswered for days', async () => {
    expect((await run(5 * 86_400_000)).m.proposal).toBeDefined();
  });
});
