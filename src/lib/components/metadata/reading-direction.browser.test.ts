import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import BasicInfoFields from './BasicInfoFields.svelte';
import type { EPUBMetadata } from '../../epub';

const VERTICAL = { syntax: 'name' as const, key: 'primary-writing-mode', value: 'vertical-rl' };

let view: ReturnType<typeof mount> | undefined;

afterEach(async () => {
  if (view) await unmount(view);
  view = undefined;
});

function show(metadata: Partial<EPUBMetadata>, saved: unknown[] = []): HTMLSelectElement {
  view = mount(BasicInfoFields, {
    target: document.body,
    props: {
      metadata: { title: 'x', language: ['en'], identifier: 'x', ...metadata },
      onfieldSave: (event: CustomEvent) => saved.push(event.detail),
    },
  });
  flushSync();
  return document.querySelector<HTMLSelectElement>('#readingDirection')!;
}

const values = (select: HTMLSelectElement) => Array.from(select.options, option => option.value);

describe('Reading Direction', () => {
  it.each([
    ['a Japanese book', { language: ['ja'] }, true],
    ['an English book', {}, false],
    ['a book that is already vertical', { customMeta: [VERTICAL] }, true],
    ['a fixed-layout Japanese book', { language: ['ja'], renditionLayout: 'pre-paginated' }, false],
  ])('offers Vertical to %s: %#', (_name, metadata, offered) => {
    expect(values(show(metadata)).includes('vertical')).toBe(offered);
  });

  it('shows what the book has, and saves the choice as one field', () => {
    const saved: unknown[] = [];
    const select = show({ language: ['ja'], customMeta: [VERTICAL] }, saved);
    expect(select.value).toBe('vertical');
    select.value = 'rtl';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(saved).toEqual([{ field: 'readingDirection', value: 'rtl' }]);
  });
});
