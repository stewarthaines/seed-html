# Pitch Pipe — a fixed-layout EPUB for finding choir starting notes

Status: built and confirmed in Apple Books on an iPhone and in Lis-a on an Android tablet, 2026-12-07. SEED.html project "Pitch Pipe" (workspace-1e434a35-4821-4a14-8e15-2c55def86c52), edited over the seed-bridge.

## Purpose

A choir leader gives each part its starting note, one part after another, from a phone or iPad on a music stand. The book is a plain pitch pipe: each touch sounds a note, nothing is stored or sequenced. Saved sets, chords and per-piece starting notes were considered and left out.

## Agreed design

- **Sound while held.** A note sounds while the finger is down and stops on release. It must also stop on pointercancel, lostpointercapture and when the page is hidden, so a note can never stick.
- **One note at a time.** A second touch replaces the sounding note.
- **Reed-like tone**, close to a real pitch pipe (oscillators with overtones, not a pure sine). Other timbres are for later.
- **Tuning fixed at A = 440 Hz**, equal temperament.
- **Thirteen notes, C to C**, in both layouts: the octave's C and the C above each have their own place.
- **Octave up/down buttons** move the thirteen notes. Opens on C4–C5; range C2–C3 to C5–C6; the last octave used is remembered (localStorage) and restored on reopening.
- **Labels**: letter names with sharps (C, C♯, D … B, C), and the current octave shown beside the buttons, e.g. "C4–C5".
- **Two layouts on one page**, with a control that switches between them, so a stray swipe cannot leave the instrument mid-rehearsal.
- **Keyboard layout**: a piano-style octave of 13 keys.
- **Circle layout**: the face of the author's pitch pipe — the low C and high C side by side at the top, pitch rising clockwise, so C♯ is just right of the low C. Other circular arrangements (circle of fifths, other orientations) may be explored later.
- **Look**: flat and graphic, large letters, high contrast for arm's length; the held note lights up. Follows the system dark-mode setting.

## Settings page (agreed and built 2026-12-07)

- **A second page, reached by a sideways swipe**, with no sign of it on the instrument page: the settings are set once to suit a choir and rarely changed.
- **Tone**: Reed (default), Soft organ, Bright reed. A pure sine and a piano-like tone were left out (the piano's fade fights sound-while-held).
- **A**: 440 Hz (default) or 442 Hz; no fine adjustment and no 415.
- **Octave starts on**: C (default) to B, white notes only, so the keyboard never starts on half a black key. The thirteen notes run from the start note to its octave on both layouts; on the circle the start note and its octave sit at the top. Octave buttons still move by whole octaves; the label follows the start note ("G3–G4"). This replaced the idea of a layouts setting; the Keyboard/Circle switch stays on the instrument page.
- Settings live in localStorage and the instrument page picks them up when it is shown again (visibilitychange, pageshow, storage). Note names are bold on both layouts.

## Thumbnails (built 2026-12-07)

- **Books takes each page's thumbnail once and keeps it.** The author has never seen one updated; the picture is taken at import, when a re-imported book's storage is empty, so it would show the defaults for good.
- **So both pages open in a resting state that shows no setting**, hold it 250 ms after the first draw (the hold the Bricks pages use), then fade to the saved settings over 250 ms. Instrument page: the Keyboard/Circle switch with neither chosen, no octave label, and in the instrument's place an emblem of the keyboard's outline and the circle's at their own sizes and places, so whichever layout is chosen grows out of it. Settings page: no choice pressed.
- A press during the hold ends it at once, and the press then works as usual. The resting containers carry `aria-busy`. Reduced motion drops the fades.

## Platform

- **Target**: Apple Books on iPhone and iPad, portrait only.
- **Page shape 600×1100, phone shaped** (revised 2026-12-07 from the first 2:3 compromise): the use is a phone, or a phone-shaped split screen on a tablet. The author chose 1100 over a taller 9:19.5 page (600×1300) for now, being familiar with an older phone. The CSS takes the height from the viewport, so changing it needs no stylesheet edit. `rendition:spread none` and `rendition:orientation portrait` set in the app.
- **Books shows FXL pages full screen**, so the page pads itself: 88px at the top keeps the title and controls below the status bar, 56px at the bottom keeps the instrument above the home bar. The instrument sits at the bottom edge for reach; controls are 68px (about 44pt on a 390pt-wide phone).
- **What the FXL probe and canvas work already established** (process/FXL_PROBE.md, process/APPLE_BOOKS_BEHAVIOUR.md): Books runs classic scripts in FXL, Pointer Events work with `touch-action: none`, localStorage persists. Module script tags do not run in Books; use a classic script. Books lays out the next page before it is measured, so size from CSS boxes, not measurements at load (less relevant for a one-page book, still worth following).

## Found on the device (iPhone, Apple Books, 2026-12-07)

- **Sideways slide during a held note turns the page.** Acceptable in context: the book is one page.
- **Every note lagged, not only the first.** iOS lets a silent AudioContext's output sleep between notes. Fixed by an inaudible keep-awake tone (oscillator through gain 0.00001, about -100 dB) started with the first note and left running, plus `latencyHint: 'interactive'`. Notes now feel immediate. The first note after opening still waits on the user gesture that starts audio; the author finds that acceptable.
- **Volume**: nothing to be done; follows the device.
- **The ringer switch mutes Web Audio**: acceptable.

## To verify on a device

- Confirmed on iPhone 2026-12-07: a held note is not cut short by small finger movement; a deliberate sideways slide turns the page (accepted).
- The AudioContext can only start on a user gesture: how long the first note takes to sound, and whether it needs a resume on every return to the page.
- ~~`prefers-color-scheme` inside a Books FXL page follows the system setting.~~ Confirmed on iPhone 2026-12-07: the page goes dark with system dark mode. Books has no theme or dark-mode control for FXL, so the system setting is the only switch.
- Confirmed on iPhone 2026-12-07: double-tap zoom is blocked by cancelling touchend on the instrument's buttons and on the second of a quick pair of blank-space taps; a single blank tap still toggles Books' chrome. Cancelling every touchend had blocked the chrome toggle.
- Books' chrome, measured on iPhone 2026-12-07 (page fitted to height, about 0.61 pt per page px): top toolbar to about 64 pt, page-number badge ("1 of 2") to about 109 pt at top right, bottom bar from about 50 pt above the bottom. Page padding set to 190 px top, 96 px bottom to clear all of it.
- Confirmed on iPhone 2026-12-07: the resting state lands in both thumbnails and the 250 ms hold reads as deliberate. Also confirmed: settings reach the instrument page, non-C start notes on both layouts, the three tones and the hold-to-preview buttons.
- Lis-a on an Android tablet, 2026-12-07: both pages work, but settings changed on page 2 do not reach page 1. Lis-a has localStorage off (process/FXL_APP_BASELINE.md), and the script stored settings there. Fixed the same day and confirmed in Lis-a and iPhone Books: settings now live in IndexedDB (no localStorage at all, so settings saved before reset once), each save is announced on a BroadcastChannel because Lis-a may keep page 1 running, and page 1 re-reads the store when shown. The resting hold now also waits for the first read.
- The tone is audible over a rehearsing choir through a phone speaker; the overtone recipe may need tuning for small speakers.
- Volume follows the device volume and the ringer switch behaviour is acceptable (Web Audio on iOS is muted by the silent switch unless the audio session category changes, which a book cannot do).

## Open for later

- Other timbres; adjustable A (442, 415); other circle arrangements; accessibility of press-and-hold under VoiceOver (a held note is hard to perform with VoiceOver gestures — needs its own design).
