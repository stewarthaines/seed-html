# LCD game extension: plan

Status: plan for the author's review, 2026-12-29. Reviewed by Fable the same day and revised; what changed is at the end. The notation and the prototype it builds on are in `process/LCD_GAME_NOTATION.md`; the author has played the prototype book and approved it.

## Goal

An extension, `lcd`, that turns an `lcd` block and one SVG drawing into a playable LCD game on a fixed-layout page. An agent given the extension's `SYNTAX.md` and tools should be able to go from "make me a game about X" to a finished, checked, playable game, with the author needed only to approve writes and to judge whether it is fun.

**Done means an agent has done it.** The extension is finished when an agent that has never seen this project makes two games from `SYNTAX.md` alone (see the agent trial), not when the code works.

## What stands between an agent and a game today

1. **The notation runs out sooner than it looks.** Fable tried two ideas that aren't in the notes. Bouncing people from a burning building to an ambulance couldn't be written at all. A hedgehog crossing a road parsed first time and was worthless: pressing up without looking scored 4,285 in ten minutes with no misses. See Changes to the notation.
2. **The drawing is most of the work.** The block is about 40 lines. Peak Load's drawing is 148 named shapes. An agent writing those by hand will misname, misplace and overlap them.
3. **An agent can't tell whether a game is any good.** It can be valid and still be unplayable, trivial, or have a rule that never happens.
4. **An agent isn't shown the syntax.** `seed_get_project_setup` returns the `SYNTAX.md` of the book's text transform only. Notes belonging to a DOM-transform extension are installed in the book but nothing points to them. This already affects Bricks and score-player.
5. **A bridge-only agent can't create an SVG.** `seed_write_file` changes existing files, and `seed_add_media` needs a file on disk in an allowed folder.

Item 1 comes first, because everything else is built on the notation. Items 2 and 3 need tools, not more documentation. Item 4 is a small bridge change. Item 5 is a limit to accept for now (see Who can use it).

## Changes to the notation

Three additions, all needed by ordinary games:

- **A miss part-way along a path**: `jumper misses crew at a3 or a5`. It happens when the mover's next move is due from that place and the player isn't there. Today only the end of a path can catch a player out.
- **Showing something without emptying the board.** Today every pause clears all movers, which is what made the road crossing trivial: the road was empty again after each success. With the `show` taken out, the same blind player lost in about 10 seconds. So only a miss will clear the board by itself, and `clear movers` does it on purpose. Peak Load's two success rules gain `clear movers`, and must still match the original frame by frame.
- **Reaching any of several places**: `reaches d1 or d3`, and `reaches row d`.

Added after the first trial: `with` and `without` a counter, which covers carrying.

Left as stated limits until a trial shows they matter: lighting the particular place that was reached, since counters fill in order; anything but pace getting harder with each round; winning; two characters; shooting.

**Blocks that parse and shouldn't.** Each becomes a problem with its line number:

- no rule that can cause a miss, so nobody can lose
- a counter that refills itself when full (`bin is full  clear bin, add bin` on a counter of 1), which hangs the page
- a pace that can ease down to 0 because it has no `never under`, which hangs the page or uses up every life at once
- a run too long to be real (`a1-a99999999`), which hangs the parser
- `misses` of 0 or a fraction, two rules for the same event, `gap` together with `starts`, and `OPENING` names the game doesn't have
- a drawing with no score digits for a game that scores, which leaves the score at 0
- a `#` inside a message, which is taken for a comment (a bug to fix, not to report)

The engine also stops after a fixed number of actions in one moment, in case the checks miss one.

**Messages that teach.** `Can't read "lose a life"` has to list what can go there. Every problem gets a line number, and near misses such as `CLOCKS` or a two-letter row say what was probably meant.

## The parts

In `extensions/lcd/`, moved from `~/Projects/2026_peak-load/lcd/`:

