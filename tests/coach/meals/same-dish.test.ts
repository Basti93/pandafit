import { describe, expect, it } from 'vitest';
import { sameDish } from '../../../src/coach/meals/same-dish';

const same = (a: string, b: string, slot: 'abend' | 'fruehstueck' = 'abend') => sameDish({ title: a, slot }, { title: b, slot });

describe('the same dish under a varied name', () => {
  it.each([
    ['Rote-Linsen-Suppe mit Möhren und Joghurt', 'Rote-Linsen-Suppe mit Karotte und Joghurt'],
    ['Rote-Linsen-Suppe mit Möhren und Joghurt', 'Rote-Linsen-Möhren-Suppe mit Joghurt und Kürbiskernen'],
    ['Rote-Linsen-Suppe mit Möhren und Joghurt', 'Rote Linsensuppe mit Karotte'],
    ['Kartoffel-Linsen-Eintopf', 'Linsensuppe'],
    ['Gefüllte Paprika mit Reis', 'Gefüllte Paprika mit Feta'],
  ])('%s / %s', (a, b) => { expect(same(a, b)).toBe(true); expect(same(b, a)).toBe(true); });

  it.each([
    ['Rote-Linsen-Suppe mit Möhren und Joghurt', 'Lauch-Kartoffel-Suppe mit gebratenem Räuchertofu'],
    ['Rote-Linsen-Suppe mit Möhren', 'Linsensalat mit Feta und Paprika'],
    ['Nudelsalat mit Tomaten', 'Linsensalat mit Tomaten'],
    ['Tofu-Gemüse-Pfanne mit Reis', 'Halloumi-Gemüse-Pfanne mit Reis'],
    ['Tofu mit Reis', 'Tofu mit Nudeln'],
    ['Rote Suppe', 'Rote Pfanne'],
  ])('not: %s / %s', (a, b) => { expect(same(a, b)).toBe(false); });

  it('breakfasts are the same only with the same title', () => {
    expect(same('Porridge mit Apfel', 'Porridge mit Banane', 'fruehstueck')).toBe(false);
    expect(same('Porridge mit Apfel', 'Porridge mit Apfel', 'fruehstueck')).toBe(true);
  });
});
