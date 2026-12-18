/**
 * Generated pages: the docs home, one index per book, and the /docs/ entry.
 */

import { escape, shell, STRINGS } from './lib/shell.js';
import { SEARCH_BUNDLE } from './lib/search.js';

export function homePage({ language, books }) {
  const t = STRINGS[language];
  const cards = books
    .map(
      book => `<li><h2><a href="${book.url}">${escape(book.title)}</a></h2>
<p>${escape(book.description)}</p></li>`
    )
    .join('\n');
  return shell({
    language,
    title: t.siteTitle,
    books,
    main: `<h1>${t.siteTitle}</h1>
<p>${escape(t.homeIntro)}</p>
<ul class="docs-cards">
${cards}
</ul>`,
  });
}

export function bookPage({ language, books, book }) {
  const chapters = book.chapters
    .map(chapter => `<li><a href="${chapter.url}">${escape(chapter.title)}</a></li>`)
    .join('\n');
  return shell({
    language,
    title: book.title,
    books,
    currentBook: book,
    main: `<h1>${escape(book.title)}</h1>
<p>${escape(book.description)}</p>
<ol class="docs-chapter-list">
${chapters}
</ol>`,
  });
}

/**
 * The search page. The header's search form submits here with ?q=; Pagefind's
 * UI runs the query against this language's index.
 */
export function searchPage({ language, books }) {
  const t = STRINGS[language];
  return shell({
    language,
    title: t.search,
    books,
    head: `<link rel="stylesheet" href="${SEARCH_BUNDLE}pagefind-ui.css">
<script src="${SEARCH_BUNDLE}pagefind-ui.js"></script>`,
    main: `<h1>${t.search}</h1>
<div id="docs-search"></div>
<script>
  (() => {
    const ui = new PagefindUI({
      element: '#docs-search',
      bundlePath: '${SEARCH_BUNDLE}',
      // Indexed URLs are already site-root paths (/docs/en/…); without this
      // Pagefind prefixes its own folder's parent and doubles /docs/.
      baseUrl: '/',
      showSubResults: true,
      showImages: false,
      autofocus: true,
    });
    const query = new URLSearchParams(location.search).get('q');
    if (query) ui.triggerSearch(query);
    // The header field and the page's own field are one search here.
    document.querySelector('.docs-search-form').hidden = true;
  })();
</script>`,
  });
}

/**
 * The seedhtml: vocabulary, at the prefix URI SEED.html declares in a book's
 * package document (SEEDHTML_PREFIX_URI, https://readitinabook.com/vocab/#).
 * Each term has an anchor named after it, so the prefix URI plus the term
 * resolves to its definition.
 */
export function vocabPage({ language, books }) {
  return shell({
    language,
    title: 'The seedhtml: vocabulary',
    books,
    main: `<h1>The <code>seedhtml:</code> vocabulary</h1>
<p>Terms SEED.html writes in the package document of the books it makes. The prefix is declared on the <code>package</code> element as <code>seedhtml: https://readitinabook.com/vocab/#</code>.</p>

<h2 id="source"><code>seedhtml:source</code></h2>
<p>A link relationship (<code>rel</code> on a <code>link</code> in the package metadata). It points to <code>SOURCE/README.txt</code>, the README at the top of the <code>SOURCE/</code> folder that holds the plain-text source the book was made from: its chapter texts, settings, transform scripts and extensions. The linked README is plain text (<code>media-type="text/plain"</code>); like any linked resource, it is not in the manifest.</p>
<pre><code>&lt;link rel="seedhtml:source" href="../SOURCE/README.txt" media-type="text/plain"/&gt;</code></pre>

<h2 id="viewport"><code>seedhtml:viewport</code></h2>
<p>A metadata property (<code>property</code> on a <code>meta</code> in the package metadata) recording the page size of a fixed-layout book, in the form <code>width=…, height=…</code>. It is the editor's own record of the size; reading systems size each page from that page's own <code>&lt;meta name="viewport"&gt;</code>.</p>
<pre><code>&lt;meta property="seedhtml:viewport"&gt;width=1024, height=768&lt;/meta&gt;</code></pre>`,
  });
}

/** /docs/ has no language of its own; it sends the reader to English. */
export function entryPage({ language }) {
  const target = `/docs/${language}/`;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta http-equiv="refresh" content="0; url=${target}">
<link rel="canonical" href="${target}">
<title>${STRINGS[language].siteTitle}</title>
</head>
<body><p><a href="${target}">${STRINGS[language].siteTitle}</a></p></body>
</html>
`;
}
