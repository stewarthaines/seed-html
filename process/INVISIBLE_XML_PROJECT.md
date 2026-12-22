# Invisible XML project: plan

Status, 2026-12-22: phases 1 to 3 are built in the SEED.html project "invisible xml sample": an introduction and four recipes, packaged, epubcheck clean. The servings and measures are built in a second project, "ixml grammars", with small grammars inside djot chapters (below). Working copies of the script and recipes are in `~/Projects/2026_ixml_recipes/`. The timings in the table are from Node; in the app each recipe renders in about 0.1 s.

## Short answer

Markdown-like input works, and it is fast with a well-formed grammar. It is a weak reason to use ixml, though: djot, carve and markdown-it already do it better and never refuse a chapter. ixml earns its place where the text has a structure that Markdown can't name. The proposal is a small **recipe book**: Markdown-like punctuation, with a grammar that knows what an ingredient, an amount and a step are.

## What went wrong last time

The December 2025 sample ("Invisible XML Sample") used Grammix with two grammars, chosen by `_t` in the chapter id.

- **The Textile grammar was ambiguous, and that is what hung.** Its plain-text rule, `char = ~["*"; "%"; #a]`, leaves out `_`. So `_emphasis_` is valid both as emphasis and as ordinary characters, and the time taken explodes as emphasised phrases are added.
- **Adding `"_"` to that exclusion fixes it.** Nothing else in the grammar changed.
- **The Markdown grammar was never slow.** It was limited (no lists) and fussy about trailing newlines.
- **SEED.html cannot interrupt it.** The transform timeout is 3 s, but the parser runs synchronously, so the timer can't fire until the parse ends.

| Grammar                   | Characters  | Emphasised phrases | Parse time         |
| ------------------------- | ----------- | ------------------ | ------------------ |
| Textile, as written       | 678         | 8                  | 0.3 s              |
| Textile, as written       | 848         | 10                 | 1.3 s              |
| Textile, as written       | 1,018       | 12                 | 6.2 s              |
| Textile, as written       | about 1,190 | 14                 | over 15 s, stopped |
| Textile, `_` excluded     | 1,188       | 14                 | 0.06 s             |
| Textile, `_` excluded     | 5,098       | 60                 | 0.3 s              |
| Old Markdown              | 6,999       | 40                 | 0.3 s              |
| New Markdown-like (below) | 9,988       | 90                 | 0.8 s              |
| New Markdown-like (below) | 29,968      | 270                | 2.8 s              |

Single runs, three at a time, so read them as orders of magnitude. Compiling a grammar took a further 0.2 to 0.5 s, and the old transform recompiled on every render.

## How to think about a grammar

An ixml grammar describes the whole chapter at once. It is not a list of find-and-replace rules, there is no "first rule wins", and nothing falls through to a default. If two readings fit, the parser finds both. If none fits, the chapter fails.

1. **Every choice is settled by the next character.** Give each kind of block its own first character, and exclude those characters from the start of a paragraph.
2. **A character that opens markup is excluded from plain text.** This is the rule the Textile grammar broke.
3. **Separators go between things (`block++gap`), never optionally on both sides.**
4. **Nothing that repeats may match empty.**
5. **Grow it one rule at a time, with a tiny input.** Grammix marks an ambiguous result with `ixml:state="ambiguous"`. Treat that as an error, even when the output looks right.

The notation: `-name` leaves out the element but keeps its content, `-"x"` drops the character, `@name` makes an attribute, `+"x"` inserts text that isn't in the source, `a++b` is one or more `a` separated by `b`, and `#a` is a newline. `name > li` outputs the rule as `<li>`; renaming is newer than the 1.0 specification, but Grammix supports it.

## Which syntax fits

**Good fits** have regular, line-based records: recipes, glossaries and dictionaries, plays, catalogues, timetables, bibliographies. The published ixml case studies are of this kind (CSV, bibliography entries, IPv6 addresses, `ls -l` output), with a simple Markdown among them.

**Poor fits** are full Markdown and free prose. Markdown accepts every input, and settles `5 * 3` or `snake_case` by looking at context. In a simple grammar those characters stop the whole chapter: both failed in testing. Nested lists are harder still, because plain ixml can't compare indentation depths.

The middle ground is Markdown's look with stricter rules: one character per meaning, blank lines between blocks, no nesting inside emphasis.

## Input format

```
# Lobio
Serves: 4–6
Prep: 20 min

A thick stew of red beans finished with walnuts, garlic and herbs.

## Ingredients

### For the beans

- `400g` dried red kidney beans
- salt and dried chilli, _to taste_

## Method

### Cooking the beans

1. Drain the beans and put them in a large pot.
```

The facts, the introduction and the `###` groups are optional. The two `##` headings can say anything, in any language: the grammar tells the sections apart by their lists.

Phase 1 used `- walnuts: 200 g; ground`. The four recipes of the Georgian Recipes Demo changed that. A grammar cannot reorder text, so the source must follow the printed order, amount first, and the backticks mark where the amount ends. The recipes' ingredients and method come out word for word as the demo prints them at its first setting (metric, smallest serving).

