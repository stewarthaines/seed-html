// Turns the author's drawing into the picture a page carries. Needs a DOM.
(function (root) {
  'use strict';
  const INKSCAPE = 'http://www.inkscape.org/namespaces/inkscape';
  const SVG = 'http://www.w3.org/2000/svg';
  const XLINK = 'http://www.w3.org/1999/xlink';
  const XML = 'http://www.w3.org/XML/1998/namespace';
  const LAYERS = ['backdrop', 'printed', 'lcd', 'case'];
  // They run code, bring in a page, or could change an address after it was checked.
  const REFUSED = ['script', 'foreignObject', 'animate', 'animateMotion', 'animateTransform', 'set'];
  const PREFIX = 'lcd-'; // the page may have ids of its own
  const named = el => el.getAttributeNS(INKSCAPE, 'label') || el.id;

  /** Keeps references inside the drawing, pointing at the prefixed ids. */
  const local = (text, outside) => text
    .replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (all, quote, to) => {
      if (to[0] === '#') return `url(#${PREFIX}${to.slice(1)})`;
      if (/^data:/i.test(to)) return all;
      outside.add(to);
      return 'none';
    })
    .replace(/@import[^;]*;?/gi, rule => { outside.add(rule); return ''; });

  /** Removes what a page shouldn't carry; returns what pointed outside the drawing. */
  function clean(svg) {
    const outside = new Set();
    const ids = new Set([svg, ...svg.querySelectorAll('[id]')].map(el => el.id).filter(Boolean));
    for (const el of [svg, ...svg.querySelectorAll('*')]) {
      if (el.namespaceURI !== SVG || REFUSED.includes(el.localName)) { el.remove(); continue; }
      if (el.localName === 'style')
        // Only what is before a { can name an element by its id.
        el.textContent = local(el.textContent, outside).replace(/[^{}]+(?=\{)/g, names =>
          names.replace(/#([\w-]+)/g, (all, id) => (ids.has(id) ? `#${PREFIX}${id}` : all)));
      for (const a of [...el.attributes]) {
        const space = a.namespaceURI;
        if (a.localName === 'href' && (!space || space === XLINK)) {
          if (a.value[0] === '#') el.setAttributeNS(space, a.name, `#${PREFIX}${a.value.slice(1)}`);
          else if (el.localName !== 'image' || !/^data:image\//i.test(a.value)) {
            if (el.localName !== 'a') outside.add(a.value);
            el.removeAttributeNode(a);
          }
        } else if (a.name === 'id') el.id = PREFIX + a.value;
        else if ((space && space !== XLINK && space !== XML) || /^on/i.test(a.name)) el.removeAttributeNode(a);
        else if (/url\(/i.test(a.value)) a.value = local(a.value, outside);
      }
    }
    return [...outside];
  }

  /** Marks up `text`: layers by class, LCD shapes and buttons by name. */
  function prepare(text, opening) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = doc.documentElement;
    if (doc.querySelector('parsererror') || svg.localName !== 'svg') return { problems: ['The drawing is not well-formed SVG.'] };
    const problems = [];
    if (!/^\s*[-\d.]+[\s,]+[-\d.]+[\s,]+[\d.]+[\s,]+[\d.]+\s*$/.test(svg.getAttribute('viewBox') || ''))
      problems.push('The drawing needs a viewBox, which says how big its page is, such as viewBox="0 0 669 951".');
    const layers = {};
    for (const el of [...svg.children]) if (el.localName === 'g') layers[named(el)] = el;
    for (const name of LAYERS) if (layers[name]) layers[name].setAttribute('class', name);
    if (!layers.lcd) problems.push('The drawing has no layer called "lcd".');
    if (problems.length) return { problems };
    // Copies find their original there, but it is never drawn itself.
    if (layers.parts) {
      const defs = doc.createElementNS(SVG, 'defs');
      layers.parts.replaceWith(defs);
      defs.append(...layers.parts.children);
    }
    const shapes = [];
    const buttons = [];
    const twice = new Set();
    for (const el of layers.lcd.children) {
      if (el.namespaceURI !== SVG) continue;
      const name = named(el);
      if (shapes.includes(name)) twice.add(name);
      shapes.push(name);
      el.setAttribute('data-seg', name);
      if (opening.includes(name)) el.setAttribute('class', 'on');
      else el.removeAttribute('class');
    }
    for (const name of twice) problems.push(name ? `Two shapes are called "${name}".` : 'Some shapes in the "lcd" layer have no name.');
    for (const el of layers.case ? layers.case.querySelectorAll('*') : []) {
      const name = named(el);
      if (/^press-[a-z]+$/.test(name)) {
        el.setAttribute('data-button', name.slice(6));
        buttons.push(name.slice(6));
      }
      if (['status', 'best', 'rocker'].includes(name)) el.setAttribute('data-part', name);
    }
    for (const to of clean(svg)) problems.push(`The drawing uses something outside itself (${to.slice(0, 60)}). Embed pictures in the drawing, and leave out other links.`);
    const turns = {};
    let digits = 0;
    for (const name of shapes) {
      const [first, n, more] = name.split('-');
      if (/^\d+$/.test(n || '') && !more) turns[first] = Math.max(turns[first] || 0, Number(n));
      if (first === 'score') digits = Math.max(digits, Number(n));
    }
    // It fills the page's box, whatever size it was drawn at.
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    return { problems, svg, shapes, buttons, turns, digits };
  }
  root.LcdDrawing = { prepare };
})(globalThis);
