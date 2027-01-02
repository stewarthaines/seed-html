# Picklet blocks: the notation

One ` ```picklet ` block is one page of a fixed-layout book: pictures laid over each other, which move as the reader drags a thumb from right to left. Every text format writes the fence the same way; in Textile it is `bc(picklet).`.

````
``` picklet
background 0,-28
torso-2 0,118 > 0,132
face-2 90,-11 turn 7.91 > 86,9 turn 0 pivot 72,131
shadow 161,306 faded 0.58
thumb 221,398 > 21,398 drag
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
- `onward`: every drag takes the picture further, and it never comes back. See Going onward, below.
- `drag`: the reader drags this picture. See The thumb, below.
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

`drag` marks the picture the reader drags:

````
``` picklet
background 0,0
thumb 500,690 > 0,690 drag "Drag to the left"
```
````

- **It goes from its start to its end**, staying under the finger, and the rest of the page moves with it. Here that is all the way across a page 600 wide.
- **Any straight way will do**: left, right, up, down or slanting. The end place decides.
- **The reader takes hold of the picture itself**, or 44 by 44 pixels if it is smaller.
- With `frames`, the picture being dragged still moves smoothly.
- **It appears when it can be dragged**: it fades in just after the page opens, with anything pinned to it. Without scripts, and in print, it isn't there, so don't mark a picture the scene can't do without.
- There is one on a page. It can't be `on` another picture.

Without `drag`, the reader drags the 100 by 100 pixel square in the page's **bottom right corner**, 200 pixels to the left, and nothing is drawn there.

Letting go part way springs everything back; letting go at the end turns the page, unless a picture goes `onward`.

## Going onward

`onward` is for a road, a pond or a sky that goes by while the reader drags again and again:

````
``` picklet
road 0,600 > -300,600 onward
walker 200,300 > 200,290
thumb 500,690 > 0,690 drag "Drag to the left to walk"
```
````

- **The end place is one whole drag from the start**: here, 300 to the left. Dragging back or letting go leaves the road where it got to, and everything else springs back. A quick drag, let go or run into the end, drifts on a little.
- **The picture repeats**, end to end along the way it goes, across the whole page. Its two ends have to match, and there is no gap unless the picture has clear space at an end.
- **Use a JPEG or PNG, not an SVG.** Safari and Apple Books show a thin line where an SVG repeats.
- **Straight across or straight up and down**, with no turning. It can't be the picture to drag, or be `on` another or have others on it.
- **The page doesn't turn by itself**, even from the end of the drag. The reader turns it the usual way.
- With `frames` it goes in steps too, and doesn't drift.

## Good to know

- The page is the book's own size. A reflowable book gets a page of 320 by 480.
- Pictures are drawn at their own size.
- Lines that can't be read and pictures that aren't in the book are listed over the page. The other layers are still drawn.
- Without scripts, a page shows its opening picture. Make sure that makes sense on its own.

The extension also has a visual editor: **Edit Picklet** above the chapter text opens it on the first block in the chapter. It works on blocks fenced with backticks or tildes, not on `bc(picklet).`, and writes the same lines.

- **Pinned to** pins a picture to another, and leaves it where it is on the page. **Point to it** places its pin.
- **Add pose** gives the chosen picture, and everything it is pinned with, a pose between its start and end. The poses are then on a strip under the page, where Page Up and Page Down go from one to the next, and **Ghost** shows the pose before. Other pictures keep their start and end, unless **Poses of its own** is on.
- **Keeps going** is `onward`. The editor shows one drag of it; the preview shows it going on.
- **Copy** takes a picture with everything pinned to it.
