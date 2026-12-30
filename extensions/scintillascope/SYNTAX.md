# Scintillascope: how to make one

A `scintillascope` block and a swatch make a painting that keeps painting itself. The swatch is an image among the book's images. Oscillators travel over it, each reading the colour beneath it: along a row and round again, or in a circle like the needle of a record player. Brushes use those readings to decide where to make a mark, how big, in what colour and how solid. Nothing is wiped away unless a brush erases, so marks build into trails.

The painting fills one page of a **fixed-layout** book, and a page holds one. It covers everything else on the page, so a heading above the block names the chapter without being seen.

It follows the original Scintillascope, a web app of 2013. This version has its discs and sprites; sound is not in it yet.

## A complete painting

````
``` scintillascope
---
title: Slow Bloom
swatch: Images/scintillascope-swatch-rows.png, 24 rows
turn: 120s
---
OSCILLATORS
a   row 1   speed 0.7
b   row 1   speed 1.1
c   row 3   speed 0.1

BRUSHES
disc
  at       a, b.green
  size     a.blue x 0.3
  colour   c
  opacity  0.1
```
````

## Settings

Between `---` lines, one to a line. Only `swatch` is required. `#` followed by a space starts a comment.

- `title`: what a screen reader calls the painting.
- `swatch`: the image, as it is named in the book. If it is drawn as rows, say how many after a comma: `Images/swatch.png, 24 rows`.
- `background`: the colour before anything is painted, such as `#000000`, which is what it is if you leave it out.
- `turn`: how long an oscillator of speed 1 takes to go along its row, or round its ring, once. `60s` if left out. Longer is slower.
- `marks`: how many marks each brush makes in a second, up to 60. `6` if left out, which leaves separate discs along a path. More of them run together into smooth, solid tubes, and faint brushes build up sooner.
- `still`: how far in the picture is taken for print, and for readers where scripts don't run. `200s` if left out. The page starts from this picture, and everything before it is painted first, so with many `marks` a late still is slow to show: with 30 `marks`, keep it to about `40s`.
- `autoplay`: `usual` if left out: the painting starts by itself, except for readers whose device asks for less motion, who press Play. `always` starts it for them too, so keep it for gentle paintings: movement can make some of those readers ill. Everyone has a Pause button.

## Oscillators

One to a line: a name, which is one lowercase letter other than x, then

- `row`: which row of the swatch it reads, counted from 1 at the top. It goes left to right, then starts again at the left.
- `ring`: instead of a row, how far from the swatch's middle it circles. Every swatch counts as 512 across, whatever its real size, so 256 is the edge. Where a ring runs off the swatch it reads black, so one that is partly off is white or coloured for a while and then off.
- `speed`: turns in the time set by `turn`. Below zero goes backwards: right to left, or anticlockwise.
- `start`: where it begins, in degrees: 90 is a quarter of the way along a row, or clockwise from the top of a ring. 0 if left out.
- `centre`: only with a ring, two numbers, if it circles somewhere other than the middle, `256 256`.

Rows suit a swatch drawn for the purpose. Rings suit a photograph, or any picture found by chance, since a circle always joins up with itself.

Speeds that are different prime numbers, such as 0.3, 0.7, 1.1 and 1.3, take a long time to line up again, so the painting goes a long time without repeating.

## Brushes

Each begins with `disc` or `sprite`, then its properties, one to a line. Each time marks are made, every brush makes one, in the order they are written. A disc is solid to its edge, with no outline. A sprite is a picture.

Both have

- `at`: across, then down, with a comma between. 0 is the left or top, 1 the right or bottom.
- `size`: 1 is as wide as the page's shorter side. A sprite can have two, across and down, which stretch it; with one it keeps its shape.
- `opacity`: 0 can't be seen, 1 is solid. 1 if left out.
- `blend`: how a mark mixes with what is under it: `normal`, `lighter`, `darker`, `multiply`, `screen`, or `erase`, which rubs out what is there and shows the background. A disc that erases needs no `colour`.

A disc also has

- `colour`: red, green and blue with commas between, or one value for all three.

A sprite also has

