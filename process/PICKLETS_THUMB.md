# Picklets: a thumb drawn by the extension

Status: plan, 2027-01-02, not built. Written against `3b00711`. The behaviour below was tried in a throwaway page in headless Chromium, with a patched copy of `picklets.js`; no extension file has changed.

## Summary

A line that says only `thumb` gives a picklet page a drawn thumb, a pale panel with an arrow, as Bricks pages have. `picklets.js` draws it, so it appears only where the page can be dragged. Without scripts the page shows its opening picture and nothing that looks draggable.

````
``` picklet
sea 0,0
boat 170,170 > 20,185 turn -6
thumb
```
````

## What happens now

- **With a picture marked `drag`**, that picture is the thumb. It is part of the page, so it shows whether or not scripts run.
- **Without one**, the reader drags an invisible 100 by 100 pixel square in the bottom right corner, 200 pixels to the left. The author has to draw something there. Nothing tells the reader otherwise.

The invisible square already does the dragging, the keyboard, the springing back and the page turn. This plan gives it something to see.

## What the reader gets

1. The page opens at its start, without the thumb.
2. Once the script has run, the thumb fades in over a quarter of a second, in the bottom right corner. It can be dragged from the moment it is there, faded in or not.
3. It follows the finger to the left and the pictures move with it. Letting go part way springs it back, and letting go at the end turns the page, as now.

### Taken from Bricks, and left out

| Bricks | Picklets |
| --- | --- |
| The handle is drawn by the script, never in the chapter's markup | The same |
| Pale yellow panel, solid arrow | The same look, with the arrow pointing left, the way a picklet goes |
| Sizes follow the page's scale | The same |
| The page opens **finished**, then jumps back to its start after 250 ms, so that Apple Books' thumbnail shows the finished model | **Left out.** A picklet opens at its start and stays there until it is dragged |
| The handle waits 250 ms, then fades in over 250 ms | Kept, as a CSS animation with no timer. Books photographs a page within about 130 ms of its being drawn (`APPLE_BOOKS_BEHAVIOUR.md`), so its thumbnail should show the opening picture without the handle, or with a half-faded one if there were no wait |
| A drag can start anywhere along the bottom of the page | Left out: the reader takes hold of the thumb itself |

## The notation

**`thumb` alone on a line**, anywhere in the block, like `frames 12`. It is not a layer: it is always in front, and its place in the order means nothing.

**It is asked for, not automatic.** Existing books draw their own thumb picture over the invisible corner without marking it `drag` (the first example in `SYNTAX.md` does). Drawing a thumb on every page without `drag` would cover that artwork.

**It can't be mistaken for a picture called `thumb`.** That is a common name, but a picture always has a place after it. `thumb 221,398 > 21,398` stays a picture, and a bare `thumb` is an error today, so no working page changes.

**One thing to drag on a page.** With both `thumb` and a picture marked `drag`, the picture wins and a note over the page says so. A second `thumb` line also gets a note.

**Size and travel follow the page.** At 320 by 480 it is the present square: 100 pixels, going 200. Larger pages scale both by the smaller of width ÷ 320 and height ÷ 480, so a 600 by 800 page gets a thumb of 167 going 333. The invisible corner keeps its fixed 100 and 200, so existing pages feel the same.

## How it is built

- **`picklet-notation.js`**: `read` gives a bare `thumb` line `thumb: true`, before it tries to read a layer.
- **`transformPicklets.js`**: puts `data-thumb=""` on the `.picklet` div, and adds the two notes.
- **`picklets.js`**: where there is `data-thumb` and no `data-way`, sets the size and travel and puts the SVG inside the existing `.picklet-thumb`. Well-formed, with its namespace written out, because pages are parsed as XML. The drag code isn't touched.
- **`picklets.css`**: the look, under `.picklet-thumb-panel`, `-shaft` and `-head`, so that a book's own stylesheet can recolour it. The fade is an animation and not a transition, because springing back already uses the thumb's `transition`. With reduced motion it appears without fading. `@media print` hides it, since a PDF can't be dragged.
- **The blue focus outline** also shows during a mouse drag in Chromium, seen in the trial. It hardly mattered around an invisible square, but it will around a drawn one, so it should be for keyboard use only.
- **The sample generator** ends with `thumb` when the book has no picture of that name. Today it leaves the reader an invisible corner.
- **Known scripts**: run `npm run build:known-scripts`, since `picklets.js` changes.

### The editor

- A **Thumb** tick in the bar, beside **Steps**, adds or removes the line. It is one undo step.
- Ticking **The reader drags this** on a picture removes the `thumb` line in the same step, and ticking **Thumb** unmarks the picture.
- The thumb is drawn on the page where the reader will see it, faint and out of the way of clicks while editing, and solid in **Try it**.
- The editor must carry the line through opening, pasting and undo. Two places keep only layers and `frames` now (`open`, and the paste that clears an empty block) and would drop it.

## Phases

1. **The page**: notation, transform, script, styles, sample, `SYNTAX.md`, tests and changelog. Useful without phase 2, except that the editor must at least keep the line.
2. **The editor's tick and drawing.**

Both fit in one pull request, with one commit each.

## Checks

- Unit tests: a bare `thumb` is read and `thumb 1,2` is still a picture; the notes; the chapter's markup has no thumb in it; the script draws one for `data-thumb` and not for other pages; size and travel at two page sizes; the page stays at its start; the editor keeps the line.
- In Chromium and Firefox: fade, drag, spring back, page turn, `frames`, `onward` and keyboard.
- By hand, on staging, after **Update** beside Picklets in Settings, Format: an iPad and an iPhone. In Apple Books: the thumb fades in, a drag doesn't swipe the page, and the library thumbnail shows the opening picture.

## Tried already

In the trial page, in Chromium: nothing is drawn without scripts; the thumb starts unseen and is fully there half a second later, while the page stays at its start; half a drag moves it 100 pixels; letting go brings it back; a full drag follows the link to the next page; printing hides it.

## Open question

**Should an author's own thumb picture also stay hidden until the script has run?** A book with its own hand-drawn arrow has the same problem: without scripts, the arrow is there and does nothing. But a picture marked `drag` is often part of the scene, such as a boat, and hiding that would leave a hole. So it couldn't be automatic; it would need a word of its own on the picture's line. Recommended: leave it out of this work, and add it if a book needs it.

## Left out

- **Other directions and places.** Mark a picture `drag` for those. `thumb right` is free to add later, and a book read right to left would be the reason.
- **A choice of looks.** A book's stylesheet can change the colours.
