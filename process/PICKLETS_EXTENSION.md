# Picklets: an extension that brings its own editor

Status: direction agreed 2026-12-29 (the extension carries the editor); reviewed by Fable and corrected the same day. Phase 0 is on `main`; phases 1 and 2 are done (branch `picklets-extension`), and phase 3 is built (branch `extension-editors`). Written against `4a2718d`.

## Summary

A Picklet is a fixed-layout page of layered pictures that move as the reader drags a thumb. The notation, drawing code and drag script exist already, inside one book ("This is a Picklet II"). This plan turns them into a catalog extension called Picklets, and gives that extension a visual editor that takes the chapter textarea's place while it is open.

The editor could come from the app as a plugin, or from the extension itself. **Decided: the extension carries it, and the app runs it in a sandboxed frame, as it now runs transforms.** The editor sees one block and the book's images, and returns a new version of that block. It cannot reach storage or other books.

MIDI Note Entry should stay a plugin. Photo Regions could move later, but nothing here depends on it.

This is mainly for the author's own books, so the plan leaves out accounts, a store, drafts and sharing, all of which the 2012 Picklet Builder had.

## Using it

1. Add the Picklets extension to a fixed-layout book.
2. In a chapter with a `picklet` block, choose **Edit picklet**. In a chapter without one, **New picklet** adds an empty block at the cursor and opens it.
3. The page appears where the text was, at the book's page size, with the preview still beside it.
4. Move, turn and reorder layers, and drag the preview slider to see the movement. The block's text, and so the preview, is updated after each finished move.
5. **Choose another page in the sidebar, and the editor stays open and shows that page.** This is the main way of working in a Picklet book.
6. **Done** brings the text back. One Cmd-Z there undoes everything done to that page since it was opened. Undo for typing done before that is lost, as it is when you change chapter.

## What the editor offers

These come from the Picklet Builder, which got the way of working right:

- Each layer has a **start** and an **end** position, each with a pin and a rotation handle. A line shows the path between them.
- A switch chooses what a move affects: the start, the end or both.
- Arrow keys nudge the selected layer by 1 px, or by 10 px with Shift.
- A slider runs the page from start to end, and a **Try it** mode drags it as a reader would.
- A layer list, front to back, for selecting, reordering, hiding in the editor and removing.
- Fields for the exact numbers, the turning point, the fade and the alt text.
- Copy and paste of layers between pages. A layer is one line of text, so it also pastes into the textarea.
- Undo and redo inside the editor, for the page being shown.

Added 2026-12-30: pictures pinned to each other, and poses. Start and end stay the usual way to move a layer, at the author's wish; poses belong to a layer that asks for them, and the strip, the ghost and the This pose / Every pose switch appear only when some layer has them.

New here: everything works by keyboard. The layer list and number fields are the accessible route, and the handles on the page are a second way to do the same thing.

## The notation

It stays as it is: one line for each layer, back to front.

```
torso-2 0,118 > 0,132
face-2 90,-11 turn 7.91 > 86,9 turn 0 pivot 72,131
text-2 -1,319 "This is a picklet."
```

The two longer Picklets from 2012 were measured against it: 42 pages and 431 layers. Every position is a whole number, no layer's opacity changes during a drag, and both books use the same 200 px drag. Five layers are switched off. They are left out, and the notation has no word for it: the ones in "Mummy in the house!" are spare copies of layers that are there anyway. The 2012 player ignored the setting and drew them, which only doubled some shadows.

**A plain parser instead of the ixml grammars.** The book reads its lines with Invisible XML. An editor also has to write lines, and to say which line is wrong, so one small plain script parses and writes the notation. The transform and the editor both load it, so they can't disagree. It also spares Picklet books the 131 KB Grammix library. "This is a Picklet II" can keep its grammars.

The editor rewrites only the lines the author changes. If it can't read a line, it doesn't open; it names the line and leaves the text alone.

## Three ways to supply the editor

**A. A plugin panel, as now.** A new app plugin shown above the textarea. The host also sends it the block at the cursor and accepts a replacement.

