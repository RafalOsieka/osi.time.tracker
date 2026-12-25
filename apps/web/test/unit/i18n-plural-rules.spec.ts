import { describe, expect, it } from 'vitest';
import { polishPluralRule } from '../../i18n/plural-rules';
import pl from '../../i18n/locales/pl.json';

type CatalogNode = string | { readonly [key: string]: CatalogNode };

function collectMessages(
  obj: { readonly [key: string]: CatalogNode },
  prefix = '',
): Array<[key: string, message: string]> {
  return Object.entries(obj).flatMap(([key, value]): Array<[string, string]> => {
    const full = prefix ? `${prefix}.${key}` : key;
    return value instanceof Object ? collectMessages(value, full) : [[full, value]];
  });
}

describe('polishPluralRule', () => {
  it('maps one / few / many to choice indexes', () => {
    expect(polishPluralRule(1, 3)).toBe(0);
    expect(polishPluralRule(2, 3)).toBe(1);
    expect(polishPluralRule(3, 3)).toBe(1);
    expect(polishPluralRule(4, 3)).toBe(1);
    expect(polishPluralRule(5, 3)).toBe(2);
    expect(polishPluralRule(0, 3)).toBe(2);
    expect(polishPluralRule(12, 3)).toBe(2);
    expect(polishPluralRule(22, 3)).toBe(1);
    expect(polishPluralRule(25, 3)).toBe(2);
  });
});

describe('Polish catalog plurals', () => {
  it('gives every pipe-plural message the one / few / many choices polishPluralRule picks from', () => {
    const plurals = collectMessages(pl).filter(([, message]) => message.includes('|'));
    expect(plurals.length).toBeGreaterThan(0);
    const wrongChoiceCount = plurals.filter(([, message]) => message.split('|').length !== 3);
    expect(wrongChoiceCount).toEqual([]);
  });
});
