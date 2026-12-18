/**
 * abc2svg code-block transform.
 *
 * Renders ```abc2svg fenced code blocks (markdown: <pre><code
 * class="language-abc2svg">; textile: <pre class="abc2svg">) as SVG scores
 * using the bundled abc2svg (abc2svg global, engraving with the Bravura music
 * font) with js-yaml (jsyaml global) parsing an optional YAML frontmatter
 * section at the top of the block.
 *
 * Frontmatter:
 *   ---
 *   scales:
 *     narrow: 1.9
 *     wide: 1.15
 *     full: 0.69
 *   ---
 *   <ABC notation…>
 *
 * Each named scale is pre-rendered as its own variant
 * (div.abc2svg-variant.<name>) inside one div.abc2svg-container. Which variant
 * displays is pure CSS (Styles/abc2svg.css): a container query against the
 * reading column, with media-query and first-variant fallbacks — no
 * reading-system JavaScript (this replaces the old body-class approach driven
 * by a Scripts/responsive.js). The conventional names are narrow / wide /
 * full; the CSS only knows those three, so other names render but never
 * display.
 *
 * Scale semantics: the staff width is fixed (%%staffwidth 790) and the scale
 * factor sizes the engraving within it — a LARGER scale means bigger glyphs
 * and fewer measures per line, i.e. the variant suited to the NARROWEST
 * column. Variants are therefore sorted by scale DESCENDING so the first one
 * (the universal display fallback, .is-default) is the narrow-column variant.
 *
 * Repeat links: every end-repeat barline (a bar type starting with ":") becomes
 * an SVG link back to the engraved line holding its matching start repeat (a
 * bar type ending with ":"), or to the first line of music when the section
 * repeats from the beginning. The top staff's barline gets an
 * <a class="abc-repeat-link"> holding a bold ↺ (text.abc-repeat-cue) and a
 * transparent rect over the cue and that staff's barline; the staves below get
 * no link, so the tap area is only where the cue is drawn. The target line's
 * <svg> gets the id
 * abc<block>v<variant>s<line>-line; links stay within their own variant, so a
 * link never points into a hidden one. Frontmatter `repeat_links: false` turns
 * this off for a block. The stylesheet hides the links in print (PDF).
 *
 * Playing (process/ABC_PLAYBACK_EXTENSION.md): a block with `play: true`, in a
 * book with the Score player extension installed (its Scripts/score-player.js
 * in ctx.manifest), also gets what that extension's reading-system script needs
 * to play it, worked out here at edit time from the same engraving:
 *
 *   <div class="abc2svg-container" role="group" …>
 *     <div class="abc-play" data-play='{"v":[…],"n":[…]}' data-parts='{…}'/>
 *     <div class="abc2svg-variant …">
 *       <svg role="img" aria-hidden="true">…title…</svg>
 *       <div class="abc-line" data-starts="0 16"><svg role="img" aria-label="Line 1">…</svg></div>
 *
 * data-play holds v, the ids of the voices that sound (notes written with &
 * count as their own voice's; a voice of invisible rests is left out), and n,
 * the notes as played (repeats, endings, ties and P: parts unrolled by
 * abc2svg's own sndgen.js): [voice index, start s, MIDI pitch, length s,
 * vowel 0–4 for a e i o u, from the first vowel letter of the syllable sung].
 * data-parts is the block's `parts:` map of voice id to label, when it has one.
 * data-starts lists the times (s) playing reaches that line, once per pass.
 * Without the player, `play: true` is a preview warning and the score is
 * drawn as usual; without a ctx, nothing is added. The drawn SVG is the same
 * either way.
 *
 * @param {Document} document - the chapter's rendered DOM (HTML)
 * @param {string|undefined} idref - spine item idref for context-aware transforms
 * @param {object} [ctx] - transform context (src/lib/transform/TRANSFORM_CONTEXT.md);
 *   playing needs ctx.manifest
 * @returns {Document} the transformed document
 */
