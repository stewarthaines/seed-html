import { persisted, asBoolean } from '../state/persisted.svelte.js';

/**
 * Cover mark — whether generated covers carry the open-book brand mark
 * between the title and the author (default on), persisted to localStorage
 * as an app-level preference. Once an author turns it off it stays off for
 * every cover generated or updated after, in any project; the layout is
 * otherwise unchanged. Read `coverMark.current` reactively; assign to it to
 * change + persist.
 */
export const coverMark = persisted('seedhtml_cover_mark', true, asBoolean);
