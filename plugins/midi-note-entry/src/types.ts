// Message types for main app <-> plugin communication.
// Mirrors src/lib/plugins/contract.ts (the plugin builds separately).

/** main → plugin: ambient host environment (theme, locale, direction). */
export interface ContextMessage {
  type: 'context';
  theme: 'light' | 'dark';
  locale: string;
  dir: 'ltr' | 'rtl';
  messages?: Record<string, string>;
}

/** The only host message this plugin reads; it needs no book files, so the
 *  host sends it no `init`. */
export type MainToPlugin = ContextMessage;