/*
 * What this transform relies on inside abc2svg (1.22.22), gathered here so an
 * upgrade has one list to check; the "abc2svg internals" test fails plainly
 * when one of them changes.
 *
 *   - Abc(user) with user.img_out(svg), user.errmsg(message, line, column) and
 *     user.anno_start(type, istart, iend, x, y, w, h, symbol); abc.tosvg(name, text)
 *   - abc.tunes, each [first symbol, voice table, , format]: the last one is
 *     the tune just engraved
 *   - abc.sx(), sy(), sh() and out_svg(), prototype members rebound to the
 *     newest Abc instance, so they work only while that instance is drawing
 *   - abc2svg.font_tb and abc2svg.font_st, the global font table that names
 *     each SVG's font classes
 *   - symbols: type (abc2svg.C.NOTE, REST, BAR), istart (offset in the
 *     engraved text), ts_next, time, ptim (play time, set by ToAudio), v
 *     (voice index), bar_type, a_ly (lyrics, each with t), and on bars where
 *     playing jumps rep_p, rep_s and part1; voice table entries have id, v
 *     and voice_down (the voice of the notes written with & in it)
 *   - sndgen.js: ToAudio().add(first, voices, format) and abc2svg.play_next(po),
 *     which starts playing 0.3 s after po.get_time()
 *   - the engraving is drawn at %%scale / 0.75 (see MAX_SCALE)
 */

/** Start abc2svg's global font table afresh. */
function resetFonts() {
  abc2svg.font_tb = []
  abc2svg.font_st = {}
}

/**
 * Engrave ABC text with abc2svg. user holds the img_out, errmsg and (optional)
 * anno_start callbacks; started(abc), if given, receives the instance before
 * engraving begins, for callbacks that draw with it. Returns abc.tunes, the
 * tunes engraved, in order.
 */
function engrave(name, text, user, started) {
  const abc = new abc2svg.Abc(user)
  if (started) started(abc)
  abc.tosvg(name, text)
  return abc.tunes
}

/** Whether abc2svg's playing code (sndgen.js) is loaded. */
function canPlay() {
  return typeof ToAudio === 'function' && typeof abc2svg.play_next === 'function'
}

/**
 * Namespace all ids (and their references) in one engraved line's <svg>. With
 * %%fullsvg set, every line of the score is its own self-contained SVG (so a
 * score splits cleanly across pages), and each full-width line defines the
 * same internal ids (e.g. the staff-lines def "stdeffalse"). Ids must be
 * unique in the chapter (epubcheck RSC-005), and lookups resolve
 * document-wide — even into display:none variants — so each SVG gets its own
 * prefix: block, variant and line. Done on the DOM, so text that happens to
 * read like markup (a title or lyric with id="…" in it) is left as written.
 * Repeat links already point at a line's final id, so they are left alone.
 */
function namespaceSvgIds(svg, prefix) {
  const url = (value) => value.replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    if (el.matches('a.abc-repeat-link')) continue
    for (const attr of Array.from(el.attributes)) {
      if (attr.name === 'id') attr.value = prefix + attr.value
      else if (attr.localName === 'href' && attr.value.startsWith('#')) attr.value = `#${prefix}${attr.value.slice(1)}`
      else if (attr.value.includes('url(#')) attr.value = url(attr.value)
    }
    if (el.localName === 'style') el.textContent = url(el.textContent)
  }
}

/**
 * Confine the rules in an engraved line's <style> to its score. abc2svg writes
 * them for a page of music alone, so its class names (.stroke, .box, .g, …)
 * would otherwise style the whole chapter. Each class a rule names gets the
 * score's prefix, in the rules and in the elements that carry it. Renaming
 * rather than adding an ancestor selector keeps rules reaching what abc2svg
 * draws through <use> (the staff lines of every line after the first): a
 * <use> copy has no ancestors to match. A rule naming no class (a bare tspan)
 * is confined by `.abc2svg-container` instead. The rules stay in the SVG, for
 * reading systems that leave out the book's stylesheet. Classes no rule names
 * (the extension's own, such as abc-repeat-link) are left as they are.
 */
function scopeSvgClasses(svg, prefix) {
  const styles = Array.from(svg.querySelectorAll('style'))
  const defined = new Set()
  for (const style of styles) {
    for (const [, , selectors] of style.textContent.matchAll(/(^|\})([^{}@]+)\{/g)) {
      for (const m of selectors.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) defined.add(m[1])
    }
  }
  const rename = (name) => (defined.has(name) ? prefix + name : name)
  for (const style of styles) {
    style.textContent = style.textContent.replace(/(^|\})([^{}@]+)\{/g, (m, close, selectors) => {
      const scoped = selectors
        .split(',')
        .map((sel) => {
          const trimmed = sel.trim()
          if (!trimmed) return sel
          if (!/\.-?[_a-zA-Z]/.test(trimmed)) return `.abc2svg-container ${trimmed}`
          return trimmed.replace(/\.(-?[_a-zA-Z][\w-]*)/g, (c, name) => `.${rename(name)}`)
        })
        .join(',')
      return `${close}${selectors.match(/^\s*/)[0]}${scoped}{`
    })
  }
  for (const el of [svg, ...svg.querySelectorAll('[class]')]) {
    const value = el.getAttribute('class')
    if (!value) continue
    el.setAttribute('class', value.split(/\s+/).map(rename).join(' '))
  }
}

