/**
 * Generator: insert Slow Bloom, a complete scintillascope, in the code block
 * syntax the project writes in. Its swatch, Images/scintillascope-swatch.png,
 * comes with the extension.
 *
 * Options:
 *   format (select): "markdown", a fenced ```scintillascope block (Djot, Markdown,
 *     AsciiDoc and Org all write it this way), or "textile", a
 *     `bc(scintillascope).` block, without blank lines, since a blank line ends it
 *
 * @param {object} ctx - generator context (not used)
 * @param {object} options - values from the invocation form, keyed by option name
 * @returns {string} source text to insert at the caret
 */
function generateText(ctx, options) {
  if (options && options.format === 'textile') return 'bc(scintillascope).\n' + PAINTING.replace(/\n+/g, '\n') + '\n\n';
  return '``` scintillascope\n' + PAINTING + '\n```\n';
}

const PAINTING = `---
title: Slow Bloom
swatch: Images/scintillascope-swatch.png
turn: 120s
---
OSCILLATORS
a   ring 225   speed 0.7
b   ring 225   speed 1.1
c   ring 225   speed 0.3
d   ring 175   speed 1.3
e   ring 175   speed 1.7
f   ring 85    speed 0.1
g   ring 30    speed 0.2

BRUSHES
disc
  at       a, b.green
  size     c x 0.35
  colour   f x 0.6
  opacity  0.06

disc
  at       d, e.blue
  size     c.green x 0.09 + 0.01
  colour   g
  opacity  a x 0.8`;
