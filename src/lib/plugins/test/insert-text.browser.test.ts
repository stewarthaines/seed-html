/**
 * A plugin's insert (and a dropped file's) goes into the editor textarea
 * through the browser's own editing, so undo works on it and on the edits
 * before it. Needs a real browser: test DOMs have no execCommand.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { insertIntoTextarea } from '../../editor/insert-text';

describe('insertIntoTextarea in a real browser', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('can be undone and redone, and leaves earlier edits undoable', () => {
    const el = document.createElement('textarea');
    document.body.append(el);
    let inputs = 0;
    el.addEventListener('input', () => (inputs += 1));

    // An edit the author typed.
    el.focus();
    document.execCommand('insertText', false, 'hello');
    expect(el.value).toBe('hello');

    // A plugin inserts at the start.
    el.setSelectionRange(0, 0);
    inputs = 0;
    insertIntoTextarea(el, 'C ');
    expect(el.value).toBe('C hello');
    expect(inputs).toBe(1);
    expect(el.selectionStart).toBe(2);

    document.execCommand('undo');
    expect(el.value).toBe('hello');
    document.execCommand('undo');
    expect(el.value).toBe('');
    document.execCommand('redo');
    document.execCommand('redo');
    expect(el.value).toBe('C hello');
  });
});
