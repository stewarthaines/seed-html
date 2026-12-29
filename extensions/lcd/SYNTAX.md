# LCD games: how to make one

An `lcd` block and a drawing make a game in the style of the 1980s pocket LCD games. The block holds the rules; the drawing is an SVG among the book's images. The rules can be written, checked and tuned before anything is drawn.

The game fills one page of a **fixed-layout** book. A page holds one game, and it covers everything else on the page, so a heading above the block names the chapter without being seen.

Two tools do the work the steps below describe: `check-game.mjs` and `make-drawing.mjs`. They are in `extensions/lcd/` of https://github.com/stewarthaines/seed-html, not in the book, and need the other files of that folder beside them. They run in Node. Looking at a drawing also needs Playwright, which that repository installs.

## What an LCD game is

Nothing moves. Everything that can ever appear is a shape fixed at one place on the glass, and it is either lit or dark. "Moving" is one shape going dark as the next lights. So a game is a set of **named places**, and rules for what is lit where.

A place is one letter and a number: `a3` is row a, column 3. The letters are only names; you decide where each place is on the glass. **Two things touch when they are at the same place name.**

There is one player, moved with left, right, up, down and jump. Everything else is a **mover**, which follows a fixed path at a steady beat.

Pick an idea that fits. These can't be done:

- the player looking different while holding something. Carrying itself works: see "With and without". Nor can a rule ask how many are held, only whether any are
- two players, or two things the player controls
- shooting, throwing or dropping anything
- movers that chase, turn or react to the player, or that change path. But several paths that begin alike look like one that hasn't decided yet: see "Which way will it go?"
- lighting up the particular place that was reached: counters fill in order
- winning. Games go on, getting faster, until the misses run out
- anything but speed getting harder

## Steps

1. Choose a pattern below that is close to your idea.
2. Write the block to a file, such as `game.lcd`, without the ``` fence lines.
3. Run `node check-game.mjs game.lcd`. Fix every problem, then act on the warnings.
4. Read the table of simulated players, and adjust. See "What makes it fair, and worth playing".
5. Run `node make-drawing.mjs game.lcd --starter`. It writes `game.kit.json`, a form listing every picture and position the game needs. Fill it in. See "The kit".
6. Run `node make-drawing.mjs game.lcd`. It writes the drawing, `game.svg`, with a case and buttons.
7. Run `node check-game.mjs game.lcd game.svg --pictures .` and fix what it lists. Then **look at both pictures**, `game-opening.png` and `game-all.png`: does each thing look like what it is, at that size?
8. Correct the kit, move the old `game.svg` away, and make it again, until it looks right. After that, edit the drawing itself; the kit has done its job.
9. Put the drawing among the book's images, under the name in the block's `picture:` setting, and the block in a chapter, inside a fence marked `lcd`. Set the book's page to the drawing's size. Mistakes in the block or the drawing are listed on the page in place of the game.
10. Ask a person to play it. The checker can't tell whether it is fun.

## A complete game

Apples fall down three columns, and the player holds out a basket.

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

Each apple falls through four places above a column and arrives at `a1`, `a2` or `a3`, where the picker can stand. If the picker is there when its next move comes, it is caught. If not, it has no places left, so it `ends`.

## The block

Settings between `---` lines, then sections in capitals. One item to a line. Spaces between words can be as wide as you like. `#` after a space starts a comment. Names of things are two or more lowercase letters, with no digits or hyphens.

### Settings

- `title`, and `picture`, the drawing's place in the book.
- `misses`: how many end the game. 3 is usual.
- `pace`: the time of one step, and how it shortens: `800ms, 25 less each cell, 35 less each round, never under 280`. `cell` there is a counter. `never under` is required if anything makes it less.
- `ready` and `over`: the messages before and after a game. Without them, "Press Start" and "Game over. Press Start".
- `left`, `right`, `up`, `down`, `jump`, `start`, `sound`: what the buttons are called when read aloud, for a book that isn't in English: `left: Links`. `sound on` and `sound off` are the words shown on the sound button.

