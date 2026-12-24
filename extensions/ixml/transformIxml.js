/**
 * Labelled blocks, read and drawn by Invisible XML (ixml) grammars written in the book.
 *
 * GRAMMARS. Each kind of block has two, in fenced code blocks (Djot or Markdown) that stay
 * in their chapter as readable code:
 *
 *   ixml-times   reads the text of a `times` block and names its parts
 *   draw-times   reads those parts, as <tags>, and writes HTML
 *
 * Grammars in the chapter with the id `grammars` work in every chapter. Grammars in any
 * other chapter work in that chapter only, where they win over the book's.
 *
 * BLOCKS. A code block labelled `times` is read by ixml-times and replaced by what
 * draw-times makes of it, with the class `times` added to the outermost element. With no
 * draw- grammar the block is replaced by the XML that was read, in <pre class="ixml-result">,
 * which is how to start a new one. A code block whose label has no ixml- grammar is left
 * alone.
 *
 * MISTAKES. A block that does not fit its grammar stays as written, followed by a
 * <pre class="ixml-error"> naming the line; a grammar with a mistake gets the same.
 *
 * A COMPLETE PAIR. The block, its reading grammar and its drawing grammar, each in a
 * fence with the label shown:
 *
 *   times         Prep: 20 min
 *                 Cook: 2 h
 *
 *   ixml-times    times: time++(-#a).
 *                  time: label, -": ", value.
 *                 label: ~[":"; #a]+.
 *                 value: ~[#a]+.
 *
 *   draw-times    times>dl: <times>, time+, </times>.
 *                 time>div: <time>, label, value, </time>.
 *                 label>dt: <label>, char+, </label>.
 *                 value>dd: <value>, char+, </value>.
 *                    -char: ~[].
 *
 * WRITING A READING GRAMMAR. Add one rule at a time and try it on a block of a line or
 * two, with no draw- grammar yet, so the XML shows.
 *
 *   - Text must have only one reading. A rule for plain text leaves out every character
 *     that starts or ends markup: if `_` marks emphasis, plain text is ~["_"; #a]. When
 *     both can match, parsing time explodes as the text grows, and SEED.html cannot
 *     interrupt it: the preview hangs.
 *   - A grammar cannot reorder text, so the source follows the order it is printed in.
 *   - A range of letters beyond a to z needs character numbers: [#10D0-#10F0].
 *
 * WRITING A DRAW GRAMMAR. Matching <tags> is Grammix's own addition to ixml. A tag takes
 * no minus sign. rule>element renames a part; +"text" adds text. Grammix discards an
 * attribute that comes between a rule's own tags, so it goes outside them:
 *
 *   georgian>span: lang, <georgian>, char+, </georgian>.
 *           @lang: +"ka".
 *
 * A changed grammar reaches the other chapters when they are next rendered.
 *
 * Runs in the first stage, so other transforms see the drawn block and never the source.
 * Idempotent: a drawn block has no label left to read.
 *
 * @param {Document} document - the chapter's rendered DOM (HTML)
 * @param {string} idref - spine item id for this chapter
 * @param {object} ctx - transform context (reads the grammars chapter's source)
 */
const GRAMMAR_CHAPTER = 'grammars';
const READ = 'ixml-';
const DRAW = 'draw-';

async function transformDOM(document, idref, ctx) {
  const blocks = [...document.querySelectorAll('pre > code[class^="language-"]')];
  if (blocks.length === 0) return document;

  const own = grammarsIn(blocks.map(block => ({ label: label(block), source: block.textContent, block })));
  for (const { block, problem } of own.values()) {
    if (problem) showProblem(document, block, problem);
  }
  const grammars = idref === GRAMMAR_CHAPTER ? own : new Map([...(await bookGrammars(ctx)), ...own]);

  for (const block of blocks) {
    const name = label(block);
    if (!grammars.has(READ + name)) continue;
    const { html, xml, problem } = render(name, grammars, block.textContent.trimEnd());
    if (problem) {
      showProblem(document, block, problem);
    } else if (html) {
      const drawn = document.importNode(html, true);
      drawn.setAttribute('class', [html.getAttribute('class'), name].filter(Boolean).join(' '));
      block.parentElement.replaceWith(drawn);
    } else {
      const result = document.createElement('pre');
      result.className = 'ixml-result';
      result.textContent = xml;
      block.parentElement.replaceWith(result);
    }
  }
  return document;
}

function label(block) {
  return block.className.split(' ')[0].replace(/^language-/, '');
}

function showProblem(document, block, problem) {
  const message = document.createElement('pre');
  message.className = 'ixml-error';
  message.textContent = problem;
  block.parentElement.after(message);
}

/** Read a block's text, then draw it: { html }, { xml } with no draw- grammar, or { problem }. */
function render(name, grammars, text) {
  const reader = grammars.get(READ + name);
  const drawer = grammars.get(DRAW + name);
  for (const [prefix, grammar] of [[READ, reader], [DRAW, drawer]]) {
    if (grammar && grammar.problem) {
      return { problem: `The ${prefix}${name} grammar has a mistake, shown under the grammar.` };
    }
  }

  const read = parse(reader.compiled, text);
  if (read.report) {
    return { problem: `This does not fit the ${READ}${name} grammar. ${readableReport(read.report, text)}` };
  }
  if (read.ambiguous) return { problem: `The ${READ}${name} grammar can read this in more than one way.` };
  if (!drawer) return { xml: read.xml };

  // The draw grammar is given Grammix's own result: it cannot match tags in text or in a DOM.
  const drawn = parse(drawer.compiled, read.result);
  if (drawn.report) {
    const [, at] = drawn.report.match(/error at (.+)/) || [];
    return { problem: `The ${DRAW}${name} grammar cannot draw this. It stopped at ${at || 'the end'} in:\n${read.xml}` };
  }
  if (drawn.ambiguous) return { problem: `The ${DRAW}${name} grammar can draw this in more than one way.` };
  const html = `<body xmlns="http://www.w3.org/1999/xhtml">${drawn.xml}</body>`;
  return { html: new DOMParser().parseFromString(html, 'application/xhtml+xml').documentElement.firstElementChild };
}

