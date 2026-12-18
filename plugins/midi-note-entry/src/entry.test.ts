import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  NoteEntry,
  MidiSession,
  parseMidiMessage,
  CHORD_WINDOW_MS,
  type EntrySettings,
  type MidiAccessLike,
  type MidiInputLike,
} from './entry';

function setup(overrides: Partial<EntrySettings> = {}) {
  const settings: EntrySettings = {
    key: { tonic: 'C', mode: 'major' },
    shift: 0,
    spaced: true,
    armed: true,
    ...overrides,
  };
  const written: string[] = [];
  const entry = new NoteEntry(() => settings, (text) => written.push(text));
  return { settings, written, entry };
}

describe('NoteEntry', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('writes a note when the chord window closes, with a space before later ones', () => {
    const { entry, written } = setup();
    entry.noteOn(60);
    expect(written).toEqual([]);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    entry.noteOn(62);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(written).toEqual(['C', ' D']);
  });

  it('writes notes inside the window as a chord', () => {
    const { entry, written } = setup();
    entry.noteOn(67);
    vi.advanceTimersByTime(10);
    entry.noteOn(60);
    vi.advanceTimersByTime(10);
    entry.noteOn(64);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(written).toEqual(['[CEG]']);
  });

  it('writes notes together when not spaced, but spaces bar lines', () => {
    const { entry, written } = setup({ spaced: false });
    for (const m of [60, 62]) {
      entry.noteOn(m);
      vi.advanceTimersByTime(CHORD_WINDOW_MS);
    }
    entry.barLine();
    entry.noteOn(64);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(written.join('')).toBe('CD | E');
  });

  it('a bar line clears the accidentals of the bar', () => {
    const { entry, written } = setup();
    for (const m of [66, 65]) {
      entry.noteOn(m);
      vi.advanceTimersByTime(CHORD_WINDOW_MS);
    }
    entry.barLine();
    entry.noteOn(65);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(written.join('')).toBe('^F =F | F');
  });

  it('writes a waiting note before a rest', () => {
    const { entry, written } = setup();
    entry.noteOn(60);
    entry.rest();
    expect(written.join('')).toBe('C z');
  });

  it('shifts by octaves and ignores notes while paused', () => {
    const { entry, written, settings } = setup({ shift: -1 });
    entry.noteOn(72);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    settings.armed = false;
    entry.noteOn(74);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(written).toEqual(['C']);
  });

  it('sounds notes while paused, without writing them', () => {
    const heard: number[] = [];
    const settings: EntrySettings = {
      key: { tonic: 'C', mode: 'major' },
      shift: 0,
      spaced: true,
      armed: false,
    };
    const written: string[] = [];
    const entry = new NoteEntry(() => settings, (t) => written.push(t), (m) => heard.push(m));
    entry.noteOn(60);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(heard).toEqual([60]);
    expect(written).toEqual([]);
  });

  it('starts afresh after a reset', () => {
    const { entry, written } = setup();
    entry.noteOn(66);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    entry.reset();
    entry.noteOn(66);
    vi.advanceTimersByTime(CHORD_WINDOW_MS);
    expect(written).toEqual(['^F', '^F']);
  });
});

describe('parseMidiMessage', () => {
  it('reads note-ons on any channel and takes velocity 0 as a note-off', () => {
    expect(parseMidiMessage(new Uint8Array([0x90, 60, 100]))).toEqual({ kind: 'note-on', note: 60 });
    expect(parseMidiMessage(new Uint8Array([0x9f, 61, 1]))).toEqual({ kind: 'note-on', note: 61 });
    expect(parseMidiMessage(new Uint8Array([0x90, 60, 0]))).toEqual({ kind: 'other' });
    expect(parseMidiMessage(new Uint8Array([0x80, 60, 64]))).toEqual({ kind: 'other' });
    expect(parseMidiMessage(new Uint8Array([0xb0, 64, 127]))).toEqual({ kind: 'other' });
    expect(parseMidiMessage(null)).toEqual({ kind: 'other' });
  });

  it('reads controllers 7 and 20 as volume, and no others', () => {
    expect(parseMidiMessage(new Uint8Array([0xb0, 7, 127]))).toEqual({ kind: 'volume', level: 1 });
    expect(parseMidiMessage(new Uint8Array([0xb3, 20, 0]))).toEqual({ kind: 'volume', level: 0 });
    expect(parseMidiMessage(new Uint8Array([0xb0, 1, 64]))).toEqual({ kind: 'other' });
  });
});

