/**
 * MIDI Note Entry plugin — entry point (process/MIDI_NOTE_ENTRY.md).
 *
 * A `panel` plugin hosted in the spine item editor. Listens to a MIDI keyboard
 * and writes the notes played, spelled as ABC for the chosen key, at the
 * editor's cursor through the host's `insert` message. Reads no book files.
 */

import { mount } from 'svelte';
import App from './App.svelte';
import './styles.css';
import { setPluginMessages } from './i18n.js';
import type { MainToPlugin } from './types.js';

function handleMessage(event: MessageEvent) {
  if (event.origin !== window.origin) return;
  const message: MainToPlugin = event.data;
  if (message?.type !== 'context') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', message.theme);
  root.lang = message.locale;
  root.dir = message.dir;
  setPluginMessages(message.messages ?? {});
}

function initPlugin() {
  mount(App, { target: document.getElementById('app')! });
  window.addEventListener('message', handleMessage);
  window.parent.postMessage({ type: 'plugin-ready', pluginType: 'midi-note-entry' }, window.origin);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPlugin);
else initPlugin();
