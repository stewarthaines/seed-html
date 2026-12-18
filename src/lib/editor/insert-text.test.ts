import { describe, it, expect, vi, afterEach } from 'vitest';
import { insertIntoTextarea } from './insert-text';

function textarea(value: string, start: number, end = start): HTMLTextAreaElement {
  const el = document.createElement('textarea');
  document.body.append(el);
  el.value = value;
  el.setSelectionRange(start, end);
  return el;
}

function countInputs(el: HTMLTextAreaElement): () => number {
  let n = 0;
  el.addEventListener('input', () => (n += 1));
  return () => n;
}

describe('insertIntoTextarea', () => {
  const realExec = document.execCommand;
  afterEach(() => {
    document.execCommand = realExec;
    document.body.innerHTML = '';
  });

  it('splices the text in and fires one input event when the browser cannot insert it', () => {
    document.execCommand = vi.fn(() => false);
    const el = textarea('abc def', 3, 7);
    const inputs = countInputs(el);
    insertIntoTextarea(el, ' xyz');
    expect(el.value).toBe('abc xyz');
    expect([el.selectionStart, el.selectionEnd]).toEqual([7, 7]);
    expect(inputs()).toBe(1);
  });

  it('works without execCommand at all', () => {
    (document as { execCommand?: unknown }).execCommand = undefined;
    const el = textarea('ac', 1);
    const inputs = countInputs(el);
    insertIntoTextarea(el, 'b');
    expect(el.value).toBe('abc');
    expect(inputs()).toBe(1);
  });

  it('leaves the editing to the browser when it inserts the text, with no second input event', () => {
    const el = textarea('ac', 1);
    document.execCommand = vi.fn((command: string, _ui?: boolean, value?: string) => {
      expect(command).toBe('insertText');
      el.setRangeText(value ?? '', el.selectionStart, el.selectionEnd, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    });
    const inputs = countInputs(el);
    insertIntoTextarea(el, 'b');
    expect(el.value).toBe('abc');
    expect(inputs()).toBe(1);
  });

  it('falls back when the browser reports success but the text is not there', () => {
    document.execCommand = vi.fn(() => true);
    const el = textarea('ac', 1);
    insertIntoTextarea(el, 'b');
    expect(el.value).toBe('abc');
  });

  it('selects within the inserted text when asked', () => {
    document.execCommand = vi.fn(() => false);
    const el = textarea('x', 1);
    insertIntoTextarea(el, '![alt](a.png)', { start: 2, end: 5 });
    expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('alt');
  });
});