### PLAYER name

- `walk a0-a7, b0-b7`: places in order from left to right. `a0-a7` is a run; places can also be listed, `a0 a1 a2`. The left and right buttons move along these. The end of a walk stops the player.
- `climb a7 l1 b7, b0 l2 c0`: places in order from the bottom up, for the up and down buttons. For a grid, where the player can go up from every column, give a climb for each column.
- `jump`: gives the player a jump, straight up. A mover that would cost a `miss` as it `passes` goes underneath instead; add a `passes … jumping` rule to give points for it. If what it does isn't a `miss`, such as stealing what is carried, a jump clears it only if there is a `passes … jumping` rule above. It doesn't help with one that `meets`. There is a whole step to press it in, from when the mover arrives. The player can jump only from places on a `walk`.
- `start a0`
- `restart c0 after a miss on c or d`: where the player goes after a miss on those rows. Without it, to `start`.
- `covers h1: l1 r3, h2: l2 r2`: standing at `h1` counts as being at `l1` and at `r3` as well as at `h1`. For a player whose hands, or net, are in several places. Several places can cover the same one, which makes zones: see "Hide".

### MOVERS

`robot  a6-a1, b1-b6  chance 45%, gap 3, blocks`

First the paths, each a list of places in travelling order, with commas between paths. A path can come back to a place (`z1 z2 z1`), and paths can share places. Each time, one of a mover's paths is chosen by luck. Then:

- `chance 45%`: how likely a new one is to enter, each step that it could, on each path separately.
- `gap 3`: a new one enters only when the last on that path is at least 3 places in. Without `gap`, a path holds one at a time.
- `gap 2 overall`: the same, counted across all of this mover's paths. The chance is then shared by all the paths. Use it when two arriving together couldn't both be dealt with. It spaces out when they enter, not when they arrive, so on paths of different lengths two can still arrive together. One that has left no longer counts, and the next can enter on that same step; so with a gap as long as the longest path, and `chance 100%`, there is always exactly one.
- `blocks`: the player can't walk through it, and has to jump and let it go under. Without `blocks`, a player who is quick can walk past a mover that `passes`, between its arriving and its moving on.
Different movers can use the same place. They don't affect each other, and each has its own shape there, drawn side by side.

- `starts 2`, in place of a chance: that many are always there, at most one on a path. `1 more each round` adds to them. They are for movers that `turn back`, and the game begins them only where every landing can be reached. A mover needs `chance` or `starts`, not both.

### COUNTERS

- `cell 1-4`: a row of 4 shapes, lit one by one with `add cell`. They start dark, and a miss doesn't change them, so something carried is kept unless the rule also says `clear cell`.
- `rack 1-6 counts rounds`: lit by itself. One is lit in the first round, two in the second, and all of them from the sixth on.

### CLOCK

`sun 1-7 over 180s, 15 less each round, never under 90, warns from 6`: shapes lit one at a time over that time, each going dark as the next lights. Its `ends` event comes when the time is up. From the `warns` shape on, it flashes and sounds. It stops during pauses, and carries on from the same point after a miss. Its `ends` rule must say `restart sun`, or it would stop for good.

### RULES

An event, then what to do, separated by commas and done in that order. If two rules fit one event the first wins, so put `robot passes worker jumping` above `robot passes worker`.

Events:

- `robot passes worker`, `robot passes worker jumping`. If the first has a `miss`, it doesn't happen to a player in mid-jump. If it is something good, such as a catch, it does.
- `drip meets worker`
- `jumper misses crew at a3 or a5`
- `apple ends`, and `sun ends` for a clock
- `worker reaches d0`, `worker reaches a1 or a5`, `worker reaches row d`
- `cell is full`: at once, when the last one is added. Must include `clear cell`
- `every 10 points`

Movers can be joined with `or`: `robot or drone passes worker`.

#### With and without

