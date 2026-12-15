/**
 * Score player (process/ABC_PLAYBACK_EXTENSION.md): start notes and score
 * playing for books of songs, in the reader. Grown from the Gorani Songbook's
 * start-pitch.js (process/GORANI_START_PITCH.md, GORANI_SCORE_PLAYBACK.md).
 *
 * The extension's transform (transformScorePlayer.js) and the abc2svg
 * extension write the markup this reads; nothing here is book-specific:
 *
 * - <body data-sp-book data-src data-sp-settings data-sp-words>: the
 *   book's identifier (naming the storage), the icons file and the settings
 *   chapter relative to this one, and the words to show. The icons file is
 *   in data-src because READ.html gives that a URL that loads (a blob: URL
 *   for the same file); a chapter-relative path would not resolve there.
 *
 * - <p class="score-start" data-notes="E4 B3 E3">Start: E–B–E</p>: a row
 *   after it with one button per note that sounds while held, a − and + that
 *   move the sounded pitches a semitone at a time (saved per chapter; the
 *   score is untouched), and a ⚙ link to the settings chapter. The paragraph
 *   stays as the no-script and print form; html.sp-on hides it on screen.
 *
 * - <div class="score-settings"> (in the chapter with the id score-settings,
 *   which must be in the reading order: a sheet outside it gets its own
 *   storage in Apple Books): two groups of settings, start notes (tone,
 *   A = 440/442, octave) and score playback (sound, speed), a reset, and a
 *   link back to the song whose ⚙ opened it.
 *
 * - <div class="abc-play" data-play> in a score (abc2svg, `play: true`): a
 *   choice of part to bring out (the others play softly), shown when there
 *   is more than one, and on each div.abc-line[data-starts] a ▶ that plays
 *   from there and turns to ■ to stop. It sings the score on vowels (each
 *   syllable's, or aah or ooh throughout) with a small synthetic choir, or
 *   plays it in the start-note tone, at the song's shifted pitch.
 *
 * Icons (play, stop, cog) are symbols in the icons file, drawn with
 * <svg><use href="…#name"/></svg> so they take the text colour in any
 * reading-system theme; without the file, text glyphs stand in. Each button
 * keeps a text label or an aria-label.
 *
 * Storage: IndexedDB database named for the book's identifier (READ.html
 * serves many books from one origin), store "kv": "settings", "last" and
 * "jog:<chapter file>". Each save is announced on a BroadcastChannel of the
 * same name, and pages re-read when shown. Classic script, ES2017: Apple
 * Books runs no module scripts.
 */
