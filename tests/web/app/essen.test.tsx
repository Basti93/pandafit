// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackedRecord } from '../../../src/shared/records';
import { openIdb } from '../../../src/web/idbStore';
import { addWeeks, DAY_LONG, dayIndex, itemKey, weekOf } from '../../../src/shared/meals';
import type { LiveSocket } from '../../../src/web/live';
import { monthOf, outOfSeasonNames } from '../../../src/shared/availability';
import { EMPTY_STATE, type MealPlan } from '../../../src/shared/meals';
import { DayMeals } from '../../../src/web/MealsScreen';
import { fakePort } from '../../tracking/fake-port';
import { ShoppingPage } from '../../../src/web/essen/ShoppingPage';
import { NOW, json, boot, openMeal, pill } from './helpers';

afterEach(cleanup);

describe('Essen on the phone', () => {
  const week = weekOf(NOW);
  const dish = (title: string) => ({ title, ingredients: [{ name: 'Skyr', amount: 150, unit: 'g', section: 'Kühlregal' }], steps: ['Verrühren.'], minutes: 5, proteinG: 27, keepsDays: 2, source: 'liste' });
  const today = dayIndex(NOW);
  const mealPlan: TrackedRecord = { kind: 'mealplan', id: `week-${week}`, updatedMs: NOW - 1000, deleted: false, body: {
    week, createdMs: NOW - 1000, source: 'liste', trainingDays: [], you: 'pb', people: [{ id: 'pa', name: 'Max' }, { id: 'pb', name: 'Lena' }],
    meals: [
      { day: today, slot: 'fruehstueck', dish: dish('Skyr mit Beeren'), reuseOf: null, eaters: ['pa', 'pb'], takeAlong: false },
      { day: today, slot: 'mittag', dish: dish('Linsen-Bolognese'), reuseOf: null, eaters: ['pa', 'pb'], takeAlong: true },
      { day: (today + 1) % 7, slot: 'abend', dish: dish('Tomatensuppe'), reuseOf: null, eaters: ['pa'], takeAlong: false },
    ] } };

  it('no Essen tab without a plan: the meal plan is off by default', async () => {
    await boot({ account: 'anna', seed: [] });
    await screen.findByRole('navigation');
    expect(screen.queryByRole('button', { name: 'Essen' })).toBeNull();
  });

  type FakeSocket = { s: LiveSocket; sent: string[]; closed: boolean };
  const fakeSockets = () => {
    const sockets: FakeSocket[] = [];
    const openLive = (): LiveSocket => {
      const entry: FakeSocket = { sent: [], closed: false, s: null as unknown as LiveSocket };
      entry.s = { send: (d: string) => { entry.sent.push(d); }, close: () => { entry.closed = true; }, onopen: null, onmessage: null, onclose: null, onerror: null };
      sockets.push(entry);
      return entry.s;
    };
    return { sockets, openLive };
  };
  const coachState = (on: boolean) => JSON.stringify({ type: 'coach-state', state: {}, hevy: { state: 'idle' }, garmin: { state: 'idle' }, gym: null,
    meals: { settings: { on, diet: 'vegetarisch', dislikes: [], intolerances: [], habits: { fruehstueck: 'zuhause', mittag: 'zuhause', abend: 'zuhause' } } } });
  /** The coach link's socket: the one that subscribed once opened. */
  const subscribed = async (sockets: FakeSocket[]): Promise<FakeSocket> => {
    let link!: FakeSocket;
    await waitFor(() => { act(() => { for (const x of sockets) if (!x.sent.length) x.s.onopen?.(); }); link = sockets.find((x) => !x.closed && x.sent.some((d) => d.includes('subscribe')))!; expect(link).toBeTruthy(); });
    return link;
  };

  it('a new device with empty storage: the switch on and no plan shows Essen after the coach answers, without a Profil visit; then the link closes', async () => {
    const { sockets, openLive } = fakeSockets();
    const a = await boot({ account: 'anna', seed: [], openLive });
    await screen.findByRole('navigation');
    expect(screen.queryByRole('button', { name: 'Essen' })).toBeNull();
    const link = await subscribed(sockets);
    act(() => link.s.onmessage?.({ data: coachState(true) }));
    expect(await screen.findByRole('button', { name: 'Essen' })).toBeTruthy();
    expect(a.storage.get('pandafit.essensplan.anna')).toBe('on');
    expect(link.closed).toBe(true); // asked once, nothing keeps running
  });

  it('Essen follows the "Essensplan" switch: it shows at once, says when the first plan comes, and is remembered', async () => {
    const { sockets, openLive } = fakeSockets();
    const a = await boot({ account: 'anna', seed: [], openLive });
    fireEvent.click(await screen.findByRole('button', { name: 'Profil' }));
    // Profil loads on demand: wait for it, so the socket below is its link and not the short one-time question at start.
    await screen.findByRole('group', { name: 'Darstellung' });
    // The coach's socket subscribes; its state says the meal plan is on.
    const link = await subscribed(sockets);
    expect(screen.queryByRole('button', { name: 'Essen' })).toBeNull();
    act(() => link.s.onmessage?.({ data: coachState(true) }));
    expect(await screen.findByRole('button', { name: 'Essen' })).toBeTruthy();
    expect(a.storage.get('pandafit.essensplan.anna')).toBe('on');
    // Switched off again: the tab goes.
    act(() => link.s.onmessage?.({ data: coachState(false) }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Essen' })).toBeNull());
    expect(a.storage.get('pandafit.essensplan.anna')).toBe('off');
    cleanup();
    // The last value seen counts from the start, before the coach is asked again; the page says when the first plan comes.
    await boot({ account: 'anna', seed: [], flags: { 'pandafit.essensplan.anna': 'on' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    expect(await screen.findByText('Noch gibt es keinen Essensplan. Bo plant die nächsten Tage bald.')).toBeTruthy();
  });

  describe('on Heute', () => {
    const withPlan = (meals: unknown[]): TrackedRecord => ({ ...mealPlan, body: { ...(mealPlan.body as object), meals } });
    it('is hidden without a plan, and when the plan has nothing for today', async () => {
      await boot({ account: 'anna', seed: [] });
      await screen.findByRole('navigation');
      expect(screen.queryByText('Essen heute')).toBeNull();
      cleanup();
      await boot({ account: 'anna', seed: [withPlan([{ day: (today + 1) % 7, slot: 'abend', dish: dish('Tomatensuppe'), reuseOf: null, eaters: ['pa'], takeAlong: false }])] });
      await screen.findByRole('button', { name: 'Essen' });
      expect(screen.queryByText('Essen heute')).toBeNull();
    });

    it('one row per slot of today in order, tapping opens the meal', async () => {
      await boot({ account: 'anna', seed: [mealPlan] });
      const list = await screen.findByRole('list', { name: 'Essen heute' });
      const rows = within(list).getAllByRole('listitem').map((r) => r.textContent ?? '');
      expect(rows[0]).toContain('FrühstückSkyr mit Beeren');
      expect(rows[1]).toContain('MittagessenLinsen-Bolognese');
      expect(rows[0]).not.toContain('Min'); // how long it takes is for the plan, not for Heute
      expect(rows.some((r) => r.includes('Tomatensuppe'))).toBe(false);
      expect(screen.queryByText(/Heute vorkochen/)).toBeNull();
      fireEvent.click(within(list).getByRole('button', { name: /Linsen-Bolognese/ }));
      expect(await screen.findByRole('region', { name: 'Linsen-Bolognese' })).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByText('Verrühren.')).toBeTruthy();
      expect(within(list).queryByRole('button', { name: /Essensplan/ })).toBeNull(); // the Essen tab is the way in, no second one
    });

    it('Essen heute shows the picture of each meal, not the icon', async () => {
      await boot({ account: 'anna', seed: [withPlan([
        { day: today, slot: 'fruehstueck', dish: dish('Skyr mit Beeren'), reuseOf: null, eaters: ['pa'], takeAlong: false },
        { day: today, slot: 'mittag', dish: dish('Linsen-Bolognese'), reuseOf: null, eaters: ['pa'], takeAlong: false },
        { day: today, slot: 'abend', dish: dish('Chili'), reuseOf: null, eaters: ['pa'], takeAlong: false },
      ])] });
      const list = await screen.findByRole('list', { name: 'Essen heute' }, { timeout: 4000 });
      expect(list.querySelectorAll('svg.tk-meal use')).toHaveLength(3);
      expect(list.querySelector('svg[data-icon="essen"]')).toBeNull();
    });

    it('shows the new day after midnight when the app stays open', async () => {
      let nowMs = new Date(2026, 10, 2, 22).getTime(); // Monday evening
      const now = () => nowMs;
      const on = (day: number, title: string) => ({ day, slot: 'abend', dish: dish(title), reuseOf: null, eaters: ['pa'], takeAlong: false });
      const { port } = fakePort([{ ...mealPlan, id: 'week-2026-11-02', body: { ...(mealPlan.body as object), week: '2026-11-02', meals: [on(0, 'Chili'), on(1, 'Tomatensuppe')] } }]);
      const view = () => <DayMeals port={port as never} now={now} onOpen={() => {}} />;
      const { rerender } = render(view());
      expect((await screen.findByRole('list', { name: 'Essen heute' })).textContent).toContain('Chili');
      nowMs += 9 * 3_600_000;
      rerender(view()); // the shell draws every minute
      expect(screen.getByRole('list', { name: 'Essen heute' }).textContent).toContain('Tomatensuppe');
    });

    it('says rest and cook-ahead in words', async () => {
      const yesterday = (today + 6) % 7;
      await boot({ account: 'anna', seed: [withPlan([
        { day: today, slot: 'mittag', dish: dish('Linsen-Bolognese'), reuseOf: `${yesterday}-abend`, eaters: ['pa'], takeAlong: false },
        { day: today, slot: 'abend', dish: dish('Chili'), reuseOf: null, eaters: ['pa'], takeAlong: false },
        { day: (today + 1) % 7, slot: 'mittag', dish: dish('Chili'), reuseOf: `${today}-abend`, eaters: ['pa'], takeAlong: false },
      ])] });
      const list = await screen.findByRole('list', { name: 'Essen heute' });
      expect(within(list).getByRole('button', { name: /Linsen-Bolognese/ }).textContent).toContain('Rest von gestern');
      expect(await screen.findByText('Heute vorkochen: Chili')).toBeTruthy();
    });
  });

  it('today first with its meals, and a tick or a person off goes into the state record', async () => {
    const a = await boot({ account: 'anna', seed: [mealPlan] });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    expect(await screen.findByRole('region', { name: 'Nächste Mahlzeit' })).toBeTruthy();
    // A meal is one row; a tap opens its page, where Wer isst mit sits.
    await openMeal('Skyr mit Beeren');
    expect(screen.getByText('Verrühren.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Max und Lena essen mit/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lena isst mit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    fireEvent.click(pill('Essen'));
    // Who eats shows on the main card.
    await waitFor(() => expect(screen.getByRole('region', { name: 'Nächste Mahlzeit' }).textContent).toContain('Max isst mit'));
    fireEvent.click(screen.getByRole('button', { name: /^Einkauf/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Skyr gekauft' }));
    await waitFor(async () => {
      const s = await openIdb('anna', a.factory);
      const rec = (await s.list('mealplan')).find((r) => r.id === `state-${week}`);
      s.close();
      const body = rec?.body as { items?: Record<string, { state: string }>; eaters?: Record<string, Record<string, { on: boolean }>> } | undefined;
      expect(body?.items?.[itemKey('Skyr', 'g')]?.state).toBe('gekauft');
      expect(body?.eaters?.[`${today}-fruehstueck`]?.pb?.on).toBe(false);
    });
  });

  it('own shopping items: added under "Eigenes", ticked, and removed after a confirm; all in the state record', async () => {
    const a = await boot({ account: 'anna', seed: [mealPlan] });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Einkauf/ }));
    fireEvent.change(await screen.findByLabelText('Etwas dazuschreiben'), { target: { value: 'Kaffee' } });
    fireEvent.change(screen.getByLabelText('Menge (optional)'), { target: { value: '2 Pakete' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByRole('heading', { name: 'Eigenes' })).toBeTruthy();
    expect(screen.getByText('2 Pakete')).toBeTruthy();
    expect((screen.getByLabelText('Etwas dazuschreiben') as HTMLInputElement).value).toBe('');
    const stateOf = async () => {
      const s = await openIdb('anna', a.factory);
      const rec = (await s.list('mealplan')).find((r) => r.id === `state-${week}`);
      s.close();
      return (rec?.body as { own?: Record<string, { name: string; state: string; removed: boolean }> } | undefined)?.own ?? {};
    };
    await waitFor(async () => expect(Object.values(await stateOf()).map((o) => o.name)).toEqual(['Kaffee']));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kaffee gekauft' }));
    await waitFor(async () => expect(Object.values(await stateOf())[0]!.state).toBe('gekauft'));
    // The plan's own items keep "Haben wir"; an own item offers only a confirmed removal.
    fireEvent.click(screen.getByRole('button', { name: 'Entfernen' }));
    expect(screen.getByText('Wirklich entfernen?')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 30));
    expect(Object.values(await stateOf())[0]!.removed).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ja' }));
    await waitFor(async () => expect(Object.values(await stateOf())[0]!.removed).toBe(true));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Eigenes' })).toBeNull());
  });

  it('"Haben wir" sits at the right of each open row, and the item moves to "Schon da"', async () => {
    await boot({ account: 'anna', seed: [mealPlan] });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Einkauf/ }));
    expect(screen.queryByText(/von \d+ noch offen/)).toBeNull();
    const skyr = (await screen.findByText('Skyr')).closest('li')!;
    fireEvent.click(within(skyr).getByRole('button', { name: 'Haben wir' }));
    expect(await screen.findByRole('heading', { name: 'Schon da' })).toBeTruthy();
    // Under "Schon da" there is no box, only the way back.
    expect(screen.queryByRole('checkbox', { name: 'Skyr gekauft' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Doch kaufen' })).toBeTruthy();
  });

  const tofuWeeks = () => {
    const next = addWeeks(week, 1);
    const tofu = { ...dish('Tofupfanne'), ingredients: [{ name: 'Tofu natur', amount: 100, unit: 'g', section: 'Kühlregal' }] };
    const meal = (day: number) => ({ day, slot: 'abend', dish: tofu, reuseOf: null, eaters: ['pa', 'pb'], takeAlong: false });
    const planOf = (w: string, day: number): TrackedRecord => ({ ...mealPlan, id: `week-${w}`, body: { ...(mealPlan.body as object), week: w, meals: [meal(day)] } });
    return { next, seed: [planOf(week, today), planOf(next, 0)] };
  };

  it('Einkauf has no week switch and shows both weeks in one list', async () => {
    await boot({ account: 'anna', seed: tofuWeeks().seed });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Einkauf/ }));
    expect(screen.queryByRole('group', { name: 'Woche' })).toBeNull();
    expect(await screen.findByText('2 Packungen à 200 g')).toBeTruthy();
  });

  it('a tick writes the cover into both week records', async () => {
    const { next, seed } = tofuWeeks();
    const a = await boot({ account: 'anna', seed });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Einkauf/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Tofu natur gekauft' }));
    await waitFor(async () => {
      const s = await openIdb('anna', a.factory);
      const all = await s.list('mealplan');
      s.close();
      const cover = (w: string) => (all.find((r) => r.id === `state-${w}`)?.body as { items?: Record<string, { cover?: Record<string, number> }> } | undefined)?.items?.[itemKey('Tofu natur', 'g')]?.cover;
      expect(cover(week)).toEqual({ [`${today}-abend`]: 200 });
      expect(cover(next)).toEqual({ '0-abend': 200 });
    });
  });

  it('Einkauf is a page with a back pill; Essen comes back', async () => {
    await boot({ account: 'anna', seed: [mealPlan] });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Einkauf/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Einkauf' })).toBeTruthy();
    expect(screen.getByText(`Die Liste reicht bis ${DAY_LONG[(today + 1) % 7]} und ist für zwei Personen.`)).toBeTruthy();
    fireEvent.click(pill('Essen'));
    expect(await screen.findByRole('region', { name: 'Essen' })).toBeTruthy();
  });

  it('Einkauf shows a calm hint for a rare ingredient at the discounter and for one out of season', () => {
    const off = outOfSeasonNames(monthOf(NOW))[0]!;
    const ing = (name: string, section: 'Obst und Gemüse' | 'Kühlregal') => ({ name, amount: 100, unit: 'g' as const, section });
    const plan = (store?: 'discounter'): MealPlan => ({ week, createdMs: NOW - 1000, source: 'liste', trainingDays: [], people: [{ id: 'pa', name: 'Max' }], ...(store ? { store } : {}),
      meals: [{ day: today, slot: 'abend', dish: { ...dish('Pilzpfanne'), source: 'liste' as const, ingredients: [ing('Austernpilze', 'Obst und Gemüse'), ing(off, 'Obst und Gemüse'), ing('Skyr', 'Kühlregal')] }, reuseOf: null, eaters: ['pa'], takeAlong: false }] });
    const { unmount } = render(<ShoppingPage weeks={[{ plan: plan('discounter'), state: EMPTY_STATE }]} nowMs={NOW} change={async () => {}} onBack={() => {}} />);
    expect(screen.getByText('Gibt es beim Discounter selten. Ersatz: braune Champignons.')).toBeTruthy();
    expect(screen.getByText('Hat gerade keine Saison.')).toBeTruthy();
    unmount();
    render(<ShoppingPage weeks={[{ plan: plan(), state: EMPTY_STATE }]} nowMs={NOW} change={async () => {}} onBack={() => {}} />);
    expect(screen.queryByText(/Discounter/)).toBeNull();
    expect(screen.getByText('Hat gerade keine Saison.')).toBeTruthy();
  });

  it('Einkauf without any plan says so instead of showing a list', () => {
    render(<ShoppingPage weeks={[]} nowMs={NOW} change={async () => {}} onBack={() => {}} />);
    expect(screen.getByText('Es gibt noch keinen Plan, also auch keine Liste.')).toBeTruthy();
  });

  it('the shopping list says for when and for whom, counts what is open, and keeps own items below the plan\'s', async () => {
    await boot({ account: 'anna', seed: [mealPlan] });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Einkauf.*(Dinge? offen|Alles ist erledigt)$/ }));
    expect(screen.getByText(`Die Liste reicht bis ${DAY_LONG[(today + 1) % 7]} und ist für zwei Personen.`)).toBeTruthy();
    // The field to add comes first; "Menge (optional)" says it may stay empty.
    const add = screen.getByLabelText('Etwas dazuschreiben');
    expect(screen.getByPlaceholderText('Menge (optional)')).toBeTruthy();
    fireEvent.change(add, { target: { value: 'Kaffee' } });
    fireEvent.submit(add.closest('form')!);
    const own = await screen.findByRole('heading', { name: 'Eigenes' });
    const plan = screen.getByText('Skyr');
    expect(plan.compareDocumentPosition(own) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows one source link for a dish taken from the web, no labels, nothing for the list', async () => {
    const real = { ...dish('Linsen-Bolognese'), source: 'rezept', sourceUrl: 'https://rezepte.example/linsen' };
    const plan = { ...mealPlan, body: { ...(mealPlan.body as object), meals: [
      { day: today, slot: 'fruehstueck', dish: { ...dish('Skyr mit Beeren'), source: 'coach' }, reuseOf: null, eaters: ['pa', 'pb'], takeAlong: false },
      { day: today, slot: 'mittag', dish: real, reuseOf: null, eaters: ['pa', 'pb'], takeAlong: true },
      { day: today, slot: 'abend', dish: { ...dish('Tomatensuppe'), source: 'rezept', sourceUrl: 'javascript:alert(1)' }, reuseOf: null, eaters: ['pa'], takeAlong: false },
    ] } };
    await boot({ account: 'anna', seed: [plan] });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    await openMeal('Skyr mit Beeren');
    expect(screen.queryByText('vom Coach')).toBeNull();
    expect(screen.queryByText(/nach Rezept/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Originalrezept öffnen' })).toBeNull();
    fireEvent.click(pill('Essen'));
    await openMeal('Linsen-Bolognese');
    const link = screen.getByRole('link', { name: 'Originalrezept öffnen' });
    expect(link.getAttribute('href')).toBe('https://rezepte.example/linsen');
    expect(link.getAttribute('rel')).toContain('noopener');
    // A link that is not https is never shown; the dish falls back to the list.
    fireEvent.click(pill('Essen'));
    await openMeal('Tomatensuppe');
    expect(screen.queryAllByRole('link', { name: 'Originalrezept öffnen' })).toHaveLength(0);
  });

  it('adds a recipe by link as a record, shows the coach\'s answer, lists own recipes and deletes one', async () => {
    const own = (id: string, title: string): TrackedRecord => ({ kind: 'mealplan', id, updatedMs: NOW - 500, deleted: false, body: { title, sourceUrl: 'https://rezepte.example/x', minutes: 20 } });
    const a = await boot({ account: 'anna', seed: [mealPlan, own('recipe-l-aaaa1111', 'Erfundenes Curry')], recipes: (url) => (url.includes('/search') ? json(200, { items: [{ id: 'l-aaaa1111', title: 'Erfundenes Curry', minutes: 20, proteinG: null, keepsDays: 0, own: true, fav: false, image: false, tags: [] }], more: false })
      : json(200, { id: 'l-aaaa1111', title: 'Erfundenes Curry', minutes: 20, proteinG: null, keepsDays: 0, own: true, fav: false, image: false, tags: [], ingredients: [], steps: ['Kochen.'], sourceUrl: '' })) });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Rezepte/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rezept per Link' }));
    const field = await screen.findByLabelText('Link zum Rezept');
    // Only https links can be sent.
    fireEvent.change(field, { target: { value: 'http://rezepte.example/a' } });
    expect((screen.getByRole('button', { name: 'Hinzufügen' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'https://rezepte.example/a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByText('Bo schaut sich die Seite gleich an.')).toBeTruthy();
    const phone = await openIdb('anna', a.factory);
    const sent = (await phone.list('mealplan')).filter((r) => r.id.startsWith('link-'));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ url: 'https://rezepte.example/a', result: null });
    // The coach answers by writing the record again; the phone shows it when the sheet is opened afterwards.
    const answered = { ...sent[0]!, updatedMs: sent[0]!.updatedMs + 5, body: { ...(sent[0]!.body as object), atMs: Date.now() - 1000, result: { state: 'veg' }, answeredMs: Date.now() } };
    phone.close();
    cleanup();
    const again = await boot({ account: 'anna', seed: [mealPlan, own('recipe-l-aaaa1111', 'Erfundenes Curry'), answered], recipes: (url) => (url.includes('/search') ? json(200, { items: [{ id: 'l-aaaa1111', title: 'Erfundenes Curry', minutes: 20, proteinG: null, keepsDays: 0, own: true, fav: false, image: false, tags: [] }], more: false })
      : json(200, { id: 'l-aaaa1111', title: 'Erfundenes Curry', minutes: 20, proteinG: null, keepsDays: 0, own: true, fav: false, image: false, tags: [], ingredients: [], steps: ['Kochen.'], sourceUrl: '' })) });
    fireEvent.click(await screen.findByRole('button', { name: 'Essen' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Rezepte/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rezept per Link' }));
    expect(await screen.findByText('Das Rezept ist nicht vegetarisch. Darum ist es nicht gespeichert.')).toBeTruthy();
    expect(screen.getByText(/erscheint unter „Von mir“/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    // An own recipe is listed as "von dir" and deleted in its own view, after a question.
    expect(await screen.findByText('20 Min · von dir')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Erfundenes Curry\s?20 Min/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rezept löschen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja' }));
    await waitFor(() => expect(screen.queryByText('Erfundenes Curry')).toBeNull());
    const store = await openIdb('anna', again.factory);
    expect((await store.list('mealplan')).find((r) => r.id === 'recipe-l-aaaa1111')?.deleted).toBe(true);
    store.close();
  });

  it('without a plan there is no Essen and so no chat: nothing is sent', async () => {
    const a = await boot({ account: 'anna', seed: [] });
    await screen.findByRole('navigation');
    expect(screen.queryByLabelText('Nachricht an Bo')).toBeNull();
    const s = await openIdb('anna', a.factory);
    expect((await s.list('mealplan')).length).toBe(0);
    s.close();
  });
});
