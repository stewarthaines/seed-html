# Picklets: the thumb appears when it can be dragged

Status: agreed by the author and built 2027-01-02, for every `drag` picture; not yet tried in Apple Books. Written against `3b00711`. The first version proposed a new thumb drawn by the extension; the author turned that down the same day, since picklets already have a draggable thumb. This is only about when it appears.

## Summary

The picture marked `drag` stays hidden until `picklets.js` has run, then fades in. A reading system without scripts never shows a thumb that does nothing. There is no new notation and nothing new in the editor.

## What the reader sees

1. The page opens at its start, without its thumb.
2. Once the script has set the page up, the thumb waits a quarter of a second and fades in over another quarter. It can be dragged from the start of that, and everything about the drag stays as it is.
3. Without scripts, the page is its opening picture without the thumb.

**From Bricks, only the late appearance is taken.** A Bricks page also opens finished and jumps back to its start, for the sake of Apple Books' thumbnail. A picklet opens at its start and stays there until it is dragged.

**The wait** is so that Books' thumbnail catches the page before the thumb starts to show, and not half-faded. Books photographs a page within about 130 ms of its being drawn (`APPLE_BOOKS_BEHAVIOUR.md`).

## Which pages change

- **A picture marked `drag`, drawn as a thumb:** appears late, as wanted.
- **A picture marked `drag` that is part of the scene, such as a boat:** also appears late. With scripts it fades in about half a second after the page opens; without them, and in Books' thumbnail, it is missing from the scene.
- **Thumb artwork over the corner, not marked `drag`:** no change, because nothing says it is the thumb. Adding `drag` to its line gives it the new behaviour. The first example in `SYNTAX.md` is like this, and should gain `drag`.
- **Books already made:** no change until the extension is updated in them.

**Decided: it is the rule for every `drag` picture**, with no word to turn it on or off. `drag` already means "this is the thumb", and a boat that can't be dragged is the same dead handle as an arrow that can't. An author who wants the boat always there can leave it unmarked and mark a separate thumb. If a real page needs both, a word to keep the picture in view can be added then.

## How it is built

- **`transformPicklets.js`** puts the class `picklet-held` on the dragged picture, and on every picture pinned to it with `on`, directly or through another. Otherwise a label pinned to the thumb would be left hanging without it. A `drag` that can't be used, which already gets a note, hides nothing.
- **`picklets.css`** hides `.picklet-held` with `visibility`, and under `.picklet-ready` shows it with a fade. Not `opacity`, which carries the author's `faded`: the fade ends at whatever that is. Hidden this way the picture keeps its size, which the script measures, and a screen reader isn't told to drag something that can't be dragged. With reduced motion it appears without fading.
- **`picklets.js`** adds `picklet-ready` to the page at the end of its set-up. That is the only change to it. It doesn't wait for the pictures to load, so one broken picture can't keep the thumb away.
- **Printing** hides the thumb too. Otherwise a PDF would have it or not, depending on whether the script had run.
- **The editor** doesn't change: it always shows the picture, since the author has to place it. In the preview beside it, the thumb fades in again after each edit, because the preview draws a changed picklet afresh. In a book whose scripts are held, the preview has no thumb until they are run.
- **Also:** `SYNTAX.md` and the changelog, and `npm run build:known-scripts`, since `picklets.js` changes.

It is one small pull request.

## Checks

- Unit tests: the class is on the dragged picture and those pinned to it, and on nothing else; a `drag` with a note hides nothing; the script marks the page ready.
- In Chromium and Firefox: hidden without scripts, fades in with them, `faded` kept, drag and page turn as before.
- By hand, on staging, after **Update** beside Picklets in Settings, Format: an iPad and an iPhone, and in Apple Books the thumbnail.

## Tried already

A throwaway page with a patched script and stylesheet, in headless Chromium, with a `faded 0.8` thumb and a label pinned to it. Without scripts both were hidden. With them both started unseen and had reached their own opacity when checked 0.7 seconds later, with the page still at its start. Dragging and springing back worked as before, printing hid both, and with reduced motion they were there at once.
