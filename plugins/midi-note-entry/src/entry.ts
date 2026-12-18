/**
 * Turns note-ons into ABC text for the host's `insert` (process/MIDI_NOTE_ENTRY.md).
 * No DOM and no MIDI API here: `NoteEntry` takes pitches and hands text to a
 * callback; `parseMidiMessage` reads the raw bytes; `MidiSession` wires a
 * MIDIAccess to them. All three are tested with fakes.
 */
import { spellChord, type BarState, type Key } from './spell.js';

/** Note-ons this close together are one chord. The author's keyboard spreads a
 *  chord over 9–16 ms (spike, 18 December 2026). */
export const CHORD_WINDOW_MS = 40;

export interface EntrySettings {
  key: Key;
  /** Octaves added to what is played, −2 … 2. */
  shift: number;
  /** A space between notes (unbeamed), or notes written together. */
  spaced: boolean;
  /** Paused, notes are ignored. */
  armed: boolean;
}

type Written = 'note' | 'bar' | null;

export class NoteEntry {
  private pending: number[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private bar: BarState = new Map();
  private last: Written = null;

  constructor(
    private settings: () => EntrySettings,
    private write: (text: string) => void,
    private onNote?: (midi: number) => void
  ) {}

  /** A note-on. Notes within the chord window of the first are written
   *  together. It is heard (`onNote`) whether or not notes are being written. */
  noteOn(midi: number): void {
    const { armed, shift } = this.settings();
    const pitch = midi + 12 * shift;
    if (pitch < 0 || pitch > 127) return;
    this.onNote?.(pitch);
    if (!armed) return;
    if (!this.pending.includes(pitch)) this.pending.push(pitch);
    this.timer ??= setTimeout(() => this.flush(), CHORD_WINDOW_MS);
  }

  /** Write what is waiting in the chord window now. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.pending.length === 0) return;
    const { key, spaced } = this.settings();
    const text = spellChord(this.pending, key, this.bar);
    this.pending = [];
    this.emit(text, 'note', spaced);
  }

  rest(): void {
    this.flush();
    this.emit('z', 'note', this.settings().spaced);
  }

  barLine(): void {
    this.flush();
    this.emit('|', 'bar', true);
    this.bar.clear();
  }

  /** Forget the bar and what was written last: the key changed, or the author
   *  is starting somewhere else. */
  reset(): void {
    this.pending = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.bar.clear();
    this.last = null;
  }

  // A space goes before an item, never after, so a length or tie typed next
  // joins the note. Notes join each other only when not spaced.
  private emit(text: string, kind: Exclude<Written, null>, spaced: boolean): void {
    const together = kind === 'note' && this.last === 'note' && !spaced;
    const space = this.last !== null && !together ? ' ' : '';
    this.last = kind;
    this.write(space + text);
  }
}

/** Controllers taken as the volume of the tone: 7 is MIDI's channel volume;
 *  20 is what the iRig KEYS MINI's knob sends (18 December 2026). */
export const VOLUME_CONTROLLERS = [7, 20];

/** A MIDI message as the panel cares about it. `level` runs 0 … 1. */
export type MidiEvent =
  | { kind: 'note-on'; note: number }
  | { kind: 'volume'; level: number }
  | { kind: 'other' };

/** Note-on on any channel; a note-on with velocity 0 is a note-off. A volume
 *  controller on any channel sets the level. */
export function parseMidiMessage(data: Uint8Array | null): MidiEvent {
  if (!data || data.length < 3) return { kind: 'other' };
  const [status, first, second] = data;
  if ((status & 0xf0) === 0x90 && second > 0) return { kind: 'note-on', note: first };
  if ((status & 0xf0) === 0xb0 && VOLUME_CONTROLLERS.includes(first)) return { kind: 'volume', level: second / 127 };
  return { kind: 'other' };
}

/** The parts of the Web MIDI API the session uses (so tests can fake them). */
export interface MidiInputLike {
  id: string;
  name: string | null;
  state: string;
  onmidimessage: ((event: { data: Uint8Array | null }) => void) | null;
}
export interface MidiAccessLike {
  inputs: { values(): Iterable<MidiInputLike>; get(id: string): MidiInputLike | undefined };
  onstatechange: ((event: unknown) => void) | null;
}

export interface DeviceInfo {
  id: string;
  name: string;
}

/** The device the author chose last, kept between panel openings. Ids are
 *  not promised to last between visits, so the name is kept too. */
export interface DevicePreference {
  id: string;
  name: string;
}

/**
 * Listens to one input of a MIDIAccess, keeps the device list current, and
 * passes note-ons and volume changes on. Attaching a listener opens the port, which fires a
 * state change of its own; the list is refreshed without dropping the choice.
 * The preferred device is taken when connected (by id, else by name), else the
 * first; it is taken again if it reconnects.
 */
export class MidiSession {
  private current: MidiInputLike | null = null;

  constructor(
    private access: MidiAccessLike,
    private onDevices: (devices: DeviceInfo[], chosen: string | null) => void,
    private onNoteOn: (note: number) => void,
    private preferred: DevicePreference | null = null,
    private onVolume?: (level: number) => void
  ) {
    access.onstatechange = () => this.refresh();
    this.refresh();
  }

  devices(): DeviceInfo[] {
    return [...this.access.inputs.values()]
      .filter((input) => input.state === 'connected')
      .map((input) => ({ id: input.id, name: input.name || input.id }));
  }

  choose(id: string | null): void {
    if (this.current?.id === id) return;
    if (this.current) this.current.onmidimessage = null;
    this.current = id ? (this.access.inputs.get(id) ?? null) : null;
    if (this.current) {
      this.current.onmidimessage = (event) => {
        const parsed = parseMidiMessage(event.data);
        if (parsed.kind === 'note-on') this.onNoteOn(parsed.note);
        else if (parsed.kind === 'volume') this.onVolume?.(parsed.level);
      };
    }
  }

  close(): void {
    this.access.onstatechange = null;
    this.choose(null);
  }

  /** The author's choice from the list: listened to, and preferred from now on. */
  prefer(id: string): DevicePreference | null {
    const device = this.devices().find((d) => d.id === id);
    if (!device) return null;
    this.preferred = device;
    this.choose(id);
    return device;
  }

  // Keep the chosen device while it is connected, unless the preferred one has
  // come back; otherwise the preferred one, else the first.
  private refresh(): void {
    const devices = this.devices();
    const preferred =
      devices.find((d) => d.id === this.preferred?.id) ??
      devices.find((d) => d.name === this.preferred?.name);
    const keep = this.current && devices.some((d) => d.id === this.current?.id);
    if (preferred) this.choose(preferred.id);
    else if (!keep) this.choose(devices[0]?.id ?? null);
    this.onDevices(devices, this.current?.id ?? null);
  }
}
