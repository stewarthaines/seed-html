# MIDI note entry plugin

Status: plan, 18 December 2026, revised after a Fable review the same day (record at the end). Phases 0 to 2 done the same day; phase 2 awaits the author's keyboard test and one phase 2 decision (spacing, taken provisionally, below).

## Why

Typing ABC by hand means working out every pitch's letter, octave mark and accidental. The author has a two-octave MIDI keyboard; playing the notes and having their names appear at the cursor is quicker and avoids octave and accidental slips. The plugin does that and little else: it writes note names at the insertion point of the editor.

## What it does

A `panel` plugin, built like `plugins/audio-clip-editor`, shown above the editor textarea. A button asks for MIDI access (`navigator.requestMIDIAccess({ sysex: false })` from a click, since Chrome now prompts for any MIDI access and Firefox's add-on flow may want a user gesture); the panel then lists the input devices, kept current through `onstatechange`, and listens to the chosen one on all channels (status byte masked with `& 0xf0`; a note-on with velocity 0 is a note-off). Each note-on becomes ABC text sent to the host with the existing `insert` message, which places it at the textarea's cursor.

An armed/paused switch in the panel: the host's insert always targets the text pane and focuses it, so a note played while the author is elsewhere (the device picker, the CSS pane) would pull focus and write at the textarea's last caret. Paused, notes are ignored.

Only one insert panel is open at a time (`EditorPane.svelte` about 235), so opening another panel unmounts this one and MIDI stops with it.

## Spelling

MIDI gives a pitch number; the plugin spells it against a key, in this order:

1. **Letter and accidental.** Choose the spelling by position on the line of fifths relative to the mode's tonic, from five fifths below to six above: in A minor that gives B♭, F♯, C♯, G♯ and D♯; in C major D♭, E♭, A♭, B♭ and F♯; in D minor the leading note is C♯, not D♭. If the bar already holds an altered form of a letter that matches the pitch, reuse that spelling.
2. **Octave mark from the letter, not the pitch.** The octave is that of the letter's natural note, `floor((midi − alteration) / 12)`, so in C♯ major MIDI 60 is B♯ and is written `B,`, in G♭ major MIDI 71 is C♭ and is written `c`, and in F♯ major MIDI 65 is E♯ and is written `E`. Then the ABC octave marks: 60 is `C`, 72 is `c`, 84 is `c'`, 48 is `C,`.
3. **Mark against the key signature and the bar.** In a key that alters a letter, the plain letter carries the alteration, so a natural needs `=` (F natural in G major is `=F`) and the altered note needs none (F♯ in G major is `F`). Within a bar, the mark depends on what the bar has already said.

Accidentals in the bar follow abc2svg, not the ABC 2.1 default: abc2svg's default `propagate-accidentals` is `o`, so an accidental holds for the same letter in the same octave only (`abc2svg-1.js` about 3204, 7382–7391), where the standard says all octaves. The plugin keeps bar state per letter and octave as abc2svg does, and where the same letter has been altered in another octave in the bar it always writes an explicit mark (`^f`, `=f`), which is right under both readings. The state resets at every bar line except dotted (`.|`) and invisible (`[|]`) ones (`abc2svg-1.js` about 7079–7080) and at `&` overlays (about 9499, 9531).

Octave shift: a ±1/±2 octave control in the panel. It suits a two-octave keyboard, and tenor and bass parts: a `treble-8` clef changes only the sounding octave (`abc2svg-1.js` about 6440–6448), so a tenor line is written an octave above what is played at sounding pitch, and `octave=` on `K:`/`V:` shifts written pitch (about 7376–7377). In phase 3 the plugin reads `octave=` and treats a `-8`/`+8` clef as a suggested shift shown in the panel, not applied silently.

Chords: notes whose note-ons arrive within a short window (about 40 ms, tuned on the author's keyboard) are written as one chord, lowest first: `[CEG]`. A single note is written as soon as the window closes.

Separation and lengths: the plugin writes a space before a note when the last thing it wrote was a note or chord, never after, so the cursor sits directly after the note. A typed `2`, `/2`, `-` (tie) or `>` then applies to it with no feature needed, and lengths stay the author's to type. Unbeamed notes (spaced) suit vocal music; whether to space by default is a decision for the author.

Hearing: an optional short tone per note through Web Audio, off by default (most keyboards sound themselves). The switch that turns it on is the click inside the frame that lets its AudioContext start.

Rests and bar lines: two buttons in the panel, `z` and `|`; a bar line clears the bar state.

## Where it runs

Same-origin plugin iframe with no `sandbox` and no `allow` attribute (`PluginPanel.svelte` 231–238); `public/_headers` sets no `Permissions-Policy`. Web MIDI's default allowlist is `self`, which the frame inherits, as the audio clip editor's microphone does. MIDI messages do not depend on focus, so notes arrive while the caret is in the textarea.

Chrome and Edge: supported, behind a permission prompt.

Firefox: supported since 108, gated behind a site permission add-on that Firefox generates and offers when a page asks for MIDI with a device connected. Bugs 1757796 and 1778959 say localhost gets an ordinary prompt. Both are old; the spike checks the flow in the author's current Firefox on localhost and on readitinabook.com.

Safari: no Web MIDI (WebKit bug 107250). The panel says MIDI is not available in this browser and does nothing else.

## Host changes

**Panel wiring.** Panels are wired by hand: a URL prop per plugin through `App.svelte` (about 213–233), `SpineView.svelte` (79, 1765) and `EditorPane.svelte` (103–105); the `InsertPanelId` union (727); an entry in `availableInsertPanels` (762–786) with its translated label; a render block (1290–1321). The panel is offered where `navigator.requestMIDIAccess` exists; whether also only in books with the abc2svg extension is a decision for the author. `PluginPanel` fails a plugin over when there is no OPFS handle (140–146), so on the IndexedDB fallback this panel would show "could not be loaded" though it needs no handle: make the handle optional per panel (a manifest flag) rather than accept that.

**Undo.** The host's insert (`insertClipDirective`, `EditorPane.svelte` about 269) sets `textarea.value` directly, which empties the browser's undo history. Replace it with one helper used by both `insertClipDirective` and `insertDroppedText` (483–501, the same splice): focus the textarea, set the selection, `document.execCommand('insertText', false, text)`; on success do not dispatch the synthetic `input` (execCommand fires its own trusted one, and both would be handled); when execCommand is missing or returns false, the current splice. The textarea is bound one way (`value={$store.content}`, 1429) and Svelte skips the write when the value already matches, and the editor's own saves do not re-read the file, so nothing rewrites `.value` afterwards except external writes (the bridge, settings), which may. How inserts group into undo steps is the browser's: Chromium merged ten consecutive inserts into one step in the spike, and Firefox undid and redid them in steps the author found natural. Tested with `@vitest/browser` (happy-dom has no execCommand; the helper checks `typeof document.execCommand === 'function'` so unit tests take the fallback). Focus without scrolling (`focus({ preventScroll: true })`). Its own commit, before the plugin.

**Cursor (phase 3).** The plugin needs the text before the caret. It does not ride on `context`: `sendPluginContext` posts the whole locale catalog every time (`PluginPanel.svelte` 163–178), and plugins replace their dictionary on each `context` (`plugins/audio-clip-editor/src/index.ts` 39), so frequent cursor updates would re-clone the catalog, and a catalog-less `context` would reset other plugins to English. Instead a separate host-to-plugin `cursor` message carrying the text from the start of the chapter to the caret, uncapped (a chapter is tens of KB, less than the catalog), sent while this panel is open when the caret settles (debounced, about 150 ms). The host has no collapsed-caret hook today (only `onselect`, `onmouseup`, `onkeyup`, storing non-empty selections, `EditorPane.svelte` 242–254, 1432–1434), so one is added. The contract already has many more than four messages (`contract.ts` 10–30); DECISIONS 2026-10-31's "four-message contract" wording is stale and is corrected in the same change, keeping its rule (first-party plugins, no capability brokers). The plugin tracks its own writes between cursor messages, so the host does not resend after each insert.

## Phase 3: reading the ABC at the cursor

Two pure, unit-tested functions on the text before the caret.

**Key in force**, matching abc2svg's `new_key` and `get_key` (`abc2svg-1.js` about 6716–6777, 9581–9596):

- Find the enclosing fenced `abc2svg` or `abcjs` block (both take ABC with optional YAML frontmatter) and skip the frontmatter; outside a block, the panel says so and writes nothing. abcjs may carry accidentals across octaves where abc2svg does not; the rule of writing an explicit mark when another octave of the letter was altered in the bar is right under both. Other notations can be added as fence names later.
- Each `X:` starts over. A header `K:` applies to every voice; a body `K:` or inline `[K:]` applies to the current voice only, so the reader tracks `V:` lines and inline `[V:]`.
- The tonic is an uppercase `A`–`G` with an optional `#`/`b`. Clef-only forms (`K:bass`, `[K:treble]`, `K:alto`, `K:clef=bass`) change the clef and leave the key alone; `SYNTAX.md` (about 86) shows they occur.
- Modes by their first three letters, case-insensitive: `maj`, `ion`, `min`, `aeo`, `dor`, `phr`, `lyd`, `mix`, `loc`; a bare `m` is minor only at the end or before whitespace (`K:Am clef=bass`).
- Explicit accidentals (`K:D Phr ^f`, `K:D exp _b _e`) override the signature per letter.
- `K:none` and an empty `K:` mean no signature; `K:HP` none and `K:Hp` F♯ C♯; `K:P` (drums) and anything not recognised fall back to the panel's key selector, with a note, rather than a guess.
- `octave=` read for the shift (see Spelling).

**Current bar**, for the accidentals already written in it: scan back from the caret to the last bar line that resets state, reading notes inside chords `[^FA]` and grace groups `{^f}`, and skipping `"…"` chord symbols and annotations, `!…!` decorations, `w:`/`W:` and other field lines, `%` comments and `%%` directives, and inline fields (`[M:…]`, `[r:…]`). An accidental carried by a tie over the bar line still applies (`acc_tie`, about 7392–7393).

`L:` is not read: the plugin writes no lengths.

## Edit cost while playing

The chapter does not re-render per note. Each input updates the store synchronously (`EditorPane.svelte` 507–528) and schedules a save with a 300 ms trailing debounce (`SpineView.svelte` 660–665, `src/lib/editor/pending-saves.ts` 55); the save hands the text to the preview, which debounces again by 300 ms and re-queues if a render is running (`src/lib/transform/spine-preview-manager.ts` 245–251, 343–361). Playing a note every 200 ms, nothing is saved or rendered until the author pauses; then one render follows about 600 ms later. The consequences: the preview stays still during a run, which is probably right, and unsaved text accumulates for the length of the run. The spike measures time from last note to preview and decides whether the save debounce wants a maximum wait.

The preview's own 300 ms wait is gone since 1 January 2027; the save's is the only one. Measured with a simulated keyboard, 8 notes each, in Chromium, Firefox and WebKit: at 200 ms apart the preview still stays still and follows the last note by about 370 ms (about 670 ms before); at 400 and 800 ms apart it redraws after each note, as it did before, 300 ms sooner. The notes, the caret and the spelling are the same.

## Spike findings (18 December 2026)

Firefox 161 on the dev server (localhost), the author's iRig KEYS MINI, through a throwaway page whose panel was a same-origin iframe with no `allow` attribute, inserting into a textarea in the parent with `execCommand('insertText')`:

- MIDI access works inside the frame with no `allow`: Firefox prompted and granted it about 3 s after the click (the author answering the prompt). No site permission add-on was asked for on localhost. Firefox has no `document.featurePolicy`, so the frame cannot check the policy itself; the request is the test.
- The device is listed with its port `closed` until a listener is attached; attaching `onmidimessage` opens it and fires `statechange` (`connected/open`). The device list must tolerate that second event without restarting.
- Chord spread: the notes of a chord arrived 9 to 16 ms apart. A 40 ms window catches chords with room to spare and is not felt: each note reached the textarea about 42 ms after its note-on, almost all of it the window. Melodic notes at playing speed were 217 ms or more apart.
- Soft notes arrive as note-ons with velocity 1, which must still count as notes (only velocity 0 is a note-off).
- `execCommand('insertText')` returned true for every insert and fired exactly one trusted `input` event (`inputType: insertText`), so the host must not dispatch its own as well. Cmd-Z and Cmd-Shift-Z undid and redid the inserts as the author expected (`historyUndo`, `historyRedo`), with the text intact.
- Chromium (Playwright, the app itself, Polyphony Bulletin's score chapter, ten inserts 200 ms apart): the preview stayed still during the run and updated once, 2.5 s after the last insert (the two 300 ms debounces plus a full rewrite of that chapter, which always rewrites because of its own preview-head script); one Cmd-Z undid all ten inserts and restored the chapter exactly. A book whose preview patches in place should be quicker. No maximum wait on the save debounce is needed for now.

Not tested: Firefox on readitinabook.com, where the site permission add-on is expected; that needs the plugin deployed, so it is checked when phase 2 ships.

## Phases

0. **Spike (half a day).** A throwaway panel page that asks for MIDI on a click, lists devices and logs note-ons, with the author's keyboard. Confirms: no `allow` needed; the permission flow in Chrome, and in Firefox on localhost and on readitinabook.com; that `execCommand('insertText')` into the textarea keeps Cmd-Z working in Firefox and Chrome; time from the last note to the preview. Findings recorded here.
1. **Host: undo-friendly insert** (both insert paths, one helper, browser test). Its own commit. Done 18 December 2026: `insertIntoTextarea` in `src/lib/editor/insert-text.ts`, used by `insertClipDirective` (plugin panels, generators, the built-in clip editor) and `insertDroppedText` (dropped files and images); unit tests for the fallbacks and a Chromium test (`npm run test:plugins`) that the insert and the edit before it can both be undone, which fails with the old splice.
2. **Host wiring and the plugin.** Panel wiring and the optional OPFS handle; then the plugin: permission button, device picker, armed/paused, key selector, octave shift, spelling with per-letter-and-octave bar state, chords, leading-space separation, rest and bar buttons, optional echo tone, the not-available state. Pure functions (spelling, chord grouping, bar state) unit-tested; the panel tested with a fake `MIDIAccess` that sends note-ons and checks the `insert` messages. `package.json` carries `seedhtmlPlugin.name` and a description (`scripts/readme-extensions.mjs` about 76). UI strings in `locales/*.po` for every catalog, JSON regenerated, short and saying what the author gains.
   Done 18 December 2026, provisionally: `plugins/midi-note-entry/` (`spell.ts` and `entry.ts`, pure and unit-tested; `App.svelte` the panel). Where `navigator.requestMIDIAccess` is missing (Safari), the plugin cannot be turned on: its Settings toggle is disabled with "Not available in this browser.", and `findActivePlugin` never returns it, whatever the saved settings say (author's decision; `pluginSupported` in `src/lib/plugins/plugin-registry.ts` holds the feature test per plugin). Elsewhere the panel is offered in every book once the plugin is enabled (author's decision); `PluginPanel`'s `getDirHandle` is now optional, and a panel without it gets no `init`. Notes are spaced by default, with a switch for writing them together. Until phase 3 reads the score, the panel cannot know whether the author has typed a bar line, so it never leaves an accidental for the bar to imply: a repeated F♯ in a bar is written `^F ^F`, and a bar line typed by hand does not clear its accidentals (the panel's own bar-line button does). Checked in Chromium with a fake keyboard (Playwright's browser has no MIDI): G major, `G =F ^F [G,B,D] | =F z`, and Cmd-Z takes the last insert out. Every control in the panel (write notes, hear notes, key, mode, octave, spacing, and the keyboard chosen, by id and name) is kept in this browser's local storage; the chosen keyboard is taken again when the panel reopens or the keyboard reconnects. Where the browser already allows MIDI (`navigator.permissions.query({ name: 'midi' })` says granted), the panel connects on opening without the button. "Hear notes" sounds what is played even while "Write notes" is off, so the author can play without writing (author's request). The keyboard's volume knob sets the tone's loudness, never what is written: controller 7 (MIDI's channel volume) or 20 (what the author's iRig KEYS MINI knob sends), on any channel; other controllers are ignored (author's decision, over a "learn this knob" step). The level is not kept: each opening starts at full until the knob moves. A tone left on starts its AudioContext on opening; where the browser holds it suspended until a gesture, any click or key in the panel resumes it.
3. **Cursor context. Declined 18 December 2026 (author's decision):** the panel writes whatever is played into whatever the editor has open, with no reading of the score; the key comes from the panel's selector and accidentals are never left implied. Was: the `cursor` message and the collapsed-caret hook in the host; `contract.ts` guards, `src/lib/plugins/API.md` and the DECISIONS wording updated with it; the key and bar readers above.
4. **Small extras, only if wanted:** sustain pedal (controller 64) for a bar line; a scientific-pitch mode (`A4`) for `score: start:` frontmatter and prose.

Not planned: lengths from timing (quantising against the tempo), recording, MIDI output, velocity.

## Testing

Spelling, by spelled result: every major and minor key and the common modes; B♯, C♭, E♯ and F♭ octave cases; enharmonics against the line-of-fifths rule (C♯ in D minor, B♭ in C major); `=` naturals in sharp and flat keys; per-bar state per letter and octave, the explicit mark when another octave was altered, and the resets at `|` but not `.|` or `[|]`.

Key reader: one test per `K:` form above, including clef-only forms leaving the key unchanged, voice-scoped body keys, `K:none`, `K:Hp`, explicit accidentals, and an unrecognised form falling back.

Bar reader: chords, grace groups, chord symbols with `#` in them (`"F#m"`), decorations, lyric and comment lines, ties over the bar line.

Host: undo after an insert restores the text (browser test); a dropped image no longer wipes undo.

Device: the author's keyboard in Chrome and Firefox, writing into an ABC block in a real chapter. No transform changes, so the abc2svg golden harness is unaffected.

## Decisions for the author

One at a time, when their phase comes:

- Phase 2: is a Chrome-and-Firefox-only tool acceptable? Decided: yes; in Safari the plugin's toggle is disabled and the panel never appears.
- Phase 2: notes separated by spaces (unbeamed) by default, or written together?
- Phase 2: offer the panel in every book, or only in books with the abc2svg extension? Decided: every book; abc2svg is one user, abcjs another, and other notations may follow.
- Phase 3: outside an ABC block, write nothing, or write note names anyway? Moot: phase 3 declined; the panel always writes.
- Phase 4: which extras, if any.

## Review record

Fable reviewed the first draft against the code on 18 December 2026. Taken: the octave mark follows the letter (B♯, C♭), the plan's outright bug; per-bar accidentals per letter and octave as abc2svg propagates them, with its reset rules; enharmonics by line of fifths around the tonic; `K:` reading specified against abc2svg, including clef-only forms and voice scope; octave displacement and an octave-shift control; the bar scanner's skip list; separation before notes instead of after, which drops the digit-key feature; the edit-cost section corrected (two 300 ms trailing debounces, so no render per note); the undo helper's details (no double input event, both insert paths, browser test, one undo step per insert); the cursor as its own message rather than on the catalog-carrying `context`, uncapped, with a caret hook; the host's per-panel wiring and the OPFS-handle failover; the permission request on a click; the armed/paused switch; `L:` dropped. Verified before taking: the two debounces and the render re-queue, the panel wiring, and the OPFS failover.
