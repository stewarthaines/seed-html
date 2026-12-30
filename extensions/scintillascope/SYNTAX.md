# Scintillascope: how to make one

A `scintillascope` block and a swatch make a painting that keeps painting itself. The swatch is an image among the book's images. Oscillators circle over it like the needle of a record player, each reading the colour beneath it. Brushes use those readings to decide where to make a mark, how big, in what colour and how solid. Nothing is ever wiped away, so marks build into trails.

The painting fills one page of a **fixed-layout** book, and a page holds one. It covers everything else on the page, so a heading above the block names the chapter without being seen.

It follows the original Scintillascope, a web app of 2013. This version has its discs and sprites; sound is not in it yet.

## A complete painting

````
``` scintillascope
---
title: Slow Bloom
swatch: Images/scintillascope-swatch.png
turn: 120s
---
OSCILLATORS
a   ring 225   speed 0.7
b   ring 225   speed 1.1
c   ring 85    speed 0.1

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
- `swatch`: the image, as it is named in the book.
- `background`: the colour before anything is painted, such as `#000000`, which is what it is if you leave it out.
- `turn`: how long an oscillator of speed 1 takes to go round once. `60s` if left out. Longer is slower.
- `marks`: how many marks each brush makes in a second, up to 60. `6` if left out, which leaves separate discs along a path. More of them run together into smooth, solid tubes, and faint brushes build up sooner.
- `still`: how far in the picture is taken for print, and for readers where scripts don't run. `200s` if left out. The page starts from this picture.

## Oscillators

One to a line: a name, which is one lowercase letter other than x, then

- `ring`: how far from the swatch's middle it circles. Every swatch counts as 512 across, whatever its real size, so 256 is the edge.
- `speed`: turns in the time set by `turn`. Below zero goes anticlockwise.
- `start`: where it begins, in degrees clockwise from the top. 0 if left out.
- `centre`: two numbers, if it circles somewhere other than the middle, `256 256`.

Speeds that are different prime numbers, such as 0.3, 0.7, 1.1 and 1.3, take a long time to line up again, so the painting goes a long time without repeating.

## Brushes

Each begins with `disc` or `sprite`, then its properties, one to a line. Each time marks are made, every brush makes one, in the order they are written. A disc is solid to its edge, with no outline. A sprite is a picture.

Both have

- `at`: across, then down, with a comma between. 0 is the left or top, 1 the right or bottom.
- `size`: 1 is as wide as the page's shorter side. A sprite can have two, across and down, which stretch it; with one it keeps its shape.
- `opacity`: 0 can't be seen, 1 is solid. 1 if left out.
- `blend`: how a mark mixes with what is under it: `normal`, `lighter`, `darker`, `multiply` or `screen`.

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

## Drawing a swatch

What matters is each ring, not the picture. A ring that changes smoothly makes smooth movement; one in hard steps makes jumps; fine texture makes a scatter. Red, green and blue can each do something different on one ring, which is how `at a, a.green` can draw a curve from one oscillator. Make a ring's end meet its beginning, or marks will jump there once a turn. Save as PNG: JPEG blurs the colours together.

## Flashing

Large, solid discs and sprites that change quickly between light and dark can flash, which can cause seizures. Nothing checks for this. Keep large marks faint (`opacity` under 0.1) or on smooth rings, and watch the page before publishing it.

## The editor

In SEED.html, **Edit Scintillascope** above the chapter's text opens the block in a visual editor, and **New Scintillascope** starts one. The painting there is what the block paints by the time shown, at the book's pace; **Time** and **Go to the still** jump to another moment. Every change is written into the block at once, and only the lines it touches are rewritten: comments, spacing and the order of the rest stay as they are. Mute and Solo are for looking, and are never written.

A line the editor can't follow is named, and the text is left alone for it to be put right by hand.

## From an original project

`from-project.mjs`, in `extensions/scintillascope/` of https://github.com/stewarthaines/seed-html, writes a block from a project file of the original app, and lists what it changed. The original's sprite sheets go in the book's images, under the same names:

    node from-project.mjs Comedy_03.json Images/swatch.jpg
