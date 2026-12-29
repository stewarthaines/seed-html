# Picklet blocks: the notation

One ` ```picklet ` block is one page of a fixed-layout book: pictures laid over each other, which move as the reader drags a thumb from right to left. Every text format writes the fence the same way; in Textile it is `bc(picklet).`.

````
``` picklet
background 0,-28
torso-2 0,118 > 0,132
face-2 90,-11 turn 7.91 > 86,9 turn 0 pivot 72,131
shadow 161,306 faded 0.58
thumb 221,398 > 21,398
text-2 -1,319 "This is a picklet."
```
````

One line is one layer. **The first line is at the back.** The parts of a line, in this order; only the first two are needed:

- `face-2`: the picture, a file in the book, named without its folder and ending. If two files share a name, give the ending (`face-2.png`) or the path (`Images/old/face-2.png`). Names can't hold spaces, commas, `>` or `"`.
- `90,-11`: where the picture's **top left corner** is when the page opens, in page pixels from the page's top left corner. No space after the comma. Negative numbers are off the page.
- `turn 7.91`: degrees clockwise. The place is the corner **before** the picture is turned.
- `> 86,9 turn 0`: place and turn at the end of the drag. Without it the layer stays still; without `turn`, it keeps its opening turn.
- `pivot 72,131`: the point the picture turns about, in pixels from the picture's own top left corner. Without it, its middle.
- `faded 0.58`: how opaque it is, from 0 to 1. It doesn't change during the drag.
- `"Words"`: the text in the picture, for readers who can't see it. Give it for every picture of words. Pictures without it are treated as decoration.

## The thumb

The reader drags the 100 by 100 pixel square in the page's **bottom right corner**, 200 pixels to the left. The extension draws nothing there: add a layer with a picture of a thumb in that corner, and `>` the same place with 200 less for x. Letting go part way springs everything back; letting go at the end turns the page.

## Good to know

- The page is the book's own size. A reflowable book gets a page of 320 by 480.
- Pictures are drawn at their own size.
- Lines that can't be read and pictures that aren't in the book are listed over the page. The other layers are still drawn.
- Without scripts, a page shows its opening picture. Make sure that makes sense on its own.

The extension also has a visual editor: **Edit Picklet** above the chapter text opens it on the first block in the chapter. It works on blocks fenced with backticks or tildes, not on `bc(picklet).`, and writes the same lines.