| File                   | Runs in                      | Does                                         |
| ---------------------- | ---------------------------- | -------------------------------------------- |
| `parse.js`             | transform, tools             | block to definition, problems by line        |
| `drawing.js`           | transform, tools             | checks and prepares the SVG                  |
| `engine.js`            | page, transform, tools       | the rules, no DOM                            |
| `transformLcd.js`      | transform                    | puts the game or its problems in the page    |
| `player.js`, `lcd.css` | page                         | draws, listens, sounds, keeps the best score |
| `SYNTAX.md`            | read by agents and authors   | everything needed to make a game             |
| `check-game.mjs`       | an agent's or author's shell | checks, simple simulated players, pictures   |
| `make-drawing.mjs`     | an agent's or author's shell | a first drawing from a small kit             |

`extension.json`: category `code-blocks`, stage `blocks`, `enhances: ".lcd-game"`, `parse.js`, `drawing.js` and `engine.js` as `scripts`, `engine.js`, `player.js` and `lcd.css` as `assets`. One generator inserts a sample block. The sample's drawing ships as an asset, so a new user has something that plays. `transformLcd.js` opens with a comment stating what it reads and writes; without one, agents must read the whole script before they may write a chapter.

## Changes the prototype needs

- **Scoped to its page.** Every manifest script and stylesheet reaches every chapter, and `lcd.css` currently styles `html` and `body`. The transform puts a class on the game's page and the rules hang off it.
- **Any page size.** The drawing scales to the book's fixed-layout page. The rocker's tilt point and button positions assume a scale of 1 today.
- **The preview reuses its window**, so `player.js` must set up again on a new page and stop the old game's loop and listeners.
- **Idle until asked.** Books runs pages before they are shown, and photographs them for thumbnails without saying so. The page changes nothing until a press, as now, which covers both. It should also pause when hidden.
- **Safe drawings.** The transform drops `script`, `foreignObject`, event attributes and external references from the SVG, and prefixes its ids so they can't collide with the page's.
- **No opening that can be juggled** is reported to the author, where today a plate silently never comes.
- **Button names in the book's language**, through settings in the header (`left: Links`), since they are read aloud.
- **Problems in the page.** A block with problems becomes a list of them in place of the game, each with its line number or shape name, so the author sees them in the preview and an agent reads them in the rendered XHTML.

Overlapping shapes are left to `check-game.mjs`. Checking in the transform would have to fit in its 3 s limit and would differ between browsers.

Fixed-layout books only at first, as Bricks does. In a reflowable book the block becomes the still picture with a note.

## make-drawing.mjs: a first drawing from a small kit

The parser already knows every shape a game needs. Most are the same few pictures repeated at regular places. So an agent supplies only what can't be worked out:

- **pictures**: one SVG path for each thing and pose (`worker`, `worker-jump`, `robot`), drawn around 0,0
- **places**: where each row and column is, plus any odd ones by name
- **offsets**: how far each thing stands from the centre of its place, and which way it faces in each row
- **scenery**: SVG for `printed`, `backdrop` and `case`

`make-drawing.mjs game.lcd --starter` writes an empty kit listing exactly the pictures and places that block needs, so the agent fills in a form and doesn't learn a second format from prose.

The tool writes the layered SVG with every required name, using linked copies of the originals, a standard case, seven-bar score digits, and a rocker, jump, start and sound button as the game needs. The author has approved its making up that content, only when it is run and only for a drawing that doesn't exist yet. It refuses to overwrite an existing drawing. It reports overlaps and gives the shapes and distances, so the agent can move them.

Peak Load is the test: a kit of about 15 pictures should reproduce its 148 shapes.

After that the drawing is an ordinary file, edited in Inkscape or as text. The kit is a start, not a source to keep.

## check-game.mjs: can it be played, and is it worth playing?

`node check-game.mjs game.lcd [drawing.svg] [--pictures folder]`