/**
 * Repeat links for one variant's render. Returns the abc2svg anno_start
 * callback, which sees every barline before its line's img_out and writes the
 * link into the line being drawn (abc.out_svg, with abc.sx/sy/sh converting the
 * barline's box to that line's coordinates), and the set of lines linked to.
 * getAbc is a getter because the callback is created before the Abc instance.
 */
function repeatLinker(getAbc, getLine, lineId) {
  let firstLine = 0
  let openStart = null
  const targets = new Set()
  const cued = new Set()
  return {
    targets,
    anno_start(type, istart, iend, x, y, w, h, s) {
      if (type !== 'bar') return
      const abc = getAbc()
      const line = getLine()
      if (!firstLine) firstLine = line
      const t = s.bar_type || ''
      if (t.startsWith(':')) {
        const target = openStart != null ? openStart : firstLine
        targets.add(target)
        // One link per barline, on the first (top) staff it is drawn on: the
        // ↺ and a tap area from above the cue to the foot of that staff, leaning
        // left over the repeat dots, like the bar line itself.
        const key = `${line}:${s.time}`
        if (!cued.has(key)) {
          cued.add(key)
          const ry = abc.sy(y)
          const cx = abc.sx(x + w / 2)
          const top = ry - 24
          abc.out_svg(
            `<a class="abc-repeat-link" xlink:href="#${lineId(target)}">` +
              `<rect fill="#000" fill-opacity="0" x="${(cx - 56).toFixed(1)}" y="${top.toFixed(1)}"` +
              ` width="80" height="${(ry + abc.sh(h) - top).toFixed(1)}"/>` +
              `<text class="abc-repeat-cue" x="${cx.toFixed(1)}" y="${(ry - 5).toFixed(1)}"` +
              ` font-family="serif" font-size="20" font-weight="bold" text-anchor="middle">\u21ba</text>` +
              '</a>\n',
          )
        }
      }
      if (t.endsWith(':')) openStart = line
    },
  }
}

/** The score player extension's reading-system script, as its manifest href. */
const PLAYER_SCRIPT = 'Scripts/score-player.js'
const VOWELS = 'aeiou'

/**
 * Whether the book has the score player installed. Without a ctx (a host that
 * passes none) the answer is no.
 */
function playerInstalled(ctx) {
  return !!(
    ctx &&
    Array.isArray(ctx.manifest) &&
    ctx.manifest.some((item) => item && item.href === PLAYER_SCRIPT)
  )
}

/**
 * The notes of one engraved tune in playing order, from abc2svg's own playing
 * code (sndgen.js): ToAudio stamps each symbol's play time, and play_next walks
 * them with repeats, endings, ties and P: parts unrolled. With no look-ahead
 * limit play_next does the whole tune in one synchronous pass, handing each
 * note to note_run instead of to a sound system. Runs after the tune is drawn,
 * since ToAudio changes grace-note times and tie flags on the symbols.
 * Returns [{ s, midi, t, d }] with t and d in seconds from the tune's start.
 */
function playedNotes(tune) {
  const [first, voiceTb, , cfmt] = tune
  ToAudio().add(first, voiceTb, cfmt)
  const out = []
  abc2svg.play_next({
    conf: { speed: 1 },
    s_cur: first,
    s_end: null,
    tgen: Infinity,
    get_time: () => 0,
    note_run: (po, s, midi, t, d) => out.push({ s, midi, t, d }),
    midi_ctrl() {},
    midi_prog() {},
    v_c: [],
    c_i: [],
  })
  // play_next starts playing 0.3 s after get_time(), at the first symbol.
  const start = 0.3 - (first.ptim || 0)
  out.forEach((e) => {
    e.t -= start
  })
  return out
}

const ms = (x) => Math.round(x * 1000) / 1000

