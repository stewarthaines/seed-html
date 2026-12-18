import { describe, it, expect } from 'vitest';
import { sourceReadme } from './source-readme.js';

describe('sourceReadme', () => {
  it('says what the folder is and names SEED.html', () => {
    const text = sourceReadme(['SOURCE/settings.json']);
    expect(text).toContain('source of this book');
    expect(text).toContain('SEED.html');
    expect(text).toContain('https://readitinabook.com');
  });

  it('describes only the parts the book has', () => {
    const text = sourceReadme([
      'SOURCE/settings.json',
      'SOURCE/text/ch.txt',
      'SOURCE/extensions/djot/extension.json',
    ]);
    expect(text).toContain('- settings.json - ');
    expect(text).toContain('- text/ - ');
    expect(text).toContain('- extensions/ - ');
    expect(text).not.toContain('- scripts/ - ');
    expect(text).not.toContain('- main/ - ');
  });
});
