# Japanese Manuscript: the marks it reads

It works beside any text format. Djot suits it best: Markdown and the built-in format drop the wide space that opens a paragraph after an empty line, before the extension sees it, so that line loses its indent.

## Lines

In a paragraph with kana or kanji in it, each line is a paragraph, and the wide space that begins it is kept. An empty line, or a line with only a wide space, leaves a gap.

```
　彼は言った。
「そうか」
　雨が降る。

　彼女は黙っていた。
```

So a paragraph can't be wrapped over several lines in the source. These are left whole:

- a paragraph with a class, such as `{.center}` above it in Djot;
- a line break made the format's own way, such as a backslash at the end of a line;
- a break inside bold, emphasis or a link;
- anything in a list, a table, a footnote or a Djot `:::` block.

## Headings

One to six hashes, wide or narrow, then a space, wide or narrow:

```
＃　第一章
```

The space is needed: `＃拡散希望` is text. In Djot, a heading with a wide mark has no id, so a link by its name doesn't find it. Use `#` and a narrow space for a heading you link to.

## Readings

| Source | Result |
| --- | --- |
| `彼女《ヒロイン》` | ヒロイン beside 彼女: the run of kanji straight before the bracket |
| `｜etc《えとせとら》` | for any other word, a bar where it starts; `｜` or a narrow bar |
| `｜紅蓮の炎《ヘルフレイム》` | the same, for words with kana in them |
| `｜《` | a plain bracket |

A word can have up to 20 characters and its reading up to 50. The bar has to touch the word. The word and its reading go on one line, with no bold or other markup between or inside them; to make such a word bold, put the marks round all of it.

After kana with no bar, as in `彼は《天使》だ`, the brackets stay as typed. So do an empty pair, a bracket that isn't closed, and three or more in a row.

## Emphasis dots

```
おじいさんは山へ《《柴刈り》》に出かけました。
```

A word can't have both dots and a reading.

## Line height

Lines with a reading in them need room. At a new book's line height of 1.6 they sit further apart than the others; about 1.8 evens them out. Set it in the book's own stylesheet:

```css
body {
  line-height: 1.8;
}
```