**B. A paired plugin.** The app ships the editor as a plugin that takes the textarea's place, and offers it when the book has the Picklets extension.

**C. The extension carries the editor.** `extension.json` names an editor file. Adding the extension copies it into the book with the transforms, and the app runs it in a sandboxed frame.

|                                                           | A. Panel                                                               | B. Paired plugin       | C. In the extension                                |
| --------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------- | -------------------------------------------------- |
| Room to work                                              | Half the window's height at most                                       | The whole text pane    | The whole text pane                                |
| Where the feature lives                                   | Two places                                                             | Two places             | One folder                                         |
| What the author adds                                      | Extension, and plugin in Settings                                      | Same                   | Extension only                                     |
| New app code for each editor                              | A URL passed through three components, a menu entry and a render block | Same                   | None after the first                               |
| Can the notation and the editor drift apart?              | Yes: the app's plugin is newer than the book's transform               | Yes                    | No: the book carries both                          |
| Fixes reach existing books                                | Yes, with the app                                                      | Yes                    | Only when the extension is removed and added again |
| Works in an EPUB with the editor inside, opened from disk | No, plugins need HTTP                                                  | No                     | Should do; not tested                              |
| What the code can reach                                   | Everything the app can                                                 | Everything the app can | One block and the book's images                    |
| Can someone else write one?                               | No                                                                     | No                     | Yes                                                |

### For C

- **One feature, one folder.** The notation, drawing, styles, drag script and editor change together and are tested together.
- **The versions always match.** This matters more than it sounds. Installed extensions are never refreshed (decided 2026-09-30), so a plugin would have to read every notation version ever released. An editor in the book only needs to know its own.
- **The app learns the idea once.** Each panel plugin so far has needed hand-wiring through `App.svelte`, `SpineView.svelte` and `EditorPane.svelte`. After the first editor, another needs only its `extension.json` entry.
- **It's safer than a plugin**, because it gets so little.

### Against C

- **The messages become a lasting promise.** A book made now may be opened years later, and its editor must still work. So the messages have to be few, and numbered by version.
- **Fixes don't reach old books by themselves.** For the author's own books, removing and adding the extension again is enough. It also replaces any changes made to the extension's scripts in that book.
- **The book carries the editor's code** in `SOURCE/`. That is probably tens of KB.
- **The editor can't use the app's components.** The app passes in its colours and sizes, but the buttons are the extension's own.
- **Some features will never fit**: anything that needs the network, a device or wide file access.

### Why not B

B is the quickest route to a good editor and the sensible fallback if C goes wrong. But it keeps the split that prompted this proposal: a feature that only makes sense with one extension, shipped somewhere else, and free to fall out of step with it. The editing surface and the messages are the same in B and C, so starting with C loses little if we have to change course.

## Moving between pages

**Why panels close today.** While a chapter loads, `SpineView.svelte` shows a spinner in place of the whole editor pane (`{#if isLoading}`). That destroys the pane, any open panel in it and the record of which panel was open.

**The editor lives outside that swap.** Its frame belongs to `SpineView` and covers the whole editor pane, so a chapter load doesn't touch it. It isn't rebuilt for each page, which also keeps its zoom, chosen tool and loaded images. While the next page loads, the old one stays visible and both it and the pane beneath are `inert`. Numbers are applied as they are typed, so nothing is left unconfirmed when the author moves on.

**Each page opened gets its own number,** and every change carries it. The app ties that number to the chapter's open text store and to the book, not to the chapter's id: ids are reused after a delete, and `chapter01` exists in many books. A change that arrives late goes to the store it came from. If that chapter or book has gone, it is dropped. Changes go into the store at once, never held until Done, because the seed-bridge relies on that to refuse a write over unsaved work.

**The new page's block comes from the store,** which can be ahead of the file on disk, and is sent only if that chapter is still the one selected.

