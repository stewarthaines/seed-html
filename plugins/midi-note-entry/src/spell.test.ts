import { describe, it, expect } from 'vitest';
import { spellNote, spellChord, signatureAlteration, type BarState, type Key } from './spell';

const spell = (midi: number, key: Key, bar: BarState = new Map()) => spellNote(midi, key, bar);
const k = (tonic: string, mode: Key['mode'] = 'major'): Key => ({ tonic, mode });

describe('spellNote', () => {
  it('writes octaves the ABC way', () => {
    expect([48, 60, 72, 84, 36].map((m) => spell(m, k('C')))).toEqual(['C,', 'C', 'c', "c'", 'C,,']);
  });

  it('spells by the line of fifths around the tonic', () => {
    // C major: D♭ E♭ A♭ B♭, but F♯
    expect([61, 63, 68, 70, 66].map((m) => spell(m, k('C')))).toEqual(['_D', '_E', '_A', '_B', '^F']);
    // A minor: B♭, and the sharps F♯ C♯ G♯ D♯
    expect([70, 66, 61, 68, 63].map((m) => spell(m, k('A', 'minor')))).toEqual(['_B', '^F', '^C', '^G', '^D']);
    // D minor: the leading note is C♯, not D♭; B♭ is in the signature
    expect(spell(61, k('D', 'minor'))).toBe('^C');
    expect(spell(70, k('D', 'minor'))).toBe('B');
  });

  it('marks naturals against the signature and leaves signature notes plain', () => {
    expect(spell(65, k('G'))).toBe('=F');
    expect(spell(66, k('G'))).toBe('F');
    expect(spell(71, k('F'))).toBe('=B');
    expect(spell(70, k('Eb'))).toBe('B');
  });

  it('takes the octave from the letter, not the pitch', () => {
    expect(spell(60, k('C#'))).toBe('B,'); // B♯ below middle C's letter
    expect(spell(71, k('Gb'))).toBe('c'); // C♭
    expect(spell(65, k('F#'))).toBe('E'); // E♯, in the signature
    expect(spell(59, k('Cb'))).toBe('C'); // C♭, in C♭ major's signature
  });

  it('reads modes by their signatures', () => {
    expect(signatureAlteration(k('D', 'dorian'), 'F')).toBe(0);
    expect(signatureAlteration(k('E', 'phrygian'), 'F')).toBe(0);
    expect(signatureAlteration(k('F', 'lydian'), 'B')).toBe(0);
    expect(signatureAlteration(k('G', 'mixolydian'), 'F')).toBe(0);
    expect(signatureAlteration(k('B', 'locrian'), 'F')).toBe(0);
    expect(signatureAlteration(k('A', 'dorian'), 'F')).toBe(1);
    expect(spell(65, k('D', 'dorian'))).toBe('F');
  });

  it('marks a letter the bar has already altered, in any octave', () => {
    const bar: BarState = new Map();
    expect(spell(66, k('C'), bar)).toBe('^F');
    expect(spell(65, k('C'), bar)).toBe('=F');
    expect(spell(77, k('C'), bar)).toBe('=f');
    expect(spell(78, k('C'), bar)).toBe('^f');
  });

  it('repeats the accidental rather than leave it for the bar to imply', () => {
    const bar: BarState = new Map();
    expect([66, 66].map((m) => spell(m, k('C'), bar))).toEqual(['^F', '^F']);
  });

  it('keeps a spelling the bar has used', () => {
    const bar: BarState = new Map();
    bar.set('G5', 1); // the author's ^G earlier in the bar
    expect(spell(68, k('C'), bar)).toBe('^G');
    expect(spell(68, k('C'))).toBe('_A');
  });
});

describe('spellChord', () => {
  it('writes notes together lowest first', () => {
    expect(spellChord([67, 60, 64], k('C'), new Map())).toBe('[CEG]');
    expect(spellChord([62], k('C'), new Map())).toBe('D');
  });

  it('carries accidentals within the chord', () => {
    expect(spellChord([66, 77], k('C'), new Map())).toBe('[^F=f]');
  });
});
