# Score player: start notes, the settings chapter, playing scores

## Start notes

A song's starting pitches go in the chapter's frontmatter, under `score`:

```
---
score:
  start: E4 B3 E3
---
# Kolkhuri
```

Pitches are sounding pitches in scientific notation (C4 is middle C; `#` or `b` for sharps and flats), top voice first; one pitch is a solo start. Readers see "Start: E–B–E" just before the chapter's first score (or after its first heading when it has none), and with scripts, a button per note that sounds while held, with − and + to move them a semitone. A pitch that cannot be read is a preview warning, and the line is left out. Write sounding pitch, not as notated: a tenor line in `clef=treble-8` sounds an octave below the written note.

## The settings chapter

Give the book a chapter with the id `score-settings` (for example the last one) and the player's settings fill it: the start-note tone, tuning and octave, and how scores play (sung words, aah, ooh or tone; normal or slower). Write a heading and a sentence of your own; the controls go after them. Each song's ⚙ links there. It must stay in the reading order: Apple Books keeps a page outside it apart, and settings made there would not reach the songs. Without such a chapter there is no ⚙, and the defaults apply.

## Playing scores

Scores play with the ABC Music (abc2svg) extension: `play: true` in a score's own frontmatter, and `parts:` to name its voices. That extension's syntax notes say more.