**The page left is not rendered again.** A change made in the last 0.6 seconds or so before a switch is saved to the chapter's text, but its finished page keeps the previous version until it is rendered again. The author has never met this while typing, and it stays as it is (2026-12-29). The editor avoids the one case that would hit it every time, a number typed and not confirmed, by applying numbers as they are typed. If quick page changes turn out to leave old positions behind in practice, calling the existing `renderChapters` for the page just left is a small addition.

**Pages without a Picklet,** such as an author page, show their text as usual. The editor comes back on the next page that has one, until the author chooses Done. The same applies to a block the editor can't read: that page shows its text and says which line is wrong. A chapter with more than one Picklet block opens the first.

**Leaving the chapters** for the Manifest or Share view removes `SpineView`, and so does reloading the app. The app remembers that the editor was open, with the pane settings in `navigationStore`, and opens it again on return.

**Another book** always gets a new frame, so one book's editor never sees another's blocks or images.

**If the text changes some other way,** through the seed-bridge or an Update, the app sends the page again with a new number. One rule covers every case.

## How C works

### What the extension declares

```json
"files": ["editor.js", "editor.css"],
"editors": [
  { "id": "picklet", "name": "Picklet", "block": "picklet", "scripts": ["picklet-notation.js", "editor.js"], "styles": ["editor.css"], "api": 1 }
]
```

`block` is the label of the code block it edits, fenced with backticks or tildes. `files` already exists, and is copied into the book by both manifest builders and the installer. The app reads `editors` from the book's own `extension.json`, as it does `enhances`, so the catalog doesn't change.

**The app writes the frame's page,** with the policy first, then the extension's styles and scripts inside it. If the extension supplied the whole page, it could leave the policy out.

### What the app does

- Finds the block, and offers the editor when the chapter's text is open.
- Keeps the block's boundaries itself. The editor can't change anything outside them, and text that would close the block early is refused.
- Puts each change into the chapter's text store, so saving and the preview work as they do for typing.
- Turns the Changes view off when the editor opens. A search result in the chapter closes the editor, so that the match can be seen.
- **On Done**, sets the textarea quietly back to the text the page was opened with, then inserts the finished block through `insertIntoTextarea`. That makes the one step for Cmd-Z. Done while a page is loading only hides the frame.

### The messages

They go over one private channel.

| From the app                                                                    | From the editor                                            |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `open`: the page's number, the block's text, page size, list of images, colours | `ready`: the version it speaks                             |
| `image`: the bytes of one image                                                 | `want-image`: ask for an image from that list              |
|                                                                                 | `change`: the page's number and the block's new text       |
|                                                                                 | `unreadable`: the page's number and the line it can't read |
|                                                                                 | `done`: the author chose Done                              |

`open` is sent again when the page, the images, the theme or the text underneath changes. The editor's undo starts afresh each time.

Nothing else is planned. A feature that needs more than this should be a plugin.

### Safety

The frame gets the same treatment as transforms: `sandbox="allow-scripts"` and a policy that blocks requests. That keeps it from storage, other books and the app's page.

**It can't send out what it is given.** This plan first said it could, by navigating itself, and so held editors back in received books. The fence built for transforms since then (`9c6e4fe`) closes that, and the editor uses the same one. Twelve ways out were tried from an editor in Chromium, Firefox and WebKit, and none worked; WebKit's `preconnect` hint is the one gap left, as it is for transforms. So the editor is offered in received books too, where transforms already run unasked. The first rule would also have hidden it for good in a Picklet book opened from a file: its scripts are all known, so the app never asks about them.

An editor can also write what it likes into its own block. That is no more than a transform can do now.

### What has been tested

A throwaway page, run in headless Chromium, Firefox and WebKit on 2026-12-29. The app itself was not run.

| Question                                                                 | Result in all three                                                                                            |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Can the frame show a book image passed to it as bytes?                   | Yes                                                                                                            |
| Can it reach local storage, IndexedDB or the app's page?                 | No                                                                                                             |
| Can it fetch from the network?                                           | No, but it can send text out by navigating itself                                                              |
| Does a drag keep working when the mouse leaves the frame?                | Yes                                                                                                            |
| After Done, does one Cmd-Z bring back the text the page was opened with? | Yes, done as described above. Without that step, Cmd-Z does nothing                                            |
| Can the app tell when the frame navigates itself?                        | Only if the new page loads. In Chromium and Firefox a server can answer with nothing, and the frame carries on |