/**
 * The playing data for a tune: the voices that sound and their notes, each
 * with the vowel to sing, plus the timeline line starts are worked out from.
 *
 *   v: voice ids, of the voices that sound (notes written with & count as
 *      their own voice's; a voice of invisible rests gets no entry)
 *   n: [[voice, start s, MIDI pitch, length s, vowel 0–4 (a e i o u)], …]
 *   timeline: [[source offset in the ABC body, start s], …] in playing order
 *
 * A note's vowel is that of the syllable sung on it (a repeated passage takes
 * its next verse line on each pass), or else of the syllable most recently
 * begun in any part, so a held or untexted note carries on the vowel being
 * sung. offset is the length of what was engraved before the ABC body.
 */
function playData(tune, offset) {
  const voiceTb = tune[1]
  const played = playedNotes(tune)
  // A symbol's pass through a repeat: a chord's notes share one.
  const pass = new Map()
  const sung = [] // [start, vowel, symbol]
  played.forEach((e) => {
    const seen = pass.get(e.s)
    if (seen && seen.t === e.t) return
    const n = seen ? seen.n + 1 : 1
    pass.set(e.s, { t: e.t, n })
    const ly = e.s.a_ly
    if (!ly) return
    const texts = ly.map((l) => (l && l.t ? String(l.t) : ''))
    const m = /[aeiou]/.exec((texts[n - 1] || texts[0] || '').toLowerCase())
    if (m) sung.push([e.t, VOWELS.indexOf(m[0]), e.s])
  })
  let k = -1
  const notes = played.map((e) => {
    while (k + 1 < sung.length && sung[k + 1][0] <= e.t + 0.001) k++
    let vowel = k >= 0 ? sung[k][1] : 0
    for (let j = k; j >= 0 && sung[j][0] > e.t - 0.001; j--) {
      if (sung[j][2] === e.s) {
        vowel = sung[j][1]
        break
      }
    }
    return [e.s.v, ms(e.t), e.midi, ms(e.d), vowel]
  })
  // Notes written with & belong to the part they are written in: abc2svg
  // gives them voices of their own, chained from that part's voice through
  // voice_down (one more for each & in a bar), as its playing code does.
  const owner = {}
  voiceTb.forEach((p, v) => {
    for (let q = p.voice_down; q; q = q.voice_down) {
      if (owner[q.v] === undefined) owner[q.v] = v
    }
  })
  notes.forEach((n) => {
    if (owner[n[0]] !== undefined) n[0] = owner[n[0]]
  })
  const used = new Set(notes.map((n) => n[0]))
  const renumber = {}
  const ids = []
  voiceTb.forEach((p, v) => {
    if (!used.has(v)) return
    renumber[v] = ids.length
    ids.push(p.id)
  })
  notes.forEach((n) => {
    n[0] = renumber[n[0]]
  })
  return { v: ids, n: notes, timeline: timeline(tune[0], played, offset) }
}

/**
 * Every note and rest in playing order, as [source offset in the ABC body,
 * start s], for finding where lines start: rests and the continuations of tied
 * notes count too, though nothing new sounds on them, so a line that opens
 * with either starts where it is drawn. Each pass through the music is a run
 * of played notes whose play time is abc2svg's own time (ptim) plus a fixed
 * shift; a symbol is placed in every run its ptim falls in.
 */
function timeline(first, played, offset) {
  const runs = []
  played.forEach((e) => {
    const shift = e.t - e.s.ptim
    const run = runs[runs.length - 1]
    if (run && Math.abs(run.shift - shift) < 0.001) run.to = run.last = Math.max(run.to, e.s.ptim)
    else runs.push({ shift, from: e.s.ptim, to: e.s.ptim, last: e.s.ptim })
  })
  const C = abc2svg.C
  // Rests before the first note still begin the tune, and rests after the
  // last one end it. A later pass begins where playing jumped to (a repeat,
  // an ending or the next P: part), not at its first note: it takes in the
  // rests that open it. The jump is taken at the first repeat, ending or
  // part bar after the last note of the pass before.
  if (runs.length) {
    runs[0].from = Math.min(runs[0].from, first.ptim || 0)
    runs[runs.length - 1].to = Infinity
  }
  const jumps = []
  for (let s = first; s; s = s.ts_next) {
    if (s.type === C.BAR && (s.rep_p || s.rep_s || s.part1) && s.ptim !== undefined) jumps.push(s.ptim)
  }
  for (let k = 1; k < runs.length; k++) {
    const prev = runs[k - 1]
    const at = jumps.find((ptim) => ptim > prev.last + 0.0001)
    if (at !== undefined) runs[k].from = Math.min(runs[k].from, at + prev.shift - runs[k].shift)
  }
  const out = []
  for (let s = first; s; s = s.ts_next) {
    if ((s.type !== C.NOTE && s.type !== C.REST) || s.istart === undefined) continue
    runs.forEach((run) => {
      if (s.ptim >= run.from - 0.0001 && s.ptim <= run.to + 0.0001) {
        out.push([s.istart - offset, s.ptim + run.shift])
      }
    })
  }
  return out.sort((a, b) => a[1] - b[1])
}