Any event but the last two can end in `with plate` or `without plate`, where `plate` is a counter. `with` means at least one is lit. This is how to carry things, set switches, and make a place useful only sometimes. Carrying one plate from the stove at `a0` to the hatch at `a5`:

```
COUNTERS
plate    1-1
RULES
cook reaches a0 without plate    add plate
cook reaches a5 with plate       score 3, clear plate
```

The plate's shape is at one fixed spot, like a light that says "holding a plate". A rule with a condition goes above one for the same event without.

What to do:

- `score 1`
- `miss`: takes a life, pauses, empties the board and sends the player to the start or restart place
- `say "Mind out!"`: a message, during the pause of a `miss` or `show` in the same rule
- `show splat for 900ms`: lights a shape called `splat` and pauses the game. `show splat here for 900ms` uses the one at the place it happened, so there is a shape for each place. That is where the mover is, which with `covers` may not be where the player stands; for `reaches`, it is the player's place. Everything else stays lit meanwhile, the movers too, even when a `miss` is about to clear them; so it needs room of its own. `show city in turn for 2s` lights `city-1`, `city-2` and so on, as many as the drawing has, then flashes them all: good for a reward. Add `hiding worker and sun` to darken things meanwhile.
- `add cell`, `clear cell`, `restart sun`. Adding to a full counter, or clearing an empty one, does nothing.
- `next round`: the pace shortens, and so does anything else that is `less each round`
- `go to start`, `go to a3`
- `clear movers`: empties the board. Only `miss` does so by itself; after a `show`, movers carry on from where they were.
- `stay`: with `miss`, keeps the player where they are
- `turn back`: with `passes`, sends the mover back the way it came

### OPENING

The shapes lit in the still picture, by name: `worker-a1 robot-a4 sun-4 cell-1 score-4-a`. It is also the thumbnail, and all that readers without scripts see. Show a good moment. Names are `thing-place`, `worker-a3-jump`, `counter-number`, and `score-digit-bar` for the bars of the score (digit 4 is the last; bars a to g).

## The kit

`make-drawing.mjs` turns a few pictures and positions into the whole drawing. This is Windfall's kit, complete:

```json
{
  "page": [669, 951],
  "screens": [[34, 62, 601, 382], [34, 508, 601, 262]],
  "score": [506, 72],
  "places": {
    "a1": [150, 758], "a3": [520, 758],
    "s1": [150, 215], "s3": [520, 215], "t1": [150, 305], "t3": [520, 305], "u1": [150, 395], "u3": [520, 395],
    "v1": [150, 560], "v3": [520, 560],
    "miss-1": [70, 105], "miss-3": [134, 105]
  },
  "pictures": {
    "picker": "M-14 -106 Q-14 -120 0 -120 Q14 -120 14 -106 H24 V-101 H-24 V-106 Z M-10 -98 H10 V-90 Q10 -82 0 -82 Q-10 -82 -10 -90 Z M-16 -78 H16 V-64 H38 V-56 H16 V-36 H-16 V-56 H-38 V-64 H-16 Z M-15 -32 H-3 V-6 H-15 Z M3 -32 H15 V-6 H3 Z M-19 -4 H-3 V0 H-19 Z M3 -4 H19 V0 H3 Z M-44 -80 H-22 L-26 -68 H-40 Z M22 -80 H44 L40 -68 H26 Z",
    "apple": "M0 -11 Q-6 -16 -12 -11 Q-18 -4 -13 6 Q-8 15 0 11 Q8 15 13 6 Q18 -4 12 -11 Q6 -16 0 -11 Z M-1 -15 Q-1 -21 4 -24 L6 -22 Q2 -20 2 -15 Z",
    "splat": "M-22 0 Q-20 -8 -10 -7 Q-8 -14 0 -10 Q8 -15 11 -7 Q21 -8 22 0 Z M-26 -12 L-20 -10 L-24 -7 Z M26 -12 L20 -10 L24 -7 Z",
    "miss": "M-9 -9 L-5 -13 L0 -8 L5 -13 L9 -9 L4 -4 L9 1 L5 5 L0 0 L-5 5 L-9 1 L-4 -4 Z"
  },
  "offsets": { "apple-a": [0, -146], "splat": [72, 0], "picker": [0, 0] },
  "scenery": {
    "backdrop": "",
    "printed": "<path style=\"fill:#9db6a0\" d=\"M36 64 H633 V150 Q600 190 560 165 Q520 195 480 165 Q430 195 390 165 Q335 200 285 165 Q240 195 190 165 Q150 195 110 165 Q70 190 36 150 Z\"/><path style=\"fill:#a98d6d\" d=\"M36 760 H633 V768 H36 Z\"/>",
    "case": ""
  }
}
```

