/**
 * Generator: insert a working example — a `times` block and its two grammars, the
 * smallest complete pair. It works in whichever chapter it is inserted; the text says
 * where to keep the grammars for the whole book to use.
 *
 * @param {object} ctx - generator context (unused; fixed content)
 * @param {object} options - values from the invocation form (none)
 * @returns {string} source text to insert at the caret
 */
function generateText(ctx, options) {
  // The blank line keeps the heading out of a paragraph the caret is at the end of.
  return `

## Times

This block is written in a small language of its own.

\`\`\` times
Prep: 20 min
Cook: 2 h
\`\`\`

The first grammar reads it: the times are one or more lines, each with a label, a colon and a value.

\`\`\` ixml-times
times: time++(-#a).
 time: label, -": ", value.
label: ~[":"; #a]+.
value: ~[#a]+.
\`\`\`

The second takes those parts, each between an opening and a closing tag, and draws them as HTML.

\`\`\` draw-times
times>dl: <times>, time+, </times>.
time>div: <time>, label, value, </time>.
label>dt: <label>, char+, </label>.
value>dd: <value>, char+, </value>.
   -char: ~[].
\`\`\`

Grammars work in the chapter they are written in. To use them in every chapter, keep them in a chapter with the id \`grammars\`.
`;
}
