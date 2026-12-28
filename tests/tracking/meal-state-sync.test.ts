import 'fake-indexeddb/auto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackedRecord } from '../../src/shared/records';
import { setup } from '../web-server/helpers';
import { mac, phone } from './two-devices';

let app: FastifyInstance | null = null;
afterEach(async () => { await app?.close(); app = null; });

const ID = 'state-2026-11-16';
const state = (updatedMs: number, items: Record<string, { state: string; atMs: number }>): TrackedRecord =>
  ({ kind: 'mealplan', id: ID, updatedMs, deleted: false, body: { eaters: {}, items } });
const itemsOf = (rs: TrackedRecord[]) => (rs.find((r) => r.id === ID)?.body as { items: Record<string, { state: string }> }).items;

describe('shopping ticks made offline on the phone', () => {
  it('survive a newer export of the coach: merged entry by entry on the phone and sent again, so Bo has them too', async () => {
    const s = await setup();
    app = s.app;
    const max = await phone(s.app, () => s.clock.now);
    const coach = await mac(s.app, () => s.clock.now);
    // The coach's state for the week reaches the phone.
    coach.store.putMany('p', [state(100, {})]);
    await coach.sync();
    await max.sync();
    // In the shop without signal: two ticks, only on the phone.
    await max.port.put(state(210, { 'tofu|g': { state: 'gekauft', atMs: 200 }, 'milch|ml': { state: 'gekauft', atMs: 210 } }));
    // Meanwhile the other person ticks at home; the coach exports the household's state without Max' ticks, newer.
    coach.store.putMany('p', [state(300, { 'senf|EL': { state: 'da', atMs: 220 } })]);
    await coach.sync();
    // Signal again.
    await max.sync();
    const onPhone = itemsOf(await max.store.list('mealplan'));
    expect(onPhone['tofu|g']?.state).toBe('gekauft');
    expect(onPhone['milch|ml']?.state).toBe('gekauft');
    expect(onPhone['senf|EL']?.state).toBe('da');
    expect(max.store.counts().pending).toBe(0);
    await coach.sync();
    const onMac = itemsOf(coach.store.all('p', 'mealplan'));
    expect(onMac['tofu|g']?.state).toBe('gekauft');
    expect(onMac['milch|ml']?.state).toBe('gekauft');
    expect(onMac['senf|EL']?.state).toBe('da');
    max.stop(); coach.stop();
  });
});
