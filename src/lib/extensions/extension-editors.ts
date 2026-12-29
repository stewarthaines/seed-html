/**
 * Editors that extensions carry for their own code blocks: the `editors` field
 * of extension.json (docs/EXTENSIONS.md).
 */

/** The version of the messages in editor-session.ts. A book keeps the editor it
 *  was made with, so a change that breaks one needs a new number. */
export const EDITOR_API = 1;

export interface ExtensionEditor {
  /** The extension's folder in the book. */
  extension: string;
  id: string;
  /** What it edits, as the author reads it: "Edit Picklet". */
  name: string;
  /** The label of the code block it edits. */
  block: string;
  scripts: string[];
  styles: string[];
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isFile = (value: unknown): value is string =>
  isText(value) && !value.startsWith('/') && !value.split('/').includes('..');

/** The editors an extension.json declares that this app can run. */
export function extensionEditors(extension: string, meta: unknown): ExtensionEditor[] {
  const declared = (meta as { editors?: unknown } | null)?.editors;
  if (!Array.isArray(declared)) return [];
  return declared.flatMap(entry => {
    const { id, name, block, scripts, styles = [], api } = entry ?? {};
    const usable =
      api === EDITOR_API &&
      isText(id) &&
      isText(name) &&
      isText(block) &&
      !/\s/.test(block) &&
      Array.isArray(scripts) &&
      scripts.length > 0 &&
      scripts.every(isFile) &&
      Array.isArray(styles) &&
      styles.every(isFile);
    return usable ? [{ extension, id, name, block, scripts, styles }] : [];
  });
}
