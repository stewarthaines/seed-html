# LCD game notation

Drafted 2026-12-29; the notation, the name `lcd` and the points under Decided agreed with the author the same day. A proposal for an extension that makes playable games in the style of 1980s LCD handhelds from one drawing and one code block, as the `puzzlescript` extension does for puzzles. The parser, engine and page exist as a prototype in `~/Projects/2026_peak-load/lcd/` and are not yet an extension. The notation below was tried on paper against three games: Peak Load (built by hand, `~/Projects/2026_peak-load`), a catching game and a juggling game. The blocks below are the ones the prototype reads.

## The idea

An LCD game has no free movement. Everything that can ever appear is a shape at a fixed place on the glass, and each shape is either on or off. So the drawing defines the places, and the text says only how things move between them and what happens when they meet.

Three parts, kept apart:

- **The drawing** (SVG): every shape in every place, named. The author's to edit by hand.
- **The definition** (an `lcd` code block): paths, timing and rules. The author's to edit as text.
- **The engine** (one script shipped by the extension): runs the rules and reports which shapes are on. A renderer shows them. The author never edits it.

The engine never knows how shapes are drawn, and a renderer never knows the rules. That is what lets an SVG renderer and a WebGL one be swapped.

## The drawing

SVG is the master format. An LCD shape has no shading of its own, only an outline that is dark or clear, so a renderer can work out shadows, ghosting and glare from the outline at any resolution. A PNG master would fix the resolution and need slicing by hand.

### Layers

Named for physical depth, front to back, because lighting depends on it.

| Layer      | What it is                               | Format                  |
| ---------- | ---------------------------------------- | ----------------------- |
| `case`     | body, bezel, hinge, buttons              | vector                  |
| `printed`  | colour printed on the front of the glass | vector                  |
| `lcd`      | the shapes that switch                   | vector, required        |
| `backdrop` | what sits behind the LCD                 | vector or a painted PNG |

In the file they are stacked `backdrop`, `printed`, `lcd`, `case`, bottom to top, so the drawing looks right in a drawing app. Printed colour is in front of the LCD on real glass, but dark shapes show through it, which looks the same; a renderer goes by the layer's name, not its position.

A fifth layer, `parts`, holds the originals of repeated shapes, off the side of the page where no reader sees them.

### Names

A shape in the `lcd` layer is named `thing-place` or `thing-place-pose`: `worker-a3`, `worker-a3-jump`, `robot-a3`. Names use lowercase letters and digits, with a hyphen only between the parts.

A place is a letter and a number: `a3` is row a, column 3. **Two things are together when they are at the same place name**, wherever their shapes are drawn. Peak Load draws a robot just in front of the worker, not on top, and both are at `a3`.

Counters and clocks have a number alone: `cell-1`, `miss-2`, `sun-7`. Score digits are `score-<place>-<bar>`, bars a to g. A shape that is only shown for a moment has the thing's name alone (`fitting`), or a place if it can happen in several (`splat-a2`).

Text in the `case` layer named `status` shows the game's messages, and `best` the best score, which replaces the number in whatever words are drawn ("Best 0"). A group named `rocker` tilts towards the direction pressed. All three are optional.

Buttons are shapes in the `case` layer named `press-left`, `press-right`, `press-up`, `press-down`, `press-jump` and `press-start`. The engine lays real, labelled buttons over them, so the drawing decides how they look and the controls stay usable by keyboard and screen reader.

### Rules for LCD shapes

- Plain filled paths, or groups of them. No strokes, gradients, filters or live text.
- No two shapes overlap, and neighbours keep a small gap, so edges and shadows stay clean.
- The colour used in the drawing doesn't matter; the renderer applies the ink.
- Repeated shapes may be clones (`<use>`) of an original in `parts`. Peak Load has 148 LCD shapes, 142 of them clones; the 64 of the worker walking or jumping come from three pictures. Redrawing an original changes every copy. Moving one may move every copy too, so redraw originals where they are.

### Drawing apps

Inkscape is the recommended app, because SVG is its own format: the file the author edits is the file the book uses. It keeps a label and an id for each object, and renaming in its Layers and Objects panel changes the label, so the extension should read `inkscape:label` first and `id` second. Figma, Illustrator and Affinity export SVG, and each export may change names, flatten layers or add suffixes to duplicates (general knowledge, not tested).

