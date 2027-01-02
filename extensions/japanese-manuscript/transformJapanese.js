/**
 * Japanese Manuscript: reads the marks Japanese fiction writers type, beside
 * any text format. What it reads is described in SYNTAX.md. In order:
 *
 * - A paragraph with kana or kanji in it becomes a paragraph for each line.
 *   Each but the last of a run has the class "line".
 * - A paragraph starting with one to six hashes and a space, wide or narrow,
 *   becomes a heading of that level.
 * - 漢字《かんじ》 and ｜any word《reading》 become <ruby>, and 《《word》》
 *   becomes <em class="sesame">. The rules are those of the novel site
 *   Kakuyomu; where its help page is silent, SYNTAX.md says what was chosen.
 *
 * The two class names are in the stylesheet of books already made, so neither
 * can be renamed.
 *
 * @param {Document} htmlDocument - the chapter's rendered DOM (HTML)
 * @param {string} idref - spine item id for this chapter (unused)
 * @param {object} ctx - transform context (unused)
 */
function transformDOM(htmlDocument, idref, ctx) {
  const { body } = htmlDocument;
  body.normalize();
  for (const p of body.querySelectorAll('p')) splitLines(p);
  for (const p of body.querySelectorAll('p')) makeHeading(p);
  readBrackets(body);
  return htmlDocument;
}

/** Whether a paragraph is directly in the page, a section, or one of `others`. */
function isTopLevel(p, ...others) {
  return ['body', 'section', ...others].includes(p.parentElement.localName);
}

/**
 * The paragraph's nodes, line by line. A line ends where the format left a line
 * end in the text, or at the <br> the built-in format writes for one. Markdown
 * and Djot write a <br> only for a break the author asked for, with a line end
 * straight after it, and that one stays inside its line.
 */
function linesOf(p) {
  const lines = [[]];
  let kept = false; // the last node was a <br> that stays
  for (const node of [...p.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = kept ? node.data.replace(/^\n/, '') : node.data;
      text.split('\n').forEach((part, i) => {
        if (i > 0) lines.push([]);
        if (part) lines[lines.length - 1].push(p.ownerDocument.createTextNode(part));
      });
      kept = false;
      continue;
    }
    const next = node.nextSibling;
    kept = node.localName === 'br' && next?.nodeType === Node.TEXT_NODE && /^\n/.test(next.data);
    if (node.localName === 'br' && !kept) lines.push([]);
    else lines[lines.length - 1].push(node);
  }
  return lines;
}

/** A paragraph for each line. One with a class is marked as special, by the
 *  author or another extension, and is left whole. */
function splitLines(p) {
  if (p.className || !isTopLevel(p, 'blockquote')) return;
  if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(p.textContent)) return;
  const lines = linesOf(p);
  if (lines.length < 2) return;

  const made = [];
  let previous = null; // the line before this one, when no gap is between them
  for (const nodes of lines) {
    // A line of spaces only, which a Japanese keyboard makes wide, is a gap.
    if (nodes.every(node => node.nodeType === Node.TEXT_NODE && !node.data.trim())) {
      previous = null;
      continue;
    }
    if (previous) previous.className = 'line';
    previous = p.ownerDocument.createElement('p');
    previous.append(...nodes);
    made.push(previous);
  }
  for (const { name, value } of p.attributes) made[0].setAttribute(name, value);
  p.replaceWith(...made);
}

function makeHeading(p) {
  const first = p.firstChild;
  if (first?.nodeType !== Node.TEXT_NODE || !isTopLevel(p)) return;
  const mark = /^([#＃]{1,6})[ \t\u3000]+/.exec(first.data);
  if (!mark || p.textContent.trim() === mark[1]) return;

  first.data = first.data.slice(mark[0].length);
  const heading = p.ownerDocument.createElement(`h${mark[1].length}`);
  for (const { name, value } of p.attributes) heading.setAttribute(name, value);
  if (heading.className === 'line') heading.removeAttribute('class');
  heading.append(...p.childNodes);
  p.replaceWith(heading);
}

function readBrackets(body) {
  const doc = body.ownerDocument;
  // The Han script has 々 and 〇 in it, but not these two.
  const kanji = '[\\p{Script=Han}〆ヶ]';
  const reading = '《(?<reading>[^《》\\n]{1,50})》';
  const marks = new RegExp(
    [
      '《{3,}|》{3,}', // not a mark of ours: stays as typed
      '《《(?<dots>[^《》\\n]+)》》(?!》)',
      '[｜|](?<plain>《)',
      `[｜|](?=\\S)(?<word>[^《》｜|\\n]{1,20})${reading}`,
      `(?<!${kanji})(?<kanji>${kanji}{1,20})${reading.replace('reading', 'kanjiReading')}`,
    ].join('|'),
    'gu'
  );

  const element = (name, text) => {
    const el = doc.createElement(name);
    el.textContent = text;
    return el;
  };
  const ruby = (word, text) => {
    const el = element('ruby', word);
    // The round brackets are for reading systems that can't show a reading.
    el.append(element('rp', '（'), element('rt', text), element('rp', '）'));
    return el;
  };
  const dotted = text => {
    const el = element('em', text);
    el.className = 'sesame';
    return el;
  };

  const texts = [];
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data.includes('《')) continue;
    if (node.parentElement.closest('pre, code, script, style, svg, math, ruby')) continue;
    texts.push(node);
  }
  for (const node of texts) {
    const parts = [];
    let from = 0;
    for (const match of node.data.matchAll(marks)) {
      const { dots, plain, word, reading, kanji, kanjiReading } = match.groups;
      parts.push(node.data.slice(from, match.index));
      from = match.index + match[0].length;
      if (dots) parts.push(dotted(dots));
      else if (word) parts.push(ruby(word, reading));
      else if (kanji) parts.push(ruby(kanji, kanjiReading));
      else parts.push(plain ?? match[0]);
    }
    if (from === 0) continue;
    parts.push(node.data.slice(from));
    node.replaceWith(...parts.filter(part => part !== ''));
  }
}
