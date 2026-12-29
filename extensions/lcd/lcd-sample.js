/**
 * Generator: insert Peak Load, a complete LCD game, in the code block syntax
 * the project writes in. Its drawing, Images/peak-load.svg, comes with the
 * extension.
 *
 * Options:
 *   format (select): "markdown", a fenced ```lcd block (Djot, Markdown, AsciiDoc
 *     and Org all write it this way), or "textile", a `bc(lcd).` block, without
 *     blank lines, since a blank line ends it
 *
 * @param {object} ctx - generator context (not used)
 * @param {object} options - values from the invocation form, keyed by option name
 * @returns {string} source text to insert at the caret
 */
function generateText(ctx, options) {
  if (options && options.format === 'textile') return 'bc(lcd).\n' + GAME.replace(/\n+/g, '\n') + '\n\n';
  return '``` lcd\n' + GAME + '\n```\n';
}

const GAME = `---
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
score-4-a score-4-b score-4-c score-4-d score-4-e score-4-f`;
