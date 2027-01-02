/**
 * Standard Novel: the few pieces of markup standard-novel.css cannot do alone.
 * The source each one reads is described in SYNTAX.md.
 *
 * - A page whose first block has the class titlepage, halftitlepage,
 *   dedication, epigraph or copyright-page is that kind of page: everything on
 *   it goes in a <section> with the class and the same word as its epub:type.
 *   The section and not <body>, whose attributes a PDF leaves out. A class
 *   further down the page, such as an epigraph under a chapter heading, marks
 *   no page.
 * - In an <h1> with a line break, what follows the break goes in
 *   <span class="heading-second">. It stays in the heading, because the
 *   contents list takes a chapter's label from there.
 * - In .verse, each line of a stanza goes in a <span>, so that a line too long
 *   for the screen can hang.
 *
 * The page names and .verse are in the text of books already written, so none
 * can be renamed or dropped.
 *
 * @param {Document} htmlDocument - the chapter's rendered DOM (HTML)
 * @param {string} idref - spine item id for this chapter (unused)
 * @param {object} ctx - transform context (unused)
 */
function transformDOM(htmlDocument, idref, ctx) {
  const PAGES = ['titlepage', 'halftitlepage', 'dedication', 'epigraph', 'copyright-page'];
  const body = htmlDocument.body;

  // Djot wraps a heading and what follows it in a <section>; Markdown does not.
  let first = body.firstElementChild;
  if (first && first.localName === 'section') first = first.firstElementChild;
  const page = first && PAGES.find(name => first.classList.contains(name));
  if (page) {
    const section = htmlDocument.createElement('section');
    section.className = page;
    section.setAttribute('epub:type', page);
    section.append(...body.childNodes);
    body.append(section);
  }

  const wrap = (nodes, before, className) => {
    const span = htmlDocument.createElement('span');
    if (className) span.className = className;
    before.parentNode.insertBefore(span, before);
    span.append(...nodes);
  };

  for (const br of htmlDocument.querySelectorAll('h1 > br:first-of-type')) {
    if (!br.nextSibling) continue;
    const rest = [...br.parentNode.childNodes];
    wrap(rest.slice(rest.indexOf(br) + 1), br.nextSibling, 'heading-second');
  }

  for (const stanza of htmlDocument.querySelectorAll('.verse p')) {
    let line = [];
    for (const node of [...stanza.childNodes, null]) {
      if (node && node.localName !== 'br') {
        line.push(node);
        continue;
      }
      if (line.length) wrap(line, line[0]);
      line = [];
    }
  }

  return htmlDocument;
}