The drawing is optional, so an agent can get the rules right before drawing anything.

1. **Everything the parser and transform report**, plus overlapping shapes and shapes off the page.
2. **Three simple players**, over many seeded games: one that does nothing, one that presses at random, and one that looks a single step ahead. For each: how long it lasts, points a minute, and which rules never happened. These are enough to catch a game nobody can lose, one that can be won blind, one that can't be survived, and rules that never fire. Fable found both of its bad games with less.
3. **Two pictures**, all shapes lit and the opening, for an agent that can look at images. Only a picture shows that a robot looks like a toaster.

A player that plans further ahead is left out until a trial shows these are too weak. The report says what it can't judge: whether the game is fun. The agent is told to ask the author to play it.

The rules and players need only Node. Overlaps and pictures need a browser, taken from the repo's Playwright.

## SYNTAX.md

Written for an agent, tested on agents. Most of the space goes to the limits, the ways to touch and what the engine does by itself, which is where Fable had to guess. In this order:

1. **What an LCD game is**, and what it can't do: no free movement, nothing overlaps, everything is a named place. With the known limits (two characters, shooting), so an agent picks an idea that fits.
2. **How to make one**, as steps: choose a pattern, write the block, write the kit, make the drawing, check, look, adjust, put it in the book, ask the author to play.
3. **A complete small game**: Windfall's block and kit, whole and working.
4. **The block**: every section, setting, event and action, with exact spellings and what each does.
5. **The ways to touch** (meets, passes, misses, ends), with how to choose, including that stepping onto a mover counts as meeting it. This is the least guessable part.
6. **The drawing**: layers, names, buttons, rules for LCD shapes.
7. **Three patterns**: climb and dodge, catch, juggle. Each as a skeleton to change.
8. **What makes it fair and fun**, from the two built games: warn before a hit, never hit what the player can't see coming, ease the pace after a success, a clock to stop waiting being the best plan, pace numbers that worked.
9. **What the engine already does**, so nobody tries to write it, including when the board is cleared.
10. **Problem messages** and what to do about each.

Every example in it is run by a test, so the document can't drift from the parser.

**Showing it to agents.** `seed_get_project_setup` gains a list of the `SYNTAX.md` files belonging to the book's installed extensions, by path. The agent reads the ones it needs with `seed_read_file`. It lists paths and not text, so a book with six extensions doesn't flood the reply. No recipe for now: recipes are for kinds of book made from several extensions, and this is one extension.

## Who can use it

- **An agent with a shell and a copy of the seed-html repo**: everything. This is the case the goal is judged on.
- **An agent with a shell and no repo**: the block and the drawing by hand, but not the tools. `SYNTAX.md` travels in every book and the tools don't, so it must say where they are. Putting them in the `seed-html` npm package closes this gap later (Decided, 2).
- **A bridge-only agent**: can write and change blocks, and edit a drawing already in the book, including the sample. It can't create a new drawing or run the checks beyond what the transform reports.
- **An author by hand**: the sample, Inkscape and the preview.

Letting a bridge-only agent create an SVG would be a change to what the bridge permits, and isn't proposed here.

## The agent trials

A fresh agent gets the folder and one sentence. It isn't told about this plan, the notation note or Peak Load.

- **Rules only, early.** Three agents each write a block for a different kind of game, using a draft of the block's half of `SYNTAX.md` and `check-game.mjs`. This is cheap, and it is what found the problems above. It decides what the notation gains next: if agents keep reaching for carrying, it is added before anything is built on top.
- **Whole games, late.** One catching game on a new theme, close to a pattern in `SYNTAX.md`, and one game of the agent's own design that is close to none. Each goes all the way to a book.

For each: did it pass the checks, how many rounds did it take, what did it get wrong, and is it playable when the author tries it? Each mistake is fixed in the parser's messages first, in the tools second and in the prose last, and then a new agent tries. The late trial passes when both games are made with nothing but `SYNTAX.md` and the tools.

