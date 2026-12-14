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
 * @param {Document} document - the chapter's rendered DOM (HTML)
 * @param {string|undefined} idref - spine item idref for context-aware transforms
 * @returns {Document} the transformed document
 */
/**
 * Namespace all ids (and their references) in an abc2svg SVG string. With
 * %%fullsvg set, every line of the score is its own self-contained SVG (so a
 * score splits cleanly across pages), and each full-width line defines the
 * same internal ids (e.g. the staff-lines def "stdeffalse"). Ids must be
 * unique in the chapter (epubcheck RSC-005), and lookups resolve
 * document-wide — even into display:none variants — so each SVG gets its own
 * prefix: block, variant and line.
 */
function namespaceSvgIds(svg, prefix) {
  return svg
    .replace(/id="([^"]+)"/g, `id="${prefix}$1"`)
    .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
}

/**
 * Repeat links for one variant's render. Returns the abc2svg anno_start
 * callback, which sees every barline before its line's img_out and writes the
 * link into the line being drawn (abc.out_svg, with abc.sx/sy/sh converting the
 * barline's box to that line's coordinates), and resolve(), which turns the
 * cross-line placeholders into ids once the line has been namespaced (the
 * namespacing would otherwise give the href the CURRENT line's prefix).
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
            `<a class="abc-repeat-link" xlink:href="#@@${target}@@">` +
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
    resolve(svg) {
      return svg.replace(/#abc\d+v\d+s\d+-@@(\d+)@@/g, (m, n) => `#${lineId(Number(n))}`)
    },
  }
}

function transformDOM(document, idref) {
  var blockIndex = 0
  var codes = document.querySelectorAll('pre.abc2svg, pre:has(code.language-abc2svg)')
  codes.forEach((c) => {
    blockIndex += 1
    const container = document.createElement('div')
    container.setAttribute('class', 'abc2svg-container')
    // One announced object per score: role="img" makes every descendant
    // presentational, so screen readers hear this label once instead of the
    // per-syllable SVG text of every scale variant (all variants are in the
    // DOM; CSS hides all but one, and no-CSS readers show them all).
    container.setAttribute('role', 'img')
    container.setAttribute('aria-label', `Musical score, part ${blockIndex} of ${codes.length}`)

    let abcContent = c.querySelector('code').textContent
    const frontmatterMatch = abcContent.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)

    let scaleConfigs = null
    let repeatLinks = true

    if (frontmatterMatch) {
      const [, frontmatterText, content] = frontmatterMatch
      abcContent = content.trim()

      try {
        // Parse the frontmatter as YAML using js-yaml
        const frontmatterOptions = jsyaml.load(frontmatterText)
        if (frontmatterOptions && frontmatterOptions.repeat_links === false) repeatLinks = false

        if (
          frontmatterOptions.scales &&
          typeof frontmatterOptions.scales === 'object' &&
          !Array.isArray(frontmatterOptions.scales)
        ) {
          scaleConfigs = []
          Object.entries(frontmatterOptions.scales).forEach(([name, scale]) => {
            const numScale = Number(scale)
            if (!isNaN(numScale) && numScale > 0) {
              scaleConfigs.push({ name, scale: numScale })
            }
          })
          // Largest scale first: it fits the narrowest column, and doubles as
          // the universal display fallback (see header).
          scaleConfigs.sort((a, b) => b.scale - a.scale)
        }
      } catch (err) {
        console.error(err)
      }
    }
    if (!scaleConfigs || scaleConfigs.length === 0) {
      scaleConfigs = [{ name: 'default', scale: 1.0 }]
    }

    // Stamp the facts the stylesheet needs as classes, so abc2svg.css needs no
    // :has() (newer than container queries — no good as a fallback dependency):
    // which conventional variants exist, which is the narrow-column fallback
    // and which suits the widest column.
    const names = scaleConfigs.map((cfg) => cfg.name)
    if (!names.includes('wide')) container.classList.add('no-wide')
    if (!names.includes('full')) container.classList.add('no-full')

    scaleConfigs.forEach((config, i) => {
      const variant = document.createElement('div')
      const roles = [
        i === 0 ? 'is-default' : '',
        i === scaleConfigs.length - 1 ? 'is-widest' : '',
      ]
      variant.setAttribute(
        'class',
        ['abc2svg-variant', config.name, ...roles].filter(Boolean).join(' ')
      )
      container.appendChild(variant)

      let svgIndex = 0
      const lineId = (n) => `abc${blockIndex}v${i}s${n}-line`
      let abc = null
      const linker = repeatLinks
        ? repeatLinker(() => abc, () => svgIndex + 1, lineId)
        : null
      const renderOptions = {
        img_out: (svg) => {
          svgIndex += 1
          const out = namespaceSvgIds(svg, `abc${blockIndex}v${i}s${svgIndex}-`)
          variant.innerHTML += linker ? linker.resolve(out) : out
        },
        errmsg: (err) => {
          console.error(err)
        },
      }
      abc2svg.loadFont = function (font_name) {
        // Return external font reference instead of embedding
        return `url('../Fonts/${font_name}.woff2')`
      }
      if (linker) renderOptions.anno_start = linker.anno_start
      abc = new abc2svg.Abc(renderOptions)

      // Configure options
      const preamble = `%%leftmargin 0
%%rightmargin 0
%%topspace 0
%%musicspace 0
%%staffwidth 790
%%fullsvg false
%%scale ${config.scale}
%%vocalfont serif 16
%%measurenb 4
%%unsizedsvg 1
:%%musicfont ft1
%%stretchlast 0.7
%%musicfont Bravura
X:1
`
      abc.tosvg(idref, preamble + abcContent + '\n\n')

      // Every link is known once the tune is engraved: give each target
      // line's <svg> its id (img_out calls and the variant's svgs correspond).
      if (linker) {
        const svgs = variant.querySelectorAll(':scope > svg')
        linker.targets.forEach((n) => {
          const el = svgs[n - 1]
          if (el) el.setAttribute('id', lineId(n))
        })
      }
    })

    c.replaceWith(container)
  })
  return document
}
