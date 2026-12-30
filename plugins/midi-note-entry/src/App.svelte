<!--
  MIDI Note Entry panel (process/MIDI_NOTE_ENTRY.md). Asks for MIDI access on
  a click, listens to the chosen keyboard, and writes each note or chord at the
  editor's cursor, spelled for the key chosen here. Rest and bar-line buttons
  write `z` and `|`. Writes nothing else and reads no book files.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from './i18n.js';
  import { MODES, TONICS, type Mode } from './spell.js';
  import {
    MidiSession,
    NoteEntry,
    type DeviceInfo,
    type DevicePreference,
    type MidiAccessLike,
  } from './entry.js';

  const STORE = 'seedhtml_midi_note_entry';

  interface Saved {
    tonic: string;
    mode: Mode;
    shift: number;
    spaced: boolean;
    hear: boolean;
    armed: boolean;
    device: DevicePreference | null;
  }

  function load(): Saved {
    const defaults: Saved = { tonic: 'C', mode: 'major', shift: 0, spaced: true, hear: false, armed: true, device: null };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Saved>;
      return {
        tonic: TONICS.includes(saved.tonic ?? '') ? saved.tonic! : defaults.tonic,
        mode: MODES.includes(saved.mode as Mode) ? saved.mode! : defaults.mode,
        shift: [-2, -1, 0, 1, 2].includes(saved.shift ?? NaN) ? saved.shift! : defaults.shift,
        spaced: typeof saved.spaced === 'boolean' ? saved.spaced : defaults.spaced,
        hear: typeof saved.hear === 'boolean' ? saved.hear : defaults.hear,
        armed: typeof saved.armed === 'boolean' ? saved.armed : defaults.armed,
        device:
          typeof saved.device?.id === 'string' && typeof saved.device?.name === 'string'
            ? { id: saved.device.id, name: saved.device.name }
            : null,
      };
    } catch {
      return defaults;
    }
  }

  const saved = load();
  let tonic = $state(saved.tonic);
  let mode = $state<Mode>(saved.mode);
  let shift = $state(saved.shift);
  let spaced = $state(saved.spaced);
  let hear = $state(saved.hear);
  let armed = $state(saved.armed);
  let device = $state<DevicePreference | null>(saved.device);

  $effect(() => {
    const value: Saved = { tonic, mode, shift, spaced, hear, armed, device };
    try {
      localStorage.setItem(STORE, JSON.stringify(value));
    } catch {
      // Storage refused (private window): settings last for this visit only.
    }
  });

  const supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  let phase = $state<'idle' | 'asking' | 'ready' | 'refused'>('idle');
  let devices = $state<DeviceInfo[]>([]);
  let chosen = $state<string | null>(null);

  // Set by the keyboard's volume knob (controller 7 or 20); full until it moves.
  let volume = 1;
  // Started on load when the tone was left on. The browser may hold it
  // suspended until the panel is clicked; `wake` resumes it then.
  let audio: AudioContext | null = hear ? new AudioContext() : null;
  function tone(midi: number): void {
    if (!hear || !audio || volume === 0) return;
    if (audio.state === 'suspended') void audio.resume();
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.setValueAtTime(Math.max(0.15 * volume, 0.002), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  function toggleHear(): void {
    // The click that turns it on is the gesture that lets the AudioContext start.
    if (hear && !audio) audio = new AudioContext();
    if (hear) void audio?.resume();
  }

  function wake(): void {
    if (hear && audio?.state === 'suspended') void audio.resume();
  }

  const entry = new NoteEntry(
    () => ({ key: { tonic, mode }, shift, spaced, armed }),
    (text) => window.parent.postMessage({ type: 'insert', content: text }, window.origin),
    (midi) => tone(midi)
  );

  let session: MidiSession | null = null;

  // The app's page holds the connection, not the panel, so that it outlives the
  // panel. macOS stops its MIDI service soon after the last program lets go of
  // it, and Firefox can't then connect again until it is restarted.
  const page = window.parent as Window & { seedhtmlMidi?: MIDIAccess };
  async function midiAccess(): Promise<MidiAccessLike> {
    page.seedhtmlMidi ??= await page.navigator.requestMIDIAccess({ sysex: false });
    return page.seedhtmlMidi as unknown as MidiAccessLike;
  }

  async function connect(): Promise<void> {
    phase = 'asking';
    try {
      session = new MidiSession(
        await midiAccess(),
        (list, id) => {
          devices = list;
          chosen = id;
        },
        (note) => entry.noteOn(note),
        device,
        (level) => (volume = level)
      );
      phase = 'ready';
    } catch {
      phase = 'refused';
    }
  }

  function chooseDevice(event: Event): void {
    device = session?.prefer((event.currentTarget as HTMLSelectElement).value) ?? device;
  }

  // Where the browser already allows MIDI (allowed on an earlier visit), connect
  // on opening instead of waiting for the button.
  async function connectIfAllowed(): Promise<void> {
    if (!supported) return;
    try {
      const status = await navigator.permissions.query({ name: 'midi' as PermissionName });
      if (status.state === 'granted' && phase === 'idle') await connect();
    } catch {
      // The browser cannot say; the button stays.
    }
  }
  void connectIfAllowed();

  // Ask the browser afresh, in place of the connection the page holds. The panel
  // loads again, and `connectIfAllowed` connects; the settings are in storage.
  function lookAgain(): void {
    session?.close();
    delete page.seedhtmlMidi;
    window.location.reload();
  }

  // A new key starts a new bar's worth of accidentals.
  $effect(() => {
    void tonic;
    void mode;
    entry.reset();
  });

  const display = (name: string) => name.replace('#', '♯').replace('b', '♭');
  const modeLabel = (m: Mode) =>
    ({
      major: $t('major'),
      minor: $t('minor'),
      dorian: $t('Dorian'),
      phrygian: $t('Phrygian'),
      lydian: $t('Lydian'),
      mixolydian: $t('Mixolydian'),
      locrian: $t('Locrian'),
    })[m];

  // Closing the panel removes its frame, and `onDestroy` doesn't run then. The
  // page's connection lives on, so stop listening to it.
  window.addEventListener('pagehide', () => session?.close());

  onDestroy(() => {
    session?.close();
    entry.reset();
    void audio?.close();
  });
</script>

<!-- Any click or key in the panel may resume a tone the browser held back. -->
<svelte:window onpointerdown={wake} onkeydown={wake} />

<div class="midi-panel">
  {#if !supported}
    <p class="status" role="status">{$t("This browser can't use a MIDI keyboard.")}</p>
  {:else if phase !== 'ready'}
    <div class="row">
      <button type="button" class="btn btn-primary btn-sm" onclick={connect} disabled={phase === 'asking'}>
        {$t('Connect a MIDI keyboard')}
      </button>
      {#if phase === 'refused'}
        <span class="status error" role="status">{$t('The browser did not allow MIDI.')}</span>
      {/if}
    </div>
  {:else}
    <div class="row">
      {#if devices.length === 0}
        <span class="status" role="status">{$t('No MIDI keyboard is connected.')}</span>
        <button type="button" class="btn btn-sm" onclick={lookAgain}>{$t('Look again')}</button>
      {:else}
        <label class="field">
          <span>{$t('Keyboard')}</span>
          <select value={chosen ?? ''} onchange={chooseDevice}>
            {#each devices as device (device.id)}
              <option value={device.id}>{device.name}</option>
            {/each}
          </select>
        </label>
      {/if}
      <label class="check">
        <input type="checkbox" bind:checked={armed} />
        {$t('Write notes')}
      </label>
    </div>
    <div class="row">
      <label class="field">
        <span>{$t('Key')}</span>
        <select bind:value={tonic}>
          {#each TONICS as name (name)}
            <option value={name}>{display(name)}</option>
          {/each}
        </select>
      </label>
      <select bind:value={mode} aria-label={$t('Mode')}>
        {#each MODES as m (m)}
          <option value={m}>{modeLabel(m)}</option>
        {/each}
      </select>
      <label class="field">
        <span>{$t('Octave')}</span>
        <select bind:value={shift}>
          {#each [2, 1, 0, -1, -2] as n (n)}
            <option value={n}>{n > 0 ? `+${n}` : n === 0 ? '0' : `−${-n}`}</option>
          {/each}
        </select>
      </label>
      <label class="check">
        <input type="checkbox" bind:checked={spaced} />
        {$t('Space between notes')}
      </label>
      <label class="check">
        <input type="checkbox" bind:checked={hear} onchange={toggleHear} />
        {$t('Hear notes')}
      </label>
    </div>
    <div class="row">
      <button type="button" class="btn btn-sm abc" onclick={() => entry.rest()} aria-label={$t('Write a rest')}>z</button>
      <button type="button" class="btn btn-sm abc" onclick={() => entry.barLine()} aria-label={$t('Write a bar line')}>|</button>
    </div>
  {/if}
</div>

<style>
  .midi-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .field,
  .check {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }

  .status {
    margin: 0;
    color: var(--color-text-secondary);
  }

  .error {
    color: var(--color-error-text);
  }

  .abc {
    font-family: var(--font-mono);
    min-inline-size: 2rem;
    justify-content: center;
  }
</style>
