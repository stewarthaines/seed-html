import { describe, it, expect } from 'vitest';
import { groupByDirectory } from './group-by-directory.js';

const byPath = (p: string) => p;

describe('groupByDirectory', () => {
  it('puts files with no folder in root', () => {
    const { root, dirs } = groupByDirectory(['mimetype', 'a/b.txt'], byPath);
    expect(root).toEqual(['mimetype']);
    expect(dirs.map(d => d.dir)).toEqual(['a']);
  });

  it('gives each folder that directly holds files its own group, with its depth', () => {
    const { dirs } = groupByDirectory(
      [
        'SOURCE/settings.json',
        'SOURCE/text/one.txt',
        'SOURCE/text/two.txt',
        'SOURCE/extensions/abc2svg+jsyaml/extension.json',
      ],
      byPath
    );
    expect(dirs.map(d => [d.dir, d.depth, d.items.length])).toEqual([
      ['SOURCE', 0, 1],
      ['SOURCE/extensions/abc2svg+jsyaml', 2, 1],
      ['SOURCE/text', 1, 2],
    ]);
  });

  it('makes no group for a folder that holds only folders', () => {
    const { dirs } = groupByDirectory(['SOURCE/extensions/katex/k.js'], byPath);
    expect(dirs.map(d => d.dir)).toEqual(['SOURCE/extensions/katex']);
  });

  it('orders folders case-insensitively, parents before their subfolders', () => {
    const { dirs } = groupByDirectory(['b/x', 'A/y', 'a/z/w', 'a/v'], byPath);
    expect(dirs.map(d => d.dir)).toEqual(['A', 'a', 'a/z', 'b']);
  });

  it('keeps items in their input order within a folder', () => {
    const { dirs } = groupByDirectory(['d/2', 'd/1', 'd/3'], byPath);
    expect(dirs[0].items).toEqual(['d/2', 'd/1', 'd/3']);
  });
});