Left out: the demo's serving and measure choices (`400g | 800g | 1.6kg / 14 oz | …`). The conversion kept the first value only.

The recipe rules, followed by the rules both grammars share:

```
       recipe > section: recipe-class, title, facts?, gap, intro?, cook.
  @recipe-class > class: +"recipe".

             facts > dl: times-class, (-#a, fact)+.
   @times-class > class: +"times".
             fact > div: time-class, label, -": ", value.
    @time-class > class: +"time".
             label > dt: ~[":"; #a]+.
             value > dd: line.

                 -intro: (para, gap)+.
               para > p: ~["#_\"; #60; #a], text? ; marked, text?.

             cook > div: cook-class, ingredients, gap, method.
    @cook-class > class: +"cook".

  ingredients > section: ingredients-class, heading, gap, (items ; item-group++gap).
@ingredients-class > class: +"ingredients".
   item-group > section: subheading, gap, items.

       method > section: method-class, heading, gap, (steps ; step-group++gap).
  @method-class > class: +"method".
   step-group > section: subheading, gap, steps.
             steps > ol: step++(-#a).
              step > li: -["0"-"9"]+, -". ", text.
```

```
             title > h1: -"# ", line.
             items > ul: item++(-#a).
              item > li: -"- ", text.
           heading > h2: -"## ", line.
        subheading > h3: -"### ", line.
                  -text: (~["_\"; #60; #a] ; marked)+.
                -marked: em ; amount ; escaped.
                     em: -"_", ~["_"; #a]+, -"_".
          amount > span: amount-class, -#60, ~[#60; #a]+, -#60.
  @amount-class > class: +"amount".
               -escaped: -"\", ["_\#-"; #60].
                  -line: ~[#a]+.
                   -gap: -#a, -#a+.
```

## Parser

Stay with Grammix. It is already one classic script that loads as a global, it is LGPL 2.1 or later, and its error messages name the line, column and expected characters. The alternatives:

- **jωiXML** needs SaxonJS and has no documented plain JavaScript call. It remains the better place to develop a grammar, as you found last time.
- **Markup Blitz** reports passing the whole community test suite, but is Java only.
- **rustixml** is small WebAssembly, but its README reports 41 of 49 tests passing and incomplete left recursion. It ships as an ES module, and its npm package was not found on 2026-12-22.

## Phases

1. **One recipe (done).** New SEED.html project from the old sample's Grammix extension. `transformText.js` holds the grammar in `String.raw` and does four things: compiles once if the iframe keeps state between renders (to check), parses, removes the XML declaration, and shows a readable message when the result is `failed` or `ambiguous`. The old transform only caught exceptions, and Grammix reports both in its output instead. Done when the recipe above renders and a deliberate typo shows its line number.
2. **A usable format (done, with the four demo recipes and the walnut sauce).** Add emphasis in steps and notes, optional facts and introduction, and ingredient groups ("For the sauce"). Each addition gets a small passing sample and is checked for ambiguity. Done when five real recipes parse without bending the text to suit the grammar.
3. **A book (done).** Stylesheet adapted from the demo, and a prose introduction. A chapter uses the recipe grammar unless its frontmatter says `grammar: prose`. Package and validate.
4. **Servings and measures (done, in the second project).** See the next section.

Main risk: one mistake anywhere loses the whole chapter preview. Short chapters, one recipe each, keep that bearable. Parsing block by block would contain errors better, at the cost of splitting the text in JavaScript first.

## Second project: small grammars inside djot chapters

Three ways of using ixml in a book were compared. A grammar that writes the page itself (the first project) is cluttered with HTML names. A grammar that only names the parts of a whole recipe, drawn by a script, took 22 rules against 33. Grammars for labelled blocks inside djot chapters were chosen: djot handles the prose, a mistake spoils one block instead of the chapter, and each new idea is another labelled block. The cost is that nothing checks the recipe as a whole.

Working copies and a test script are in `~/Projects/2026_ixml_grammars/`.

- **Where the grammars live.** A chapter with the id `grammars`, at the back of the book, which the DOM script reads directly. The alternatives were chapter frontmatter (the grammar must sit inside YAML, where a mistake drops the whole block with only a console message), the DOM script, a block beside each use, a separate `.ixml` file, and an extension.
- **Two grammars for each kind of block, and no JavaScript.** `ixml-times` reads a `times` block and names its parts; `draw-times` reads that result as tags and writes HTML. The reading grammar stays free of HTML. With no draw grammar the block shows the XML it produces, which is where a new one starts. The script finds, parses, adds the label as a class and reports mistakes, and knows nothing about recipes.
- **Convenience was traded for having no dedicated script.** The first version drew with JavaScript, doubled each amount for the larger servings and turned recipe names into links. Grammars can't calculate or use one piece of text twice, so amounts are written out for every serving and links are written `[Lobio](lobio.xhtml)`. The JavaScript version is kept in `with-javascript/` in the working folder.
- **Reader choices needs no change.** It wants inline code holding the full grid of amounts, inside a block with a `serves` attribute. All four recipes match the demo at every serving and measure.
- **A second kind of text held up.** The glossary needed grammars and a few styles, and nothing in the script.
- **A grammar can check, not only describe.** The Georgian spelling accepts Georgian letters only, so a Latin letter that looks right is reported with its position. The looser a grammar, the less it catches: definitions may run over several lines, so a missing blank line between two entries joins them without a message.
- **djot labels are one word.** A block labelled `ixml ingredients` becomes inline code, hence the hyphen. Text in a labelled block skips djot, so quotes and apostrophes stay straight unless typed curly.
- **A changed grammar doesn't re-render other chapters.** Render the whole book before packaging.