/**
 * Each engraved line's start times, from the timeline and which line each
 * note was drawn on (lineOf: source offset → 1-based svg index). A line is
 * listed once each time playing reaches it, so a repeated line has more than
 * one start. Returns { [svg index]: [start s, …] }.
 */
function lineStarts(timeline, lineOf) {
  const starts = {}
  let cur = -1
  timeline.forEach(([at, t]) => {
    const line = lineOf[at]
    if (line === undefined || line === cur) return
    cur = line
    ;(starts[line] = starts[line] || []).push(ms(t))
  })
  return starts
}

// The largest scale a block's frontmatter may ask for. The staff is
// %%staffwidth 790 at any scale, and abc2svg engraves at scale / 0.75, so a
// line holds about 592 / scale units (118 at 5). Much narrower than that is
// less than a clef, time signature and one note, and abc2svg's line breaking
// then never ends when the line carries lyrics (set_lines calls ly_split in an
// endless loop; abc2svg 1.22.22, and still in 1.23.7). The same limit applies
// to a scale set in the ABC itself (see capAbcScales). Narrow-column scores
// use about 2.
const MAX_SCALE = 5

/**
 * Turn off any scale set in the ABC itself above MAX_SCALE: a `%%scale` line,
 * or `I:scale` as a line or inline `[I:scale …]` field. The directive becomes a
 * comment of the same length (`% scale …`, or `[r:scale …]`, a remark), so the
 * offsets of everything after it, which playing data keys on, do not move.
 */
function capAbcScales(abc, warn) {
  const tooBig = (value) => {
    const n = parseFloat(value)
    return !isNaN(n) && n > MAX_SCALE
  }
  return abc
    .replace(/^(%%|I:)(\s*scale\s+)(\S+)/gm, (m, lead, mid, value) => {
      if (!tooBig(value)) return m
      warn(value)
      return '% ' + mid + value
    })
    .replace(/\[I:(\s*scale\s+)([^\]\s]+)/g, (m, mid, value) => {
      if (!tooBig(value)) return m
      warn(value)
      return `[r:${mid}${value}`
    })
}

/** The frontmatter keys a block may have. */
const OPTIONS = ['scales', 'play', 'repeat_links', 'parts']

/**
 * Read a block's optional YAML frontmatter. Returns the ABC body, the line of
 * the block it starts on (0-based, for placing abc2svg's messages) and the
 * block's options: scales (sorted largest first, or the single default),
 * repeatLinks, wantPlay and parts. Anything in the frontmatter that is not
 * used is a warning saying so; scales above MAX_SCALE are left out.
 */
