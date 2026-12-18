/**
 * Spelling MIDI pitches as ABC notes against a key (process/MIDI_NOTE_ENTRY.md,
 * Spelling). Pure functions; no DOM.
 *
 * Positions on the line of fifths: C is 0, G 1, F −1, and each sharp adds 7
 * (F♯ is 6, B♭ −2). A position fixes the letter and its alteration, and its
 * pitch class is 7 × position mod 12.
 */

export type Mode = 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian';

export const MODES: readonly Mode[] = [
  'major',
  'minor',
  'dorian',
  'phrygian',
  'lydian',
  'mixolydian',
  'locrian',
];

/** A key: a tonic such as `C`, `F#` or `Bb`, and a mode. */
export interface Key {
  tonic: string;
  mode: Mode;
}

/** The tonics offered for a key, in fifths order. */
export const TONICS: readonly string[] = [
  'Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#',
];

const LETTERS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'] as const; // base positions −1 … 5
type Letter = (typeof LETTERS)[number];

/** How far each mode's signature sits from its tonic's major, in fifths. */
const MODE_SHIFT: Record<Mode, number> = {
  lydian: 1,
  major: 0,
  mixolydian: -1,
  dorian: -2,
  minor: -3,
  phrygian: -4,
  locrian: -5,
};

const mod = (n: number, m: number) => ((n % m) + m) % m;

function basePosition(letter: Letter): number {
  return LETTERS.indexOf(letter) - 1;
}

/** Line-of-fifths position of a tonic such as `F#` or `Bb`; NaN when unreadable. */
export function tonicPosition(tonic: string): number {
  const m = /^([A-G])(#|b)?$/.exec(tonic);
  if (!m) return NaN;
  const alteration = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return basePosition(m[1] as Letter) + 7 * alteration;
}

/** Letter and alteration (−2 … 2) of a line-of-fifths position. */
function fromPosition(position: number): { letter: Letter; alteration: number } {
  const alteration = Math.floor((position + 1) / 7);
  return { letter: LETTERS[position - 7 * alteration + 1], alteration };
}

/** The alteration the key signature gives a letter. */
export function signatureAlteration(key: Key, letter: Letter): number {
  // The signature's major tonic; its scale runs from one fifth below it to
  // five above.
  const major = tonicPosition(key.tonic) + MODE_SHIFT[key.mode];
  return Math.floor((major + 5 - basePosition(letter)) / 7);
}

/**
 * The spelling of a pitch class in a key: its position on the line of fifths
 * from five fifths below the tonic to six above, so in A minor 10 is B♭ and
 * 8 is G♯, and in D minor 1 is C♯.
 */
function spellingPosition(key: Key, pitchClass: number): number {
  const tonic = tonicPosition(key.tonic);
  for (let position = tonic - 5; position <= tonic + 6; position++) {
    if (mod(7 * position, 12) === pitchClass) return position;
  }
  throw new Error(`no spelling for pitch class ${pitchClass}`);
}

/**
 * What the current bar has written, per letter and octave: the alteration an
 * explicit accidental set there. abc2svg carries an accidental for the same
 * letter in the same octave only (`propagate-accidentals` defaults to `o`).
 */
export type BarState = Map<string, number>;

const ACCIDENTAL: Record<number, string> = { [-2]: '__', [-1]: '_', 0: '=', 1: '^', 2: '^^' };

/** ABC letter and octave marks for a natural note, given its MIDI number. */
function abcLetter(letter: Letter, naturalMidi: number): string {
  const octave = Math.floor(naturalMidi / 12) - 5; // 60 (middle C) is C, 72 is c
  if (octave >= 1) return letter.toLowerCase() + "'".repeat(octave - 1);
  return letter + ','.repeat(-octave);
}

/**
 * Spell one MIDI note as ABC in a key, updating the bar's state.
 *
 * The accidental is written whenever the note differs from the key signature,
 * and whenever the bar has already written an accidental on that letter in any
 * octave. Without reading the score the panel cannot tell whether the author
 * has typed a bar line since, so it never leaves an accidental for the bar to
 * imply: a repeated `^F` in a bar is written `^F ^F`, which reads the same.
 */
export function spellNote(midi: number, key: Key, bar: BarState): string {
  const pitchClass = mod(midi, 12);
  // A spelling the bar has already used for this pitch is used again.
  const known = [...bar.entries()].find(
    ([name, alteration]) => mod(7 * (basePosition(name[0] as Letter) + 7 * alteration), 12) === pitchClass
  );
  const { letter, alteration } = known
    ? { letter: known[0][0] as Letter, alteration: known[1] }
    : fromPosition(spellingPosition(key, pitchClass));
  const natural = midi - alteration;
  const octave = Math.floor(natural / 12);
  const barHasLetter = [...bar.keys()].some((name) => name[0] === letter);
  const marked = alteration !== signatureAlteration(key, letter) || barHasLetter;
  if (marked) bar.set(`${letter}${octave}`, alteration);
  return (marked ? ACCIDENTAL[alteration] : '') + abcLetter(letter, natural);
}

/** Spell notes played together as one ABC chord, lowest first. */
export function spellChord(midis: number[], key: Key, bar: BarState): string {
  const sorted = [...midis].sort((a, b) => a - b);
  const notes = sorted.map((midi) => spellNote(midi, key, bar));
  return notes.length === 1 ? notes[0] : `[${notes.join('')}]`;
}
