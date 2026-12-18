import { describe, it, expect } from 'vitest';
import { findActivePlugin, pluginSupported } from './plugin-registry';
import type { PluginManifestEntry } from './contract';

const midi: PluginManifestEntry = {
  id: 'midi-note-entry',
  name: 'MIDI Note Entry',
  entry: 'midi-note-entry/plugin.html',
  presentation: 'panel',
};
const withMidi = { requestMIDIAccess: () => Promise.resolve() } as unknown as Navigator;
const withoutMidi = {} as Navigator;

describe('plugins that need a browser feature', () => {
  it('MIDI Note Entry needs Web MIDI', () => {
    expect(pluginSupported('midi-note-entry', withMidi)).toBe(true);
    expect(pluginSupported('midi-note-entry', withoutMidi)).toBe(false);
  });

  it('other plugins need nothing in particular', () => {
    expect(pluginSupported('place-maps', withoutMidi)).toBe(true);
  });

  it('is never active where the feature is missing, even when enabled', () => {
    expect(findActivePlugin([midi], ['midi-note-entry'], 'midi-note-entry', withMidi)).toBe(midi);
    expect(findActivePlugin([midi], ['midi-note-entry'], 'midi-note-entry', withoutMidi)).toBeNull();
  });
});
