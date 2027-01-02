import { describe, expect, it } from 'vitest';
import type { CustomMetaEntry, EPUBMetadata } from './opf-utils.js';
import { isVerticalBook } from './opf-utils.js';
import {
  isVerticalLanguage,
  readingDirection,
  readingDirectionUpdates,
  type ReadingDirection,
} from './reading-direction.js';

const tag = (value: string): CustomMetaEntry => ({
  syntax: 'name',
  key: 'primary-writing-mode',
  value,
});
const other: CustomMetaEntry = { syntax: 'name', key: 'book-type', value: 'comic' };

describe('readingDirectionUpdates', () => {
  it.each<ReadingDirection>(['default', 'ltr', 'rtl', 'vertical'])(
    'gives a book %s, whatever it was before',
    direction => {
      const before: Partial<EPUBMetadata>[] = [
        {},
        { pageProgressionDirection: 'ltr', customMeta: [other] },
        { pageProgressionDirection: 'rtl', customMeta: [tag('vertical-rl'), other] },
      ];
      for (const metadata of before) {
        const after = { ...metadata, ...readingDirectionUpdates(metadata, direction) };
        expect(readingDirection(after)).toBe(direction);
        expect(isVerticalBook(after)).toBe(direction === 'vertical');
        expect(after.customMeta?.includes(other)).toBe(metadata.customMeta !== undefined);
      }
    }
  );

  it('clears a page progression that vertical text would contradict', () => {
    const updates = readingDirectionUpdates({ pageProgressionDirection: 'ltr' }, 'vertical');
    expect(updates.pageProgressionDirection).toBe('default');
  });

  it('leaves a value it has no name for, until Vertical replaces it', () => {
    const metadata = { customMeta: [tag('horizontal-rl')] };
    expect(readingDirection(metadata)).toBe('default');
    expect(readingDirectionUpdates(metadata, 'rtl').customMeta).toEqual(metadata.customMeta);
    expect(readingDirectionUpdates(metadata, 'vertical').customMeta).toEqual([tag('vertical-rl')]);
  });

  it('leaves the tag of a fixed-layout book alone', () => {
    const metadata = { renditionLayout: 'pre-paginated', customMeta: [tag('vertical-rl')] };
    expect(readingDirection(metadata)).toBe('default');
    expect(readingDirectionUpdates(metadata, 'rtl').customMeta).toEqual(metadata.customMeta);
  });
});

describe('isVerticalLanguage', () => {
  it('knows Chinese, Japanese and Korean by their main subtag', () => {
    for (const language of ['ja', 'JA-jp', 'zh-Hant', 'zh_TW', 'ko', 'yue', 'lzh']) {
      expect(isVerticalLanguage(language), language).toBe(true);
    }
    for (const language of ['en', 'jav', 'mn', '', undefined, null]) {
      expect(isVerticalLanguage(language), String(language)).toBe(false);
    }
  });
});