## Phases

1. **The notation, tested on agents.** In the prototype's folder: the three additions, the missing checks, the better messages, `check-game.mjs` without pictures, and a draft of the block's half of `SYNTAX.md`. Then the rules-only trial, repeated until its blocks are good games. _Ends with: a notation worth building on._
2. **The extension**, on the branch `lcd-extension`. Move the code, make the changes above, the sample, unit tests, the known-scripts list, catalog and README. The frame-by-frame comparison comes too, with the hand-written rules as a test fixture. _Try: Peak Load rebuilt in SEED.html, then the preview, READ.html and Books on a phone._
3. **The drawing tool, pictures, the rest of SYNTAX.md and the bridge change.** Peak Load and Windfall made from kits.
4. **The whole-game trial**, repeated until it passes.
5. Later: WebGL renderer, a player that plans ahead, authors' own sounds.

`npm run validate` passes before each merge.

## Risks

- **The three simple players may be too weak** for games with a distant goal, such as Peak Load, where random and one-step play may never reach the top. The report then says which rules were never reached, and doesn't guess at difficulty.
- **SVGs from Inkscape in a book**: tried 2026-12-29, both of its formats pass `@likecoin/epubcheck-ts` with no errors or warnings. Not tried in the original Java epubcheck.
- **A game can pass every check and be dull.** Only the author can say.
- **Scripts in received books**: a game's scripts are on the known list, so a reader isn't asked about them. That makes the engine part of the trusted code; it takes data, never code, from the block.

## Phase 1 results (2026-12-29)

Done in `~/Projects/2026_peak-load/lcd/`: the additions, the checks and messages, `check-game.mjs` for the rules alone, and the block's half of `SYNTAX.md`. 37 tests pass, and Peak Load still matches the hand-written game on all 578,201 frames.

Two rounds of the rules-only trial, five new agents (two of them on a smaller model), each given one sentence and only `SYNTAX.md` and the checker. All five produced a complete game that reads correctly and has no checker warnings. No person has played any of them.

| Game                    | Round | Checker runs | Kind                                         |
| ----------------------- | ----- | ------------ | -------------------------------------------- |
| Service! (kitchen)      | 1     | 16           | catch along a path, two rows of hands, clock |
| Last Light (beekeeper)  | 1     | 14           | catch, dodge and jump, clock                 |
| Night Turn (signal box) | 1     | 38           | be in the right place, jump                  |
| Storm Camp (campsite)   | 2     | 3            | carry, dodge, guard a place, clock           |
| Night Porter (hospital) | 2     | 12           | carry between floors, jump, clock            |

What the trials changed:

- **`with` and `without`.** Every agent in round 1 wanted a rule that depended on something. Both in round 2 used it unprompted, for carrying.
- **A jump clears what `passes` by itself.** The guide said so and the engine didn't.
- **The checker says which rule cost the lives**, and gives the range over its games. Two agents had run many variants to find that out.
- **The checker's careful player walks further ahead.** It condemned a fair game five places wide, so the agent shrank it. With the gap widened to 5, that board now passes with no careful player ever losing.
- **The guide answers what they guessed**, such as what a miss leaves alone.

Still wanted by agents and left as limits: hazards that grow with rounds, movers that turn round or vary, lighting the particular place that was reached.

## Phase 2 results (2026-12-29)

On the branch `lcd-extension`: `extensions/lcd/` as in The parts, less `make-drawing.mjs` and the checker's pictures (phase 3). Every item under Changes the prototype needs is done. `SYNTAX.md` has a short section on the drawing, to be replaced in phase 3.

