import { describe, expect, it } from 'vitest';
import { en } from './en';
import { LOCALES, SUPPORTED_LOCALES } from './locales';
import { createTranslator, pseudoCatalog, pseudoLocalize, resolveLocale } from './translator';
import type { Catalog, Message } from './translator';

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}|#/g)].map((m) => m[0]).sort();

const forms = (message: Message): string[] =>
  typeof message === 'string' ? [message] : Object.values(message);

describe('translator', () => {
  const catalog: Catalog = {
    hello: 'Hello, {name}!',
    plain: 'Plain text',
    items: { one: '# item in {where}', other: '# items in {where}' },
    'items.zero': { zero: 'Nothing here', one: 'One thing', other: '# things' },
  };

  it('fills placeholders, and leaves one with no value as it is', () => {
    const { t } = createTranslator('en', catalog);
    expect(t('hello', { name: 'Ann' })).toBe('Hello, Ann!');
    expect(t('hello')).toBe('Hello, {name}!');
    expect(t('plain', { unused: 1 })).toBe('Plain text');
  });

  it('chooses the plural form from the count and writes the count the way the language does', () => {
    const { t } = createTranslator('en', catalog);
    expect(t('items', { count: 1, where: 'the box' })).toBe('1 item in the box');
    expect(t('items', { count: 3, where: 'the box' })).toBe('3 items in the box');
    expect(t('items', { count: 1234, where: 'x' })).toBe('1,234 items in x');
    expect(createTranslator('de', catalog).t('items', { count: 1234, where: 'x' })).toBe(
      '1.234 items in x',
    );
    // Without a count the general form is used.
    expect(t('items', { where: 'x' })).toBe('# items in x');
  });

  it('uses a form the language has when the count calls for it, and the general form otherwise', () => {
    const { t } = createTranslator('en', catalog);
    // English has no "zero" category, so 0 takes "other".
    expect(t('items.zero', { count: 0 })).toBe('0 things');
    expect(createTranslator('ar', catalog).t('items.zero', { count: 0 })).toBe('Nothing here');
  });

  it('falls back to the fallback catalogue, then to the key', () => {
    const { t } = createTranslator('xx', { only: 'Only here' }, catalog);
    expect(t('plain')).toBe('Plain text');
    expect(t('only')).toBe('Only here');
    expect(t('absent everywhere')).toBe('absent everywhere');
  });

  it('formats numbers and dates for the language', () => {
    const us = createTranslator('en-US', {});
    const de = createTranslator('de-DE', {});
    expect(us.number(1234.5)).toBe('1,234.5');
    expect(de.number(1234.5)).toBe('1.234,5');
    const when = new Date('2026-03-05T14:30:00Z');
    expect(us.date(when, { dateStyle: 'long', timeZone: 'UTC' })).toBe('March 5, 2026');
    expect(de.date('2026-03-05T14:30:00Z', { dateStyle: 'long', timeZone: 'UTC' })).toBe(
      '5. März 2026',
    );
  });
});

describe('pseudo-language', () => {
  it('accents every letter, lengthens the text and brackets it', () => {
    const out = pseudoLocalize('Sign in');
    expect(out.startsWith('⟦')).toBe(true);
    expect(out.endsWith('⟧')).toBe(true);
    expect(out).toContain('Šîĝñ');
    expect(out.length).toBeGreaterThan('Sign in'.length + 2);
    expect(out).not.toMatch(/[a-zA-Z]/);
  });

  it('leaves placeholders and the plural count alone', () => {
    expect(pseudoLocalize('Hello, {name}! # left')).toContain('{name}');
    expect(pseudoLocalize('Hello, {name}! # left')).toContain('#');
    const t = createTranslator('en', pseudoCatalog({ greet: 'Hi {name}' })).t;
    expect(t('greet', { name: 'Ann' })).toContain('Ann');
    expect(t('greet', { name: 'Ann' })).not.toContain('{name}');
  });
});

describe('choosing a language', () => {
  const supported = ['en', 'en-XA'];

  it('prefers an exact match, then the same language, then the default', () => {
    expect(resolveLocale(['en-XA'], supported, 'en')).toBe('en-XA');
    expect(resolveLocale(['en-gb'], supported, 'en')).toBe('en');
    expect(resolveLocale(['fr-FR', 'en-US'], supported, 'en')).toBe('en');
    expect(resolveLocale(['fr'], supported, 'en')).toBe('en');
    expect(resolveLocale([null, undefined, ''], supported, 'en')).toBe('en');
  });

  it('never picks the test language for a real regional variant of English', () => {
    expect(resolveLocale(['en-GB'], ['en-XA', 'en'], 'en')).toBe('en');
  });

  it('takes an earlier request before a later one, and an exact match anywhere before a close one', () => {
    expect(resolveLocale(['de', 'en'], ['de', 'en'], 'en')).toBe('de');
    expect(resolveLocale(['de-AT', 'en'], ['de', 'en'], 'en')).toBe('en');
  });
});

describe('the English catalogue', () => {
  const entries = Object.entries(en) as [string, Message][];

  it('has only plural forms that use the same placeholders as each other', () => {
    for (const [key, message] of entries) {
      const sets = forms(message).map((f) => placeholders(f.replaceAll('#', '')).join(','));
      expect(new Set(sets).size, key).toBe(1);
    }
  });

  it('has a plural form for "other", which every language needs', () => {
    for (const [key, message] of entries) {
      if (typeof message !== 'string') expect(message.other, key).toBeTypeOf('string');
    }
  });

  it('keeps every placeholder in the test language, so a translation cannot lose one by accident', () => {
    const pseudo = LOCALES['en-XA']!.catalog;
    for (const [key, message] of entries) {
      const a = forms(message).flatMap(placeholders).sort();
      const b = forms(pseudo[key]!).flatMap(placeholders).sort();
      expect(b, key).toEqual(a);
    }
  });

  it('is registered with every language it should be', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'en-XA']);
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(LOCALES[locale]!.catalog).sort()).toEqual(Object.keys(en).sort());
    }
  });
});
