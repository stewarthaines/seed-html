/**
 * Tests for the Japanese Manuscript extension: sources are rendered through the
 * real built-in, Markdown and Djot transforms, whose line ends, spaces and
 * breaks differ, and then through the extension's own.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

const read = (path: string) => readFileSync(path, 'utf8');
type TextTransform = (text: string) => string;

const transform = new Function(
  `${read('extensions/japanese-manuscript/transformJapanese.js')}\nreturn transformDOM;`
)() as (doc: Document) => Document;

const globals = globalThis as unknown as Record<string, unknown>;
new Function(read('extensions/djot/djot.js')).call(globalThis);
const djot = new Function(
  'djot',
  `${read('extensions/djot/transformDjot.js')}\nreturn transformText;`
)(globals.djot) as TextTransform;

new Function(read('extensions/markdown-it/markdown-it.min.js'))();
new Function(read('extensions/markdown-it/markdown-it-attrs.browser.min.js'))();
const win = window as unknown as Record<string, unknown>;
win.markdownit = globals.markdownit;
win.markdownItAttrs = globals.markdownItAttrs;
const markdown = new Function(
  `${read('extensions/markdown-it/transformMarkdown.js')}\nreturn transformText;`
)() as TextTransform;
const builtIn = new Function(
  `${read('src/assets/universal/transformText.js')}\nreturn transformText;`
)() as TextTransform;

const formats: [string, TextTransform][] = [
  ['built-in', builtIn],
  ['Markdown', markdown],
  ['Djot', djot],
];

/** The transformed page, with each reading as [word|reading] and dots as <word>. */
function render(html: string): HTMLElement {
  const { body } = transform(
    new DOMParser().parseFromString(`<!DOCTYPE html><body>${html}</body>`, 'text/html')
  );
  for (const ruby of body.querySelectorAll('ruby')) {
    const [word, open, reading, close] = ruby.childNodes;
    expect([open.textContent, close.textContent]).toEqual(['（', '）']);
    ruby.replaceWith(`[${word.textContent}|${reading.textContent}]`);
  }
  for (const em of body.querySelectorAll('em.sesame')) em.replaceWith(`<${em.textContent}>`);
  return body;
}
const blocks = (html: string) =>
  [...render(html).querySelectorAll('p, h1, h2, h3, h4, h5, h6, li')].map(
    el => `${el.localName}${el.className ? `.${el.className}` : ''} ${el.textContent}`
  );

describe.each(formats)('Japanese Manuscript beside %s', (name, format) => {
  const line = (source: string) => render(format(source)).textContent!.trim();
  const KANJI21 = '漢'.repeat(21);

  it.each([
    // Kakuyomu's own examples
    ['冴えない彼女《ヒロイン》の育てかた', '冴えない[彼女|ヒロイン]の育てかた'],
    ['あいつの｜etc《えとせとら》', 'あいつの[etc|えとせとら]'],
    ['この際｜紅蓮の炎《ヘルフレイム》に', 'この際[紅蓮の炎|ヘルフレイム]に'],
    ['山へ《《柴刈り》》に出かけました', '山へ<柴刈り>に出かけました'],
    ['｜《そのまま》', '《そのまま》'],
    // the rest of the rules
    ['あいつの|etc《えとせとら》', 'あいつの[etc|えとせとら]'],
    ['彼は《天使》、ヒロイン《heroine》', '彼は《天使》、ヒロイン《heroine》'],
    ['佐々木《ささき》と𠮷野《よしの》', '[佐々木|ささき]と[𠮷野|よしの]'],
    ['〆切《しめきり》', '[〆切|しめきり]'],
    ['彼女《《ヒロイン》》', '彼女<ヒロイン>'],
    ['《《柴《しば》刈り》》', '《《[柴|しば]刈り》》'],
    ['漢字《《《三》》》', '漢字《《《三》》》'],
    ['漢字《》と漢字《か', '漢字《》と漢字《か'],
    ['｜甲｜乙《おつ》', '｜甲[乙|おつ]'],
    ['a | b 漢字《かんじ》', 'a | b [漢字|かんじ]'],
    [`${KANJI21}《かん》`, `${KANJI21}《かん》`],
    [`${KANJI21.slice(1)}《かん》`, `[${KANJI21.slice(1)}|かん]`],
    [`漢字《${'か'.repeat(50)}》`, `[漢字|${'か'.repeat(50)}]`],
    [`漢字《${'か'.repeat(51)}》`, `漢字《${'か'.repeat(51)}》`],
  ])('reads %s', (source, expected) => {
    expect(line(source)).toBe(expected);
  });

  it('makes a pasted page into headings and a paragraph to a line', () => {
    const indent = name === 'Djot' ? '　' : ''; // the others drop it after an empty line
    expect(
      blocks(
        format(
          '＃　第一章\n　彼は言った。\n「そうか」\n　雨が降る。\n\n　彼女は黙る。\n　\n　朝。\n'
        )
      )
    ).toEqual([
      'h1 第一章',
      'p.line 　彼は言った。',
      'p.line 「そうか」',
      'p 　雨が降る。',
      `p ${indent}彼女は黙る。`,
      `p ${name === 'built-in' ? '' : '　'}朝。`,
    ]);
  });

  it.each([
    ['＃　章', 'h1 章'],
    ['＃＃ 節', 'h2 節'],
    ['#　章', 'h1 章'],
    ['＃　紅蓮《ヘルフレイム》', 'h1 [紅蓮|ヘルフレイム]'],
    ['＃＃＃＃＃＃＃　章', 'p ＃＃＃＃＃＃＃　章'],
    ['＃拡散希望 と書いた', 'p ＃拡散希望 と書いた'],
    ['章 ＃　一', 'p 章 ＃　一'],
  ])('reads the heading mark in %s', (source, expected) => {
    expect(blocks(format(source))).toEqual([expected]);
  });

  it('leaves a hash with nothing after it', () => {
    expect(blocks(format('本文\n＃　\n本文')).filter(b => b.startsWith('h'))).toEqual([]);
  });

  it('leaves a paragraph in another language whole', () => {
    const body = render(format('He said 《hi》\nand left.'));
    expect(body.querySelectorAll('p')).toHaveLength(1);
  });
});