- The sample is Peak Load for now, since it is the game that has a drawing. Windfall may replace it in phase 3.
- The frame-by-frame comparison is a unit test, on fewer games than the prototype's so that it stays quick.
- Tried in Chrome on the built app: a new book, the extension added from Settings, the sample inserted and played in the preview, mistakes listed and fixed, the book packaged, valid by epubcheck-ts, and played in READ.html. Not yet tried in Books or on a device.
- Validation found one thing the prototype had missed: `direction` isn't allowed in an EPUB stylesheet, so the game carries `dir="ltr"` instead.

## Phase 3 results (2026-12-29)

`make-drawing.mjs`, the drawing half of the checker (`check-drawing.mjs`), the rest of `SYNTAX.md` and the bridge change.

- **Peak Load from a kit of 18 pictures is the drawing it was before**: all 148 shapes, by outline, position and direction. A unit test keeps it so. Its scenery isn't in the kit.
- **Windfall has a first drawing**, from four pictures. It is a test of the tool, not yet a second sample.
- The checker runs the extension's own transform in the browser, so it says of a drawing what the book would, and adds overlaps with their size, shapes off the page or behind the case, and gradients or text in shapes. It writes two pictures.
- The transform now also reports missing buttons. Without that, a drawing with no jump button would have made a game that couldn't be played by touch.
- `seed_get_project_setup` returns `syntaxFiles`, the paths of the notes of the extensions a book uses. Notes of an installed extension that is switched off aren't listed.
- Problem messages have a short table in the drawing section instead of a section of their own; the block's messages already say what to do.

## Phase 4 results, first round (2026-12-29)

Two new agents, each with a short brief, `SYNTAX.md` and the tools, and told not to read anything else. Both finished a whole game, artwork included, without help. Packaging into a book was done for them, so that step is untested.

| Game        | Kind                                                                                                    | Checker runs                           | Art rounds |
| ----------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------- |
| Harbour Cat | catch, where fish bounce off umbrellas to one side or the other; carry them home to kittens; jump crabs | 12                                     | 3          |
| Cat Nap     | stealth: steal cheese while a cat sleeps, hide when it looks                                            | 7, and 11 on a test of `gap … overall` | 3          |

Neither has checker problems or warnings. Both books pass epubcheck-ts, and start, move, miss and show messages in Chrome. Cat Nap is a kind of game the notation wasn't designed for: `covers` makes the zones the cat can see. Whether either is fun is for the author to say.

What it changed:

- **The guide** gained two patterns, "Which way will it go?" and "Hide", both from these games, and the answers to what the agents had to work out: shared and repeated places in paths, when a gap lets the next one in, where `show … here` is, what stays lit during a miss, how places between given ones are spaced, overlapping parts of a picture being holes.
- **The kit's starter** says where each thing is drawn. A general picture made unneeded by closer ones is no longer an error, and an unknown name is answered with the names the game has.
- **The checker** shows how often each rule happened, and takes `--games`.
- **A bug**: a shape shown `here` where a mover meets a player on a ladder wasn't asked for in the drawing.

Still wanted and left as limits: scoring by how many are carried, a different last message for each way of losing, a counter that starts lit.

## Decided (author, 2026-12-29)

1. `make-drawing.mjs` may supply a standard case, score digits and buttons, only when it is run and never over an existing drawing.
2. The tools go in the `seed-html` npm package after the whole-game trial passes, not before.
3. Fixed-layout books only at first.

## What the review changed (2026-12-29)

Fable read the plan and the code, and wrote and ran two games of its own. I re-ran its main findings: the road crossing with and without the pause, the counter hang, the pace reaching 0, the missing-miss check, the `#` bug and the 3 s limit all held.

- The notation is now tested on agents first. The draft left that until after the extension and tools were built.
- Three additions to the notation and a list of checks came from its games.
- My example of an endless rule, scoring 10 every 10 points, was wrong: the score stops at 9999. The counter and pace cases replace it.
- Cut: the player that plans ahead, a picture for each rule, the overlap check in the transform, and the recipe.
- Corrected: the transform's limit is 3 s, not 5, and the tools don't reach an agent outside the repo.
