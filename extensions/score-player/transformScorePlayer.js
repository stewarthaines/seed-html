/**
 * Score player transform (process/ABC_PLAYBACK_EXTENSION.md).
 *
 * Writes what the reading-system script (Scripts/score-player.js) needs and
 * cannot work out in the reader:
 *
 * - On <body>: data-sp-book, the book's identifier (ctx.identifier), naming the
 *   script's storage (READ.html serves many books from one origin);
 *   data-src, the icons file relative to this chapter (data-src because
 *   READ.html rewrites it to a URL that loads, where a chapter's own address
 *   would not resolve book files: its docs/CONTENT_CONVENTIONS.md); data-sp-settings,
 *   the settings chapter relative to this one, when the book has one; and
 *   data-sp-words, the words the script shows (English for now).
 *
 * - Start notes, from the chapter's frontmatter:
 *
 *     ---
 *     score:
 *       start: E4 B3 E3
 *     ---
 *
 *   sounding pitches in scientific notation (C4 = middle C; # or b, ♯ or ♭),
 *   top voice first; one pitch is a solo start. They become
 *   <p class="score-start" data-notes="E4 B3 E3">Start: E–B–E</p>, the
 *   no-script and print form, just before the chapter's first score, or after
 *   its first heading when it has none. The script adds buttons that sound
 *   them. A pitch it cannot read is a preview warning and no paragraph.
 *
 * - The settings chapter is the one whose id is `score-settings`: it gets an
 *   empty <div class="score-settings"> at its end for the script to fill. It
 *   must be in the reading order (Apple Books gives a page outside it its own
 *   storage). Without one, songs have no settings link and the defaults apply.
 *
 * Score playing data is written by the abc2svg extension (`play: true`), which
 * checks for this extension's script in the manifest.
 *
 * @param {Document} document - the chapter's rendered DOM (HTML)
 * @param {string|undefined} idref - spine item idref
 * @param {object} [ctx] - transform context; without one, nothing is written
 * @returns {Document}
 */
function transformDOM(document, idref, ctx) {
  if (!ctx || !document.body) return document
  const manifest = Array.isArray(ctx.manifest) ? ctx.manifest : []
  const own = manifest.find((item) => item && item.id === idref)
  const base = own && own.href.includes('/') ? own.href.slice(0, own.href.lastIndexOf('/')) : ''
  const body = document.body

  body.setAttribute('data-sp-book', ctx.identifier || '')
  const icons = manifest.find((item) => item && item.href === SP_ICONS)
  if (icons) body.setAttribute('data-src', spRelative(base, icons.href))
  const settings = manifest.find((item) => item && item.id === SP_SETTINGS_ID)
  if (settings) body.setAttribute('data-sp-settings', spRelative(base, settings.href))
  body.setAttribute('data-sp-words', JSON.stringify(SP_WORDS))

  const fm = ctx.frontmatter
  const score = fm && typeof fm === 'object' && !Array.isArray(fm) ? fm.score : undefined
  if (score && typeof score === 'object' && score.start !== undefined) {
    spStartNotes(document, idref, score.start)
  }

  if (idref === SP_SETTINGS_ID && !document.querySelector('div.score-settings')) {
    const div = document.createElement('div')
    div.setAttribute('class', 'score-settings')
    body.appendChild(div)
  }
  return document
}

const SP_ICONS = 'Images/score-player-icons.svg'
const SP_SETTINGS_ID = 'score-settings'
const SP_PITCH = /^([A-G])([#b♯♭]?)(-?\d)$/

/**
 * The words the script shows, by the script's keys (WORDS in score-player.js);
 * English for now. "start" is this transform's own, for the static paragraph.
 */
const SP_WORDS = {
  start: 'Start:',
  startNotes: 'Start notes',
  hold: 'hold to sound',
  down: 'Down a semitone',
  up: 'Up a semitone',
  settingsLink: 'Sound settings',
  playScore: 'Play the score',
  partGroup: 'Part to bring out',
  all: 'All',
  playLine: 'Play from line',
  stopLine: 'Stop line',
  tone: 'Tone',
  reed: 'Reed',
  organ: 'Soft organ',
  bright: 'Bright reed',
  tuning: 'Tuning',
  octave: 'Octave',
  asWritten: 'As written',
  higher: 'Higher',
  holdA: 'Hold to hear A',
  scorePlayback: 'Score playback',
  sound: 'Sound',
  words: 'Words',
  aah: 'Aah',
  ooh: 'Ooh',
  toneSound: 'Tone',
  speed: 'Speed',
  normal: 'Normal',
  slower: 'Slower',
  reset: 'Reset all songs to their written pitch',
  done: 'Done.',
  backTo: 'Back to',
}

// An href relative to a chapter's folder; both relative to the OPF.
function spRelative(base, href) {
  const from = base.split('/').filter(Boolean)
  const to = href.split('/')
  while (from.length && to.length > 1 && from[0] === to[0]) {
    from.shift()
    to.shift()
  }
  return '../'.repeat(from.length) + to.join('/')
}

function spStartNotes(document, idref, value) {
  const tokens = (Array.isArray(value) ? value.map(String) : String(value).trim().split(/\s+/))
    .map((t) => t.trim())
    .filter(Boolean)
  const bad = tokens.filter((t) => !SP_PITCH.test(t))
  if (!tokens.length || bad.length) {
    console.warn(
      `score-player: score.start in ${idref || 'this chapter'}: cannot read ${bad.length ? bad.join(', ') : 'an empty list'}`,
    )
    return
  }
  const names = tokens.map((t) => {
    const m = SP_PITCH.exec(t)
    const acc = m[2] === '#' || m[2] === '♯' ? '♯' : m[2] === 'b' || m[2] === '♭' ? '♭' : ''
    return m[1] + acc
  })
  const p = document.createElement('p')
  p.setAttribute('class', 'score-start')
  p.setAttribute('data-notes', tokens.join(' '))
  p.textContent = `${SP_WORDS.start} ${names.join('–')}`
  const score = document.querySelector(
    'div.abc2svg-container, pre.abc2svg, pre:has(> code.language-abc2svg)',
  )
  if (score) {
    score.parentNode.insertBefore(p, score)
    return
  }
  const heading = document.querySelector('h1, h2')
  if (heading) heading.after(p)
  else document.body.insertBefore(p, document.body.firstChild)
}