function readBlock(text, where) {
  const warn = (message) => console.warn(`abc2svg: ${where}: ${message}`)
  let abcContent = text
  let bodyLine = 0
  let options = {}
  let scaleConfigs = null
  let repeatLinks = true
  let wantPlay = false
  let parts = null

  const frontmatterMatch = text.match(/^---\n(?:([\s\S]*?)\n)?---\n([\s\S]*)$/)
  if (frontmatterMatch) {
    const [, frontmatterText = '', content] = frontmatterMatch
    abcContent = content.trim()
    const before = text.length - content.length + (content.length - content.trimStart().length)
    bodyLine = text.slice(0, before).split('\n').length - 1

    let loaded
    try {
      loaded = jsyaml.load(frontmatterText)
    } catch (err) {
      warn(`its frontmatter is not valid YAML, so it is ignored: ${String(err.message || err).split('\n')[0]}`)
    }
    if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) options = loaded
    else if (loaded != null) warn('its frontmatter should be "name: value" lines, so it is ignored')
  } else if (/^---\n/.test(text)) {
    warn('its frontmatter has no closing --- line, so the whole block is read as ABC')
  }

  Object.keys(options)
    .filter((key) => !OPTIONS.includes(key))
    .forEach((key) => warn(`"${key}" is not a frontmatter option, so it is ignored`))

  const flag = (key) => {
    const value = options[key]
    if (value === undefined || typeof value === 'boolean') return value
    warn(`${key} should be true or false, not ${JSON.stringify(value)}, so it is ignored`)
    return undefined
  }
  if (flag('repeat_links') === false) repeatLinks = false
  if (flag('play') === true) wantPlay = true

  const p = options.parts
  if (p && typeof p === 'object' && !Array.isArray(p)) {
    parts = {}
    Object.entries(p).forEach(([id, label]) => {
      if (typeof label === 'string' || typeof label === 'number') parts[id] = String(label)
      else warn(`part ${id} should be named with text, so its name is ignored`)
    })
  } else if (p !== undefined) {
    warn('parts should be "voice: name" lines, so they are ignored')
  }

  const scales = options.scales
  if (scales && typeof scales === 'object' && !Array.isArray(scales)) {
    scaleConfigs = []
    Object.entries(scales).forEach(([name, scale]) => {
      const numScale = Number(scale)
      if (!isNaN(numScale) && numScale > MAX_SCALE) {
        console.warn(
          `abc2svg: ${where} asks for scale ${name}: ${scale}; scales above ${MAX_SCALE} are ignored`,
        )
      } else if ((typeof scale === 'number' || (typeof scale === 'string' && scale.trim() !== '')) && numScale > 0) {
        scaleConfigs.push({ name, scale: numScale })
      } else {
        warn(`scale ${name} should be a number above 0, not ${JSON.stringify(scale)}, so it is ignored`)
      }
    })
    // Largest scale first: it fits the narrowest column, and doubles as
    // the universal display fallback (see header).
    scaleConfigs.sort((a, b) => b.scale - a.scale)
  } else if (scales !== undefined) {
    warn('scales should be "name: scale" lines, so they are ignored')
  }
  if (!scaleConfigs || scaleConfigs.length === 0) {
    scaleConfigs = [{ name: 'default', scale: 1.0 }]
  }
  abcContent = capAbcScales(abcContent, (value) => {
    console.warn(
      `abc2svg: ${where} sets scale ${value} in its ABC; scales above ${MAX_SCALE} are ignored`,
    )
  })
  return { abcContent, bodyLine, scaleConfigs, repeatLinks, wantPlay, parts }
}

/**
 * Whether to work out playing data for a block that asks for it: only for a
 * book with the score player installed, which turns it into controls; a block
 * asking for it in a book without one is an ordinary score and a preview
 * warning. Without a ctx, quietly no.
 */
function wantsPlayer(wantPlay, ctx, where) {
  if (!wantPlay || !ctx) return false
  if (!playerInstalled(ctx)) {
    console.warn(
      `abc2svg: ${where} has play: true, but the book has no Score player extension, so it gets no player`,
    )
    return false
  }
  if (!canPlay()) {
    console.warn('abc2svg: sndgen.js is not loaded, so scores get no player')
    return false
  }
  return true
}

/**
 * Everything engraved before a block's ABC: the layout every variant shares.
 * %%fullsvg makes each line a self-contained SVG, and its value is a suffix
 * abc2svg adds to its font classes and ids: one per block, so each block's
 * fonts can be numbered afresh without clashing with another block's.
 */
function preambleFor(scale, blockIndex) {
  return `%%leftmargin 0
%%rightmargin 0
%%topspace 0
%%musicspace 0
%%staffwidth 790
%%fullsvg _${blockIndex}
%%scale ${scale}
%%vocalfont serif 16
%%measurenb 4
%%unsizedsvg 1
%%stretchlast 0.7
%%musicfont Bravura
X:1
`
}

/**
 * Engrave one scale variant of a block into its div. Each engraved line is its
 * own namespaced SVG; repeat links are drawn when linking is on, and lineOf
 * (when given) records which line each note and rest is drawn on, by its
 * offset in the ABC body. Returns the tunes engraved, the preamble's length
 * that offsets in it count from, and abc2svg's messages ({ severity, text,
 * offset in the ABC body or null }).
 */
