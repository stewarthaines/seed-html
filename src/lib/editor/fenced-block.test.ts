import { describe, expect, it } from 'vitest';
import { findBlock, newBlock, replaceBlock } from './fenced-block';

const page = '# One\n\n``` picklet\na 1,2\nb 3,4\n```\n\nAfter\n';

describe('findBlock', () => {
  it('finds the lines between the fences, and where they are', () => {
    const block = findBlock(page, 'picklet')!;
    expect(block.text).toBe('a 1,2\nb 3,4');
    expect(page.slice(block.start, block.end)).toBe('``` picklet\na 1,2\nb 3,4\n```');
    expect(block.firstLine).toBe(4);
  });

  it.each([
    ['tildes', '~~~picklet\na\n~~~'],
    ['a longer fence', '````picklet\na\n`````'],
    ['Windows line breaks', '``` picklet\r\na\r\n```\r\n'],
    ['the end of the text', 'x\n\n``` picklet\na\n```'],
  ])('reads %s', (_name, source) => {
    expect(findBlock(source, 'picklet')?.text).toBe('a');
  });

  it.each([
    ['another label', '``` picklets\na\n```'],
    ['an example inside another block', '````\n``` picklet\na\n```\n````'],
    ['a block that never closes', '``` picklet\na\n'],
    ['frontmatter', '---\nx: |\n  y\n``` picklet\na\n```\n---\ntext'],
    ['the word in a sentence', 'A picklet is a page.'],
  ])('passes over %s', (_name, source) => {
    expect(findBlock(source, 'picklet')).toBeUndefined();
  });

  it('counts lines from the top of the file when there is frontmatter', () => {
    expect(findBlock('---\na: 1\n---\n``` picklet\nx\n```\n', 'picklet')?.firstLine).toBe(5);
  });

  it('takes the first of two', () => {
    expect(findBlock('``` p\na\n```\n``` p\nb\n```\n', 'p')?.text).toBe('a');
  });
});

describe('replaceBlock', () => {
  it('changes the lines and nothing else', () => {
    expect(replaceBlock(page, 'picklet', 'c 5,6')).toBe(
      '# One\n\n``` picklet\nc 5,6\n```\n\nAfter\n'
    );
  });

  it('empties a block and fills it again', () => {
    const empty = replaceBlock(page, 'picklet', '')!;
    expect(empty).toBe('# One\n\n``` picklet\n```\n\nAfter\n');
    expect(replaceBlock(empty, 'picklet', 'a 1,2\nb 3,4\n')).toBe(page);
  });

  it.each(['a\n```\nout', 'a\n```\nout\n``` picklet\nb', '```', 'a\r```\rout'])(
    'refuses text that would close the block: %j',
    text => {
      expect(replaceBlock(page, 'picklet', text)).toBeUndefined();
    }
  );

  it('allows a fence of the other kind, or a shorter one', () => {
    const long = '````picklet\na\n````\n';
    expect(replaceBlock(long, 'picklet', '```\n~~~~')).toBe('````picklet\n```\n~~~~\n````\n');
  });

  it('does nothing when the block has gone', () => {
    expect(replaceBlock('text', 'picklet', 'a')).toBeUndefined();
  });
});

describe('newBlock', () => {
  const insert = (source: string, cursor: number) => {
    const { at, text } = newBlock(source, cursor, 'picklet');
    return source.slice(0, at) + text + source.slice(at);
  };

  it.each([
    ['an empty chapter', '', 0, '``` picklet\n```\n'],
    ['the middle of a line', 'one two\n\nthree', 3, 'one two\n\n``` picklet\n```\n\nthree'],
    ['the end', 'one\n', 4, 'one\n\n``` picklet\n```\n'],
    ['frontmatter', '---\na: 1\n---\nx', 0, '---\na: 1\n---\n\n``` picklet\n```\n\nx'],
    ['another code block', '``` js\nx\n```\n', 8, '``` js\nx\n```\n\n``` picklet\n```\n\n'],
  ])('goes after %s', (_name, source, cursor, expected) => {
    expect(insert(source, cursor)).toBe(expected);
    expect(findBlock(insert(source, cursor), 'picklet')?.text).toBe('');
  });
});
