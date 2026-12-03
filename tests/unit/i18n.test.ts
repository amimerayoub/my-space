import { describe, expect, it } from 'vitest';
import { dictionaries, locales, translate } from '@/services/i18n';

describe('locales', () => {
  it('every locale ships every key', () => {
    const en = Object.keys(dictionaries.en).sort();
    for (const { id } of locales) {
      expect(Object.keys(dictionaries[id]).sort(), id).toEqual(en);
    }
  });

  it('no locale ships an empty string', () => {
    for (const { id } of locales) {
      for (const [key, value] of Object.entries(dictionaries[id])) {
        expect(value.trim().length, `${id}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('arabic is marked rtl', () => {
    expect(locales.find((l) => l.id === 'ar')?.dir).toBe('rtl');
  });

  it('unknown keys come back as the key, not as blank', () => {
    expect(translate('en', 'nope.nothing')).toBe('nope.nothing');
  });
});