describe('MidiSession', () => {
  function fakeAccess(names: string[]) {
    const inputs = new Map<string, MidiInputLike>(
      names.map((name, i) => [`in${i}`, { id: `in${i}`, name, state: 'connected', onmidimessage: null }])
    );
    const access: MidiAccessLike = {
      inputs: { values: () => inputs.values(), get: (id) => inputs.get(id) },
      onstatechange: null,
    };
    return { access, inputs };
  }

  it('listens to the first device and passes its note-ons on', () => {
    const { access, inputs } = fakeAccess(['iRig KEYS MINI', 'Other']);
    const notes: number[] = [];
    const seen: Array<string | null> = [];
    new MidiSession(access, (_d, chosen) => seen.push(chosen), (n) => notes.push(n));
    inputs.get('in0')!.onmidimessage!({ data: new Uint8Array([0x90, 64, 90]) });
    inputs.get('in0')!.onmidimessage!({ data: new Uint8Array([0x90, 64, 0]) });
    expect(notes).toEqual([64]);
    expect(seen).toEqual(['in0']);
    expect(inputs.get('in1')!.onmidimessage).toBeNull();
  });

  it('passes volume changes on', () => {
    const { access, inputs } = fakeAccess(['iRig KEYS MINI']);
    const levels: number[] = [];
    new MidiSession(access, () => {}, () => {}, null, (level) => levels.push(level));
    inputs.get('in0')!.onmidimessage!({ data: new Uint8Array([0xb0, 0x14, 0x7f]) });
    inputs.get('in0')!.onmidimessage!({ data: new Uint8Array([0xb0, 0x14, 0]) });
    expect(levels).toEqual([1, 0]);
  });

  it('takes the remembered device, by id or else by name', () => {
    const { access, inputs } = fakeAccess(['A', 'B']);
    const seen: Array<string | null> = [];
    new MidiSession(access, (_d, chosen) => seen.push(chosen), () => {}, { id: 'gone', name: 'B' });
    expect(seen).toEqual(['in1']);
    expect(inputs.get('in1')!.onmidimessage).not.toBeNull();
  });

  it('goes back to the chosen device when it reconnects', () => {
    const { access, inputs } = fakeAccess(['A', 'B']);
    const seen: Array<string | null> = [];
    const session = new MidiSession(access, (_d, chosen) => seen.push(chosen), () => {});
    expect(session.prefer('in1')).toEqual({ id: 'in1', name: 'B' });
    inputs.get('in1')!.state = 'disconnected';
    access.onstatechange!({});
    inputs.get('in1')!.state = 'connected';
    access.onstatechange!({});
    expect(seen).toEqual(['in0', 'in0', 'in1']);
  });

  it('keeps the chosen device through a state change, and moves on when it goes', () => {
    const { access, inputs } = fakeAccess(['A', 'B']);
    const seen: Array<string | null> = [];
    const session = new MidiSession(access, (_d, chosen) => seen.push(chosen), () => {});
    session.prefer('in1');
    access.onstatechange!({}); // the port opening
    inputs.get('in1')!.state = 'disconnected';
    access.onstatechange!({});
    expect(seen).toEqual(['in0', 'in1', 'in0']);
    expect(inputs.get('in1')!.onmidimessage).toBeNull();
    expect(inputs.get('in0')!.onmidimessage).not.toBeNull();
  });
});