/* ---- Grammars ---- */

/** The grammars of the book's grammars chapter, from its source; none when it has no such chapter. */
async function bookGrammars(ctx) {
  if (!ctx || !ctx.spine.some(item => item.idref === GRAMMAR_CHAPTER)) return new Map();
  return grammarsIn(fencedBlocks(await ctx.readSourceText(`SOURCE/text/${GRAMMAR_CHAPTER}.txt`)));
}

/** { label, source } for each labelled code fence in a chapter's source. */
function fencedBlocks(text) {
  const blocks = [];
  let open = null;
  for (const line of text.split(/\r?\n/)) {
    if (open) {
      if (line.trim().startsWith(open.fence) && /^(`+|~+)$/.test(line.trim())) {
        blocks.push({ label: open.label, source: open.lines.map(each => each + '\n').join('') });
        open = null;
      } else {
        open.lines.push(line);
      }
    } else {
      const [, fence, label] = line.match(/^ {0,3}(`{3,}|~{3,}) *([^\s`]*) *$/) || [];
      if (fence) open = { fence, label, lines: [] };
    }
  }
  return blocks;
}

/** Label -> { compiled, problem, block } for each ixml- and draw- grammar among some blocks. */
function grammarsIn(blocks) {
  const grammars = new Map();
  for (const { label: name, source, block } of blocks) {
    if (!name.startsWith(READ) && !name.startsWith(DRAW)) continue;
    if (grammars.has(name)) {
      grammars.set(`${name} (again)`, { block, problem: `There is already a grammar called ${name}.` });
    } else {
      const compiled = compile(source);
      grammars.set(name, { block, compiled, problem: grammarProblem(compiled, source) });
    }
  }
  return grammars;
}

// Compiling a grammar takes longer than parsing a block, and this script is evaluated
// again on every render, so compiled grammars are kept on the window.
function compile(source) {
  const kept = (window.__ixmlGrammars = window.__ixmlGrammars || new Map());
  if (!kept.has(source)) {
    if (kept.size > 100) kept.clear(); // every edit to a grammar leaves its old version here
    let compiled = null;
    try {
      compiled = grammix.fromIXml(source);
    } catch (error) {
      console.warn('Grammix stopped on a grammar:', error);
    }
    kept.set(source, compiled);
  }
  return kept.get(source);
}

/** What is wrong with a grammar. Grammix compiles most broken ones without complaint. */
function grammarProblem(compiled, source) {
  if (!compiled) {
    return (
      'Grammix stops on this grammar. It cannot read a range of letters beyond a to z: ' +
      'write their character numbers, such as [#10D0-#10F0].'
    );
  }
  const report = failure(compiled.toString());
  if (report) return 'This grammar has a mistake. ' + readableReport(report, source);
  const defined = new Set(compiled.rules.map(rule => rule[1]));
  const missing = new Set();
  for (const rule of compiled.rules) {
    for (const [, kind, name] of rule[4]) {
      if (kind === 1 && !defined.has(name)) missing.add(name);
    }
  }
  return missing.size ? `This grammar has no rule for: ${[...missing].join(', ')}` : null;
}

/* ---- Parsing ---- */

/** { result, xml, report, ambiguous }: report is Grammix's account of a failure, or null. */
function parse(compiled, input) {
  const result = compiled.parse(input);
  const written = result.toString();
  return {
    result,
    xml: written.replace(/^<\?xml[^>]*\?>\s*/, ''),
    report: failure(written),
    ambiguous: /^[^>]*\?>\s*<[^>]* ixml:state="ambiguous"/.test(written),
  };
}

/** Grammix's error report, which it returns as <ixml ixml:state="failed">, or null. */
function failure(xml) {
  const [, report] = xml.match(/<ixml ixml:state="failed">([\s\S]*)<\/ixml>\s*$/) || [];
  if (report === undefined) return null;
  return new DOMParser().parseFromString(`<ixml>${report}</ixml>`, 'text/xml').documentElement
    .textContent;
}

// Grammix reports the line and column, some context, then each character it would have
// accepted and the grammar rules behind it. Say the same without the rules, and when a
// line ended too soon, point at the end of that line rather than the start of the next.
function readableReport(report, text) {
  const lines = text.trimEnd().split('\n');
  const at = report.match(/at line (\d+) col (\d+)/);
  let line = at ? Math.min(Number(at[1]), lines.length) : lines.length;
  let column = at ? Number(at[2]) : 0;
  if (column === 0) {
    if (at && line > 1) line -= 1;
    column = lines[line - 1].length + 1;
  }
  const expected = new Set();
  for (const [, token] of report.matchAll(/^An? (.+) based on:$/gm)) {
    if (/^-?#0?a$/.test(token)) expected.add('a line break');
    else if (/^-?#[0-9a-f]+$/.test(token)) continue; // a tab or carriage return
    else if (token.includes('character matching')) expected.add('other text');
    else expected.add(token.replace(/^-/, ''));
  }
  const pointer = `Line ${line}, column ${column}:\n${lines[line - 1]}\n${' '.repeat(column - 1)}^`;
  return expected.size ? `${pointer}\nExpected here: ${[...expected].join(', or ')}` : pointer;
}