```
glossary: entry++gap.
   entry: term, -" (", georgian, -")", meaning?, (-#a, line)+.
    term: ~["("; #a]+.
georgian: [#10D0-#10F0; " "]+.
 meaning: -' "', ~['"'; #a]+, -'"'.
    line: (~["_["; #a] ; word ; link)+.
    word: -"_", ~["_"; #a]+, -"_".
   -link: -"[", text, -"](", address, -")".
    text: ~["]"; #a]+.
 address: ~[")"; #a]+.
    -gap: -#a, -#a+.
```

```
 glossary>dl: <glossary>, entry+, </glossary>.
   entry>div: <entry>, heading, meaning?, line+, </entry>.
  heading>dt: <term>, char+, </term>, +" ", georgian.
georgian>span: lang, <georgian>, char+, </georgian>.
       @lang: +"ka".
  meaning>dd: <meaning>, +"“", char+, +"”", </meaning>.
     line>dd: <line>, (char ; word ; link)+, </line>.
      word>i: <word>, char+, </word>.
      link>a: text, address.
       -text: <text>, char+, </text>.
@address>href: <address>, char+, </address>.
       -char: ~[].
```

### What we learned about Grammix

- It compiles most broken grammars without complaint and then blames the text. The report is in the compiled grammar's `toString()`, and undefined names can be found in its `rules`.
- It crashes on a range written with letters beyond ASCII, `["ა"-"ჰ"]`. The same range by character number, `[#10D0-#10F0]`, works.
- Matching tags, `<term>` and `</term>`, seems to be its own addition to ixml, so draw grammars tie a book to it. The draw grammar must be given Grammix's own result, not text or a DOM document, and its tags can't take a minus sign.
- It discards an attribute that comes between a rule's own tags. Put it outside them, or let the reading grammar pass the parts on without a tag of their own, as `-link` does.
- Grammars can't share rules, so `char` and the italics are defined again in each.

### The extension

Built 2026-12-22 as `extensions/ixml/`: the script, Grammix with its licence, a stylesheet for the error messages only, and a generator that inserts the times block with its two grammars. Each book supplies its own grammars and the look of its blocks. What changed from the book's script:

- **Any source format with labelled code fences.** The grammars chapter is read by its fences, not with djot, so Markdown books work too.
- **A chapter's own grammars.** Grammars work in the chapter they are written in, ahead of those in `grammars`. That lets the generator's example work wherever it is inserted, and a book with no `grammars` chapter is not an error.
- **A new first stage, `parse`.** The drawn block holds the inline code that Reader choices reads, so ixml has to run before it whichever was installed first (`process/DOM_TRANSFORM_ORDER.md`).

Books refer to three names, so they should not change: the chapter id `grammars`, the prefixes `ixml-` and `draw-`, and the drawn block's class, which is its label.

## Grammar for the prose chapter

A title, then paragraphs, `##` headings and lists in any order, using the shared rules above.

```
        prose > section: prose-class, title, (gap, block)+.
   @prose-class > class: +"prose".
                 -block: heading ; prose-para ; items.
         prose-para > p: ~["#-_\"; #60; #a], text? ; marked, text?.
```

## Sources

- [Invisible XML specification and implementations](https://invisiblexml.org/)
- [Ambiguity in iXML and how to control it](https://www.balisage.net/Proceedings/vol28/html/Tovey-Walsh01/BalisageVol28-Tovey-Walsh01.html), Norm Tovey-Walsh, 2023
- [Advanced ixml hands on](https://homepages.cwi.nl/~steven/Talks/2025/11-06-ixml), Steven Pemberton, 2025
- [Invisible XML case studies](https://homepages.cwi.nl/~steven/Talks/2026/06-06-prague-tutorial/), Steven Pemberton, 2026
- [Pemberton's Markdown grammar](https://homepages.cwi.nl/~steven/ixml/advanced/examples/markdown.ixml), the base of the 2025 one
- [jωiXML](https://github.com/johnlumley/jwiXML), [Markup Blitz](https://github.com/GuntherRademacher/markup-blitz), [rustixml](https://docs.rs/crate/rustixml/0.2.0/source/NPM_README.md)
- [The December 2025 write-up](https://blog.stewarthaines.com/2025/12/invisible-xml-to-epub-3.html)