OPFS was refused too, but WebKit's headless build refuses it everywhere, so that needs checking in Safari.

Keeping one frame across a chapter change has not been tested in the app.

Not tested: touch and Pencil on an iPad, real Safari, copy and paste from the frame, and the editor opened from disk.

## Updating an installed extension in one click

Working on the extension means trying each change in a real book. Today that is: refresh the app, remove the extension, find it in the catalog, add it again.

**An Update button beside each installed extension** in Settings, Format. One click fetches the extension again and replaces the book's copy.

- **Only in the development build** (`import.meta.env.DEV`), where the author works on extensions. The decision not to refresh installed extensions (2026-09-30) therefore stands for the released app, and the button needs no translation.
- **It reads the catalog again first.** The app loads the catalog once, at the start, so a new field in `extension.json` would otherwise be missed. Files are fetched past the browser's cache, so refreshing the app isn't needed.
- **It fetches everything before it writes anything,** and stops if a file is missing. The development server used to answer a request for a missing file with the app's own page, which would have been saved into the book as a script; it now answers that the file is missing.
- **It keeps the book's settings.** The transform list and its order stay, apart from adding transforms that are new and dropping any that no longer exist.
- **It removes only what the extension used to declare and no longer does,** inside the extension's own folder. Files and licences the author added stay.
- **It renders every chapter again,** since a changed transform changes them all, then sends the open page to a fresh editor frame.
- **It replaces changes made in the book** to the extension's scripts and stylesheets, as adding it again does now. There is no undo; the button's label says that it replaces them.

Much of this exists. The handler that adds an extension already copes with one that is installed, though the button is disabled for those. An extension imported from a `.js` file isn't in the catalog, so it gets no button.

`CLAUDE.md` and `docs/EXTENSIONS.md` both say to remove and add again after an extension change; those lines change with this.

## What this means for the existing plugins

|                     | Fits an extension's editor?                                                                                                                                                                                               | Suggestion                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **MIDI Note Entry** | No. It needs a device permission that a sandboxed frame may not get; my test of that was inconclusive. It also types as you play, beside the text, and serves both ABC extensions.                                        | Stay a plugin. Offering it only when the book has an ABC extension would fix most of the awkwardness, and is a small change. |
| **Photo Regions**   | Mostly. It only makes sense with its extension, and it's a drawing surface. But it edits lines under a figure, not a labelled block, and it keeps its own record of regions in the book, which family-history books read. | Leave it until Picklets has proved the idea.                                                                                 |
| **Place Maps**      | No. It looks places up on the network.                                                                                                                                                                                    | Stay a plugin.                                                                                                               |
| **Audio clips**     | No. It records from the microphone and adds files.                                                                                                                                                                        | Stay a plugin.                                                                                                               |

So the rule would be: **an extension's editor edits that extension's own block. A plugin is for anything that needs a device, the network or the whole book.** Bricks and PuzzleScript use labelled blocks too, and could use this one day.

## Phases

Each phase is useful if the next is never built.