**Round trip through Inkscape 1.3.2, 2026-12-29.** Run from the command line on Peak Load's drawing, saved as both Inkscape SVG and plain SVG: every name, layer and clone survived, and Chrome drew the results pixel for pixel the same. Moving one clone kept its name. Duplicating a shape gave a second shape the same label, which the checker reports. Not yet tried: editing by hand in Inkscape's window.

## The definition

A fenced block, as Bricks and PuzzleScript use, because every text format in the catalog can carry one. Like a Bricks block it opens with a YAML header for settings, then has one item per line.

### Peak Load

````
``` lcd
---
title: Peak Load
picture: Images/peak-load.svg
misses: 3
over: Blackout. Press Start
pace: 800ms, 25 less each cell, 35 less each round, never under 280
---
PLAYER worker
walk     a0-a7, b0-b7, c0-c7, d0-d7
climb    a7 l1 b7, b0 l2 c0, c7 l3 d7
jump
start    a0
restart  c0 after a miss on c or d

MOVERS
robot    a6-a1, b1-b6                    chance 45%, gap 3, blocks
drone    d1-d6                           chance 45%, gap 3, blocks
drip     u2 v2 c2, u4 v4 c4, u6 v6 c6    chance 35%

COUNTERS
cell     1-4
rack     1-6    counts rounds

CLOCK
sun      1-7    over 180s, 15 less each round, never under 90, warns from 6

RULES
robot or drone passes worker jumping   score 1
robot or drone passes worker           miss, say "Mind out!"
drip meets worker                      miss, say "Mind out!"
worker reaches d0      show fitting for 900ms hiding worker, say "Charging up", score 5, add cell, clear movers, go to start
cell is full           score 20, show city in turn for 2800ms hiding worker and sun, say "The city is lit!", clear cell, next round, restart sun
sun ends               miss, show gas for 2000ms, say "The gas plant is running", restart sun, stay

OPENING
worker-a1 robot-a4 robot-b3 robot-b6 drip-v4 drip-u6 drone-d4 sun-4 cell-1 cell-2 rack-1
score-4-a score-4-b score-4-c score-4-d score-4-e score-4-f
```
````

How to read it:

- `a0-a7` is a run of neighbouring places; `a7 l1 b7` lists places one by one. A path is always in travelling order, so `a6-a1` moves left. `climb` lists the bottom place first.
- `chance` is how often a new one enters when it could. `gap` is how many places must be clear behind the last one on that path.
- `blocks` means the player can't walk through it.
- A rule is an event, then what happens, in the order written. When several rules fit one event, the first wins, which is why `passes worker jumping` comes before `passes worker`.
- A miss pauses for as long as its rule shows something, or else while the player blinks. The lost life lights at once, so `miss` comes before `show`.
- `hiding` names what goes dark while something is shown.
- `say` is the message shown during that pause. The settings `ready` and `over` replace the messages before and after a game ("Press Start" and "Game over. Press Start").
- Paths that end in the same row move together, and the rows take turns.
- Without a `gap`, a path holds one mover at a time.
- A miss clears all movers. Nothing else does, unless a rule says `clear movers`. `stay` keeps the player where they are; otherwise a miss sends them to `start` or `restart`.
- `OPENING` lists the shapes lit in the still picture, which is also the thumbnail and what a reader without scripts sees.

### The four ways to touch

This distinction is the most useful thing the two built games taught us.

- **meets**: they are now at the same place. For something that hits on arrival, like a drip.
- **passes**: the mover is at the player's place and its next move is due. For something that arrives, waits a beat as a warning, then acts. The robots do this, and it is what made Peak Load fair.
- **misses**: the mover's next move is due from a named place and the player isn't there (`jumper misses crew at a3 or a5`). For something to catch part-way along a path.
- **ends**: the mover's next move is due and it has no places left, and no `passes` or `misses` rule applied.

A player in mid-jump is not hit by a mover that `passes`. A `passes … jumping` rule only adds points for it.

### With and without

Any event at a place, and a clock's `ends`, can finish with `with plate` or `without plate`, where `plate` is a counter; `with` means at least one is lit. This was added after the first agent trial, where all three agents wanted a rule that depended on something. It covers carrying (`cook reaches a5 with plate`), switches, and places that only count sometimes.

