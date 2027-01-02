import { describe, it, expect } from 'vitest';
import { isRtlLanguage, pageProgression } from './language-direction.js';

describe('isRtlLanguage', () => {
  it('detects common RTL languages by primary subtag', () => {
    for (const tag of ['ar', 'fa', 'he', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']) {
      expect(isRtlLanguage(tag), tag).toBe(true);
    }
  });

  it('ignores region/case and still detects RTL', () => {
    expect(isRtlLanguage('he-IL')).toBe(true);
    expect(isRtlLanguage('AR')).toBe(true);
    expect(isRtlLanguage('fa_IR')).toBe(true);
  });

  it('uses an explicit RTL script subtag over the primary language default', () => {
    expect(isRtlLanguage('az-Arab')).toBe(true); // Azerbaijani in Arabic script
    expect(isRtlLanguage('pa-Aran')).toBe(true);
    expect(isRtlLanguage('az')).toBe(false); // Latin Azerbaijani
    expect(isRtlLanguage('uz-Latn')).toBe(false);
  });

  it('treats LTR languages and empty input as not RTL', () => {
    for (const tag of ['en', 'de', 'en-US', 'zh-Hant', 'ja', '', undefined, null]) {
      expect(isRtlLanguage(tag), String(tag)).toBe(false);
    }
  });
});

describe('pageProgression', () => {
  it('follows the setting when one is chosen', () => {
    expect(pageProgression('rtl', 'ja')).toBe('rtl');
    expect(pageProgression('ltr', 'ar')).toBe('ltr');
  });

  it('follows the language when the setting is Default or absent', () => {
    for (const setting of ['default', '', undefined, null]) {
      expect(pageProgression(setting, 'he'), String(setting)).toBe('rtl');
      expect(pageProgression(setting, 'en'), String(setting)).toBe('');
    }
    expect(pageProgression(undefined, undefined)).toBe('');
  });

  it('is right to left for vertical text, unless the setting says otherwise', () => {
    expect(pageProgression('default', 'ja', true)).toBe('rtl');
    expect(pageProgression('ltr', 'ja', true)).toBe('ltr');
  });
});
