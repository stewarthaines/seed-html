# abc2svg transform: modernisation plan

Started 17 December 2026. Status: plan, revised after a Fable review the same day; phase 2 (hang guard) done. Scope: `extensions/abc2svg+jsyaml/transformABC.js` (about 545 lines), with `abc2svg.css`, `SYNTAX.md` and the tests in `src/lib/transform/test/abc2svg.test.ts` and `score-player.test.ts`.

## Why

The transform was written by hand over a long run of experiments. It does what books need: a variant per scale, repeat links, playing data for the score player, deterministic output. But it carries leftovers, a few real bugs and costs nobody chose, and on 17 December a scale of 21.9 in a block with lyrics hung Safari outright. This plan keeps what the transform produces for books and the score player, fixes what is wrong, and makes the code smaller and easier to trust.

## What it does today

One `transformDOM` walks every ` ```abc2svg ` block. For each it parses optional YAML frontmatter (`scales`, `repeat_links`, `play`, `parts`), then for each scale engraves the whole tune with a fixed `%%` preamble into its own `div.abc2svg-variant`, namespacing every SVG's ids per block, variant and line with regular expressions over the SVG strings. Repeat links are drawn during engraving through abc2svg's `anno_start` hook. With `play: true` and the score player installed, it runs abc2svg's own playing code (sndgen.js) to build `data-play`, and wraps each line in `div.abc-line` with the times playing reaches it. CSS picks the variant to show.

## Findings

Checked against the code and the engine source, and reproduced where marked. Timings are Chrome via Playwright; the rest reproduces in the unit-test harness (jsdom), since abc2svg measures text from its own width tables and does not depend on the DOM.

### Bugs

1. **The hang.** abc2svg 1.22.22's `set_lines` calls `ly_split` in a loop (`abc2svg-1.js` about 4899–4956) that makes no progress when a line is narrower than its smallest unbreakable piece and that piece carries a lyric with nowhere to split. Reproduced from a frontmatter scale of about 10. The transform has ignored frontmatter scales above 5 since 17 December, but a `%%scale` line in the ABC body, which `SYNTAX.md` invites, still hangs it. A synchronous loop cannot be timed out from the transform; the real fixes are an upstream fix, a newer abc2svg that has one, or a bounded loop patched into the vendored engine.
2. **Voice folding by name is wrong.** Notes written with `&` are folded into their part by stripping an `o` from the voice id (`transformABC.js` about 244). Real voices `S` and `So` are merged into one part; two `&` in a bar make `Boo`, which folds into `Bo` and leaves a phantom part. The engine links overlays through `voice_down` (as sndgen.js does); follow that instead. Changes `data-play` for affected scores.
3. **A late line start.** When a repeated section opens on a rest (`|: z D | E F |` / `G A :|`), the second pass's start for that line is a beat late: each run's `from` is its first sounding note, not the rest, contrary to `timeline`'s own comment. Changes `data-starts`.
4. **Two tunes in one block.** Only the last gets playing data; the first tune's lines get an empty `data-starts`, with no warning.
5. **`namespaceSvgIds` rewrites visible text.** A title or lyric containing `id="…"`, `href="#…"` or `url(#…)` is altered. It also breaks the house rule to parse markup with the DOM, not regular expressions. Insert the SVGs, then namespace `[id]`, `href` and `url()` references in the DOM; the `@@n@@` placeholder for repeat-link targets can then go.
6. **Edits in one score change the markup of the next.** abc2svg's font classes (`f10…`) are numbered across the chapter, so adding a `w:` line to score 1 renumbers score 2's classes, which widens preview patches. Resetting the table per block would be worse: inline SVG `<style>` rules apply to the whole document, so equal class names with different fonts would collide. The clean fix is a per-block, per-variant `%%fullsvg` suffix (finding 9) with a per-block reset; that is a markup change.
7. **abc2svg's per-line `<style>` leaks into the chapter.** Every line carries about 600 bytes of rules, including `.box{outline:1px solid black}`, `.stroke` and a bare `tspan`; an author's own `.box` element gets an outline in any chapter with a score. Hoisting the rules out of the SVGs would break readers without CSS, so this is recorded as a cost, to revisit with the markup changes.

### Costs and leftovers

8. **Quadratic line insertion.** Each engraved line is added with `variant.innerHTML += …`, which re-serialises and re-parses the whole variant each time: 70 ms at scale 1 (13 lines), 285 ms at 5 (81 lines), 714 ms at 10 (145 lines) for a 96-bar two-voice tune. Collecting the strings and inserting once is linear and byte-identical.
9. **`%%fullsvg false` does not mean "off".** abc2svg takes the value as an id and class suffix, so it turns full-SVG mode on (each line self-contained, which the transform needs) with the suffix `false` (`stdeffalse`, `f1false`). The suffix is a namespacing feature worth using properly (finding 6).
10. **Dead code.** The preamble line `:%%musicfont ft1` changes nothing; `abc2svg.loadFont` is reassigned per variant and never called (the font comes from `%%musicfont Bravura`, which names it, and the book's `Styles/abc-font.css`; without that line abc2svg would embed its own font, 61 KB against 2.4 KB for a two-bar tune, so it stays); the `abc.tunes.length = 0` truncation and its comment rest on a wrong belief (`tunes` is per instance) and only free memory.
11. **Frontmatter handling.** An empty YAML document throws on `.scales` (reported through the host as a bare TypeError); `---` followed straight by `---` does not match the fence, so the whole block goes to abc2svg unexplained; `play: yes`, `play: "true"` and `repeat_links: no` are ignored silently by strict comparisons; unknown keys are ignored silently; scale names other than `narrow`, `wide` and `full` are engraved in full but never displayed.
12. **abc2svg's messages are hard to place.** `errmsg` already receives `(message, line, column)`, but the line counts from the preamble. Report each as "score 2, line 5: …", naming the variant for width-dependent messages such as "Line too much shrunk". The host already captures the transform's `console.warn` and `console.error` as preview warnings, merges identical ones (×n) and caps them at 50 per render (`src/assets/iframe/editor.js` about 888–931), so the cap, not repetition, is the reason to say less.
13. **Coupling to abc2svg internals is spread through the file.** Playing data and repeat links read `ptim`, `ts_next`, `a_ly`, `istart`, `bar_type`, `time`, `v`, voice `id`, the tune array's shape `[first, voiceTb, , cfmt]`, `ToAudio` and `play_next`'s arguments with its 0.3 s start offset, the `errmsg` and `anno_start` argument orders, the 0.75 scale factor, `font_tb`/`font_st`, and `sx`/`sy`/`sh`/`out_svg`, which are prototype members rebound to the newest instance by every constructor. Gather these in one section with this list at its head, with tests that fail plainly when an upgrade changes them. Keep both small (see Decisions below).
14. **One long loop body.** Parsing, engraving, link resolution, playing data and line wrapping share one 220-line `forEach`. Split into named functions; the tests reach only `transformDOM` today, so the split should expose the inner functions to the test harness the way the file is already loaded.
15. **Accessibility.** "Musical score, part 2 of 3" uses "part" where music means a voice part; the tune's title is available from `abc.info().T`. In play mode the title SVG is `aria-hidden`, so the tune's name reaches no screen reader; in other scores the repeat links are focusable inside `role="img"` (open in `process/ABC_REPEAT_LINKS.md`). The labels, including "Line N", are English only, though `ctx.language` is available. All of these change markup.
16. **An exception from `abc.tosvg` fails the whole chapter's transform.** Catching it per block and leaving that block's source visible would be fallback behaviour, so it needs the author's decision.

What holds up: repeat-link geometry is drawn inside the scaled group and scales with the engraving (one wart: on a first line the tap area starts above the SVG and is clipped); a variant per scale is necessary, since line breaks depend on width; nothing in the output should trouble epubcheck (not run).

## Not changing

- The markup contract the stylesheet and the score player rely on, except in the markup phase below.
- A variant per scale, chosen by CSS with no reading-system script.
- abc2svg's own playing code as the source of playing data.
- One script file, loaded as DOM transforms are now.

## How to check it

The output has been deterministic since 0b8ef39, so a refactor can be held to byte-identical output, measured in the unit-test harness, not through books: a book runs its own installed copy of the extension, which may predate both the determinism fix and the scale cap. Extract the ABC blocks from the books that use the extension (Gorani Songbook, Polyphony Bulletin 39, New Material 2027, the choirleading book) as fixtures kept outside the public repository, since they are book content, and add synthetic cases the books lack: `&` overlays (single and double), verses, `%%beginsvg` definitions, two tunes in a block, `repeat_links: false`, no frontmatter, a repeat opening on a rest. Render each through the old transform (from git) and the new, in three contexts (score player in `ctx.manifest`, empty manifest, no ctx), and compare the markup and the console output.

Every phase reaches a book only when the extension is removed and added again in it; each release note says so.

## Phases

1. **Baseline.** Commit the scale cap; build the golden harness and fixtures; add a hang test run in a child process with a time limit; check the current abc2svg release for the hang. Harness built 17 December 2026: `scripts/abc2svg-golden.mjs` (`record [--ref]`, `check`, `render`), synthetic fixtures in `src/lib/transform/test/fixtures/abc2svg/`, private fixtures and baselines in the gitignored `.golden/abc2svg/`. Checked: a one-word change shows in every render; the pre-cap transform fails the run cleanly (the hang allocates until the process runs out of memory, about 2 GB in 34 s, which is also what stalled Safari); the cap test now runs in a child process and fails in 34 s when the cap is broken. Private fixtures: Polyphony Bulletin 39 (five scores), Gorani Songbook 2026 (23 chapters, 25 scores, copied by hand by an agent, so not byte-exact with the book), New Material 2027 (Dio vi salvi), the choirleading book (eight cadences) and the author's test book. With the nine synthetic fixtures that is 36 chapters and 108 renders, all identical at 06174ac.
2. **Hang guard.** Done 17 December 2026: after the upgrade check, the author chose capping over patching the engine. `capAbcScales` turns a `%%scale`, `I:scale` or inline `[I:scale …]` above 5 into a comment of the same length (so playing-data offsets do not move) and warns; `SYNTAX.md` says so. The hang is still worth reporting upstream (the author's message to send).
3. **No-output-change cleanup** (findings 8, 10, 13, 14, and 5's move to the DOM). Byte-identical against the golden set, except text that finding 5 used to corrupt. Findings 8, 10, 13 and 14 done 17 December 2026, all 108 renders identical: lines inserted once per variant (a 96-bar two-voice tune at scale 5 went from 5.2 s to about 0.3 s under jsdom); the dead preamble line, `loadFont` and the `tunes` truncation removed; the engine's internals listed in one comment above `resetFonts`, `engrave` and `canPlay`, with an "abc2svg internals" test; the loop split into `readBlock`, `wantsPlayer`, `preambleFor`, `engraveVariant`, `addPlaying` and `transformBlock`. Seen on the way: the Bulletin's `!lift!` is not a decoration abc2svg knows (15 errors per render), a book matter for phase 4's messages. Finding 5 done the same day: ids, `href` and `url()` references are namespaced on each line's `<svg>` after insertion, repeat links carry their final target from the start (no `@@n@@` placeholder), and the only golden difference is the `svg-defs` fixture's title and lyric, now as written.
4. **Author-facing messages** (findings 11, 12), and `SYNTAX.md` updated for the cap and where errors go. Valid blocks stay byte-identical; invalid ones gain clear warnings. Done 17 December 2026: abc2svg's messages come through `errbld` and name the score and the line in the block (abc2svg gives no location for some, such as unknown decorations), once per block or with the scales that hit them; ignored frontmatter (unknown keys, non-boolean `play`/`repeat_links`, non-numeric scales, unreadable or non-mapping YAML, an unclosed fence) warns; an exception from abc2svg leaves that block's source in place with a warning. Golden: markup identical in all 108 renders; console changed only for the Bulletin (15 unlocated `!lift!` errors now 5, one per score), `options` (the two loose flags) and `svg-defs`. An empty frontmatter (`---` then `---`) now parses as empty, which engraves the same as before.
5. **Playing-data fixes** (findings 2, 3, 4). Output changes only in `data-play` and `data-starts`, each difference expected and listed. Done 17 December 2026: `&` notes follow `voice_down` to their part; a later pass begins at the jump bar after the previous pass's last note (`rep_p`, `rep_s` or `part1`), shifted into its own clock, so rests that open it count; several tunes in a block warn that only the last plays (the player already skips lines with no starts, so no markup change). Golden: only the four targeted fixtures changed (overlays: phantom part So gone, its notes in S; voices-S-So: two parts again; repeat-on-rest: second pass reaches line 1 at 6 s, not 7; two-tunes: the warning); every real book's render identical. Found on the way: a real voice named like an overlay (`V:S` with `&` plus `V:So`) is merged by abc2svg itself; `SYNTAX.md` warns of it.
6. **Markup changes, if wanted, all at once** so books re-add once: per-block `%%fullsvg` suffixes with per-block font reset (6, 9), titles and roles (15), and the style leak (7) if a way is found.

## Upgrade check (17 December 2026)

The newest abc2svg is v1.23.7 (8 November 2026), 24 releases after the vendored v1.22.22; npm stopped at 1.22.1 and is not the source. Built unminified from the chiselapp tag tarball (the core files joined in `build.ninja`'s order, without running its build script; SourceForge refuses scripted downloads of the prebuilt zip) and tested in a scratch folder, outside the repository:

- The hang is not fixed, only narrowed: with the transform's preamble and a one-bar lyric, v1.22.22 hangs at scales 9 to 21.9 and v1.23.7 at 15 to 21.9; both finish at 3 to 8 and stop early at 40 ("%%staffwidth too big"). The cap at 5 holds for both.
- All 30 abc2svg and score-player tests pass unchanged.
- Engraving changes as expected (the duet fits its wide variant on one line fewer; the Bulletin score is 7% smaller).
- One playing regression: in the Bulletin score, voice II's `d d2 e d2` bar plays its last d2 half a second late in v1.23.7, on top of the next bar. Trunk has a later fix, "bad handling of advanced notes" (16 December 2026), which may or may not be this.

So an upgrade does not remove the need for a hang guard, and v1.23.7 itself is not a safe upgrade for playing scores.

## Decisions (17 December 2026)

- Phase 2: cap `%%scale` in the ABC as well as the frontmatter; do not patch the vendored engine.
- Phase 4: a scale name the CSS does not know keeps being engraved (it may be styled by the book's own CSS); at most a note in `SYNTAX.md`, no warning.
- Phase 4: catch an exception from abc2svg per block, so one broken score does not fail the chapter. Approved as an exception to the no-fallback rule: the block's source stays visible and the preview warns, naming the block.
- Phase 6: do it. The re-add every book needs is not a reason against.

DECISIONS 2026-08-05 ("no. too much code", on a kern pass in this transform) applies throughout: the validation in phase 4 and the internals tests in phase 3 should stay small.

## Review record

Fable reviewed the first draft on 17 December 2026. It verified findings against the code and engine, ran probes in the jsdom harness, and corrected the draft: the tests run under jsdom, not happy-dom, so the proposed test-fidelity audit was dropped; CRLF is normalised by the HTML parser; the host already captures and merges warnings; `tunes` is per instance; the line width at scale 5 is about 118 units, not 158. It added the `%%scale` bypass, the voice-folding, late-start, two-tune, text-rewriting, font-renumbering and style-leak findings, the golden-set method through the harness, and the reordering that brings the hang guard forward.