`reaches` also takes several places (`reaches d1 or d3`) or a row (`reaches row d`).

### A catching game

Working title Windfall. Apples fall down three columns, and the player holds out a basket.

````
``` lcd
---
title: Windfall
picture: Images/windfall.svg
misses: 3
pace: 700ms, 30 less each round, never under 300
---
PLAYER picker
walk     a1-a3
start    a2

MOVERS
apple    s1 t1 u1 v1 a1, s2 t2 u2 v2 a2, s3 t3 u3 v3 a3    chance 40%, gap 2 overall

RULES
apple passes picker    score 1
apple ends             miss, show splat here for 1400ms
every 10 points        next round
```
````

What it needed that Peak Load didn't: `gap … overall`, counted across all the paths, because apples landing together in columns 1 and 3 can't both be caught; `show … here`; and rounds that come from points.

### A juggling game

Working title Three Plates. Each plate goes back and forth on its own arc, and the player has three stances, each putting the two hands in different places.

````
``` lcd
---
title: Three Plates
picture: Images/three-plates.svg
misses: 3
pace: 500ms, 20 less each round, never under 250
---
PLAYER juggler
walk     h1-h3
covers   h1: l1 r3, h2: l2 r2, h3: l3 r1
start    h2

MOVERS
plate    l1 p1-p9 r1, l2 q1-q7 r2, l3 m1-m5 r3    starts 2, 1 more each round

RULES
plate passes juggler   score 1, turn back
plate ends             miss, show smash here for 1400ms
every 20 points        next round
```
````

What it needed: `covers`, because one stance is in two places at once; `turn back`; and movers that are always present instead of entering by chance. `starts 2` is how many there are at first, never more than one on a path.

**It also showed that a juggling game can be written that nobody can play.** Two plates landing in the same step may need different stances. I counted this for whole cycles, trying every opening arrangement of three plates. With arcs of 10, 8 and 6 steps, as above, 48 of 384 openings never clash. With 9, 7 and 5, none of 280 do, and the best still clashes on about one landing step in ten. The count treats a step as one moment, so it is stricter than an engine that moves paths in turn. An author couldn't be expected to see this, so the engine has to choose a clean opening and the checker has to say when there isn't one. The prototype's engine does choose one, and is stricter: it also allows only one place of movement a step between landings. It doesn't yet tell the author when no opening works; the extra plate just never comes.

## Verdict on the notation

One language covers all three. Climbing, catching and juggling turn out to be the same thing: movers on paths, a player on places, and a rule for when they touch. The two new games needed five additions, and none is a special case for one game type. So a language is worth trying, in preference to a few fixed game types with settings.

This is weaker evidence than it looks. The catching and juggling games are my own and exist only on paper, and Lamp Oil doesn't count as a fourth because it shares nearly all its rules with Peak Load.

**Known limits.** These don't fit yet:

- The player looking different while carrying something. Carrying itself was added (see With and without), shown by a light in a fixed place.
- Two characters controlled separately.
- Shooting, or anything the player sends out.
- Movers that react to the player. Everything here follows a fixed path.

**No scripting inside the block.** A game that needs code should be its own script, as Peak Load is now.

## What the engine does without being asked

These took the most attempts to get right in Lamp Oil and Peak Load, so no author should have to ask for them or be able to leave them out by accident.

- Paths move in turn, not all at once, with a tick for each that has something on it.
- An early press is kept until the player lands. An early jump is kept for 350 ms, so a double tap doesn't jump twice.
- A jump lasts until whatever is in front has passed.
- A mover waits before a `passes` rule that costs a miss if the player arrived less than 500 ms ago.
- Nothing enters beside the player.
- Touches, sound, the best score, keyboard control and spoken status messages.

Still to decide: whether an author can change the sounds, and how.

## Checks

The page should tell the author, by name, about:

- a place the definition uses that has no shape, and a shape the definition never uses
- two shapes with the same name, which is easy to do by duplicating in a drawing app
- an LCD shape with a gradient, filter or live text
- a rule naming something that isn't defined, with its line number

These need more than reading the text, and could be a separate script, as `extensions/puzzlescript/check-levels.mjs` is:

