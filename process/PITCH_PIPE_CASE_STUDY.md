# Making a pitch pipe book in a day, with an agent in SEED.html

Draft. The design record is `process/PITCH_PIPE_BOOK.md`.

Pitch Pipe is a small fixed-layout EPUB that sounds starting notes for a choir. Hold a note and it sounds, lift your finger and it stops. There are thirteen notes from C to C, octave buttons, and two layouts, a piano keyboard and a circle like the face of the round pitch pipe I own. A second page sets the tone (reed, soft organ or bright reed), the tuning (A at 440 or 442 Hz) and the note the octave starts on. It is meant for a phone on a music stand, in Apple Books. Inside it is an ordinary EPUB with one stylesheet, one script and two short text chapters.

I made it on 7 December 2026 with Claude, a coding agent, and by the end of the day it had been tested on an iPhone and an Android tablet. I did not write the audio or the touch handling. Claude wrote all the code. This is an account of the day for people who haven't used SEED.html.

## How we worked

I had SEED.html open in a browser with the book in it. Claude worked on the same book through SEED.html's bridge, which lets an agent read and edit the chapters, stylesheet and script, render the preview, and measure the live page (where a box sits, how big a button is) without needing a screenshot. Each change to the script came to me as a diff, and nothing reached the book until I approved it.

Getting the book onto a device is something SEED.html does. It packages the book, checks it with epubcheck, and sends it to my own web storage with one press. A few minutes after each change I could open the book in Apple Books on my phone, and later in Lis-a, a reading app on an Android tablet.

## Deciding what it was

I started with one sentence, asking for a fixed-layout book that uses Web Audio to give pitches for a choir leader, with a keyboard layout and a circular one. Claude asked questions one at a time before proposing anything.

What is it for? "Starting notes for each part, played in turn." Saved sets, chords and starting notes for each piece came up and I left them out. I wanted "just a plain pitch pipe." How should a note play? "While held, if we can do that reliably." Most of the touch handling later followed from that answer.

For the circle I described my own pitch pipe, then had to take it back. "I was looking at the underneath side." The labelled face has the low C and the high C together at the top, with the notes rising clockwise.

The rest went quickly. One octave with octave buttons, a reed-like sound, A at 440, a flat graphic look that follows the system's dark mode, Apple Books on iPhone and iPad in portrait. The answers went into a design record before anything was built.

## On the phone

A good deal of the design happened once the book was on the phone.

The buttons had a border that didn't meet their edge. The browser's native button style was showing through, and Claude reset the buttons to plain shapes. Double-tapping zoomed the page. The first fix for that also stopped a single tap from showing and hiding Books' controls, so the second fix blocks only taps on the buttons and the second of two quick taps on blank space.

I asked for the instrument to sit at the bottom of the screen, near the hand holding the phone. Later I changed the page to a phone shape, since a phone is what it will be used on. Books' toolbars covered part of the page, so I sent a screenshot. Claude measured the toolbars and the page-number badge from it and padded the page to clear them.

Every note lagged a little. The phone was letting its audio output go to sleep between notes, and the script now plays an inaudible tone to keep it awake. My note back was "that feels much more responsive". The first note after opening the book still waits for audio to start, and I can live with that. I also accepted that the ringer switch mutes the sound, that the volume follows the phone, and that a deliberate sideways slide during a held note turns the page.

The settings page came out of a short conversation about what changes from choir to choir (tuning, tone, where the octave starts) and how often, which is rarely, once per choir. Partway through I wrote "I think the octave start covers what I was thinking of for layouts", and a setting I had expected to need was dropped. Once the page was built I wanted to hear a setting without going back to the first page, so holding any settings button now plays the start note with that choice.

Apple Books shows each page as a thumbnail. It takes the picture once, when the book is imported, and I have never seen one updated. At import nothing has been saved yet, so the thumbnail would show the default settings for good. Both pages now open in a neutral state that shows no setting, hold it for a quarter of a second, then fade to the saved settings. The length of the hold came from an earlier book. On the instrument page the neutral state is an emblem made of the keyboard's outline and the circle's, and whichever layout is chosen grows out of it.

## The Android tablet

In Lis-a both pages worked, but settings changed on the second page did not reach the first. An earlier probe book had already shown that Lis-a turns off one kind of browser storage (localStorage) while allowing another (IndexedDB), and that it keeps neighbouring pages running instead of reloading them, so the cause was not hard to find. Claude moved the settings to IndexedDB, and each change is now announced to the other page as it happens. The next test passed in Lis-a and still passed in Books on the iPhone, with the same file.

## What carried over, and what's still open

Little of this was found from scratch. Earlier test books had established how Books runs scripts in fixed-layout pages, how it handles touch, when it takes thumbnails, and what Lis-a allows. Those findings are kept as notes in the SEED.html project and Claude read them before designing. What we learned from this book went back into the same notes.

I don't yet know whether the tone carries over a rehearsing choir from a phone speaker. Press-and-hold is also hard to perform with VoiceOver gestures, and that needs its own design.

The book was a valid EPUB the whole way through, and the file that runs in Apple Books is the one that runs in Lis-a. I decided what it was for and judged how it felt on the phone. The code is Claude's, and I read each script change before it went in.