describe.each(formats.slice(1))('Japanese Manuscript leaves alone, in %s,', (name, format) => {
  it('code', () => {
    const body = render(format('`漢字《かんじ》`\n\n```\n漢字《かんじ》\n```'));
    expect([...body.querySelectorAll('code')].map(el => el.textContent!.trim())).toEqual([
      '漢字《かんじ》',
      '漢字《かんじ》',
    ]);
  });

  it('a break the author asked for', () => {
    const body = render(format('東京都\\\n港区\n次の行'));
    expect(body.querySelectorAll('p')).toHaveLength(2);
    expect(body.querySelector('p')!.innerHTML.replace('\n', '')).toBe('東京都<br>港区');
  });

  it('a break inside emphasis', () => {
    const body = render(format('私は *とても\n長い* 話をした。\n終わり。'));
    expect(body.textContent).toContain('長い');
    expect([...body.querySelectorAll('p')].at(-1)!.textContent).toBe('終わり。');
  });

  it('lists and tables, but reads their brackets', () => {
    const body = render(format('- 一行目\n  二行目《め》\n\n| 漢字《かんじ》 |\n|---|\n| 値 |\n'));
    expect(body.querySelectorAll('li')).toHaveLength(1);
    expect(body.querySelector('li .line, td .line')).toBeNull();
    expect(body.querySelector('li')!.textContent).toContain('[二行目|め]');
    expect(body.querySelector('table')!.textContent).toContain('[漢字|かんじ]');
  });
});

describe('Japanese Manuscript and markup', () => {
  it('leaves a paragraph with a class whole, and keeps an id on the first line', () => {
    expect(blocks(djot('{.center}\n二〇二七年\n山田太郎'))).toEqual([
      'p.center 二〇二七年\n山田太郎',
    ]);
    const first = render(djot('{#a}\n一行目\n二行目')).querySelector('#a')!;
    expect(first.textContent).toBe('一行目');
    expect(render(djot('{#a}\n＃　章')).querySelector('h1')!.id).toBe('a');
  });

  it('splits quotations but makes no headings in them', () => {
    expect(blocks(djot('> ＃　一\n> 二'))).toEqual(['p.line ＃　一', 'p 二']);
  });

  it('leaves Djot blocks and footnotes whole', () => {
    const body = render(djot('::: verse\n一\n二\n:::\n\n本文[^a]\n次\n\n[^a]: 注一\n  注二\n'));
    expect(body.querySelectorAll('.verse p')).toHaveLength(1);
    expect(body.querySelectorAll('.line')).toHaveLength(1);
    expect(body.querySelector('.line a')).not.toBeNull();
  });

  it('gives each audio clip of a run its own line', () => {
    const clip = (n: number) => `:clip[歌${n}]{src="a.mp3" begin="0:0${n}" end="0:09"}`;
    const body = render(djot(`${clip(1)}\n${clip(2)}`));
    expect(body.querySelectorAll('p > span.clip')).toHaveLength(2);
    expect(body.querySelectorAll('p')).toHaveLength(2);
  });

  it('leaves readings already in the page, and a reading with markup in it', () => {
    const html = '<p><ruby>漢字《か》<rt>かんじ</rt></ruby>漢字《<em>かん</em>じ》</p>';
    const { body } = transform(new DOMParser().parseFromString(html, 'text/html'));
    expect(body.innerHTML.trim()).toBe(html);
  });
});
