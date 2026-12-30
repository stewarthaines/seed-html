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
- `on torso`, straight after the name: attaches the picture to another one. See Puppets, below.
- `> 86,9 turn 0`: place and turn at the end of the drag. Without it the layer stays still; without `turn`, it keeps its opening turn. More of them are more poses, evenly spaced: `turn 0 > 90,10 turn 20 > 90,10 turn 0` goes there and back. Each needs its place.
- `pivot 72,131`: the point the picture turns about, in pixels from the picture's own top left corner. Without it, its middle.
- `faded 0.58`: how opaque it is, from 0 to 1. It doesn't change during the drag.
- `"Words"`: the text in the picture, for readers who can't see it. Give it for every picture of words. Pictures without it are treated as decoration.

## Puppets

`on` pins a picture to another, like the parts of a paper puppet. It goes where the other goes, and can turn on its own pin as well.

````
``` picklet
frames 12
arm on torso 130,40 turn 0 > 130,40 turn 90 > 130,40 turn 0 pivot 12,15
torso 100,200 > 140,190 turn 8 pivot 70,180
head on torso 30,-95 pivot 40,90
```
````

- **Places are in the other picture**, from its top left corner before it is turned. `head on torso 30,-95` is 30 to the right of the torso's corner and 95 above it.
- **The order of the lines is still back to front**, whatever is on what: this arm is behind the torso.
- **A picture that turns and has others on it needs a `pivot`**, the pin.
- A picture can be on one other, which can be on another. Two layers with the same picture can't have anything on them, since the name doesn't say which.
- `on` lasts for the page. To take a hat off, leave it out on the next one.

`frames 12`, on a line of its own, shows the drag as 12 steps, like photographed animation. Without it, everything slides smoothly.

## The thumb

The reader drags the 100 by 100 pixel square in the page's **bottom right corner**, 200 pixels to the left. The extension draws nothing there: add a layer with a picture of a thumb in that corner, and `>` the same place with 200 less for x. Letting go part way springs everything back; letting go at the end turns the page.

## Good to know

- The page is the book's own size. A reflowable book gets a page of 320 by 480.
- Pictures are drawn at their own size.
- Lines that can't be read and pictures that aren't in the book are listed over the page. The other layers are still drawn.
- Without scripts, a page shows its opening picture. Make sure that makes sense on its own.

The extension also has a visual editor: **Edit Picklet** above the chapter text opens it on the first block in the chapter. It works on blocks fenced with backticks or tildes, not on `bc(picklet).`, and writes the same lines. It doesn't open blocks with `on`, `frames` or more than two poses yet.