- `sheet`: a picture from the book, then how many frames it holds, across x down. Leave the frames out for a single picture. PNGs with see-through backgrounds work best.
- `frame`: which frame. An oscillator runs over all of them, from the first at 0 to the last at 1. A plain number is one frame, counted from 1 along each row in turn. The first if left out.
- `angle`: how far it is turned, clockwise. 1 is all the way round. 0 if left out.
- `pivot`: the point of the picture that sits at `at`, and that it turns about, across then down. The middle, `0.5, 0.5`, if left out. A pivot outside the picture, such as `0.5, 3`, swings it in arcs.

```
sprite
  sheet    Images/birds.png, 6 x 4
  frame    c
  at       a, b
  size     b x 0.27
  angle    a
```

For any of these, a value is a number, or an oscillator. All of them run from 0 to 1:

- `a`: the red that oscillator a reads. As the only value of `colour`, it is a's whole colour.
- `a.green`, `a.blue`: the green or blue.
- `a x 0.5`: half as much. `a x 0.5 + 0.2` also adds to it, so it runs from 0.2 to 0.7.
- `flip a`: high where a is low.

## The swatch that comes with it

`Images/scintillascope-swatch-rows.png` has 24 rows. In a black and white row, white is 1 and black is 0.

| Rows | What they hold | Good for |
|---|---|---|
| 1, 2 | colours that change slowly, and busily | `at`, `size`, `colour` |
| 3, 4 | the rainbow, and eight colours blended together | `colour` |
| 5, 6 | one slow wave, and three | `size`, `opacity` |
| 7, 8, 9, 11 | gates, white for a while and then black: one short, half and half, four, and three with soft edges | `opacity`, for separate strokes |
| 10 | three levels, with soft steps between | `at`, `size` |
| 12, 13, 14 | spikes, white for a moment: one, four and sixteen | `size` with a `+`, for beads on a line; `opacity`, for single dabs |
| 15, 16 | spikes in an uneven rhythm, and spikes that come quicker and quicker | the same |
| 17, 18 | plucks, which jump to white and fade: four, and an uneven seven | `opacity`, for strokes that fade |
| 19 | three swells, which build and then cut | `opacity`, `size` |
| 20, 21 | five levels, and sixteen, with a jump between | `at`, for a few places; `frame` |
| 22 | wandering greys | `at`, `size` |
| 23, 24 | gates, and spikes, with a different rhythm in each of red, green and blue | three rhythms from one oscillator; `colour` |

A spike lasts 1.5 hundredths of a turn, or 0.7 in row 16. At a high speed with few `marks`, that can fall between two marks and be missed: raise `marks`, or slow the oscillator.

`make-swatch.mjs`, beside this file, draws it from a list of settings.

## Drawing a swatch

For rows, rule the picture into bands of the same height, one below another. Each is read through its middle, at 1024 places, so 1024 pixels across is as fine as it gets. Its right end meets its left, so make them match, or marks will jump there once a turn.

What matters is each row or ring, not the picture. One that changes smoothly makes smooth movement; one in hard steps makes jumps; fine texture makes a scatter. Red, green and blue can each do something different, which is how `at a, a.green` can draw a curve from one oscillator. Save as PNG: JPEG blurs the colours together.

## Flashing

Large, solid discs and sprites that change quickly between light and dark can flash, which can cause seizures. Nothing checks for this. Keep large marks faint (`opacity` under 0.1) or on smooth rows or rings, and watch the page before publishing it.

## The editor

In SEED.html, **Edit Scintillascope** above the chapter's text opens the block in a visual editor, and **New Scintillascope** starts one. The painting there is what the block paints by the time shown, at the book's pace; **Time** and **Go to the still** jump to another moment. Every change is written into the block at once, and only the lines it touches are rewritten: comments, spacing and the order of the rest stay as they are. Mute and Solo are for looking, and are never written.

A line the editor can't follow is named, and the text is left alone for it to be put right by hand.

## From an original project

`from-project.mjs`, in `extensions/scintillascope/` of https://github.com/stewarthaines/seed-html, writes a block from a project file of the original app, with its timing, and lists what it couldn't carry over. The original's sprite sheets go in the book's images, under the same names. How big a sprite was depended on its sheet, so keep the original's `projects` and `sprites` folders side by side for it to look there. Sizes are those of a painting 512 pixels high:

    node from-project.mjs Comedy_03.json Images/swatch.jpg