function engraveVariant(variant, { abcContent, scale, blockIndex, i, idref, repeatLinks, lineOf }) {
  let svgIndex = 0
  const lineId = (n) => `abc${blockIndex}v${i}s${n}-line`
  let abc = null
  const linker = repeatLinks
    ? repeatLinker(() => abc, () => svgIndex + 1, lineId)
    : null
  const preamble = preambleFor(scale, blockIndex)
  const lines = []
  const messages = []
  const user = {
    img_out: (svg) => {
      svgIndex += 1
      lines.push(svg)
    },
    // abc2svg's messages, placed by their offset in what was engraved.
    errbld: (severity, text, file, at) => {
      const offset = at >= 0 ? at - preamble.length : -1
      messages.push({ severity, text, offset: offset >= 0 ? offset : null })
    },
    errmsg: (text) => {
      messages.push({ severity: 'error', text, offset: null })
    },
  }
  if (linker || lineOf) {
    // anno_start sees each symbol before its line's img_out.
    user.anno_start = (type, istart, ...rest) => {
      if (linker) linker.anno_start(type, istart, ...rest)
      if (lineOf && (type === 'note' || type === 'rest')) {
        lineOf[istart - preamble.length] = svgIndex + 1
      }
    }
  }
  // abc2svg places a message only when the text it engraves has a name.
  const tunes = engrave(idref || 'score', preamble + abcContent + '\n\n', user, (a) => {
    abc = a
  })
  // One insertion for the whole variant: appending line by line re-parses
  // everything already there each time.
  variant.innerHTML = lines.join('')
  variant.querySelectorAll(':scope > svg').forEach((svg, n) => {
    namespaceSvgIds(svg, `abc${blockIndex}v${i}s${n + 1}-`)
    scopeSvgClasses(svg, `abc${blockIndex}-`)
  })

  // Every link is known once the tune is engraved: give each target line's
  // <svg> its id (img_out calls and the variant's svgs correspond).
  if (linker) {
    const svgs = variant.querySelectorAll(':scope > svg')
    linker.targets.forEach((n) => {
      const el = svgs[n - 1]
      if (el) el.setAttribute('id', lineId(n))
    })
  }
  return { tunes, offset: preamble.length, messages }
}

/**
 * Put a playing score's data in front of its variants and wrap each engraved
 * line of music in its own div.abc-line, carrying the times playing reaches
 * it, for the player's per-line controls. The score is then a group of lines
 * rather than one image, so those controls stay reachable by screen readers;
 * each line is an image.
 */
function addPlaying(document, container, play, parts) {
  const { v, n, timeline } = play.data
  const data = document.createElement('div')
  data.setAttribute('class', 'abc-play')
  data.setAttribute('data-play', JSON.stringify({ v, n }))
  if (parts) data.setAttribute('data-parts', JSON.stringify(parts))
  container.insertBefore(data, container.firstChild)
  container.setAttribute('role', 'group')
  container.querySelectorAll('.abc2svg-variant').forEach((variant, i) => {
    const lineOf = play.lineOf[i] || {}
    const lines = new Set(Object.values(lineOf))
    const starts = lineStarts(timeline, lineOf)
    let count = 0
    variant.querySelectorAll(':scope > svg').forEach((svg, j) => {
      svg.setAttribute('role', 'img')
      if (!lines.has(j + 1)) {
        svg.setAttribute('aria-hidden', 'true')
        return
      }
      count += 1
      svg.setAttribute('aria-label', `Line ${count}`)
      const line = document.createElement('div')
      line.setAttribute('class', 'abc-line')
      line.setAttribute('data-starts', (starts[j + 1] || []).join(' '))
      svg.replaceWith(line)
      line.appendChild(svg)
    })
  })
}

/** A tune's title: its first T: line before K:, or ''. */
function abcTitle(abc) {
  const header = abc.split(/^K:/m)[0]
  const m = header.match(/^T:[ \t]*(.*?)[ \t]*$/m)
  return m ? m[1] : ''
}

/**
 * Report abc2svg's messages for a block as preview warnings, each placed by
 * its line in the block. A message every variant gave is reported once; one
 * that only some scales gave (a line too narrow, say) names those scales.
 */
function reportMessages(where, variants, abcContent, bodyLine) {
  const seen = new Map()
  variants.forEach(({ name, messages }) => {
    messages.forEach(({ severity, text, offset }) => {
      const line = offset === null ? null : bodyLine + abcContent.slice(0, offset).split('\n').length
      const key = `${severity}\n${line}\n${text}`
      if (!seen.has(key)) seen.set(key, { severity, text, line, names: new Set() })
      seen.get(key).names.add(name)
    })
  })
  seen.forEach(({ severity, text, line, names }) => {
    const at = line === null ? '' : `, line ${line}`
    const which = names.size < variants.length ? ` (scale ${[...names].join(', ')})` : ''
    const report = severity === 'warn' ? console.warn : console.error
    report(`abc2svg: ${where}${at}${which}: ${text}`)
  })
}