(function () {
  'use strict'

  var DB_NAME = ''
  var ICONS = ''
  var XHTML = 'http://www.w3.org/1999/xhtml'
  var SVG = 'http://www.w3.org/2000/svg'
  var XLINK = 'http://www.w3.org/1999/xlink'
  var GLYPHS = { play: '▶', stop: '■', cog: '⚙' }
  var DEFAULTS = { tone: 'reed', a4: 440, octaveUp: false, sound: 'words', speed: 1 }
  var TONES = {
    // Harmonic amplitudes for a PeriodicWave (index 1 = fundamental).
    reed: [0, 1, 0.6, 0.45, 0.32, 0.24, 0.17, 0.12, 0.08, 0.05, 0.03],
    organ: [0, 1, 0.3, 0.12, 0.06, 0.03],
    bright: [0, 1, 0.85, 0.72, 0.6, 0.5, 0.4, 0.32, 0.25, 0.19, 0.14, 0.1, 0.07],
  }
  var NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
  var STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
  // The words shown, in English; the transform may send others
  // (data-sp-words) under the same keys.
  var WORDS = {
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

  var settings = Object.assign({}, DEFAULTS)
  var channel = null

  // ---- storage ----------------------------------------------------------

  var dbPromise = null
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        if (!window.indexedDB) { reject(new Error('no indexedDB')); return }
        var req = indexedDB.open(DB_NAME, 1)
        req.onupgradeneeded = function () { req.result.createObjectStore('kv') }
        req.onsuccess = function () { resolve(req.result) }
        req.onerror = function () { reject(req.error) }
      })
    }
    return dbPromise
  }
  function get(key) {
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var req = d.transaction('kv', 'readonly').objectStore('kv').get(key)
        req.onsuccess = function () { resolve(req.result) }
        req.onerror = function () { resolve(undefined) }
      })
    }).catch(function () { return undefined })
  }
  function put(key, value) {
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var tx = d.transaction('kv', 'readwrite')
        tx.objectStore('kv').put(value, key)
        tx.oncomplete = function () { resolve() }
        tx.onerror = function () { resolve() }
        tx.onabort = function () { resolve() }
      })
    }).catch(function () {}).then(function () {
      if (channel) channel.postMessage({ key: key })
    })
  }
  function clearJogs() {
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var tx = d.transaction('kv', 'readwrite')
        var req = tx.objectStore('kv').openCursor()
        req.onsuccess = function () {
          var c = req.result
          if (!c) return
          if (String(c.key).indexOf('jog:') === 0) c.delete()
          c.continue()
        }
        tx.oncomplete = function () { resolve() }
        tx.onerror = function () { resolve() }
        tx.onabort = function () { resolve() }
      })
    }).catch(function () {}).then(function () {
      if (channel) channel.postMessage({ key: 'jog:*' })
    })
  }
  // A promise that settles by ms at the latest, so a stalled store never
  // holds up what the reader asked for.
  function within(promise, ms) {
    return Promise.race([promise, new Promise(function (resolve) { setTimeout(resolve, ms) })])
  }
  function loadSettings() {
    return get('settings').then(function (s) {
      settings = Object.assign({}, DEFAULTS, s || {})
    })
  }

  // ---- audio -------------------------------------------------------------

  var ctx = null
  var out = null
  var waves = {}
  // A preview that re-renders the chapter in the same window (SEED.html's
  // live preview) replaces the page without a pagehide, so this script's
  // timers and audio would carry on with no controls left to stop them.
  // Once this page's root element has gone, stop everything and close the
  // audio.
  var home = document.documentElement
  function watchForReplacement() {
    var watch = setInterval(function () {
      if (home.isConnected) return
      clearInterval(watch)
      stopAll()
      try { ctx.close() } catch (e) {}
    }, 250)
  }
  function audio() {
    if (ctx) {
      resume()
      return ctx
    }
    var AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    try { ctx = new AC({ latencyHint: 'interactive' }) } catch (e) { ctx = new AC() }
    out = ctx.createDynamicsCompressor()
    out.connect(ctx.destination)
    watchForReplacement()
    // When iOS takes the audio away (a call, Siri, another app) the clock
    // stops: pause the players, so a stalled score shows ▶ again and the
    // next press resumes from where it stopped.
    ctx.onstatechange = function () {
      if (ctx.state !== 'running' && ctx.state !== 'closed') players.forEach(function (stop) { stop() })
    }
    // iOS lets a silent context's output sleep, so every note lags: keep it
    // awake with an inaudible tone (about -100 dB), left running.
    var keep = ctx.createOscillator()
    var quiet = ctx.createGain()
    quiet.gain.value = 0.00001
    keep.connect(quiet)
    quiet.connect(ctx.destination)
    keep.start()
    return ctx
  }
  // Not only 'suspended': WebKit also has 'interrupted'.
  function resume() {
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return
    try {
      var r = ctx.resume()
      if (r && r.catch) r.catch(function () {})
    } catch (e) {}
  }
  function wave(name) {
    if (!waves[name]) {
      var amps = TONES[name] || TONES.reed
      var real = new Float32Array(amps.length)
      var imag = new Float32Array(amps)
      waves[name] = ctx.createPeriodicWave(real, imag)
    }
    return waves[name]
  }
  function frequency(midi) {
    return settings.a4 * Math.pow(2, (midi + (settings.octaveUp ? 12 : 0) - 69) / 12)
  }
  function startTone(midi) {
    var ac = audio()
    if (!ac) return null
    var osc = ac.createOscillator()
    var gain = ac.createGain()
    osc.setPeriodicWave(wave(settings.tone))
    osc.frequency.value = frequency(midi)
    var t = ac.currentTime
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.22, t + 0.02)
    osc.connect(gain)
    gain.connect(out)
    osc.start(t)
    return { osc: osc, gain: gain }
  }
  function stopTone(v) {
    if (!v || !ctx) return
    var t = ctx.currentTime
    try {
      v.gain.gain.cancelScheduledValues(t)
      v.gain.gain.setValueAtTime(v.gain.gain.value, t)
      v.gain.gain.linearRampToValueAtTime(0, t + 0.05)
      v.osc.stop(t + 0.06)
    } catch (e) {}
  }

  // Sung vowels for score playback, as a small choir: each note is sung by
  // CHOIR.singers voices a few cents and milliseconds apart. Each voice is a
  // buzz whose harmonics fall off at CHOIR.rolloff dB an octave (a sawtooth
  // is 6, and sounds tinny), through band-pass filters at the vowel's
  // formants (adult male averages; Georgian e and o are open, as in "bet"
  // and "law") plus a little "singer's formant" ring near 3 kHz, with some
  // of the unfiltered buzz low-passed in for body and a final low-pass for
  // the fizz. A vibrato comes in once the note has settled, and a slow drift
  // keeps the pitch from sitting dead still. The score's parts go through a
  // synthetic room (room()). Each vowel's level evens out how loud the
  // filters leave it (measured: i and u ring loudest). The values were
  // chosen by ear in a slider lab (the "Choir" preset, 2026-12-14).
  var CHOIR = {
    rolloff: 11, harmonics: 80, bw: 1.5, singer: 0.2, body: 0.3, bodyHz: 700, toneHz: 6000,
    vibRate: 5, vibCents: 10, vibDelay: 0.35, drift: 5, singers: 3, detune: 9, loose: 0.025,
    // The lab's room (reverb 0.3, 2.2 s) crackled on iPhone in Books with
    // Rachuli Alilo, so it is off: reverb 0 skips the convolver.
    attack: 0.11, release: 0.18, reverb: 0, room: 2.2,
  }
  var FORMANTS = {
    a: { level: 0.7, f: [[730, 1], [1090, 0.5], [2440, 0.25]] },
    e: { level: 0.6, f: [[530, 1], [1840, 0.45], [2480, 0.25]] },
    i: { level: 0.35, f: [[270, 1], [2290, 0.3], [3010, 0.2]] },
    o: { level: 0.6, f: [[570, 1], [840, 0.55], [2410, 0.2]] },
    u: { level: 0.35, f: [[300, 1], [870, 0.35], [2240, 0.12]] },
  }
  var BANDWIDTH = [130, 150, 200]
  var voiceWaves = {}
  function cents(c) { return Math.pow(2, c / 1200) }
  // The buzz: harmonics up to the Nyquist limit, falling off by CHOIR.rolloff.
  function voiceWave(f) {
    var n = Math.max(1, Math.min(CHOIR.harmonics, Math.floor(ctx.sampleRate / 2 / f)))
    if (!voiceWaves[n]) {
      var real = new Float32Array(n + 1)
      var imag = new Float32Array(n + 1)
      var k = CHOIR.rolloff / 6.0206
      for (var h = 1; h <= n; h++) imag[h] = Math.pow(h, -k)
      voiceWaves[n] = ctx.createPeriodicWave(real, imag)
    }
    return voiceWaves[n]
  }
  // The room the score is sung in: dry and reverberant paths into out.
  var roomIn = null
  function room() {
    if (roomIn) return roomIn
    roomIn = ctx.createGain()
    var dry = ctx.createGain()
    dry.gain.value = 1 - CHOIR.reverb * 0.5
    roomIn.connect(dry)
    dry.connect(out)
    if (ctx.createConvolver && CHOIR.reverb > 0) {
      var len = Math.floor(ctx.sampleRate * CHOIR.room)
      var ir = ctx.createBuffer(2, len, ctx.sampleRate)
      for (var c = 0; c < 2; c++) {
        var ch = ir.getChannelData(c)
        for (var i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3)
      }
      var conv = ctx.createConvolver()
      conv.buffer = ir
      var wet = ctx.createGain()
      wet.gain.value = CHOIR.reverb * 0.6
      roomIn.connect(conv)
      conv.connect(wet)
      wet.connect(out)
    }
    return roomIn
  }
  // One sung note at frequency f from time t for d seconds. Returns the
  // note's gain (to fade it on a seek or pause), its first oscillator (whose
  // end clears it from the live list) and every source to stop.
  function sungNote(f0, vowel, t, d, dest) {
    var fm = FORMANTS[vowel] || FORMANTS.a
    var note = ctx.createGain()
    note.connect(dest)
    var n = CHOIR.singers
    var sources = []
    var voiced = [] // each singer's oscillator
    var bands = fm.f.map(function (b, k) { return [b[0], b[1], BANDWIDTH[k] * CHOIR.bw] })
    if (CHOIR.singer > 0) {
      bands.push([2900, CHOIR.singer * 0.5, 350 * CHOIR.bw], [3400, CHOIR.singer * 0.25, 400 * CHOIR.bw])
    }
    for (var s = 0; s < n; s++) {
      var spread = n === 1 ? 0 : (s / (n - 1) - 0.5) * 2
      var f = f0 * cents(spread * CHOIR.detune + (Math.random() - 0.5) * CHOIR.detune * 0.3)
      var ts = t + (n === 1 ? 0 : Math.random() * CHOIR.loose)
      var ds = Math.max(0.08, d - (ts - t))
      var end = ts + ds + 0.02
      var osc = ctx.createOscillator()
      osc.setPeriodicWave(voiceWave(f))
      osc.frequency.value = f
      // Vibrato, coming in over the first second of a long note.
      var lfo = ctx.createOscillator()
      lfo.frequency.value = CHOIR.vibRate * (1 + (n > 1 ? (Math.random() - 0.5) * 0.12 : 0))
      var depth = ctx.createGain()
      depth.gain.setValueAtTime(0, ts)
      depth.gain.setValueAtTime(0, ts + Math.min(CHOIR.vibDelay, ds * 0.4))
      depth.gain.linearRampToValueAtTime(f * (cents(CHOIR.vibCents) - 1), ts + Math.min(CHOIR.vibDelay + 0.65, ds * 0.9))
      lfo.connect(depth)
      depth.connect(osc.frequency)
      sources.push(osc, lfo)
      voiced.push(osc)
      // Drift: two slow sines at uneven rates.
      ;[0.23 + Math.random() * 0.2, 0.61 + Math.random() * 0.3].forEach(function (rate) {
        var dl = ctx.createOscillator()
        dl.frequency.value = rate
        var dg = ctx.createGain()
        dg.gain.value = f * (cents(CHOIR.drift) - 1) * 0.6
        dl.connect(dg)
        dg.connect(osc.frequency)
        dl.start(ts)
        dl.stop(end)
        sources.push(dl)
      })
      var env = ctx.createGain()
      var tone = ctx.createBiquadFilter()
      tone.type = 'lowpass'
      tone.frequency.value = CHOIR.toneHz
      tone.Q.value = 0.5
      env.connect(tone)
      tone.connect(note)
      bands.forEach(function (b) {
        var bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.value = b[0]
        bp.Q.value = b[0] / b[2]
        var g = ctx.createGain()
        g.gain.value = b[1]
        osc.connect(bp)
        bp.connect(g)
        g.connect(env)
      })
      var lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = CHOIR.bodyHz
      var bg = ctx.createGain()
      bg.gain.value = CHOIR.body * 0.25
      osc.connect(lp)
      lp.connect(bg)
      bg.connect(env)
      var level = 0.9 * fm.level / Math.sqrt(n)
      var a = Math.min(CHOIR.attack, ds / 3)
      var r = Math.min(CHOIR.release, ds / 2)
      env.gain.setValueAtTime(0, ts)
      env.gain.linearRampToValueAtTime(level, ts + a)
      env.gain.setValueAtTime(level, Math.max(ts + a, ts + ds - r))
      env.gain.linearRampToValueAtTime(0, ts + ds)
      osc.start(ts)
      lfo.start(ts)
      osc.stop(end)
      lfo.stop(end)
    }
    // Once every singer has stopped, unhook the note from the mix: a filter
    // stays in the graph after its oscillator ends, and Chromium and WebKit
    // keep running it (a biquad's tail time is capped only at 30 s), so a
    // long score's finished notes pile up until the audio thread cannot
    // keep up and the sound crackles.
    var left = n
    voiced.forEach(function (o) {
      o.addEventListener('ended', function () { if (--left === 0) note.disconnect() })
    })
    return { osc: sources[0], g: note, all: sources }
  }

  // A button that sounds while held. getMidi is read at press time.
  var sounding = []
  function holdable(button, getMidi) {
    var voice = null
    var from = null
    function down(e) {
      if (voice) return
      from = e && e.clientX != null ? [e.clientX, e.clientY] : null
      if (e && e.pointerId != null && button.setPointerCapture) {
        try { button.setPointerCapture(e.pointerId) } catch (x) {}
      }
      voice = startTone(getMidi())
      if (voice) sounding.push(stop)
      button.classList.add('sp-held')
    }
    function stop() {
      if (voice) stopTone(voice)
      voice = null
      button.classList.remove('sp-held')
      var i = sounding.indexOf(stop)
      if (i >= 0) sounding.splice(i, 1)
    }
    button.addEventListener('pointerdown', function (e) { e.preventDefault(); down(e) })
    button.addEventListener('pointerup', stop)
    button.addEventListener('pointercancel', stop)
    button.addEventListener('lostpointercapture', stop)
    // A finger that moves on is scrolling or turning the page: let the
    // note go. (touch-action: manipulation in the stylesheet lets the page
    // pan from a button and keeps a quick second tap from zooming.)
    button.addEventListener('pointermove', function (e) {
      if (voice && from && Math.abs(e.clientX - from[0]) + Math.abs(e.clientY - from[1]) > 10) stop()
    })
    button.addEventListener('contextmenu', function (e) { e.preventDefault() })
    button.addEventListener('keydown', function (e) {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(null) }
    })
    button.addEventListener('keyup', function (e) {
      if (e.key === ' ' || e.key === 'Enter') stop()
    })
    button.addEventListener('blur', stop)
  }
  function stopAll() {
    sounding.slice().forEach(function (s) { s() })
    players.forEach(function (stop) { stop() })
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopAll()
  })
  window.addEventListener('pagehide', stopAll)

  // ---- notes ------------------------------------------------------------

  // "Eb4" -> { midi, name: "E♭" }
  function parsePitch(s) {
    var m = /^([A-G])([#b♯♭]?)(-?\d)$/.exec(s)
    if (!m) return null
    var acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0
    var midi = (Number(m[3]) + 1) * 12 + STEP[m[1]] + acc
    var name = m[1] + (acc > 0 ? '♯' : acc < 0 ? '♭' : '')
    return { midi: midi, name: name }
  }
  function nameFor(note, offset) {
    if (!offset) return note.name
    return NAMES[(((note.midi + offset) % 12) + 12) % 12]
  }
  function el(tag, cls, text) {
    var e = document.createElementNS(XHTML, tag)
    if (cls) e.setAttribute('class', cls)
    if (text != null) e.textContent = text
    return e
  }
  function icon(name) {
    if (!ICONS) {
      var g = el('span', 'sp-icon', GLYPHS[name] || '')
      g.setAttribute('aria-hidden', 'true')
      return g
    }
    var s = document.createElementNS(SVG, 'svg')
    s.setAttribute('class', 'sp-icon')
    s.setAttribute('aria-hidden', 'true')
    s.setAttribute('focusable', 'false')
    var u = document.createElementNS(SVG, 'use')
    u.setAttribute('href', ICONS + '#' + name)
    // Older WebKit reads only xlink:href.
    u.setAttributeNS(XLINK, 'xlink:href', ICONS + '#' + name)
    s.appendChild(u)
    return s
  }
  // Make a button's content an icon, with a visible label when given.
  function setIcon(b, name, label) {
    if (b.getAttribute('data-icon') === name) return
    while (b.firstChild) b.removeChild(b.firstChild)
    b.appendChild(icon(name))
    if (label) b.appendChild(el('span', 'sp-label', label))
    b.setAttribute('data-icon', name)
  }
  function chapterKey() {
    var path = (location.pathname || '').split('/')
    return 'jog:' + (path[path.length - 1] || 'chapter')
  }

  function enhanceSong(p, settingsHref) {
    var notes = (p.getAttribute('data-notes') || '').split(/\s+/).map(parsePitch)
    if (!notes.length || notes.some(function (n) { return !n })) return null
    var key = chapterKey()
    var offset = 0

    var row = el('div', 'start-pitch')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', WORDS.startNotes)
    var buttons = notes.map(function (note) {
      var b = el('button', 'sp-note')
      b.setAttribute('type', 'button')
      holdable(b, function () { return note.midi + offset })
      row.appendChild(b)
      return b
    })
    var jog = el('span', 'sp-jog')
    var downB = el('button', 'sp-down', '−')
    downB.setAttribute('type', 'button')
    downB.setAttribute('aria-label', WORDS.down)
    var shown = el('span', 'sp-offset')
    shown.setAttribute('aria-live', 'polite')
    var upB = el('button', 'sp-up', '+')
    upB.setAttribute('type', 'button')
    upB.setAttribute('aria-label', WORDS.up)
    jog.appendChild(shown)
    jog.appendChild(downB)
    jog.appendChild(upB)
    row.appendChild(jog)
    // No settings chapter in the book: no ⚙, and the defaults apply.
    if (settingsHref) {
      var gear = el('a', 'sp-gear')
      gear.appendChild(icon('cog'))
      gear.setAttribute('href', settingsHref)
      gear.setAttribute('aria-label', WORDS.settingsLink)
      row.appendChild(gear)
      // Books has no back control, so the settings page offers a link back
      // to the song it was opened from; save which song before leaving.
      gear.addEventListener('click', function (e) {
        e.preventDefault()
        var h = document.querySelector('h1')
        var file = chapterKey().slice(4)
        within(put('last', { href: file, title: h ? h.textContent.trim() : file }), 300).then(function () {
          location.href = settingsHref
        })
      })
    }

    function render() {
      notes.forEach(function (note, i) {
        var label = nameFor(note, offset)
        buttons[i].textContent = label
        buttons[i].setAttribute('aria-label', label + ', ' + WORDS.hold)
      })
      shown.textContent = offset ? (offset > 0 ? '+' + offset : '−' + -offset) : ''
      songOffset = offset
    }
    function setOffset(n) {
      offset = Math.max(-12, Math.min(12, n))
      render()
      put(key, offset)
    }
    downB.addEventListener('click', function () { setOffset(offset - 1) })
    upB.addEventListener('click', function () { setOffset(offset + 1) })

    render()
    p.parentNode.insertBefore(row, p.nextSibling)
    return function reload() {
      return get(key).then(function (v) {
        offset = typeof v === 'number' ? v : 0
        render()
      })
    }
  }

  function enhanceSettings(box) {
    var form = el('div', 'sp-form')
    var back = el('a', 'sp-back')
    back.hidden = true
    form.appendChild(back)
    // Each setting is a row of large pressed/unpressed buttons, one per
    // choice, rather than native radios, which reading apps draw tiny.
    var groups = []
    function group(heading, name, options) {
      var box = el('div', 'sp-group')
      var id = 'sp-' + name
      var h = el('p', 'sp-heading', heading)
      h.setAttribute('id', id)
      box.appendChild(h)
      var row = el('div', 'sp-choices')
      row.setAttribute('role', 'group')
      row.setAttribute('aria-labelledby', id)
      var buttons = options.map(function (o) {
        var b = el('button', 'sp-choice', o.label)
        b.setAttribute('type', 'button')
        b.addEventListener('click', function () {
          settings[name] = o.value
          sync()
          put('settings', settings)
        })
        row.appendChild(b)
        return { button: b, value: o.value }
      })
      function sync() {
        buttons.forEach(function (c) {
          c.button.setAttribute('aria-pressed', String(settings[name] === c.value))
        })
      }
      box.appendChild(row)
      form.appendChild(box)
      groups.push(sync)
    }
    function section(text) { form.appendChild(el('h2', 'sp-section', text)) }
    section(WORDS.startNotes)
    group(WORDS.tone, 'tone', [
      { value: 'reed', label: WORDS.reed },
      { value: 'organ', label: WORDS.organ },
      { value: 'bright', label: WORDS.bright },
    ])
    group(WORDS.tuning, 'a4', [
      { value: 440, label: 'A = 440' },
      { value: 442, label: 'A = 442' },
    ])
    group(WORDS.octave, 'octaveUp', [
      { value: false, label: WORDS.asWritten },
      { value: true, label: WORDS.higher },
    ])

    var preview = el('button', 'sp-note sp-preview', WORDS.holdA)
    preview.setAttribute('type', 'button')
    holdable(preview, function () { return 69 - (settings.octaveUp ? 12 : 0) })
    form.appendChild(preview)

    section(WORDS.scorePlayback)
    group(WORDS.sound, 'sound', [
      { value: 'words', label: WORDS.words },
      { value: 'aah', label: WORDS.aah },
      { value: 'ooh', label: WORDS.ooh },
      { value: 'tone', label: WORDS.toneSound },
    ])
    group(WORDS.speed, 'speed', [
      { value: 1, label: WORDS.normal },
      { value: 0.75, label: WORDS.slower },
    ])

    var reset = el('button', 'sp-reset', WORDS.reset)
    reset.setAttribute('type', 'button')
    var done = el('span', 'sp-done')
    done.setAttribute('aria-live', 'polite')
    reset.addEventListener('click', function () {
      clearJogs().then(function () { done.textContent = WORDS.done })
    })
    form.appendChild(reset)
    form.appendChild(done)

    box.appendChild(form)
    return function reload() {
      done.textContent = ''
      get('last').then(function (last) {
        if (!last || !last.href) return
        back.setAttribute('href', last.href)
        back.textContent = '← ' + WORDS.backTo + ' ' + last.title
        back.hidden = false
      })
      settings.octaveUp = !!settings.octaveUp
      groups.forEach(function (sync) { sync() })
      return Promise.resolve()
    }
  }

  // ---- score playback ----------------------------------------------------

  // The sounded pitch offset of this chapter's song (its start-notes jog), so
  // the score plays at the pitch the start notes give.
  var songOffset = 0
  var players = []
  var playerSyncs = [] // redraw each player once saved settings are read
  var VOWELS = 'aeiou'

  // <div class="abc-play" data-play="…"> (the abc2svg extension: the notes as
  // played) becomes a row choosing which part to bring out (the others play
  // softly), shown when there is more than one part; data-parts names them,
  // or their voice ids do. Each div.abc-line of the score (data-starts: the
  // times playing reaches it) gets a ▶ that plays from there to the end; the
  // line being played has its button ringed and showing ■, which stops and
  // leaves the place at that line's start, so ▶ plays the phrase again. The
  // narrow, wide and full engravings break lines differently, so each has its
  // own buttons. Starting mid-note (a line that opens on a held note) sounds
  // that note for the rest of its length. Sound (sung vowels: each
  // syllable's, or aah or ooh throughout; or the start-note tone) and speed
  // are settings; the parts sit apart across the stereo field.
  function enhancePlayer(div) {
    var data
    try { data = JSON.parse(div.getAttribute('data-play')) } catch (e) { return null }
    if (!data || !data.n || !data.n.length) return null
    var notes = data.n
    var voices = data.v || []
    var names = {}
    try { names = JSON.parse(div.getAttribute('data-parts') || '{}') || {} } catch (e) { names = {} }
    var end = 0
    notes.forEach(function (n) { end = Math.max(end, n[1] + n[3]) })

    var part = -1 // -1 = all parts equal
    var speed = 1
    var pos = 0 // music seconds where playback (re)starts
    var run = null // { buses, t0, i, timer, live }

    var row = el('div', 'sp-player')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', WORDS.playScore)
    function button(cls, text, label, onclick) {
      var b = el('button', cls, text)
      b.setAttribute('type', 'button')
      if (label) b.setAttribute('aria-label', label)
      b.addEventListener('click', onclick)
      return b
    }
    var parts = el('span', 'sp-parts')
    parts.setAttribute('role', 'group')
    parts.setAttribute('aria-label', WORDS.partGroup)
    var partBs = [{ v: -1, label: WORDS.all }].concat(voices.map(function (id, v) {
      return { v: v, label: typeof names[id] === 'string' ? names[id] : id }
    })).map(function (o) {
      var b = button('sp-part', o.label, null, function () { part = o.v; sync(); setLevels() })
      parts.appendChild(b)
      return { button: b, v: o.v }
    })
    row.appendChild(parts)

    // A ▶ on each engraved line, in every scale variant.
    var container = div.parentNode
    var variants = {} // name -> { el, starts: [[s, line]] in time order, marks: { line: button } }
    ;[].forEach.call(container.children, function (variant) {
      if (!variant.classList.contains('abc2svg-variant')) return
      var v = { el: variant, starts: [], marks: {} }
      var n = 0
      ;[].forEach.call(variant.children, function (wrap) {
        if (!wrap.classList.contains('abc-line')) return
        var svg = wrap.querySelector('svg')
        var times = (wrap.getAttribute('data-starts') || '').split(/\s+/).filter(Boolean).map(Number)
        if (!svg || !times.length) return
        var line = ++n
        times.forEach(function (t) { v.starts.push([t, line]) })
        var b = button('sp-line', null, WORDS.playLine + ' ' + line, function () {
          if (run && marked === b) {
            stopLine()
          } else {
            seek(times[0])
            if (!run) start()
          }
        })
        b.setAttribute('data-line', String(line))
        setIcon(b, 'play')
        var gutter = el('span', 'sp-gutter')
        b.style.top = (staffMiddle(svg) * 100).toFixed(1) + '%'
        gutter.appendChild(b)
        wrap.insertBefore(gutter, wrap.firstChild)
        v.marks[line] = b
      })
      v.starts.sort(function (a, b) { return a[0] - b[0] })
      variants[variant.className] = v
    })
    // Where the middle of a line's staves falls, as a fraction of the line's
    // height: halfway along the bar line abc2svg draws down the left edge of
    // the system, from the top staff's top line to the bottom staff's bottom
    // line. Lyrics and markings above and below are left out. Half the
    // height when there is no such line.
    function staffMiddle(svg) {
      var vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number)
      var height = vb[3]
      if (!(height > 0)) return 0.5
      var best = null
      ;[].forEach.call(svg.querySelectorAll('path'), function (p) {
        var m = /^m([\d.]+) ([\d.]+)v-([\d.]+)$/.exec(p.getAttribute('d') || '')
        if (!m || Number(m[1]) > 20) return
        if (!best || Number(m[3]) > best.h) best = { p: p, y: Number(m[2]), h: Number(m[3]) }
      })
      if (!best) return 0.5
      var y = best.y - best.h / 2
      // Up through the groups to the svg, applying each scale and translate.
      for (var a = best.p.parentNode; a && a !== svg; a = a.parentNode) {
        var t = a.getAttribute && a.getAttribute('transform')
        if (!t) continue
        var s = /scale\(([\d.]+)/.exec(t)
        if (s) y *= Number(s[1])
        var tr = /translate\(([-\d.]+)[ ,]+([-\d.]+)/.exec(t)
        if (tr) y += Number(tr[2])
      }
      var f = y / height
      return f > 0 && f < 1 ? f : 0.5
    }
    // The variant the stylesheet shows now.
    function shown() {
      var names = Object.keys(variants)
      for (var i = 0; i < names.length; i++) {
        if (variants[names[i]].el.offsetWidth > 0) return variants[names[i]]
      }
      return null
    }

    function now() {
      return run ? Math.max(0, (ctx.currentTime - run.t0) * speed) : pos
    }
    // Index of the line start at or before music time p.
    function lineAt(starts, p) {
      var k = -1
      for (var i = 0; i < starts.length; i++) {
        if (starts[i][0] <= p + 0.01) k = i
        else break
      }
      return k
    }
    var marked = null
    var placed = false // a place in the music is set: a seek, a pause, a stopped line
    function mark() {
      var v = shown()
      var b = null
      if (v && (run || placed)) {
        var k = lineAt(v.starts, now())
        if (k >= 0) b = v.marks[v.starts[k][1]] || null
      }
      if (b !== marked) {
        if (marked) {
          marked.classList.remove('sp-here')
          lineIcon(marked, false)
        }
        if (b) b.classList.add('sp-here')
        marked = b
      }
      if (marked) lineIcon(marked, !!run)
    }
    function lineIcon(b, playing) {
      var name = playing ? 'stop' : 'play'
      if (b.getAttribute('data-icon') === name) return
      setIcon(b, name)
      b.setAttribute('aria-label', (playing ? WORDS.stopLine : WORDS.playLine) + ' ' + b.getAttribute('data-line'))
    }
    // A playing line's ■: stop, and stay at the start of that line.
    function stopLine() {
      var v = shown()
      var k = v ? lineAt(v.starts, now()) : -1
      halt()
      pos = k >= 0 ? v.starts[k][0] : 0
      placed = true
      sync()
    }

    function sync() {
      partBs.forEach(function (p) { p.button.setAttribute('aria-pressed', String(p.v === part)) })
      // Speed is a setting: follow it, keeping the place if playing.
      var s = settings.speed === 0.75 ? 0.75 : 1
      if (s !== speed) setSpeed(s)
      mark()
    }
    function level(v) {
      return part < 0 || part === v ? 1 : 0.15
    }
    function setLevels() {
      if (!run) return
      var t = ctx.currentTime
      run.buses.forEach(function (g, v) { g.gain.setTargetAtTime(level(v), t, 0.05) })
    }
    function setSpeed(s) {
      // Keep the place in the music, and re-sound what was already
      // scheduled at the old tempo.
      var p = now()
      speed = s
      if (run) seek(p)
      sync()
    }

    // Fade out notes already scheduled (on a seek or a pause).
    function silence(live) {
      var t = ctx.currentTime
      live.forEach(function (v) {
        try {
          v.g.gain.cancelScheduledValues(t)
          v.g.gain.setValueAtTime(v.g.gain.value, t)
          v.g.gain.linearRampToValueAtTime(0, t + 0.03)
        } catch (e) {}
        ;(v.all || [v.osc]).forEach(function (o) {
          try { o.stop(t + 0.04) } catch (e) {}
        })
      })
    }
    function firstFrom(p) {
      var i = 0
      while (i < notes.length && notes[i][1] < p - 0.001) i++
      return i
    }

    function pump() {
      if (!run) return
      var t0 = ctx.currentTime
      while (run.i < notes.length && run.t0 + notes[run.i][1] / speed < t0 + 1) {
        var n = notes[run.i++]
        var due = run.t0 + n[1] / speed
        var d = n[3] / speed
        // A late timer (a stalled page) would otherwise start every
        // overdue note at once: sound only what is left of each.
        if (due < t0) {
          d -= t0 - due
          if (d < 0.08) continue
        }
        sound(n, Math.max(t0, due), Math.max(0.08, d))
      }
      mark()
      if (run.i >= notes.length && t0 > run.t0 + end / speed + 0.2) {
        halt()
        pos = 0
        placed = false
        sync()
      }
    }
    // Notes already sounding at music time p (begun before it, still held),
    // for the rest of their length, from when p plays.
    function held(p) {
      var t = run.t0 + p / speed
      notes.forEach(function (n) {
        if (n[1] < p - 0.001 && (n[1] + n[3] - p) / speed > 0.08) sound(n, Math.max(ctx.currentTime, t), (n[1] + n[3] - p) / speed)
      })
    }
    function sound(n, t, d) {
      var f = frequency(n[2] + songOffset)
      var bus = run.buses[n[0]] || out
      var kind = settings.sound
      var v
      if (kind === 'tone') {
        var osc = ctx.createOscillator()
        var g = ctx.createGain()
        osc.setPeriodicWave(wave(settings.tone))
        osc.frequency.value = f
        var a = Math.min(0.02, d / 3)
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(0.16, t + a)
        g.gain.setValueAtTime(0.16, Math.max(t + a, t + d - 0.05))
        g.gain.linearRampToValueAtTime(0, t + d - 0.01)
        osc.connect(g)
        g.connect(bus)
        osc.start(t)
        osc.stop(t + d)
        v = { osc: osc, g: g }
      } else {
        var vowel = kind === 'aah' ? 'a' : kind === 'ooh' ? 'u' : VOWELS.charAt(n[4] || 0)
        v = sungNote(f, vowel, t, d, bus)
      }
      run.live.push(v)
      v.osc.onended = (function (v, r) {
        return function () { var k = r.live.indexOf(v); if (k >= 0) r.live.splice(k, 1) }
      })(v, run)
    }
    function start() {
      var ac = audio()
      if (!ac) return
      // One score at a time.
      players.forEach(function (stop) { if (stop !== pause) stop() })
      if (pos >= end - 0.01) pos = 0
      // Each part at its own place across the stereo field, top part to the
      // left, so one line is easier to follow among the others.
      var pans = []
      // Sung parts are heard in a room; the tone plays dry, as for the
      // start notes.
      var dest = settings.sound === 'tone' ? out : room()
      var buses = voices.map(function (id, v) {
        var g = ac.createGain()
        g.gain.value = level(v)
        if (ac.createStereoPanner && voices.length > 1) {
          var p = ac.createStereoPanner()
          p.pan.value = (v / (voices.length - 1) - 0.5) * 0.8
          g.connect(p)
          p.connect(dest)
          pans.push(p)
        } else {
          g.connect(dest)
        }
        return g
      })
      run = { buses: buses, pans: pans, t0: ac.currentTime + 0.15 - pos / speed, i: firstFrom(pos), timer: 0, live: [] }
      run.timer = setInterval(pump, 100)
      held(pos)
      pump()
      sync()
    }
    function halt() {
      if (!run) return
      var r = run
      run = null
      clearInterval(r.timer)
      silence(r.live)
      var t = ctx.currentTime
      r.buses.forEach(function (g) {
        g.gain.cancelScheduledValues(t)
        g.gain.setValueAtTime(g.gain.value, t)
        g.gain.linearRampToValueAtTime(0, t + 0.05)
      })
      setTimeout(function () {
        r.buses.concat(r.pans).forEach(function (g) { g.disconnect() })
      }, 200)
    }
    function pause() {
      if (!run) return
      pos = Math.min(now(), end)
      placed = true
      halt()
      sync()
    }
    function seek(p) {
      pos = Math.max(0, Math.min(p, end))
      placed = true
      if (run) {
        resume()
        silence(run.live)
        run.live = []
        run.i = firstFrom(pos)
        run.t0 = ctx.currentTime + 0.05 - pos / speed
        held(pos)
        pump()
      }
      mark()
    }
    sync()
    if (voices.length > 1) div.appendChild(row)
    players.push(pause)
    playerSyncs.push(sync)
    return pause
  }

  function init() {
    var body = document.body
    if (!body) return
    var book = body.getAttribute('data-sp-book')
    // Without an identifier, the book's folder stands in.
    if (!book) {
      book = location.pathname.split('/').slice(0, -2).join('/') || 'book'
      console.warn('score-player: the book has no identifier; settings are kept for ' + book)
    }
    DB_NAME = 'score-player:' + book
    try { channel = new BroadcastChannel(DB_NAME) } catch (e) { channel = null }
    ICONS = body.getAttribute('data-src') || ''
    try { Object.assign(WORDS, JSON.parse(body.getAttribute('data-sp-words') || '{}')) } catch (e) {}
    var settingsHref = body.getAttribute('data-sp-settings') || ''

    var reloads = []
    ;[].forEach.call(document.querySelectorAll('div.abc-play[data-play]'), enhancePlayer)
    ;[].forEach.call(document.querySelectorAll('p.score-start[data-notes]'), function (p) {
      var r = enhanceSong(p, settingsHref)
      if (r) reloads.push(r)
    })
    var box = document.querySelector('div.score-settings')
    if (box) reloads.push(enhanceSettings(box))
    if (!reloads.length && !players.length) return
    document.documentElement.classList.add('sp-on')

    function refresh() {
      return loadSettings().then(function () {
        playerSyncs.forEach(function (s) { s() })
        return Promise.all(reloads.map(function (r) { return r() }))
      })
    }
    refresh()
    if (channel) channel.onmessage = function () { refresh() }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh() })
    window.addEventListener('pageshow', refresh)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
})()
