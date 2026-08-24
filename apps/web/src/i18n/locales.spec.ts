import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import ru from './locales/ru.json';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = '', out = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else flatten(value, path, out);
  }
  return out;
}

const PLURAL_SUFFIX = /_(one|few|many|other)$/;
const stem = (key: string) => key.replace(PLURAL_SUFFIX, '');
const placeholders = (value: string) =>
  [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();

const russian = flatten(ru as Tree);
const english = flatten(en as Tree);

/**
 * The two locales are edited by hand and drift silently — a missing key only
 * shows up as a raw `some.key` in the UI, and only on the screen nobody opened.
 */
describe('locales', () => {
  it('cover the same keys', () => {
    const ruStems = new Set([...russian.keys()].map(stem));
    const enStems = new Set([...english.keys()].map(stem));
    expect([...ruStems].filter((key) => !enStems.has(key))).toEqual([]);
    expect([...enStems].filter((key) => !ruStems.has(key))).toEqual([]);
  });

  it('use the plural forms their language needs', () => {
    // Russian needs _one/_few/_many, English only _one/_other.
    const pluralStems = new Set(
      [...russian.keys()].filter((key) => PLURAL_SUFFIX.test(key)).map(stem),
    );
    for (const key of pluralStems) {
      expect(english.has(`${key}_one`), `${key}_one`).toBe(true);
      expect(english.has(`${key}_other`), `${key}_other`).toBe(true);
    }
    expect([...english.keys()].filter((key) => /_(few|many)$/.test(key))).toEqual([]);
  });

  it('keep the same interpolation placeholders', () => {
    for (const [key, value] of english) {
      const counterpart = russian.get(key) ?? russian.get(`${stem(key)}_few`);
      if (counterpart === undefined) continue;
      expect(placeholders(value), key).toEqual(placeholders(counterpart));
    }
  });

  it('leave no Russian text in the English locale', () => {
    const leftovers = [...english].filter(([, value]) => /[а-яё]/i.test(value)).map(([key]) => key);
    expect(leftovers).toEqual([]);
  });
});