/**
 * Engrave one ```abc2svg block as its score container. If abc2svg fails on
 * it, the block's source stays as it is, with a preview warning, and the rest
 * of the chapter is engraved as usual.
 */
function transformBlock(document, code, options) {
  try {
    engraveBlock(document, code, options)
  } catch (err) {
    console.error(
      `abc2svg: score ${options.blockIndex} in ${options.idref || 'this chapter'} could not be engraved, so its ABC is shown as written: ${(err && err.message) || err}`,
    )
  }
}

/** Engrave one ```abc2svg block, replacing it with its score container. */
function engraveBlock(document, code, { blockIndex, count, idref, ctx }) {
  const where = `score ${blockIndex} in ${idref || 'this chapter'}`
  const container = document.createElement('div')
  container.setAttribute('class', 'abc2svg-container')
  // One announced object per score: role="img" makes every descendant
  // presentational, so screen readers hear this label once instead of the
  // per-syllable SVG text of every scale variant (all variants are in the
  // DOM; CSS hides all but one, and no-CSS readers show them all).
  container.setAttribute('role', 'img')

  const { abcContent, bodyLine, scaleConfigs, repeatLinks, wantPlay, parts } = readBlock(
    code.querySelector('code').textContent,
    where,
  )

  // Stamp the facts the stylesheet needs as classes, so abc2svg.css needs no
  // :has() (newer than container queries — no good as a fallback dependency):
  // which conventional variants exist, which is the narrow-column fallback
  // and which suits the widest column.
  const names = scaleConfigs.map((cfg) => cfg.name)
  if (!names.includes('wide')) container.classList.add('no-wide')
  if (!names.includes('full')) container.classList.add('no-full')

  let play = wantsPlayer(wantPlay, ctx, where) ? { lineOf: [] } : null
  const reports = []
  // abc2svg names each SVG's font classes from its global font table, which
  // grows with every render (f150…, then f300… for the same score). Each
  // block starts it afresh, with its own class suffix (see preambleFor), so
  // the same block engraves the same markup whatever comes before it: the
  // preview patches only the score that changed.
  resetFonts()

  scaleConfigs.forEach((config, i) => {
    const variant = document.createElement('div')
    const roles = [
      i === 0 ? 'is-default' : '',
      i === scaleConfigs.length - 1 ? 'is-widest' : '',
    ]
    variant.setAttribute('class', ['abc2svg-variant', config.name, ...roles].filter(Boolean).join(' '))
    container.appendChild(variant)

    const lineOf = play ? {} : null
    if (play) play.lineOf[i] = lineOf
    const { tunes, offset, messages } = engraveVariant(variant, {
      abcContent,
      scale: config.scale,
      blockIndex,
      i,
      idref,
      repeatLinks,
      lineOf,
    })
    reports.push({ name: config.name, messages })
    // The notes are the same at every scale: worked out once. A block holds
    // one tune to play; with more, the last plays.
    if (play && !play.data && tunes.length) {
      if (tunes.length > 1) {
        console.warn(
          `abc2svg: ${where} holds ${tunes.length} tunes, and only the last one plays; give each tune its own block`,
        )
      }
      try {
        play.data = playData(tunes[tunes.length - 1], offset)
      } catch (err) {
        console.warn(`abc2svg: ${where} could not be prepared for playing: ${err}`)
        play = null
      }
    }
  })

  reportMessages(where, reports, abcContent, bodyLine)
  // Named by its title (the first T: line of the tune's header); an untitled
  // score by where it comes in the chapter.
  const title = abcTitle(abcContent)
  container.setAttribute(
    'aria-label',
    title ? `Musical score: ${title}` : count > 1 ? `Musical score ${blockIndex} of ${count}` : 'Musical score',
  )
  if (play && play.data && play.data.n.length) addPlaying(document, container, play, parts)
  code.replaceWith(container)
}

function transformDOM(document, idref, ctx) {
  const codes = document.querySelectorAll('pre.abc2svg, pre:has(code.language-abc2svg)')
  codes.forEach((code, k) => {
    transformBlock(document, code, { blockIndex: k + 1, count: codes.length, idref, ctx })
  })
  return document
}
