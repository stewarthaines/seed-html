// Makes a first drawing for a game from a small kit of pictures and positions:
//   node make-drawing.mjs game.lcd --starter       writes game.kit.json, a form to fill in
//   node make-drawing.mjs game.lcd                 writes game.svg from game.kit.json
// It never overwrites a kit or a drawing. After that, the drawing is an ordinary
// file to edit; the kit isn't needed again. SYNTAX.md describes the kit.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import './parse.js';
const { parse, shapes, controls } = globalThis.LcdParse;

const INK = '#1a201e';
const DARK = '#1f2427';
const CASE = '#f0eee7';
const FONT = "font-family:'Avenir Next','Helvetica Neue',Arial,sans-serif";
const DIGITS = 4;
// One score digit, 22 wide and 36 tall.
const BARS = {
  a: 'M3 0 H19 L15 5 H7 Z', b: 'M20 2 V17 L15 14 V6 Z', c: 'M20 19 V34 L15 30 V22 Z', d: 'M3 36 H19 L15 31 H7 Z',
  e: 'M2 19 V34 L7 30 V22 Z', f: 'M2 2 V17 L7 14 V6 Z', g: 'M4 18 L7 15.5 H15 L18 18 L15 20.5 H7 Z',
};
const KEYS = ['help', 'shapes', 'page', 'screens', 'score', 'places', 'pictures', 'offsets', 'mirror', 'scenery'];
const CROSS = 'M-20 -80 H20 Q28 -80 28 -72 V-28 H72 Q80 -28 80 -20 V20 Q80 28 72 28 H28 V72 Q28 80 20 80 H-20 Q-28 80 -28 72 V28 H-72 Q-80 28 -80 20 V-20 Q-80 -28 -72 -28 H-28 V-72 Q-28 -80 -20 -80 Z';
const BAR = 'M-72 -28 H72 Q80 -28 80 -20 V20 Q80 28 72 28 H-72 Q-80 28 -80 20 V-20 Q-80 -28 -72 -28 Z';

const round = n => Number(n.toFixed(2));
const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const label = name => `id="${name}" inkscape:label="${name}"`;

/** A shape's name taken apart: what it is, where, and how. */
function take(name) {
  const [thing, second, pose] = name.split('-');
  const place = /^([a-z])(\d+)$/.exec(second || '');
  if (place) return { thing, pose, place: second, row: place[1], line: place[1], n: Number(place[2]) };
  return { thing, line: second === undefined ? null : `${thing}-`, n: second === undefined ? 0 : Number(second) };
}

/** The pictures that would do for a shape, the most particular first. */
const choices = ({ thing, pose, row }, name) => pose
  ? [name, `${thing}-${row}-${pose}`, `${thing}-${pose}`]
  : row ? [name, `${thing}-${row}`, thing] : [name, thing];

/** Every shape but the score, with the ones shown in turn that the kit draws. */
function wanted(def, kit) {
  const names = shapes(def);
  for (const rule of def.rules)
    for (const a of rule.actions)
      if (a.how === 'in turn') for (const key of Object.keys(kit.pictures || {})) if (new RegExp(`^${a.name}-\\d+$`).test(key)) names.add(key);
  return [...names];
}

