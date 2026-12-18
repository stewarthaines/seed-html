/**
 * Group file paths by the folder that directly holds them, for the Manifest
 * view's disclosure groups. Every distinct folder that directly contains files
 * becomes its own group, so nesting is honoured and a parent with no direct
 * files yields no group while its subfolders still do. Files with no folder are
 * returned separately as `root`. Folders are ordered case-insensitively, which
 * puts each parent before its subfolders.
 */

export interface DirectoryGroup<T> {
  /** Folder path without a trailing slash, e.g. `SOURCE/text`. */
  dir: string;
  /** Nesting depth: 0 for a top-level folder, 1 for one inside it, … */
  depth: number;
  items: T[];
}

export function groupByDirectory<T>(
  items: readonly T[],
  pathOf: (item: T) => string
): { root: T[]; dirs: DirectoryGroup<T>[] } {
  const root: T[] = [];
  const byDir = new Map<string, T[]>();
  for (const item of items) {
    const dir = pathOf(item).split('/').slice(0, -1).join('/');
    if (!dir) {
      root.push(item);
      continue;
    }
    const list = byDir.get(dir);
    if (list) list.push(item);
    else byDir.set(dir, [item]);
  }

  const dirs = [...byDir.keys()]
    .sort((a, b) => {
      const al = a.toLowerCase();
      const bl = b.toLowerCase();
      return al < bl ? -1 : al > bl ? 1 : 0;
    })
    .map(dir => ({ dir, depth: dir.split('/').length - 1, items: byDir.get(dir)! }));

  return { root, dirs };
}