- overlapping shapes (Peak Load's `overlap.mjs` does this in Chrome)
- landings that can't all be reached
- a simulated player, to report misses per minute at a given reaction time

A missing shape is reported, never replaced with an invented one.

## Fitting the extension system

Follows `docs/EXTENSIONS.md` and the PuzzleScript extension.

- The transform reads the SVG with `ctx.readManifestText`, checks it against the definition, and writes the drawing into the page with the opening shapes on, plus the definition as JSON for the engine. All parsing and error reporting happens in SEED.html; the book carries only the result.
- With scripts off the page is the opening picture.
- One game per page. A fixed-layout page is the intended home, since paginated reflowable books can't claim drags.
- A block naming a game in another chapter, as PuzzleScript levels do, isn't needed yet.

## Renderers

**SVG first.** Each named shape gets a class when it is on. It is what both games use now.

**WebGL later**, as a stretch goal, once the definition is settled. Because no shapes overlap, the whole LCD layer fits in two images: one says how much of each pixel is covered, the other says which shape it belongs to. The engine then sends one darkness value per shape. Peak Load's 148 shapes fit in the 255 numbers one colour channel allows with 0 kept for empty; a bigger game would use two channels. From those a shader can draw shadows on the backdrop, faint ghosts of unlit shapes, slow fades, and glare.

What `process/APPLE_BOOKS_BEHAVIOUR.md` already settles:

- WebGL runs in Books, thumbnails included. WebGL 2 needs iOS 15.
- In fixed layout, images gave real pixels to WebGL on iPadOS 18.7, iOS 16.7 and macOS 13, so a painted PNG backdrop is possible. In reflowable books they came out blank, with a known workaround.
- The two images should be made from the SVG when the page opens, at `devicePixelRatio × visualViewport.scale`, so they stay sharp under Books' page zoom.
- The SVG stays until WebGL has drawn. Hold the opening picture 250 ms for the thumbnail. Do nothing while hidden.
- Books may run at 30 frames a second. The games' fastest step is 280 ms, so only fades are affected.

Not known: anything about the iPhone Duo, and whether Books lets a page read the phone's tilt to move the light. Dragging is the alternative.

## Order of work

1. This note.
2. Export Peak Load's drawing as a layered, named SVG (done: `drawing/peak-load.svg` in its project, with `check-drawing.mjs`). Edit it by hand in Inkscape, save, and check that names, layers and clones survive. If they don't, the naming rules change before any code depends on them.
3. Write the parser and engine, and rebuild Peak Load from the block above (prototype done 2026-12-29, see below).
4. Package it as an extension and draw Windfall as the first game with new art.
5. Three Plates, then the WebGL renderer.

## Prototype results (2026-12-29)

In `~/Projects/2026_peak-load/lcd/`: `parse.js` (block to object, problems by line), `engine.js` (rules, no DOM), `drawing.js` (prepares the SVG), `player.js` and `lcd.css` (the page), `page.mjs` (builds a page from a block and a drawing), and the three games in `games/`.

- **The block plays the same as the hand-written game.** Both were run with the same random numbers and presses, and matched in shapes lit, score, speed, messages and sounds on every one of 578,201 frames, up to round 22. Four faults put into the engine on purpose were each caught.
- **The drawing and the block agree**: the 148 names in the drawing are the ones the block needs.
- **Windfall and Three Plates run** as text only, with no art. A simulated good player never misses in either and an idle one loses both.
- In Chrome the built page matches the checked drawing pixel for pixel; the opening, touch, keyboard, sound switch and best score work. Not tried in Books, READ.html or on a device.

The book version, "Peak Load (block version)" 0.1.0, is a valid EPUB and is on the author's pod beside the original, and the author has played it on a device and found it good.

Since then, in phase 1 of `LCD_GAME_EXTENSION.md`, the notation gained `misses`, `clear movers`, `reaches` lists and rows, and `with`/`without`. The 578,201 frames still match. Five games written by agents are in `lcd/games/trial/`.

## Decided (author, 2026-12-29)

1. The notation reads well enough to go ahead with. The author may write it by hand.
2. The block is called `lcd`.
3. The drawing lives in the book's images, and the book carrying it twice is fine.
4. A best score lost when a book is deleted and re-imported is acceptable, with no message about it.