/** The form for one game: every picture and position it needs, left empty. */
export function starter(def) {
  const names = wanted(def, {});
  const places = {};
  const pictures = {};
  const offsets = {};
  const lines = new Map();
  const where = {};
  for (const name of names) {
    const s = take(name);
    if (s.place) (where[s.pose ? `${s.thing}-${s.pose}` : s.thing] ??= []).push(s.place);
    const inTurn = def.rules.some(r => r.actions.some(a => a.how === 'in turn' && a.name === s.thing));
    pictures[inTurn ? name : s.pose ? `${s.thing}-${s.pose}` : s.thing] = '';
    if (s.place) offsets[s.pose ? `${s.thing}-${s.pose}` : s.thing] = [0, 0];
    if (inTurn || s.line === null) places[name] = null;
    else lines.set(s.line, [...(lines.get(s.line) || []), s.n]);
  }
  const walked = new Set([...def.player.walk, ...def.movers.flatMap(m => m.paths)].flat().map(place => place[0]));
  for (const [line, all] of lines) {
    const numbers = [...new Set(all)].sort((a, b) => a - b);
    // Places that are only climbed through are seldom in a row.
    const given = /^[a-z]$/.test(line) && !walked.has(line) ? numbers : [numbers[0], numbers[numbers.length - 1]];
    for (const n of given) places[`${line}${n}`] = null;
  }
  return {
    help: [
      'shapes: where each thing is drawn. For your information; changing it does nothing.',
      'pictures: an SVG path (the d attribute) for each thing, drawn around 0,0, or a list of paths used by turns along a row. For feet on a floor, put the feet at 0,0.',
      'For one row or one place, add a picture or an offset with its name: "worker-l", "worker-b3", "worker-b-jump". For things shown in turn, add as many as you like: "city-2", "city-3".',
      'places: [x, y] of each place named. Others in the same row are spaced evenly between them; add any that are not, by name.',
      'offsets: how far a thing stands from the middle of its place. Two things that can be at one place must not overlap, so set them side by side.',
      'mirror: the rows where a thing faces the other way, such as {"robot": "bd"}. Its offset is mirrored too.',
      'scenery: SVG for what is behind the glass (backdrop), printed on it (printed) and on the case (case).',
    ],
    shapes: Object.fromEntries(Object.entries(where).map(([thing, list]) => [thing, list.join(' ')])),
    page: [669, 951],
    screens: [[34, 62, 601, 382], [34, 508, 601, 262]],
    score: [506, 72],
    places,
    pictures,
    offsets,
    mirror: {},
    scenery: { backdrop: '', printed: '', case: '' },
  };
}

const isPair = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

/** Where each place and numbered shape is, spacing out those not given. */
function placer(places) {
  const lines = new Map();
  for (const [key, at] of Object.entries(places)) {
    const m = /^([a-z]|[a-z]+-)(\d+)$/.exec(key);
    if (m && isPair(at)) lines.set(m[1], [...(lines.get(m[1]) || []), { n: Number(m[2]), at }]);
  }
  for (const list of lines.values()) list.sort((a, b) => a.n - b.n);
  return (line, n) => {
    const list = lines.get(line) || [];
    const exact = list.find(p => p.n === n);
    if (exact) return exact.at;
    const after = list.findIndex(p => p.n > n);
    if (after <= 0) return null;
    const [a, b] = [list[after - 1], list[after]];
    const share = (n - a.n) / (b.n - a.n);
    return [0, 1].map(i => a.at[i] + (b.at[i] - a.at[i]) * share);
  };
}