0. **The Update button.** Small, separate, and it speeds up everything after it.
1. **The extension, without an editor.** Built 2026-12-29 in `extensions/picklets/`, with the notation in its `SYNTAX.md`. Two differences from this plan: the page is the book's own size, with the thumb in its bottom right corner, and the sample is a generator that lays out pictures already in the book, since an extension can't bring sample pictures without shipping them in every book. The parser, transform, `picklets.css` and drag script, including the hidden link that turns the page. The styles must live under `.picklet`, because this book's copy is in `page.css` and assumes it owns the page. Add unit tests, a sample chapter, an entry in the known-scripts list and an `enhances` selector.
2. **Convert "Mummy in the house!"** with the existing converter, adapted to read its JSON, as a private test. It is Peter Nishitani's work, so publishing it would need their permission. It has 19 pages, 140 layers and off-centre turning points. Done 2026-12-29 in `~/Projects/2026_mummy/`: all 136 visible layers are within 0.011 px of the 2012 player, the packaged book passes epubcheck, and in READ.html a full drag turns the page in Chromium, Firefox and WebKit.
3. **The editor.** First the app side: the `editors` field, the frame, the messages, moving between pages, and undo. Prove it with a trivial editor that only moves one layer. If the frame or the messages turn out badly, fall back to B there. Then build the full editor. Built 2026-12-29: the one-layer editor proved the frame, moving between pages and undo in Chromium, Firefox and WebKit, so the fallback wasn't needed, and the full editor passed its checks in the same three. Still to do by hand: Safari, an iPad with touch and Pencil, and the editor opened from disk. Update `docs/EXTENSIONS.md` and `src/lib/extensions/API.md`, and record the editor contract in `DECISIONS.md`.

## Checks

- The parser returns every line of "This is a Picklet II" and "Mummy in the house!" unchanged after reading and writing it.
- Pages drawn by the extension match the originals in position and appearance, using the comparison script in `~/Projects/2026_picklet/`.
- In a real browser: the frame is refused storage and the app's page; a change outside the block is impossible; one Cmd-Z after Done brings back the text the page was opened with; an edit over the bridge appears in the editor and nothing is lost; the editor isn't offered while a book's scripts are held.
- Moving between pages, in a real browser: clicking quickly through all the pages leaves the editor on the last one; a change made just before the click is saved to the page it was made on and no other; going to a page and straight back works; switching books, or renaming or deleting the page just left, writes nothing to the wrong place; a page without a Picklet shows its text and the next one brings the editor back.
- Update: a changed script, a new field in `extension.json` and a removed file all reach the book in one click; the order of transforms is unchanged; a missing file changes nothing in the book.
- The whole editor works by keyboard.
- By hand: Safari, and an iPad with touch and Pencil.
- `onward` (2026-12-31, from the author's 2009 frog, which swam further with each stroke): a layer that goes on by its distance with every drag and repeats end to end. Agreed with the author: a page with one never turns by itself and springs back even from the end.
- Posing a puppet in the editor by touch has not been tested, only with a mouse in Firefox and WebKit. Left for now by the author, 2026-12-31. Dragging the thumb on the page was confirmed on an iPhone the same day.
- `npm run validate` before each merge.

## Earlier decisions this touches

- **Plugins stay as they are** (`DECISIONS.md`: trusted, four messages). Editors are a separate contract, so this doesn't reopen it.
- **MIDI reads no score, and Photo Regions never reads its markup back.** Neither changes. Reading a block back is new, and only for an extension's own block.
- **No refreshing of installed extensions** stands for the released app. The Update button is for the development build only.
- **Interactive EPUB authoring** (parked 2026-12-04) stays parked. This is one format for the author's own books, though it would show whether the approach works.

## Left out

- **Layout import for now:** reading positions from the 2012 Photoshop script's `picklet.json`, or from full-page transparent PNGs. New layers are placed by hand from images already in the book. It would need one more message, for adding images.
- **Translation of the editor.** Its labels are in English. The few strings the app itself adds, such as the button that opens it, are translated like any other.
- Accounts, a store, drafts and sharing.

## Decided by the author, 2026-12-29

1. The extension carries the editor. The paired plugin is the fallback.
2. The editor stays open, or comes back, when another page is chosen in the sidebar.
3. A plain parser replaces the ixml grammars in the extension.
4. No layout import to begin with, and no work on translating the editor.
5. A one-click update for installed extensions, for development.

## Review

Fable reviewed the plan against the code on 2026-12-29. Its tests of undo and of the frame navigating itself were rerun with the same results. It found that one Cmd-Z would not have worked as first written, that a change made just before leaving a page could be packaged out of date (accepted by the author), that "no network" was too strong a claim, and that a late change needed tying to its text store instead of a chapter id. It also cut the plan down: no hand-over messages, no undo for Update, and no undo history kept for pages left behind.
