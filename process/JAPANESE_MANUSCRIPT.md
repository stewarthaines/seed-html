# Japanese manuscripts: readings, emphasis dots and wide marks

Status: BUILT (2027-01-02) as `extensions/japanese-manuscript/`, as planned here, and waiting for the checks on staging. It takes up part of "step 4" in `process/VERTICAL_TEXT.md`, now that we know Japanese fiction writers already type these marks.

## What an author sees today

A Japanese novelist who pastes a manuscript into SEED.html, in any of its text formats, gets:

- `冴えない彼女《ヒロイン》`, with the brackets showing, where a reader expects ヒロイン in small type beside 彼女.
- `《《柴刈り》》`, with the brackets showing, where a reader expects a dot beside each character.
- `＃　第一章`, a paragraph starting with a wide hash, where they expect a heading. A Japanese keyboard types the wide `＃` and the wide space unless it is switched over. No format here reads the wide hash, and Markdown and Djot don't read `#　第一章` either, with a narrow hash and a wide space.
- Paragraphs run together. Japanese manuscripts put each paragraph on a line of its own, often with no empty line between, and begin it with a wide space. Markdown and Djot join such lines into one paragraph. This is a bigger problem for a pasted manuscript than the other three, and was found while writing this plan.

All of this was run through the built-in format, Markdown and Djot as they stand.

## The notation

Two sources say what authors type. They agree on the main form and differ in the corners.

| What                             | Kakuyomu, a large web novel site                               | Aozora Bunko, the free online library                 |
| -------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------- |
| Reading after kanji              | `彼女《ヒロイン》`: the kanji straight before                  | the same                                              |
| Reading after anything else      | `｜etc《えとせとら》`, bar needed; `｜` or <code>&#124;</code> | bar needed only when the start is unclear; `｜` only  |
| A bracket that is just a bracket | `｜《`                                                         | not covered                                           |
| Emphasis dots                    | `《《柴刈り》》`                                               | a note after the word: `おやじ［＃「おやじ」に傍点］` |
| Across a line break              | not read                                                       | not checked                                           |
| Length                           | 20 characters under, 50 in the reading                         | not stated                                            |

**Follow Kakuyomu's rules.** They are short, published, and the stricter of the two: a reading without a bar belongs to kanji only. An Aozora-style `ヒロイン《heroine》` stays visible as typed until the author adds a bar, and nothing is lost. The looser rule would also take brackets meant as quotation marks after a word in katakana. Shousetsuka ni Narou, the other large site, also turns ordinary round brackets after kanji into readings. That is left out, because it changes brackets the author meant.

In full, with the points Kakuyomu's page doesn't settle marked _ours_:

- Dots are looked for before readings, so `彼女《《ヒロイン》》` is dots on ヒロイン.
- Readings and dots can't be combined. In `《《柴《しば》刈り》》` the outer brackets stay as typed and 柴 gets its reading. _Ours._
- Three or more brackets in a row stay as typed. _Ours._
- The bar that counts is the nearest one before the bracket, with no other bracket between them, and it has to touch the word. _Ours._
- An empty or unclosed pair stays as typed, and so does a reading after more than 20 kanji in a row with no bar. _Ours._
- Lengths are counted in characters, with a rare kanji such as 𠮷 as one. _Ours._
- Kanji means the Han script and `〆ヶ`. Aozora Bunko's specification counts those as kanji, along with `々` and `〇`, which the Han script already includes. _Ours._
- The word, brackets and reading must be plain text together. `**漢字**《かんじ》` stays as typed: the bold has to go round all of it, which is also the rule on note, a Japanese writing site.

## What the author will see

One new extension, **Japanese Manuscript**, added to a book in Settings beside whichever text format it uses. It is an extension and not part of every book, because `《 》` are also ordinary brackets, for titles in Chinese for one.

- `彼女《ヒロイン》` and `｜etc《えとせとら》` show the reading beside the word. `《《柴刈り》》` puts a dot beside each character. `｜《` shows a plain bracket.
- A line starting with one to six hashes, wide or narrow, then a space, wide or narrow, is a heading of that level. The space is required, as in Markdown, so a hashtag in the text stays text.
- In a paragraph with Japanese in it, each line is a paragraph. Lines follow each other closely. An empty line leaves the gap it does today, and so does a line holding only a wide space, which many writers type.
- Pictures, links, code and everything else stay as the text format has them. Code is never touched.

**What it costs.** The extension reads the whole book this way, so readings come with the rule that a line is a paragraph. In a Japanese book already written in Markdown or Djot with its paragraphs wrapped over several lines, each of those lines becomes a paragraph. In a book in the built-in format, a `#` line with text straight under it becomes a heading, which it isn't today. The extension's description has to say that a line is a paragraph.

Djot is the format to recommend with it. Markdown and the built-in format drop the wide space that opens the first paragraph after an empty line, before an extension can see it, so those lines lose their indent. Djot keeps it.

## How it works

**One DOM transform**, `transformJapanese.js`, at the `parse` stage, so that everything after it meets finished markup. The brackets come through the built-in format, Markdown and Djot unchanged, so one script serves them all. In order, it:

1. Splits a paragraph that has kana or kanji in it at each line end, or at the `<br />` the built-in format writes for one. Each piece but the last gets the class `line`, and an id stays on the first. These are left whole:
   - a paragraph with a class, which the author or another extension has marked as special, such as a centred one or the names on a photograph;
   - a break the author asked for, in Markdown or Djot's own way, as in an address;
   - a break inside bold or a link;
   - anything in a list, a table, a footnote or a Djot `:::` block, so that verse in Standard Novel keeps its shape. Only paragraphs directly in the page, a section or a quotation are split.