Everything is in the page's units, x to the right and y **down**.

- `page`: width and height. 669 by 951 suits a phone, and is what the numbers here are for.
- `screens`: the glass, one or two, each `[x, y, width, height]`. With two, one above the other, the case is drawn as two halves with a hinge. Leave about 60 above the first for the title, and 170 below the last for the buttons.
- `score`: the top left corner of the four digits, which take up 115 by 36 on a page 669 wide, and grow with the page.
- `places`: `[x, y]` for the first and last place of each row; the rest are spaced evenly between. Give any that aren't, by name: `"b3": [310, 640]`. Those between are then spaced from the nearest given on each side, so to raise one place alone, give its neighbours too, or use an `offsets` entry for it. Counters and `miss-1`… work the same way. A shape with no place, such as a flag, goes by its own name.
- `pictures`: one SVG path for each thing, only what goes in the `d` attribute. Any path commands, curves and arcs included. Draw it around 0,0, which lands on the place; for something that stands on a floor, put its feet at 0,0. A list of paths is used by turns along the row, so two poses make a walk.
- `offsets`: how far a thing stands from the middle of its place.
- `mirror`: the rows where a thing faces left instead of right, such as `{"worker": "bd"}`. Draw it facing right. Its offset is mirrored too.
- `shapes`: in the starter only, to tell you where each thing will be drawn. Leave it or remove it.
- `scenery`: SVG elements for `printed` (floors, ladders, trees), `backdrop` (behind the glass) and `case` (extra words or decoration). The glass, title, message, best score, digits and buttons are made for you. The glass is a grey-green `#cdd2c3`, the case a warm white `#f0eee7`; the buttons take up most of the space below the last screen, so keep decoration there small.

A picture or offset can be for one row or one place, and the closest name wins: `worker-b3`, then `worker-b`, then `worker`. For a jump: `worker-b-jump`, then `worker-jump`. So `worker-l` can be a climbing picture for the ladder row `l`. For something shown `in turn` the starter lists only the first; add as many as you like, each with a picture and a place of its own: `city-1`, `city-2`, `city-3`.

**Two things at one place mustn't overlap.** Both are on the glass at once, so give each its own half of the place: in Peak Load places are 73 apart, the worker stands 18 back from the middle and the robot 19 in front, each about 25 wide. A jumping player can't overlap the standing one either, so it needs its whole height above, here 47; with a tall character and a jump, plan the screen around that. Windfall's apples stop above the picker's head instead.

**Drawing at this size.** The outline is all there is, so exaggerate: a hat, a tail, a long nose. Leave gaps of 2 or 3 between parts, where a hat meets a face, as the old games did. Where two parts of one picture overlap there is a **hole**: good for eyes and windows, but body parts must only meet, not overlap. Characters 45 to 120 tall work; under 25, a thing needs a very plain shape.

The tool never overwrites a kit or a drawing.

## The drawing

One SVG with a `viewBox`, in the same proportions as the book's page. It is scaled to fit, with a border where the proportions differ. A new book's page is 1200 by 1600; set it to the drawing's size. The drawing can be edited in Inkscape or as text. A shape's name is its Inkscape label, or else its `id`.

Its top-level groups are layers, named, from the bottom up:

- `backdrop`: what is behind the glass. Any colours, and embedded pictures.
- `printed`: scenery printed on the glass, such as floors and ladders. Pale, so the lit shapes stand out.
- `lcd`: every shape that can be lit, each a direct child with its own name. One flat dark colour, no gradients or filters, no text, no shape over another. They are drawn as if all were lit; the game fades the rest.
- `case`: the body of the machine, in front, with holes for the screens, and the controls.
- `parts`, optional: originals that shapes in the other layers copy with `<use>`. It isn't shown, so its place doesn't matter. Change an original and every copy changes.

Names in `lcd` are the ones described under OPENING, such as `worker-a3`, `worker-a3-jump`, `cell-2`, `miss-1`, and `score-1-a` to `score-4-g` for the bars of the digits.

In `case`:

- `press-left`, `press-right`, `press-up`, `press-down`, `press-jump`, `press-start` and `press-sound` are the buttons. The game needs start, sound and each one it uses. Everything from the highest button down belongs to the game, so a swipe there won't turn the page.
- `rocker`, optional: a group holding the direction buttons, which tilts when one is pressed.
- `status` and `best`, optional: texts for the message and the best score. The number in `best` is replaced, so write `Best 0`.

The drawing can't use anything outside itself, and scripts in it are removed.

What the checker says of a drawing, and what to do:

| It says | Do |
|---|---|
| missing these shapes, or shapes the game never uses | usually one name spelled two ways; compare the two lists |
| `worker-a2 and robot-a2 overlap, by 9 across and 14 down` | move one by the smaller number, with `offsets` in the kit; "more pairs like them" are cured by the same change |
| nothing can be seen of a shape | its position is off the page, or its path is empty |
| partly hidden by the case | it hangs outside its screen |
| there is a gradient, or text, in a shape | use one flat fill, and turn text into a path |

## The ways to touch

Each step, a mover goes on to its next place. What matters is what happens at the moment it arrives, and at the moment it leaves.

| Event | When | Use it for |
|---|---|---|
| `meets` | they come to the same place, whichever of them moved | things that hit at once: traffic, drips. Stepping onto one counts |
| `passes` | the mover is with the player and its next move is due | things that warn first, and can be jumped; things that are caught |
| `misses … at` | the mover's next move is due from that place and the player isn't there | something to catch part-way along a path |
| `ends` | the mover's next move is due, it has no places left, and no `passes` or `misses` rule applied | something to catch at the end of a path |

`passes`, `misses` and `ends` never happen together: a mover that `passes` at its last place doesn't also `ends`.

With `passes`, the player sees the mover arrive and has a whole step to act. With `meets` there is no warning at the place itself, so the player must be able to see it coming.

A mover that has no rule for an event carries on, and one that reaches the end of its path goes dark.

## Patterns

**Catch** (Windfall): paths that end where the player can stand. `passes` scores, `ends` misses. Use `gap … overall`.

**Catch more than once**: a path that comes down to the player's row several times.

```
PLAYER crew
walk     a1-a3
start    a2
MOVERS
jumper   z1 a1 y1 a2 y2 a3 x3    chance 30%, gap 6
RULES
jumper misses crew at a1 or a2 or a3    miss, show thud here for 1s
jumper passes crew                      score 1
```

**Dodge and climb**: floors joined by ladders, movers walking along each, and a goal at the top.

```
PLAYER worker
walk     a0-a7, b0-b7
climb    a7 l1 b7
jump
start    a0
MOVERS
robot    a6-a1, b1-b6    chance 45%, gap 3, blocks
CLOCK
sun      1-7    over 90s, 10 less each round, never under 50, warns from 6
RULES
robot passes worker jumping    score 1
robot passes worker            miss, say "Mind out!"
worker reaches b0              show flag for 900ms hiding worker, score 5, next round, restart sun, go to start
sun ends                       miss, say "Too late", restart sun
```

