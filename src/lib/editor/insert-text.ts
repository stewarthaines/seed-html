/**
 * Insert text into a textarea at its selection, the way typing does, so the
 * change joins the browser's own undo history: Cmd-Z takes it out again and
 * leaves earlier edits undoable. Setting `textarea.value` instead empties that
 * history, which loses every edit made before a plugin insert or a drop.
 *
 * The text goes in through `document.execCommand('insertText')`, which fires
 * the textarea's `input` event itself (trusted, `inputType: 'insertText'`).
 * Where that is unavailable or does not insert the text (a test DOM without
 * execCommand, a browser that refuses), the text is spliced into `value` and
 * an `input` event is dispatched, as before, so the editor sees one `input`
 * event per insert.
 *
 * @param textarea - the textarea to insert into; it is focused (without
 *   scrolling) and its selection is replaced
 * @param text - the text to insert
 * @param select - optional selection to leave afterwards, as offsets within
 *   the inserted text; by default the caret goes after it
 */
export function insertIntoTextarea(
  textarea: HTMLTextAreaElement,
  text: string,
  select?: { start: number; end: number }
): void {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const before = textarea.value;
  const expected = before.slice(0, start) + text + before.slice(end);

  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(start, end);

  const doc = textarea.ownerDocument;
  let inserted = false;
  if (text !== '' && typeof doc.execCommand === 'function') {
    try {
      inserted = doc.execCommand('insertText', false, text) && textarea.value === expected;
    } catch {
      inserted = false;
    }
  }
  if (!inserted) {
    // Leave the value as it was before trying, then splice.
    if (textarea.value !== expected) textarea.value = expected;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  if (select) {
    textarea.setSelectionRange(start + select.start, start + select.end);
  } else {
    const pos = start + text.length;
    textarea.setSelectionRange(pos, pos);
  }
}