2. Turns a piece that starts with a hash and a space into `<h1>` to `<h6>`, with its class and id. Not in quotations, and not when nothing follows the space.
3. Turns the brackets into `<ruby>彼女<rp>（</rp><rt>ヒロイン</rt><rp>）</rp></ruby>`, one reading for the whole word, and `<em class="sesame">柴刈り</em>`. A reading system that can't show readings puts them in round brackets after the word. It skips `pre`, `code`, `script`, `style`, `svg`, `math` and anything already in `ruby`.

In Djot, a heading made this way has no `<section>` and no id. The contents don't need one, but a link to the heading by its name won't find it.

**A stylesheet**, `japanese-manuscript.css`: dots in place of italics for `em.sesame`, with the `-epub-` and `-webkit-` forms of `text-emphasis`; no space after `p.line`; nothing else, so that a book's own look is kept. At the line height of 1.6 a new book has, lines holding a reading sit further apart than the others. The extension's `SYNTAX.md` says to raise it to about 1.8 in the book's own stylesheet.

**In the app itself**, two small fixes, good for any book with readings:

- **Headings.** The contents and the PDF's running header take a heading's text whole, so a chapter called 紅蓮 with the reading ヘルフレイム would be listed as 紅蓮（ヘルフレイム）. `headingLabel` leaves out `rt` and `rp`, and `chapterToSection` uses it, so both show a heading the same way.
- **The accessible PDF** would leave the dots out and not say so. It should list `text-emphasis` under "Not in this PDF yet", as it does vertical text.

## Tried already

- **A rough version of the transform**, on real output from the three formats: a pasted page with a heading, speech and narration, each example on Kakuyomu's help page, and the corner cases above. All came out as described, after changes from Fable's second look.
- **Readings and dots in a PDF.** The vertical sample book with both in every paragraph and a reading in the heading, as a Chapter PDF in Chromium, Firefox and Safari's engine, vertical and horizontal: every paragraph once, in order, nothing off the page.

In vertical text, Safari's engine here misplaces some of the dots. A test page on the iPad (2027-01-02) showed them correctly, so the transform marks the whole word at once.

## Why not a text format of its own

The first draft had a second part, a text format for Japanese manuscripts. Splitting lines in the transform does the same job without one. It also keeps pictures and links, which a bare format would have lost, and it stands by the 2026-07 decision in `process/DECISIONS.md` against further text formats.

## Order of work

One pull request. Changelog: "Japanese Manuscript, a new extension, reads a manuscript as Japanese writers type it: a paragraph to a line, `《 》` for the small readings beside words, `《《 》》` for emphasis dots, and wide `＃` headings."

Splitting lines is more than was asked for, which was the notation and the wide marks. It is here because without it, pasting in an existing manuscript still fails.

It ships as extensions do: a `SYNTAX.md` and an opening comment in the script, which the agent bridge reads. Extension descriptions are in English only, so there is nothing to translate.

## Tests

- **The transform**, in `src/lib/transform/test/`, run on real output from the built-in format, Markdown and Djot: each example on Kakuyomu's help page; brackets after hiragana and katakana; both bars; `｜《`; a line break inside; 20 and 21, 50 and 51 characters; every rule marked _ours_; code; a link; a table cell with a wide bar; markup inside a reading; a page that already has `ruby`.
- **Lines:** a pasted page with wide spaces, speech and gaps; a paragraph in English left whole; a line of only a wide space; each case left whole; an id kept; audio clips a line each.
- **Headings:** wide and narrow hash with wide and narrow space, seven hashes, no space, nothing after the space, a hash in the middle of a line, text on the next line.
- **The app:** a heading with a reading, in the contents and the running header; dots listed by the accessible PDF.
- EPUBCheck on a packaged book, and the built app's PDF, in both directions.

## Checks on staging

- A new Djot book in Japanese with the extension added and a page pasted in: Fill, Tablet and print previews on the iPad, vertical and horizontal.
- The packaged book in Apple Books and Kindle Previewer.
- How the screen reader preview reads a word with a reading.

A Japanese reader should judge the line spacing, and whether a reading longer than its word sits well, and whether the round brackets for older reading systems are wanted. One reading for the whole word can't split at the end of a line, so a long one may leave a gap.

## Not in this plan

- **Aozora Bunko's notes**, `［＃…］`, for dots, headings and indents. Its texts are already published, and the set of notes is large.
- **Denden Markdown's** `{漢字|かんじ}` and `^12^`. It is an easy addition to the same script if a writer brings such a file.
- **Short numbers set upright** in vertical lines.
- **Wide marks for lists and quotations**, `・`, `１．` and `＞`. Each is also ordinary text in a novel, and with lines kept apart, a line that starts with one reads correctly as it is.
- **Markdown's bold beside Japanese brackets.** `**漢字《かんじ》**と` stays as typed, asterisks and all, because of how Markdown decides where bold ends. It is a known weakness of Markdown with Japanese, separate from this, and Djot has no such trouble.
- **Drawing readings and dots in the accessible PDF.** How it draws readings has not been tried.
- **Scene breaks.** Marks such as `◇` and `＊＊＊` stay as the author typed them.

## Sources

- Kakuyomu's help: https://kakuyomu.jp/help/entry/notation
- Aozora Bunko's input manual: https://www.aozora.gr.jp/aozora-manual/index-input.html, and the character types in https://github.com/aozorahack/specs/blob/master/aozora-text.md
- Denden Markdown: https://conv.denshochan.com/markdown
- Narou's round brackets, from a writer's tests: https://ncode.syosetu.com/n0450gm/
- note's rule on bold: https://www.help-note.com/hc/ja/articles/4406430353817
