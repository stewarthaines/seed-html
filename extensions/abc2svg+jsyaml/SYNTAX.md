# abc2svg blocks: where your ABC priors are wrong

Notes on the ` ```abc2svg ` fenced block as THIS extension renders it (transformABC.js + the bundled abc2svg engine). This is the failure-mode list, not a tutorial. References: the ABC standard v2.1 (https://abcnotation.com/wiki/abc:standard:v2.1), the abc2svg repository README (https://chiselapp.com/user/moinejf/repository/abc2svg/doc/trunk/README.md), and the `%%` formatting-directive documentation it points to (https://moinejf.pages-perso.free.fr/abcm2ps-doc/index.html).

## The block

````
```abc2svg
---
scales:
  narrow: 1.9
  wide: 1.15
  full: 0.69
---
T:Title
L:1/8
M:6/8
K:C
…
```
````

- The YAML frontmatter is optional. Each named scale pre-renders the whole tune as one variant; CSS displays exactly one. Only the names `narrow`, `wide`, `full` ever display — other names render invisibly. A **larger** scale means **bigger** engraving, i.e. the variant for the **narrowest** column.
- **Scales above 5 are ignored**, in the frontmatter or set in the ABC (`%%scale`, `I:scale`, `[I:scale …]`), with a preview warning: much above that a line is narrower than one note, and abc2svg's line breaking never finishes when the note has lyrics.
- **Do not write `X:1`.** The transform prepends a directive preamble that already ends with `X:1`; a second `X:` line produces `X: inside tune - ignored`. Start the tune at `T:`.
- Any `%%directive` you write in the block comes AFTER the preamble and overrides it — e.g. `%%vocalfont serif 13` to fight lyric crowding.

## Repeat links

Every end repeat (`:|`, `::`) becomes a link, marked ↺, back to the line where its section starts (`|:`), or to the first line when there is no start repeat. First and second endings need nothing extra. Print (PDF) hides the links. To turn them off for a block, add `repeat_links: false` to its frontmatter.

Apple Books' scrolled view follows these links only sometimes: in a long chapter, or when the repeat's start is just above the top of the screen, a tap does nothing. Paginated view and other reading systems follow them. A book read mostly in Apple Books may be better without them.

## Playing a score

With the Score player extension installed, `play: true` in a block's frontmatter lets readers hear it: each part on its own or all together, from any line. Without that extension the score is drawn as usual and the preview warns. Parts are named by their voice ids (`V:T1`); give them readable names with `parts:`, mapping voice id to label:

```
---
play: true
parts: { T1: Top, T2: Middle, B: Bass }
---
```

What plays is what is written, with repeats, first and second endings, ties and `P:` parts followed. Notes written with `&` play in their own voice's part; a voice of invisible rests (`x`) gets no part. abc2svg names the voice for a part's `&` notes by adding `o` to the part's id, so do not also have a voice with that name (`V:S` with `&` and a `V:So`): abc2svg merges them. One tune plays per block; with more `X:` tunes in a block, only the last plays and the preview warns. `Q:` sets the speed, and tempo words work (`Q:"Adagio"`). Sung sounds take each note's vowel from the first a, e, i, o or u of its syllable, so transliterated lyrics sing best; a note with no syllable keeps the vowel being sung.

## Where errors go

abc2svg's problems (bad ties, lyric miscounts, unknown decorations) appear in the **preview warnings chip**, tagged `transformABC.js`, each naming its score and, when abc2svg knows it, the line in the block, counting the block's first line (the opening `---` when there is frontmatter) as line 1: `score 2 in song, line 7: Bad tie`. A problem only some scales hit (a line too narrow) names those scales; otherwise it is reported once for the block. Frontmatter that is ignored (an unknown option, `play: yes` instead of `true`, a scale that is not a number) is a warning too. A score abc2svg fails on altogether is left as its ABC source, with a warning, and the rest of the chapter is engraved. The page itself stays silent: an errored `w:` line is dropped WHOLE — the music renders, the lyrics for that line simply vanish. **After any edit, check the warnings chip.**

## Lyrics (`w:` lines) — the big trap

Syllables map to notes in order. Before writing a `w:` line, count: notes in the music line, minus rests, minus tie-continuations, must be ≥ your syllable tokens, or the whole line is dropped with `Too many words in lyric line`.

- Rests (`z`, `x`) take no syllable — they are skipped.
- Tied notes take ONE syllable: only the first note of a `-` chain gets a slot; continuations get none.
- `|` in a `w:` line advances to the next BAR. Everything before the first `|` must fit in bar 1 — a long lyric run before a late `|` overflows even when the total count is fine. For continuous text, use no bars at all.
- `*` skips one note. Legal standalone (`chvents * gva`) or sandwiched mid-word (`da-*brdzan`). **Never trailing** — `na-ni-*` miscounts.
- `_` extends the previous syllable over the next note and draws the melisma sustain line (matches printed "na — o").
- A syllable ending in `-` joins the next token as one word across notes (`shvi-*li`).
- `~` renders as a space INSIDE the syllable — still one token, still one note. A **leading** `~` nudges a syllable's glyphs rightward (`chvents ~gva` clears a wide left neighbour; stack `~~` for more). A trailing `~` moves nothing: abc2svg anchors each syllable's left edge, so extra width only ever grows to the right.

## Ties vs slurs

- `-` ties EQUAL pitches only. `D3-` followed by `C3` is a `Bad tie` — discarded silently (visible in the warnings chip). For different pitches use a slur: `(D C)`.
- A tie legitimately crosses a barline or a system break to the same pitch (`C3-C3- | C3-C3`).
- A trailing tie into nothing (last note of the tune) is also a `Bad tie`.

## Voices appearing and disappearing (no clef ghosts)

- Declare **one** `%%score [1 2 3]` at the top and never change it mid-tune. Mid-tune `%%score` changes remap staves by position and abc2svg prints a spurious small courtesy clef at the end of the previous line.
- Hide a voice's staff for a system: give it a line of invisible rests (`x6 | x6 | x6 | x6 |`). Show it resting (staff printed with rests): use visible rests (`z6`).
- One music line per voice per system, same bar count, keeps systems aligned.

## Voice labels

- `name="I Soloist"` prints when the voice's staff first appears (or reappears after being hidden). `sname="I"` prints on continuation systems — **without `sname`, later systems are unlabelled.** The left margin is sized by the longest label, so abbreviate snames.

## Ornaments and decorations

`!pralltriller!`, `!trill!`, `!fermata!`, `!invertedturn!` — written immediately before the note (`e !pralltriller!d2`). xml2abc writes a bare `T` prefix for a trill; normalise it to a `!…!` decoration.

**Vertical nudging**: decorations have no offset parameter (`%%deco`'s height only reserves space — the glyph stays clamped near the staff). The working mechanism is stacking over an invisible user glyph:

```
%%beginsvg
<defs>
<g id="nul"></g>
</defs>
%%endsvg
%%deco lift 3 nul 12 0 0
```

then `!lift!!pralltriller!d2` raises the ornament by exactly the deco's height (12). Order is load-bearing — `!lift!` must come FIRST or the spacer stacks on top and nothing moves. The empty glyph must be written `<g id="nul"></g>`, not self-closing `<g id="nul"/>`, or the preview reports `no definition of nul`. Define several heights (`lift6`, `lift12`, …) as needed; stacking only lifts — there is no downward nudge.

## Cleaning OCR / xml2abc output

- `[K:bass]` / `[K:treble]` mid-line are inline CLEF CHANGES. In homr/xml2abc output they are almost always staff-hopping artifacts (the OCR serialised different staves into one voice): delete them and reassign each passage to the correct voice.
- `M:none` in such output means free meter — bar-length junk (`x2` padding, `z8`, fused durations like `c12`) survived. Restore the real meter and renormalise bars.
- `[cC]` octave chords in a bass line are usually a misread of a single note.
- Always transcribe against the page image; use the OCR only as a duration scaffold.

## Lyric crowding (syllables colliding)

- Targeted fix: prefix the crowded pair's RIGHT syllable with `~` (see the lyrics section) — the engraver's nudge, one collision at a time.
- Global fix: `%%vocalfont serif <size>` in the block (smaller font both narrows syllables and slightly opens spacing).
- Dead ends, measured: `%%maxshrink` and `y` spacers do NOT help, and a larger variant scale makes crowding WORSE (text zooms with the music while the line keeps its bars).

## Print / PDF

The extension stylesheet picks the `full` variant for print with unconditional rules — nothing to do in the block. Do not attempt print-specific tricks with container queries; Chromium print does not evaluate them.