/** The drawing, as SVG text, or what is wrong with the kit. */
export function drawingFrom(def, kit) {
  const problems = [];
  const { page, screens, score, places = {}, pictures = {}, offsets = {}, mirror = {}, scenery = {} } = kit;
  for (const key of Object.keys(kit)) if (!KEYS.includes(key)) problems.push(`The kit has no use for "${key}". It holds ${KEYS.slice(2).join(', ')}.`);
  if (!isPair(page)) problems.push('"page" needs a width and a height, such as [669, 951].');
  if (!Array.isArray(screens) || !screens.length || !screens.every(s => Array.isArray(s) && s.length === 4 && s.every(Number.isFinite))) problems.push('"screens" needs at least one [x, y, width, height].');
  if (!isPair(score)) problems.push('"score" needs [x, y], the top left corner of the score.');
  const names = wanted(def, kit);
  const at = placer(places);
  const placed = new Set();
  const missing = { pictures: new Set(), places: new Set() };
  const list = [];
  for (const name of names) {
    const s = take(name);
    const key = choices(s, name).find(k => pictures[k] && pictures[k].length);
    if (!key) missing.pictures.add(s.pose ? `${s.thing}-${s.pose}` : s.thing);
    let spot = isPair(places[name]) ? places[name] : null;
    if (spot) placed.add(name);
    else if (s.line !== null) spot = at(s.line, s.n);
    if (!spot) missing.places.add(s.place || name);
    if (!key || !spot) continue;
    const variants = [].concat(pictures[key]);
    const which = (s.place ? s.n : Math.max(0, s.n - 1)) % variants.length;
    const flip = Boolean(s.place && (mirror[s.thing] || '').includes(s.row));
    const [dx, dy] = offsets[choices(s, name).find(k => offsets[k])] || [0, 0];
    list.push({ name, part: variants.length > 1 ? `${key}-${which + 1}` : key, body: variants[which], x: round(spot[0] + (flip ? -dx : dx)), y: round(spot[1] + dy), flip });
  }
  if (missing.pictures.size) problems.push(`"pictures" needs: ${[...missing.pictures].join(', ')}.`);
  if (missing.places.size) problems.push(`"places" needs [x, y] for: ${[...missing.places].join(', ')}, or for places either side in the same row.`);
  // A general picture that closer ones have made unneeded does no harm.
  const known = new Set(names.flatMap(name => choices(take(name), name)));
  const things = [...new Set(names.map(name => take(name).thing))];
  // What to use instead of a name the game doesn't have.
  const instead = key => {
    const [thing] = key.split('-');
    if (!things.includes(thing)) return ` It has ${things.join(', ')}.`;
    if (/^[a-z]+-\d+$/.test(key)) return ` For pictures shown one after another, the rule must say "show ${thing} in turn".`;
    const at = names.map(take).filter(s => s.thing === thing && s.place).map(s => s.place);
    return at.length ? ` "${thing}" is drawn at ${[...new Set(at)].join(' ')}.` : ` Call it "${thing}".`;
  };
  const strange = new Map();
  for (const key of Object.keys(pictures).filter(k => !known.has(k))) strange.set(instead(key), [...(strange.get(instead(key)) || []), key]);
  for (const [more, keys] of strange) problems.push(`The game has no use for the picture${keys.length > 1 ? 's' : ''} ${keys.map(k => `"${k}"`).join(', ')}.${more}`);
  for (const key of Object.keys(pictures)) {
    for (const d of [].concat(pictures[key]))
      if (typeof d !== 'string' || (d.trim() && !/^\s*[Mm][\d\s,.eE+\-MmZzLlHhVvCcSsQqTtAa]*$/.test(d))) problems.push(`The picture "${key}" isn't an SVG path: only what goes in its d attribute, starting with M.`);
  }
  for (const key of Object.keys(offsets)) {
    if (!isPair(offsets[key])) problems.push(`The offset for "${key}" needs [x, y].`);
    if (!names.some(name => choices(take(name), name).includes(key))) problems.push(`The game has nothing called "${key}" to offset.${instead(key)}`);
  }
  for (const key of Object.keys(mirror)) if (!names.some(name => take(name).thing === key)) problems.push(`The game has nothing called "${key}" to mirror.`);
  const lost = [];
  for (const [key, spot] of Object.entries(places)) {
    if (spot !== null && !isPair(spot)) problems.push(`The place "${key}" needs [x, y].`);
    if (!placed.has(key) && !names.some(name => { const s = take(name); return s.place === key || `${s.line}${s.n}` === key; })) lost.push(key);
  }
  if (lost.length) problems.push(`The game has no place called ${lost.map(k => `"${k}"`).join(', ')}.`);
  for (const key of Object.keys(scenery)) if (!['backdrop', 'printed', 'case'].includes(key)) problems.push(`"scenery" has backdrop, printed and case, not "${key}".`);
  if (problems.length) return { problems };

  // The score is a picture for each bar, used again for each digit.
  const u = page[0] / 669;
  for (let digit = 1; digit <= DIGITS; digit++)
    for (const [bar, d] of Object.entries(BARS))
      list.push({ name: `score-${digit}-${bar}`, part: `bar-${bar}`, body: d, x: round(score[0] + (digit - 1) * 31 * u), y: score[1], size: round(u) });

  // What is drawn more than once is a linked copy of an original beside the page.
  const count = new Map();
  for (const s of list) count.set(s.part, (count.get(s.part) || 0) + 1);
  const drawn = body => `<path style="fill:${INK};fill-rule:evenodd" d="${escape(body.trim())}"/>`;
  const parts = [];
  const spots = new Map();
  const lcd = list.map(s => {
    const size = s.size && s.size !== 1 ? ` scale(${s.size})` : s.flip ? ' scale(-1 1)' : '';
    if (count.get(s.part) < 2) return `<g ${label(s.name)} transform="translate(${s.x} ${s.y})${size}">${drawn(s.body)}</g>`;
    if (!spots.has(s.part)) {
      const spot = [page[0] + 71 + (spots.size % 4) * 70, 90 + Math.floor(spots.size / 4) * 90];
      spots.set(s.part, spot);
      parts.push(`<g ${label(`part-${s.part}`)} transform="translate(${spot.join(' ')})">${drawn(s.body)}</g>`);
    }
    const [px, py] = spots.get(s.part);
    const back = `translate(${-px} ${-py})`;
    return `<use ${label(s.name)} xlink:href="#part-${s.part}" transform="${size ? `translate(${s.x} ${s.y})${size} ${back}` : `translate(${round(s.x - px)} ${round(s.y - py)})`}"/>`;
  });
  const layer = (name, body) => `<g inkscape:groupmode="layer" ${label(name)}>\n${body.filter(Boolean).join('\n')}\n</g>`;
  const glass = screens.map(([x, y, w, h]) => `<rect style="fill:#cdd2c3" x="${x}" y="${y}" width="${w}" height="${h}" rx="${8 * u}"/>`);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${page[0]}" height="${page[1]}" viewBox="0 0 ${page.join(' ')}">
<title>${escape(def.title)}</title>
${layer('parts', parts)}
${layer('backdrop', [...glass, scenery.backdrop])}
${layer('printed', [scenery.printed])}
${layer('lcd', lcd)}
${layer('case', [...machine(def, kit, u), scenery.case])}
</svg>
`;
  return { problems, svg, shapes: list.length };
}

/** The standard case: a body with holes for the screens, words, and the buttons the game needs. */
function machine(def, { page: [width, height], screens }, u) {
  const n = v => round(v * u);
  const box = (x, y, w, h, r) => `M${x + r} ${y} h${round(w - 2 * r)} a${r} ${r} 0 0 1 ${r} ${r} v${round(h - 2 * r)} a${r} ${r} 0 0 1 ${-r} ${r} h${round(2 * r - w)} a${r} ${r} 0 0 1 ${-r} ${-r} v${round(2 * r - h)} a${r} ${r} 0 0 1 ${r} ${-r} Z`;
  const edge = n(6);
  const across = round(width - 2 * edge);
  const body = (name, top, bottom, holes) => `<path ${label(name)} style="fill:${CASE};fill-rule:evenodd;stroke:#dad7cc;stroke-width:${n(2)}" d="${box(edge, top, across, round(bottom - top), n(26))} ${holes.map(([x, y, w, h]) => box(x, y, w, h, n(8))).join(' ')}"/>`;
  const out = [];
  const [first, second] = [...screens].sort((a, b) => a[1] - b[1]);
  const gap = second && screens.length === 2 ? [first[1] + first[3], second[1]] : null;
  if (gap && gap[1] - gap[0] >= n(50)) {
    // Two screens, one above the other: two halves and a hinge, on the page's fold where it can be.
    const fold = height / 2 > gap[0] + n(25) && height / 2 < gap[1] - n(25) ? height / 2 : (gap[0] + gap[1]) / 2;
    const top = round(fold - n(20));
    const bottom = round(fold + n(20));
    const leaf = x => `M${n(x)} ${top} h${n(90)} v${n(40)} h${n(-90)} Z`;
    out.push(`<path ${label('hinge')} style="fill:#a9a69c" d="${leaf(70)} ${leaf(509)}"/>`, body('case-top', edge, top, [first]), body('case-bottom', bottom, height - edge, [second]));
  } else out.push(body('case-body', edge, height - edge, screens));
  screens.forEach(([x, y, w, h], i) => out.push(`<rect ${label(`bezel-${i + 1}`)} style="fill:none;stroke:${DARK};stroke-width:${n(4)}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${n(8)}"/>`));

  const text = (x, y, size, weight, words, more = '', name = '') => `<text ${name && `${label(name)} `}x="${x}" y="${y}" style="${FONT};font-size:${n(size)}px;font-weight:${weight};fill:${DARK}${more}">${escape(words)}</text>`;
  // Words sit above the first screen: the title, the message, the best score.
  const line = round(first[1] - n(19));
  const messages = [def.ready, def.over, ...def.rules.flatMap(r => r.actions).filter(a => a.do === 'say').map(a => a.words)];
  const longest = Math.max(...messages.map(m => m.length));
  const titleSize = Math.min(23, 23 * 13 / Math.max(13, def.title.length));
  const from = 36 + def.title.length * titleSize * 0.85 + 20;
  const messageSize = Math.min(19, (550 - from) / (longest * 0.5));
  out.push(
    text(n(36), line, titleSize, 700, def.title.toUpperCase(), `;letter-spacing:${n(titleSize / 6)}px`),
    text(n(from), line, messageSize, 400, def.ready, '', 'status'),
    text(round(width - n(38)), line, 19, 400, 'Best 0', ';text-anchor:end', 'best'),
  );

  // Buttons fill the space below the last screen.
  const top = Math.max(...screens.map(([, y, , h]) => y + h));
  const size = round(Math.min(u, (height - top - n(12)) / 172));
  const middle = round((top + height - edge) / 2);
  const has = controls(def);
  const upright = has.includes('up');
  const arrow = (name, turn) => `<path ${label(`press-${name}`)} style="fill:#8d9892" transform="translate(0 -2) rotate(${turn})" d="M0 -68 L11 -48 H-11 Z"/>`;
  const shape = upright ? CROSS : BAR;
  const word = (words, y, points) => `<text x="0" y="${y}" style="${FONT};font-size:${points}px;font-weight:600;fill:${DARK};text-anchor:middle">${escape(words)}</text>`;
  const pill = (name, words, y) => `<g ${label(`press-${name}`)} transform="translate(${n(has.includes('jump') ? 376 : 540)} ${round(middle + y * size)}) scale(${size})"><rect x="-62" y="-25" width="124" height="50" rx="25" style="fill:#d9d6cb"/>${word(words, 7, 19)}</g>`;
  const say = (name, words) => def.labels[name] || words;
  out.push(`<g ${label('rocker')} transform="translate(${n(162)} ${middle}) scale(${size})">
<path style="fill:#080d0b" d="${shape}"/><path style="fill:#222b27;stroke:#3b4641;stroke-width:1.5" transform="translate(0 -2) scale(0.96)" d="${shape}"/>
<circle style="fill:#1a221e;stroke:#111815;stroke-width:2" cy="-2" r="17"/>
${[['up', 0], ['right', 90], ['down', 180], ['left', 270]].filter(([name]) => has.includes(name)).map(([name, turn]) => arrow(name, turn)).join('\n')}
</g>`,
  pill('start', say('start', 'Start'), -43), pill('sound', say('sound on', 'Sound on'), 43));
  if (has.includes('jump')) out.push(`<g ${label('press-jump')} transform="translate(${n(548)} ${middle}) scale(${size})"><ellipse rx="88" ry="82" style="fill:#e8682c"/>${word(say('jump', 'Jump'), 8, 24)}</g>`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('-'));
  const stop = message => { console.error(message); process.exit(1); };
  if (!file || !existsSync(file)) stop(`${file ? `There is no file ${file}.\n` : ''}Usage: node make-drawing.mjs game.lcd --starter, then node make-drawing.mjs game.lcd`);
  const base = file.replace(/\.[^./]*$/, '');
  const [kitFile, svgFile] = [`${base}.kit.json`, `${base}.svg`];
  const { def, problems } = parse(readFileSync(file, 'utf8'));
  if (problems.length) stop(`The rules have mistakes; put them right first with check-game.mjs.\n${problems.map(p => `  ${p.line ? `line ${p.line}: ` : ''}${p.message}`).join('\n')}`);
  if (args.includes('--starter')) {
    if (existsSync(kitFile)) stop(`${kitFile} is there already, and is left as it is.`);
    // One line for each entry, so a position is easy to find and change.
    const text = JSON.stringify(starter(def), null, 2).replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)*)\s+\]/g, (_, all) => `[${all.replace(/\s+/g, ' ')}]`);
    writeFileSync(kitFile, `${text}\n`, { flag: 'wx' });
    console.log(`Wrote ${kitFile}. Fill it in, then run this again without --starter.`);
  } else {
    if (!existsSync(kitFile)) stop(`There is no ${kitFile}. Begin with --starter.`);
    if (existsSync(svgFile)) stop(`${svgFile} is there already. This tool never overwrites a drawing: edit that one, or move it away first.`);
    let kit;
    try {
      kit = JSON.parse(readFileSync(kitFile, 'utf8'));
    } catch (error) {
      stop(`${kitFile} isn't JSON: ${error.message}`);
    }
    const made = drawingFrom(def, kit);
    if (made.problems.length) stop(`Nothing drawn. The kit needs changes:\n${made.problems.map(p => `  ${p}`).join('\n')}`);
    writeFileSync(svgFile, made.svg, { flag: 'wx' });
    console.log(`Wrote ${svgFile}: ${made.shapes} shapes. Now look at it and check for overlaps:\n  node check-game.mjs ${file} ${svgFile} --pictures .`);
  }
}