**Cross**: a grid with lanes of traffic. A climb for every column, `meets` for the traffic, a safe row at the bottom, and `reaches row d` for the far side. Don't `clear movers` when the player gets across: the lanes would be empty for the next crossing, and pressing up without looking would always work.

**Which way will it go?** Paths of one mover that begin alike and then part. The player sees it coming, and can't know which side until it parts.

```
PLAYER porter
walk     a0-a3
start    a1
MOVERS
parcel   s1 t1 u0 v0 a0, s1 t1 u1 v1 a1, s2 t2 u2 v2 a2, s2 t2 u3 v3 a3    chance 45%, gap 3 overall
RULES
parcel passes porter    score 1
parcel ends             miss, show crash here for 1s
```

**Hide** (stealth): a watcher whose path is asleep, stirring, awake. Each place in the open `covers` the look that sees it; hiding places cover nothing. `meets`, so a look catches the player the moment it falls on them, and stepping into view does too. Let it stir for a step or two first.

```
PLAYER mouse
walk     a0-a5
start    a0
covers   a1: e1, a2: e1, a4: e2, a5: e2
MOVERS
cat      z1 z2 z1 y1 e1 e2, z1 z2 y1 e2 e1, z1 z2 z1 z2 y1 e2    chance 100%, gap 6 overall
COUNTERS
cheese   1-1
CLOCK
moon     1-6    over 60s, 5 less each round, never under 30, warns from 5
RULES
cat meets mouse                   miss, say "Spotted!", clear cheese
mouse reaches a5 without cheese   score 1, add cheese
mouse reaches a0 with cheese      score 4, clear cheese, next round, restart moon
moon ends                         miss, say "Good morning!", clear cheese, restart moon
```

**Keep going** (juggling): movers with `starts`, on paths whose two ends the player can reach. `passes` scores and says `turn back`, `ends` misses. Paths of different even numbers of steps, such as 11, 9 and 7 places, leave room for the player to be in time for each. Some lengths can't be juggled at all, and the checker says so.

## What the engine does by itself

Don't try to write these:

- Paths that end in the same row move together, and the rows take turns within a step, in order of their letters. With two rows, the second moves half a step after the first.
- A press made too early, in mid-jump, is kept until the player lands.
- A jump lasts until whatever is in front has passed.
- A mover waits before a `passes` rule that costs a miss, if the player got there less than half a second ago.
- Nothing enters at the player's place or beside it.
- The start button, sound, the score, the best score, and the lives lost, lit as `miss-1`, `miss-2`…

## What makes it fair, and worth playing

- **Warn before you hit.** Use `passes` for anything the player walks up to. With `meets`, let the mover be seen for two or three steps first.
- **Let every danger be avoidable.** If two things arrive together in places the player can't both reach, use `gap … overall`.
- **Give a reason to act.** If standing still is safe, add a clock whose `ends` is a miss.
- **Ease off after a success.** `less each` a counter that is then cleared makes the pace climb and drop back, which feels better than a straight climb.
- **Start slow.** 700 to 800ms a step suits most games, easing to about 300. Under 280 is too fast for thumbs.
- **Score the risky thing**, not the waiting.

Reading the checker's table:

- *Does nothing*, *only presses …* and *presses anything* don't look at the game. They should lose soon and score little. One that lasts a while has found a safe corner, and is waiting for the clock; that is fine if its score is low.
- *Hurries* goes straight for the nearest place a `reaches` rule rewards, and is left out when there is none. It should do worse than the careful players.
- *Careful* presses at most every 200ms (quick) or 450ms (slow), looks a few steps ahead and never tires, so it may never lose. If the quick one loses within half a minute, the game is probably unfair. If the slow one does much worse than the quick one, quick reactions matter a lot; ease the start.
- *How often each rule happened* shows whether the careful players bother with a part of the game. If they ignore something meant to tempt, make it worth more.
- Six games vary by luck. To compare two versions, use `--games 20`.
- *What cost the lives* shows which rule to look at. If most come from one line, that danger may arrive too fast, or together with another.
