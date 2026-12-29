/* eslint-disable @typescript-eslint/ban-ts-comment -- runtime asset, not a
   lib module: served raw by the dev middleware (never bundled) and typed at
   its boundary (AgentBridgeModuleContext in loader.svelte.ts). The unit tests
   exercise it; TS doesn't vet its internals. */
// @ts-nocheck
/**
 * Agent bridge module (dev-only) — the app-realm half of the live-session
 * bridge (process/AGENT_BRIDGE.md). Lazily fetched by the core loader stub
 * when the author clicks "Allow agent assistance"; never part of the bundle.
 *
 * Connects OUT to the local MCP bridge process (scripts/agent-bridge.mjs)
 * over ws://localhost:8747, serves read-only tool requests against the
 * context object the app hands over, and owns the activity overlay UI —
 * the pill + action feed painted into the host-provided mount element.
 *
 * No auto-reconnect by design: a dropped socket parks the overlay at
 * disconnected and reattaching is a fresh click on the sidebar button.
 * Deliberately untranslated (dev tool, outside the app's catalogs).
 */

import { play, setEnabled } from './cuelume.js';

const FEED_LIMIT = 100;
/**
 * How long the overlay keeps showing "working" after the last tool call
 * finishes. The bridge sees only tool calls — MCP does not say when the
 * agent's turn starts or ends — so activity is a call in flight or one just
 * finished, and the grace keeps the ring steady through a burst of calls
 * instead of flickering between them.
 */
const ACTIVE_GRACE_MS = 15_000;
/** Decoded byte cap for binary overwrites riding base64 through JSON-RPC. */
const WRITE_SIZE_LIMIT = 2 * 1024 * 1024;
/**
 * Decoded byte cap for media the bridge reads from an allowed folder: large
 * enough for a scan or a song, small enough that a mistaken path cannot pull a
 * film into the book.
 */
const MEDIA_SIZE_LIMIT = 25 * 1024 * 1024;
/**
 * An unanswered consent prompt times out before the bridge's tool-call timeout
 * fires. A timeout is not a refusal: it usually means the author is away, so it
 * reaches the agent as its own error (see unanswered()), not as a denial.
 */
const CONSENT_TIMEOUT_MS = 90_000;
/**
 * A second, softer cue this long before the timeout. The failure worth
 * designing for is not missing the prompt, it is missing it for the full ninety
 * seconds — one chime you are away from does not help, a reminder might.
 */
const CONSENT_REMINDER_MS = CONSENT_TIMEOUT_MS - 15_000;

/**
 * Audio cues, from the vendored cuelume beside this file.
 *
 * The feed is the activity log; sound is the summons. A cue fires only for
 * something that needs the author — a prompt raised, a prompt about to expire,
 * an unexpected disconnect, a write that failed for a reason other than their
 * own refusal. Reads, inspections and successful writes stay silent: sounding
 * routine traffic teaches the author to ignore the one cue that matters.
 *
 * Never the only channel. The overlay's aria-live feed and the visible prompt
 * remain primary — a sound-only cue is no cue at all to a deaf author.
 */
const MUTE_KEY = 'seedhtml_agent_bridge_muted';

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false; // storage refused (private mode) — audible is the safer default
  }
}

function writeMuted(muted) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // A storage refusal must not break the bridge; the session stays muted.
  }
}

/**
 * Phase 2 write policy (process/AGENT_BRIDGE.md): modify-in-place on
 * non-generated files only. The boundary is pipeline-shaped — the agent may
 * write pipeline inputs and standalone assets, never generated outputs
 * (OEBPS/Text, toc.ncx, the OPF) and never app-owned bookkeeping
 * (settings.json, SOURCE/main track-changes snapshots, SOURCE/data generator
 * scratch, META-INF, mimetype). Deny-by-default: only listed shapes pass.
 */
export function isWritablePath(path) {
  if (typeof path !== 'string') return false;
  const parts = path.split('/').filter(Boolean);
  if (parts.length < 2 || parts.some(p => p === '..' || p === '.')) return false;
  const normalized = parts.join('/');
  // generated at OEBPS root by the outline generator — an edit would be
  // regenerated away (the delayed-silent-revert trap)
  if (/(^|\/)nav\.xhtml$/i.test(normalized)) return false;
  if (/\.opf$/i.test(normalized) || /(^|\/)toc\.ncx$/i.test(normalized)) return false;
  if (
    normalized.startsWith('SOURCE/text/') ||
    normalized.startsWith('SOURCE/scripts/') ||
    normalized.startsWith('SOURCE/preview/') ||
    // Plugin work-product (e.g. photo-regions' regions.json). Not app-owned:
    // a book's transforms may render from these files, which makes them
    // authored data an agent legitimately maintains. A .js here still takes
    // the code-review flow via isCodePath.
    normalized.startsWith('SOURCE/plugins/')
  ) {
    return true;
  }
  if (normalized.startsWith('OEBPS/')) {
    return !normalized.startsWith('OEBPS/Text/');
  }
  return false;
}

/**
 * Does this path hold code — something that will EXECUTE rather than be read?
 *
 * Writing prose and writing a script that runs on a reader's device are
 * different acts, and the consent model treats them differently: a code write
 * is always reviewed as a diff, and is never covered by a session grant.
 *
 * The three roots each execute somewhere that matters: `SOURCE/scripts/` in the
 * app's render pipeline, `SOURCE/preview/` in the preview realm that holds the
 * `window.seed` channel, and `OEBPS/Scripts/` inside the packaged EPUB on a
 * reader's device. A `.js` anywhere writable counts too — a script does not
 * become safe by sitting in the styles folder.
 */
export function isCodePath(path) {
  if (typeof path !== 'string') return false;
  const normalized = path.split('/').filter(Boolean).join('/');
  return (
    normalized.startsWith('SOURCE/scripts/') ||
    normalized.startsWith('SOURCE/preview/') ||
    normalized.startsWith('OEBPS/Scripts/') ||
    /\.(js|mjs|xml)$/i.test(normalized)
  );
}

// A session grant covers prose writes for the life of the bridge connection —
// no age or write-count bound. Both bounds were tried (ten minutes, twenty
// writes) and removed on 2026-09-08: a research session runs long agent
// searches between short bursts of writes, so a grant bounded by minutes
// lapsed during every search, and each write after that raised a fresh prompt
// that timed out as a denial while the author was away from the screen. What
// stands instead: the grant dies with the socket (a reconnect re-prompts), it
// never covers code (isCodePath), and every write still lands in the feed with
// its size and hash. The tool's own description promises "once for the whole
// session", and this is what makes that true.

// Deliberately no pattern scan for agent-directed text in project content: one
// was built and removed (process/BRIDGE_WRITE_REVIEW.md, mitigation 3 — an
// English deny-list in a seven-locale product, silent on the other six and
// noisy on any book quoting a shell command). What replaces it is structural:
// payloads are marked untrusted at delivery (agent-bridge.mjs), the agent's
// contract treats them as data (docs/AGENT_AUTHORING.md), and code writes are
// diff-reviewed below.

/** SHA-256 hex of bytes — the staleness token read_file hands out. */
async function contentHash(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Start with an AgentBridgeModuleContext (loader.svelte.ts); returns { stop }. */
export function start(ctx) {
  // Write grants are per-connection by design: this state lives and dies with
  // one start()/socket, so every new connection re-prompts. Within a connection
  // the grant covers every prose write to the project it was given for; it
  // never covers code, and a project change clears it
  // (process/BRIDGE_PREAPPROVED_WRITES.md).
  const session = { grant: 'none', workspaceId: null }; // grant: 'none' | 'session'
  setEnabled(!readMuted());
  const ui = buildOverlay(
    ctx.mountEl,
    () => stop(),
    on => setGrant(session, ui, on ? ctx.getProjectInfo().workspaceId : null)
  );
  let socket = null;
  let stopped = false;

  function setStatus(status, detail) {
    ui.setStatus(status, detail);
    ctx.onStatus(status, detail);
  }

  setStatus('connecting');
  let opened = false;
  socket = new WebSocket(ctx.wsUrl);
  socket.onopen = () => {
    opened = true;
    setStatus('connected');
    // Doubles as a self-test. Web Audio needs a user gesture, and the click
    // that enabled the bridge is it — so if this is silent the author learns
    // now, rather than an hour later by missing a consent prompt.
    play('ready');
    socket.send(
      JSON.stringify({ hello: 'seed-agent-bridge', projectId: ctx.getProjectInfo().workspaceId })
    );
  };
  // Guarded send: tool handlers can finish after the socket died (e.g. a
  // consent prompt cancelled post-disconnect) — never throw into that.
  const send = data => {
    if (socket && socket.readyState === 1) socket.send(data);
  };
  socket.onclose = () => {
    // Unexpected drop or bridge exit: park at disconnected (no auto-reconnect).
    // A connect failure fires error-then-close, so the message is chosen here,
    // by whether a connection ever opened — never overwritten by close.
    // A prompt the agent is no longer waiting on must not stay actionable.
    ui.cancelPrompts('disconnected');
    clearActivity();
    if (!stopped) {
      setStatus(
        'disconnected',
        opened ? 'bridge closed the connection' : 'bridge not reachable — is it running?'
      );
      // The agent is gone and nothing else says so — the overlay is a pill the
      // author may not be looking at.
      play('release');
    }
  };
  socket.onmessage = async event => {
    let request;
    try {
      request = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!request || typeof request.id !== 'number' || typeof request.tool !== 'string') return;
    beginActivity(request.tool, request.params);
    try {
      const result = await handleTool(ctx, session, ui, request.tool, request.params ?? {});
      ui.addAction(describeAction(request.tool, request.params, result));
      send(JSON.stringify({ id: request.id, ok: true, result }));
    } catch (error) {
      ui.addAction(`${describeAction(request.tool, request.params)} — failed`);
      // Only a write, and only a real fault: a rejected selector is the agent's
      // problem to retry, a denial is the author's own answer, and an unanswered
      // prompt has already had its reminder cue. What earns a cue is a write
      // that failed for a reason they would otherwise discover much later — a
      // stale hash, an open editor, a verification mismatch.
      const isWrite = request.tool === 'write_file' || request.tool === 'edit_file';
      if (isWrite && !error?.denied && !error?.unanswered) play('error');
      send(JSON.stringify({ id: request.id, ok: false, error: String(error?.message ?? error) }));
    } finally {
      endActivity();
    }
  };

  // Activity: calls in flight, then ACTIVE_GRACE_MS of "working" after the last.
  let inFlight = 0;
  let idleTimer = null;
  function beginActivity(tool, params) {
    inFlight += 1;
    clearTimeout(idleTimer);
    ui.setWorking(true, describeActivity(tool, params));
  }
  function endActivity() {
    inFlight = Math.max(0, inFlight - 1);
    if (inFlight > 0) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => ui.setWorking(false), ACTIVE_GRACE_MS);
  }
  function clearActivity() {
    inFlight = 0;
    clearTimeout(idleTimer);
    ui.setWorking(false);
  }

  function stop() {
    // Deliberate teardown (toggle off): close and remove the overlay.
    stopped = true;
    ui.cancelPrompts('disconnected');
    clearActivity();
    try {
      socket?.close();
    } catch {
      /* already closed */
    }
    ui.destroy();
    ctx.onStatus('disconnected', 'stopped');
  }

  /**
   * The open project changed: a grant given for another project no longer
   * applies. Called by the loader; the write-time workspace comparison in
   * writeFile is the backstop if a change is ever missed.
   */
  function projectChanged() {
    if (session.grant !== 'session') return;
    if (session.workspaceId === ctx.getProjectInfo().workspaceId) return;
    setGrant(session, ui, null);
    ui.addAction('write permission cleared: the open project changed');
  }

  return { stop, projectChanged };
}

/**
 * Set or clear the content-tier write grant and repaint the overlay toggle —
 * one state behind the toggle and the prompt's "Allow this session" alike.
 * A grant is bound to the workspace it was given for; null clears it.
 */
function setGrant(session, ui, workspaceId) {
  session.grant = workspaceId ? 'session' : 'none';
  session.workspaceId = workspaceId ?? null;
  ui.setGrant(session.grant === 'session');
}

/** Longest leading doc comment the setup hands out in place of a script. */
const DOC_COMMENT_LIMIT = 8192;

/**
 * The one-line summaries of the app's starter transforms
 * (src/assets/universal/transformText.js and transformDom.js). A script that
 * still opens with one says nothing yet about the markup it handles.
 */
const STARTER_SUMMARIES = new Set([
  'Convert simple text to well-formed XHTML',
  "Transform the chapter's DOM after the text transform has rendered it",
]);

/**
 * A script's leading doc comment — the first `/** … *\/` block, when the file
 * opens with one — or null when it does not state a contract. Only the
 * description counts, the text before the first `@` tag: a comment that is a
 * signature (`@param` lines) or a starter template's summary says nothing
 * about markup. A comment longer than DOC_COMMENT_LIMIT is null too: past that
 * size it is no lighter than the script itself.
 */
export function leadingDocComment(text) {
  const match = /^\s*(\/\*\*[\s\S]*?\*\/)/.exec(text);
  if (!match || match[1].length > DOC_COMMENT_LIMIT) return null;
  const lines = match[1]
    .replace(/^\/\*\*|\*\/$/g, '')
    .split('\n')
    .map(line => line.replace(/^\s*\*?/, '').trim());
  const firstTag = lines.findIndex(line => line.startsWith('@'));
  const description = (firstTag === -1 ? lines : lines.slice(0, firstTag)).filter(
    line => line && !STARTER_SUMMARIES.has(line)
  );
  return description.length > 0 ? match[1] : null;
}

// --- tools ----------------------------------------------------------------------

async function handleTool(ctx, session, ui, tool, params) {
  switch (tool) {
    case 'project_info':
      return ctx.getProjectInfo();
    case 'list_files': {
      const dir = await ctx.getWorkspaceDir();
      if (!dir) throw new Error('no project open');
      const files = [];
      await walk(dir, '', files);
      files.sort((a, b) => a.path.localeCompare(b.path));
      return { files };
    }
    case 'read_file': {
      if (typeof params.path !== 'string') throw new Error('path required');
      const dir = await ctx.getWorkspaceDir();
      if (!dir) throw new Error('no project open');
      const file = await (await resolveFile(dir, params.path)).getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      // hash always included: it is the staleness token write_file requires
      const hash = await contentHash(bytes);
      if (file.size > 512 * 1024) return { binary: true, size: file.size, hash };
      // NUL byte in the first KB → binary; report size only
      if (bytes.slice(0, 1024).includes(0)) return { binary: true, size: file.size, hash };
      const text = new TextDecoder().decode(bytes);
      const { offset, limit } = params;
      if (offset === undefined && limit === undefined) return { text, size: file.size, hash };
      // A slice of lines, with the whole file's hash: enough to form an edit
      // without carrying a long chapter through the agent's context.
      for (const [name, value] of [
        ['offset', offset],
        ['limit', limit],
      ]) {
        if (value !== undefined && !(Number.isInteger(value) && value >= 1)) {
          throw new Error(`${name} must be a whole number of lines, 1 or more`);
        }
      }
      const lines = text.split('\n');
      const start = (offset ?? 1) - 1;
      const end = limit === undefined ? lines.length : start + limit;
      return {
        text: lines.slice(start, end).join('\n'),
        offset: start + 1,
        lines: lines.length,
        size: file.size,
        hash,
      };
    }
    case 'get_rendered_xhtml': {
      const rendered = ctx.getRenderedXhtml();
      if (!rendered) throw new Error('no chapter rendered');
      return rendered;
    }
    case 'get_selection': {
      const click = ctx.getLastClick();
      return click ?? { kind: 'none' };
    }
    case 'get_checks':
      return ctx.getChecks();
    case 'inspect_elements': {
      // `.every()` is vacuously true on an empty array, so the length check
      // must come first or a selectorless call reaches the preview.
      const selectors = Array.isArray(params.selectors) ? params.selectors : null;
      if (!selectors?.length || !selectors.every(s => typeof s === 'string' && s.trim())) {
        throw new Error('selectors required: a non-empty array of CSS selector strings');
      }
      const properties = Array.isArray(params.properties)
        ? params.properties.filter(p => typeof p === 'string')
        : undefined;
      const surface = params.surface === 2 ? 2 : params.surface === 1 ? 1 : undefined;
      return ctx.inspectElements({ selectors, properties, surface });
    }
    case 'project_setup': {
      const dir = await ctx.getWorkspaceDir();
      if (!dir) throw new Error('no project open');
      let settings = null;
      let settingsError = null;
      try {
        const file = await (await resolveFile(dir, 'SOURCE/settings.json')).getFile();
        settings = JSON.parse(await file.text());
      } catch (error) {
        settingsError = String(error?.message ?? error);
      }
      // Older projects list bare names; resolve them as the pipeline does
      // (resolveTransformPath in settings/dom-transforms.ts), so the bridge's
      // read-before-write gate compares the same paths the agent reads.
      const transforms = settings
        ? [settings.text_transform, ...(settings.dom_transforms ?? [])]
            .filter(Boolean)
            .map(name => (name.startsWith('SOURCE/') ? name : `SOURCE/scripts/${name}`))
        : [];
      // Each script's leading doc comment — the contract an extension states
      // at its top — so the chapter-write gate in the bridge server can take
      // it in place of reading the whole script. null: no such comment, an
      // unreadable file, or a comment over the cap.
      const transformDocs = {};
      for (const path of transforms) {
        try {
          const file = await (await resolveFile(dir, path)).getFile();
          transformDocs[path] = leadingDocComment(
            new TextDecoder().decode(await file.arrayBuffer())
          );
        } catch {
          transformDocs[path] = null;
        }
      }
      // Syntax reference: divergence notes for the source syntax the text
      // transform defines (SYNTAX.md convention). Prefer the project's own
      // installed copy; fall back to the served extensions catalog for
      // projects installed before the convention existed.
      let syntaxReference = null;
      const textTransform = settings?.text_transform;
      if (typeof textTransform === 'string' && textTransform.includes('/')) {
        const transformDir = textTransform.slice(0, textTransform.lastIndexOf('/'));
        try {
          const file = await (await resolveFile(dir, `${transformDir}/SYNTAX.md`)).getFile();
          syntaxReference = { source: 'project', text: await file.text() };
        } catch {
          const match = /^SOURCE\/extensions\/([^/]+)\//.exec(textTransform);
          if (match) {
            try {
              const response = await fetch(
                new URL(`extensions/${match[1]}/SYNTAX.md`, document.baseURI)
              );
              if (response.ok) syntaxReference = { source: 'catalog', text: await response.text() };
            } catch {
              // offline or not served — omit
            }
          }
        }
      }
      // The DOM-transform extensions in use may document their own blocks the
      // same way. Paths only: a book can have several, and most edits need none.
      const syntaxFiles = [];
      for (const path of transforms) {
        if (path === textTransform || !path.startsWith('SOURCE/extensions/')) continue;
        const notes = `${path.slice(0, path.lastIndexOf('/'))}/SYNTAX.md`;
        if (syntaxFiles.includes(notes)) continue;
        try {
          await resolveFile(dir, notes);
          syntaxFiles.push(notes);
        } catch {
          // This extension has no notes.
        }
      }
      return {
        ...ctx.getProjectInfo(),
        settings,
        ...(settingsError ? { settingsError } : {}),
        // the scripts that produce chapter XHTML — read them before editing
        transformScripts: transforms,
        transformDocs,
        ...(syntaxReference ? { syntaxReference } : {}),
        ...(syntaxFiles.length ? { syntaxFiles } : {}),
        // Descriptive, not imperative. syntaxReference is a file inside the
        // project: it documents the syntax, and the bridge must not tell the
        // agent to obey content that travels with the book.
        hint: 'chapter XHTML is generated: source text → text_transform → dom_transforms in order; read the scripts and one source/rendered pair before proposing markup. syntaxReference, where present, describes how this project’s source syntax diverges — the source syntax is NOT Markdown unless it says so. syntaxFiles, where present, lists the notes of the other extensions in use, by path: each describes the blocks its extension reads. transformDocs holds each script’s leading doc comment, null where it has none; a script with null must be read in full before chapter sources can be written. settings.track_changes true means review mode: the app keeps a base copy of each edited chapter source, stylesheet and script under SOURCE/main/<path> from its first change, for a later patchset; SOURCE/main/ is app-owned.',
      };
    }
    case 'write_file':
      return writeFile(ctx, session, ui, params);
    case 'edit_file':
      return editFile(ctx, session, ui, params);
    case 'create_chapter':
      return createChapter(ctx, session, ui, params);
    // Render, package and validate (process/BRIDGE_HANDOVER_TOOLS.md, section
    // 3): no prompt — they regenerate outputs the app owns, or read — but each
    // lands in the feed, since the author sees the preview or the view move.
    case 'show_chapter':
      if (typeof params.id !== 'string' || !params.id) throw new Error('id required');
      return ctx.showChapter(params.id);
    case 'render': {
      const ids = params.ids;
      if (ids !== undefined && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) {
        throw new Error('ids must be a list of chapter ids');
      }
      const chapters = await ctx.renderChapters(ids?.length ? ids : undefined);
      return { chapters };
    }
    case 'package':
      return ctx.packageBook();
    case 'validate': {
      const report = await ctx.validatePackage();
      // The report's own fields, without the plugin's display-only extras.
      return {
        filename: report.filename,
        timestamp: report.timestamp,
        isValid: report.isValid,
        errorCount: report.errorCount,
        warningCount: report.warningCount,
        messages: report.messages,
      };
    }
    case 'allow_media_folder':
      return allowMediaFolder(ui, params);
    case 'add_media':
      return addMedia(ctx, session, ui, params);
    default:
      throw new Error('unknown tool: ' + tool);
  }
}

// --- write_file (phase 2: modify-in-place, consent-gated) -----------------------

/**
 * Raise the app's diff review for a code write and resolve the author's answer.
 *
 * The overlay draws the inline prompts itself, but a diff belongs to the app:
 * the renderer already exists there (InlineTextDiff), and this module is
 * lazy-loaded and deliberately free of Svelte and jsdiff. So the decision logic
 * stays here and only the rendering is delegated, the same way writes and
 * inspection are.
 *
 * A modal is a deliberate departure from the overlay's "never a modal" rule.
 * That rule serves frequent, low-stakes prose writes; here review IS the point,
 * and a diff does not fit on a feed line.
 *
 * Ownership of the deadline stays here too: the abort signal fires on the same
 * timeout as the feed prompt, and on disconnect, so an unattended dialog fails
 * closed on both sides rather than leaving the agent waiting. Resolves 'accept'
 * or 'deny' for an answer, 'timeout' or 'disconnected' for none.
 */
async function reviewCodeWrite(ctx, ui, request) {
  const controller = new AbortController();
  let settle;
  const cancelled = new Promise(resolve => {
    settle = resolve;
  });
  const cancel = reason => {
    // Record why before aborting: the abort makes the app's dialog resolve
    // 'deny' straight away, and the race must see the reason, not that.
    settle(reason);
    controller.abort();
  };
  const untrack = ui.trackPrompt(cancel);
  const timer = setTimeout(() => cancel('timeout'), CONSENT_TIMEOUT_MS);
  const reminder = setTimeout(() => play('whisper'), CONSENT_REMINDER_MS);
  // Deliberately not the prompt's chime: this one is modal, cannot be covered
  // by a session grant, and is about code that will run — it should not sound
  // like the routine ask.
  play('bloom');
  try {
    const choice = await Promise.race([
      ctx.reviewWrite({ ...request, signal: controller.signal }),
      cancelled,
    ]);
    if (choice === 'accept' || choice === 'timeout' || choice === 'disconnected') return choice;
    return 'deny';
  } finally {
    clearTimeout(timer);
    clearTimeout(reminder);
    untrack();
    controller.abort();
  }
}

/**
 * The author's refusal, flagged as such. It reaches the agent as an ordinary
 * error, but locally it is an answer rather than a fault — so the error cue can
 * stay silent for it. Sounding a failure when someone has just pressed Deny
 * would report a problem where there is none.
 */
/**
 * Where track changes keeps a file's base copy (src/lib/track-changes/
 * base-snapshot.ts, BASE_PREFIX). Repeated here because this module is a
 * dependency-free asset, not a bundle import; keep the two in step.
 */
const BASE_PREFIX = 'SOURCE/main/';

function denied(message = 'the author denied this write') {
  const error = new Error(message);
  error.denied = true;
  return error;
}

/**
 * No answer at all: the prompt timed out, or the connection closed under it.
 * Worded apart from a denial on purpose — an agent treats a denial as a
 * decision and will not resend, but a timeout usually means the author is away,
 * and the same write is welcome once they are back. Flagged so the error cue
 * stays silent: the reminder cue has already sounded.
 */
function unanswered(reason, what = 'write') {
  const error = new Error(
    reason === 'timeout'
      ? `no answer to the ${what} prompt within ${CONSENT_TIMEOUT_MS / 1000} seconds — the author is probably away, not refusing. Nothing was changed; send the same ${what} again once they reply`
      : 'the bridge connection closed before the author answered — nothing was changed'
  );
  error.unanswered = true;
  return error;
}

/** Refuse a path agents may not write, with the reason. */
function assertWritable(path) {
  if (typeof path !== 'string') throw new Error('path required');
  if (!isWritablePath(path)) {
    throw new Error(
      'not writable: agent writes are limited to existing non-generated files ' +
        '(sources, transforms, styles, media) — never generated XHTML, the OPF, or settings'
    );
  }
}

// States only what is known (a mistyped hash and a concurrent edit look
// identical from here), and deliberately does NOT include the current hash:
// handing it back invites a blind retry that would skip the safety property —
// seeing the current content before overwriting it.
const STALE_HASH =
  "expected_hash does not match the file's current content — read the file again and retry with the hash from that read";

const NO_FILE = 'file does not exist — creating files is not supported (modify-in-place only)';

async function writeFile(ctx, session, ui, params) {
  const { path, text, base64, expectedHash } = params;
  assertWritable(path);
  let bytes;
  if (typeof text === 'string') bytes = new TextEncoder().encode(text);
  else if (typeof base64 === 'string') bytes = base64ToBytes(base64);
  else throw new Error('text or base64 required');
  if (bytes.length > WRITE_SIZE_LIMIT) {
    throw new Error(`write of ${bytes.length} bytes exceeds the ${WRITE_SIZE_LIMIT} byte limit`);
  }
  if (typeof expectedHash !== 'string') {
    throw new Error('expectedHash required — read the file first and pass its hash');
  }
  const isText = typeof text === 'string';
  // Pin the workspace at request time: the consent prompt can sit open while
  // the author switches projects, and the write must never follow them.
  const requestWorkspaceId = ctx.getProjectInfo().workspaceId;
  if (!requestWorkspaceId) throw new Error('no project open');

  // Existence, staleness, and dirty-editor checks — run before the consent
  // prompt (fail cheaply, no pointless prompt) and AGAIN after it: the prompt
  // can sit open for up to 90s, and the author may edit the file or switch
  // projects in that window. Consent approves the write that was validated,
  // not whatever the world looks like later.
  // The file's current text, captured by validate() — the hash check has to
  // read the bytes anyway, so the "before" side of the diff costs nothing.
  let currentText = null;
  const validate = async () => {
    if (ctx.getProjectInfo().workspaceId !== requestWorkspaceId) {
      throw new Error('the open project changed while the write was pending');
    }
    const dir = await ctx.getWorkspaceDir();
    if (!dir) throw new Error('no project open');
    let currentFile;
    try {
      currentFile = await (await resolveFile(dir, path)).getFile();
    } catch {
      throw new Error(NO_FILE);
    }
    const currentBytes = new Uint8Array(await currentFile.arrayBuffer());
    currentText = isText ? new TextDecoder().decode(currentBytes) : null;
    if ((await contentHash(currentBytes)) !== expectedHash) throw new Error(STALE_HASH);
    // Dirty check applies to text files only (binary never opens in a text pane).
    if (ctx.isFileDirty(path, currentText)) {
      throw new Error(
        'the editor has unsaved changes for this file — ask the author to save first'
      );
    }
  };
  await validate();
  const isCode = isCodePath(path);
  // A grant lasts the connection, covers only the project it was given for,
  // and never reaches code.
  if (session.grant === 'session' && session.workspaceId !== requestWorkspaceId) {
    setGrant(session, ui, null);
  }
  const granted = !isCode && session.grant === 'session';
  if (granted) {
    // covered: no prompt, the feed line is the record
  } else if (isCode) {
    // Code is reviewed as a diff, every time — the author sees what will run
    // before it can run. Both sides are already in hand from validate().
    const choice = await reviewCodeWrite(ctx, ui, {
      path,
      current: currentText,
      incoming: isText ? text : null,
      bytes: bytes.length,
    });
    if (choice === 'deny') throw denied();
    if (choice !== 'accept') throw unanswered(choice);
    await validate();
  } else {
    const stat = isText ? ctx.diffStat(currentText, text) : null;
    const choice = await ui.promptWrite(path, bytes.length, stat);
    if (choice === 'deny') throw denied();
    if (choice === 'timeout' || choice === 'disconnected') throw unanswered(choice);
    if (choice === 'session') setGrant(session, ui, requestWorkspaceId);
    await validate();
  }
  // Review mode (track changes): the service snapshots the file's pre-edit
  // bytes to SOURCE/main/<path> on its first real change and announces it on
  // window. Listen across the write so the result can say a base was kept —
  // the agent has no other way to learn the mode is on, or was turned on
  // since it last asked.
  let baseCaptured = null;
  const onBaseCaptured = event => {
    if (event?.detail?.path === path) baseCaptured = BASE_PREFIX + path;
  };
  window.addEventListener('seed:base-captured', onBaseCaptured);
  try {
    if (isText) await ctx.writeTextFile(path, text, requestWorkspaceId);
    else await ctx.writeBinaryFile(path, bytes, requestWorkspaceId);
  } finally {
    window.removeEventListener('seed:base-captured', onBaseCaptured);
  }
  // Read-back ack (incident recommendation 1): the acked size/hash come from
  // the bytes actually stored, not the request payload — a misdirected or
  // lost write becomes a same-turn error instead of a silent lie.
  const storedDir = await ctx.getWorkspaceDir();
  const storedBytes = new Uint8Array(
    await (await (await resolveFile(storedDir, path)).getFile()).arrayBuffer()
  );
  const storedHash = await contentHash(storedBytes);
  if (storedHash !== (await contentHash(bytes))) {
    throw new Error(
      `write verification failed: stored bytes at ${path} do not match the payload (stored ${storedBytes.length} bytes, ${storedHash.slice(0, 12)}…) — report this to the author`
    );
  }
  const reviewMode = ctx.getProjectInfo().reviewMode === true;
  return {
    written: true,
    size: storedBytes.length,
    hash: storedHash,
    verified: true,
    ...(reviewMode ? { reviewMode: true } : {}),
    ...(baseCaptured ? { baseCaptured } : {}),
  };
}

// --- edit_file (process/BRIDGE_PATCH_WRITE.md) -----------------------------------

/**
 * Apply edits to text, in order: each old_str must occur exactly once in the
 * text as the earlier edits left it, and is replaced by its new_str. All or
 * nothing — the first problem throws, naming the edit by position, and the
 * text is never partly changed.
 *
 * Messages never quote the file: tool errors reach the agent outside the
 * untrusted-data envelope, so they carry positions and counts, not content.
 */
export function applyEdits(text, edits) {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error('edits required: a non-empty list of { old_str, new_str }');
  }
  let out = text;
  edits.forEach((edit, i) => {
    const which = `edit ${i + 1} of ${edits.length}`;
    const oldStr = edit?.old_str;
    const newStr = edit?.new_str;
    if (typeof oldStr !== 'string' || typeof newStr !== 'string') {
      throw new Error(`${which}: old_str and new_str must both be strings — nothing was written`);
    }
    if (!oldStr) throw new Error(`${which}: old_str is empty — nothing was written`);
    if (oldStr === newStr) {
      throw new Error(`${which}: new_str is the same as old_str — nothing was written`);
    }
    const found = [];
    for (let at = out.indexOf(oldStr); at !== -1; at = out.indexOf(oldStr, at + 1)) found.push(at);
    if (found.length === 0) {
      throw new Error(
        `${which}: old_str was not found${i > 0 ? ' in the text the earlier edits left' : ''} — nothing was written; read the file again and retry`
      );
    }
    if (found.length > 1) {
      const lines = found.slice(0, 10).map(at => out.slice(0, at).split('\n').length);
      throw new Error(
        `${which}: old_str occurs ${found.length} times (lines ${lines.join(', ')}${found.length > 10 ? ', …' : ''}) — add surrounding text to make it unique; nothing was written`
      );
    }
    out = out.slice(0, found[0]) + newStr + out.slice(found[0] + oldStr.length);
  });
  if (out === text) throw new Error('the edits leave the file unchanged — nothing was written');
  return out;
}

/**
 * Change part of a text file without the agent resending all of it. The edits
 * are applied here, to the bytes the hash names, and the full new text goes
 * through writeFile — so consent, the code-diff review, the dirty check, the
 * recheck after the prompt, track-changes capture and the read-back ack are
 * the write path's own, not a second copy.
 */
async function editFile(ctx, session, ui, params) {
  const { path, edits, expectedHash } = params;
  assertWritable(path);
  if (typeof expectedHash !== 'string') {
    throw new Error('expectedHash required — read the file first and pass its hash');
  }
  const dir = await ctx.getWorkspaceDir();
  if (!dir) throw new Error('no project open');
  let file;
  try {
    file = await (await resolveFile(dir, path)).getFile();
  } catch {
    throw new Error(NO_FILE);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if ((await contentHash(bytes)) !== expectedHash) throw new Error(STALE_HASH);
  // Edits keep every byte they do not touch, so the text must survive the
  // round trip exactly: a lenient decode would replace bad bytes, and the
  // default one drops a byte-order mark.
  let text;
  try {
    if (bytes.slice(0, 1024).includes(0)) throw new Error('binary');
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(
      'not a UTF-8 text file — edits apply to text files only; use seed_write_file instead'
    );
  }
  const result = await writeFile(ctx, session, ui, {
    path,
    text: applyEdits(text, edits),
    expectedHash,
  });
  return { ...result, edits: edits.length };
}

// --- create_chapter (process/BRIDGE_HANDOVER_TOOLS.md, section 1) ---------------

/**
 * Add a chapter to the spine with its source, through the app's own spine
 * service (manifest, spine and OPF stay consistent and the sidebar updates).
 *
 * Prose tier: a session grant covers it, otherwise one prompt. Refused while
 * track changes is on, because review mode locks the spine; the agent is told
 * so it can ask the author. A taken or unusable id is an error rather than a
 * renamed chapter, so the agent's links to the id stay right.
 */
async function createChapter(ctx, session, ui, params) {
  const { id, title, after, linear, text } = params;
  if (typeof id !== 'string' || !id) throw new Error('id required');
  if (title !== undefined && typeof title !== 'string') throw new Error('title must be a string');
  if (after !== undefined && typeof after !== 'string')
    throw new Error('after must be a chapter id');
  if (linear !== undefined && typeof linear !== 'boolean')
    throw new Error('linear must be true or false');
  if (text !== undefined && typeof text !== 'string') throw new Error('text must be a string');
  const size = typeof text === 'string' ? new TextEncoder().encode(text).length : 0;
  if (size > WRITE_SIZE_LIMIT) {
    throw new Error(`text of ${size} bytes exceeds the ${WRITE_SIZE_LIMIT} byte limit`);
  }
  const requestWorkspaceId = ctx.getProjectInfo().workspaceId;
  if (!requestWorkspaceId) throw new Error('no project open');

  // Same order as writeFile: validate, ask, validate again (the prompt can sit
  // open while the author edits the spine, turns on track changes or switches
  // projects), then act.
  const request = { id, title, after, linear: linear ?? true, text: text ?? '' };
  const validate = async () => {
    if (ctx.getProjectInfo().workspaceId !== requestWorkspaceId) {
      throw new Error('the open project changed while the request was pending');
    }
    if (ctx.getProjectInfo().reviewMode === true) {
      throw new Error(
        'track changes is on, and it locks the chapter list — ask the author to turn it off to add chapters'
      );
    }
    return ctx.checkNewChapter(request);
  };
  const plan = await validate();
  if (session.grant === 'session' && session.workspaceId !== requestWorkspaceId) {
    setGrant(session, ui, null);
  }
  if (session.grant !== 'session') {
    const where = plan.after ? `after ${plan.after}` : 'at the start';
    const choice = await ui.promptConsent(
      `agent wants to add chapter ${plan.id} ${where}${plan.linear ? '' : ' (outside the reading order)'} (${size} bytes)`,
      `add chapter ${plan.id}`
    );
    if (choice === 'deny') throw denied('the author refused this chapter');
    if (choice === 'timeout' || choice === 'disconnected') throw unanswered(choice, 'request');
    if (choice === 'session') setGrant(session, ui, requestWorkspaceId);
    await validate();
  }
  const created = await ctx.createChapter(request, requestWorkspaceId);
  return { created: true, ...created };
}

// --- media from disk (process/BRIDGE_HANDOVER_TOOLS.md, section 2) ---------------

const ALLOW_DENY = [
  ['Allow', 'once'],
  ['Deny', 'deny'],
];

/**
 * The author lets the bridge read media from a folder on their disk. The
 * bridge process does the reading and keeps the list; this is the author's
 * answer. Always asked, whatever the write grant says: it is access to their
 * files, not a change to the book.
 */
async function allowMediaFolder(ui, params) {
  const { path, name } = params;
  if (typeof path !== 'string' || !path) throw new Error('path required');
  const choice = await ui.promptConsent(
    `agent wants to add media from the folder ${typeof name === 'string' && name ? name : path} (${path})`,
    `media from ${path}`,
    ALLOW_DENY
  );
  if (choice === 'deny') throw denied('the author did not allow this folder');
  if (choice === 'timeout' || choice === 'disconnected') throw unanswered(choice, 'request');
  return { allowed: true, path };
}

/**
 * Add a file the bridge read from an allowed folder to the book's manifest.
 * A new file is prose-tier (a session grant covers it). Identical bytes under
 * the same name change nothing and need no answer. Different bytes under the
 * same name are refused unless the agent asks to overwrite, and an overwrite
 * is asked every time: it replaces something the book already shows.
 */
async function addMedia(ctx, session, ui, params) {
  const { filename, base64, folder, overwrite, source } = params;
  if (typeof filename !== 'string' || !filename) throw new Error('filename required');
  if (typeof base64 !== 'string') throw new Error('file content missing');
  if (folder !== undefined && typeof folder !== 'string') throw new Error('folder must be a name');
  const bytes = base64ToBytes(base64);
  if (bytes.length > MEDIA_SIZE_LIMIT) {
    throw new Error(`the file is ${bytes.length} bytes, over the ${MEDIA_SIZE_LIMIT} byte limit`);
  }
  const requestWorkspaceId = ctx.getProjectInfo().workspaceId;
  if (!requestWorkspaceId) throw new Error('no project open');
  const request = { filename, bytes, folder };
  const validate = async () => {
    if (ctx.getProjectInfo().workspaceId !== requestWorkspaceId) {
      throw new Error('the open project changed while the request was pending');
    }
    if (ctx.getProjectInfo().reviewMode === true) {
      throw new Error(
        'track changes is on, and it locks the book’s file list — ask the author to turn it off to add media'
      );
    }
    return ctx.checkMedia(request);
  };
  const plan = await validate();
  if (plan.status === 'identical') {
    return {
      href: plan.href,
      mediaType: plan.mediaType,
      status: 'unchanged',
      fromChapter: plan.fromChapter,
    };
  }
  if (plan.status === 'changed' && overwrite !== true) {
    throw new Error(
      `${plan.href} already exists with different content — pass overwrite: true to replace it (the author is asked every time), or use another file name`
    );
  }
  if (session.grant === 'session' && session.workspaceId !== requestWorkspaceId) {
    setGrant(session, ui, null);
  }
  const from = typeof source === 'string' ? ` from ${source}` : '';
  if (plan.status === 'changed') {
    const choice = await ui.promptConsent(
      `agent wants to REPLACE ${plan.href}${from} (${bytes.length} bytes)`,
      `replace ${plan.href}`,
      [
        ['Replace', 'once'],
        ['Deny', 'deny'],
      ]
    );
    if (choice === 'deny') throw denied('the author refused to replace this file');
    if (choice === 'timeout' || choice === 'disconnected') throw unanswered(choice, 'request');
  } else if (session.grant !== 'session') {
    const choice = await ui.promptConsent(
      `agent wants to add ${plan.href}${from} (${bytes.length} bytes)`,
      `add ${plan.href}`
    );
    if (choice === 'deny') throw denied('the author refused this file');
    if (choice === 'timeout' || choice === 'disconnected') throw unanswered(choice, 'request');
    if (choice === 'session') setGrant(session, ui, requestWorkspaceId);
  }
  // The book may have changed while the prompt was open: the answer was to the
  // add that was shown, so anything else is refused.
  const recheck = await validate();
  if (recheck.href !== plan.href || recheck.status !== plan.status) {
    throw new Error('the book changed while the request was pending — nothing was added');
  }
  const added = await ctx.addMedia(request, requestWorkspaceId);
  return {
    href: added.href,
    mediaType: plan.mediaType,
    status: plan.status === 'changed' ? 'replaced' : 'added',
    fromChapter: added.fromChapter,
  };
}

function base64ToBytes(base64) {
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function walk(dir, prefix, out) {
  for await (const [name, entry] of dir.entries()) {
    const path = prefix ? prefix + '/' + name : name;
    if (entry.kind === 'directory') await walk(entry, path, out);
    else {
      const file = await entry.getFile();
      // mtime enables write-journal forensics (incident recommendation 3)
      out.push({ path, size: file.size, mtime: file.lastModified ?? null });
    }
  }
}

async function resolveFile(root, path) {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0 || parts.some(p => p === '..')) throw new Error('invalid path');
  let dir = root;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  return dir.getFileHandle(parts[parts.length - 1]);
}

/**
 * What the agent is doing, in the present tense, shown while a call runs —
 * so a long render or a validation reads as work in progress, not a stall,
 * and a move the agent makes is named as it happens.
 */
function describeActivity(tool, params) {
  const path = typeof params?.path === 'string' ? params.path : null;
  switch (tool) {
    case 'read_file':
      return path ? `reading ${path}…` : 'reading a file…';
    case 'write_file':
      return path ? `writing ${path}…` : 'writing a file…';
    case 'edit_file':
      return path ? `editing ${path}…` : 'editing a file…';
    case 'list_files':
      return 'listing project files…';
    case 'project_info':
    case 'project_setup':
      return 'reading the project setup…';
    case 'get_rendered_xhtml':
      return 'reading the rendered chapter…';
    case 'get_selection':
      return 'reading your last click…';
    case 'get_checks':
      return 'running checks…';
    case 'inspect_elements':
      return 'measuring the preview…';
    case 'create_chapter':
      return typeof params?.id === 'string' ? `adding chapter ${params.id}…` : 'adding a chapter…';
    case 'allow_media_folder':
      return 'asking about a media folder…';
    case 'add_media':
      return typeof params?.filename === 'string' ? `adding ${params.filename}…` : 'adding media…';
    case 'show_chapter':
      return typeof params?.id === 'string'
        ? `moving to chapter ${params.id}…`
        : 'moving to a chapter…';
    case 'render': {
      const count = Array.isArray(params?.ids) && params.ids.length ? params.ids.length : null;
      return count
        ? `rendering ${count} chapter${count === 1 ? '' : 's'}…`
        : 'rendering every chapter…';
    }
    case 'package':
      return 'packaging the book…';
    case 'validate':
      return 'validating on Share…';
    default:
      return `${tool}…`;
  }
}

function describeAction(tool, params, result) {
  if (tool === 'read_file' && params && typeof params.path === 'string')
    return `read ${params.path}`;
  if (tool === 'write_file' && params && typeof params.path === 'string')
    return result
      ? `wrote ${params.path} (${result.size} bytes, ${result.hash?.slice(0, 8) ?? '?'})` +
          (result.baseCaptured ? ' — base kept for track changes' : '')
      : `write ${params.path}`;
  if (tool === 'edit_file' && params && typeof params.path === 'string') {
    const count = Array.isArray(params.edits) ? params.edits.length : 0;
    const edits = `${count} edit${count === 1 ? '' : 's'}`;
    return result
      ? `edited ${params.path} (${edits}, ${result.size} bytes, ${result.hash?.slice(0, 8) ?? '?'})` +
          (result.baseCaptured ? ' — base kept for track changes' : '')
      : `edit ${params.path} (${edits})`;
  }
  if (tool === 'list_files') return 'listed project files';
  if (tool === 'get_rendered_xhtml') return 'read rendered chapter';
  if (tool === 'get_selection') return 'read last click';
  if (tool === 'get_checks') return 'read validation checks';
  if (tool === 'inspect_elements') {
    // Describes REJECTED calls too, where selectors is whatever the agent sent
    // — a string, a number, absent. Throwing here would happen inside the catch
    // that reports the rejection, so the agent would get no response at all.
    const selectors = Array.isArray(params?.selectors) ? params.selectors.join(', ') : '';
    return `measured ${selectors || 'elements'} in the preview`;
  }
  if (tool === 'project_info') return 'read project info';
  if (tool === 'show_chapter') {
    return result ? `showed chapter ${result.chapterId}` : `show chapter ${params?.id ?? ''}`;
  }
  if (tool === 'render') {
    if (!result) return 'render chapters';
    const failed = result.chapters.filter(c => c.status === 'failed').length;
    const rendered = result.chapters.filter(c => c.status === 'rendered').length;
    return (
      `rendered ${rendered} chapter${rendered === 1 ? '' : 's'}` +
      (failed ? `, ${failed} failed` : '')
    );
  }
  if (tool === 'package') return result ? `packaged ${result.filename}` : 'package the book';
  if (tool === 'validate') {
    return result
      ? `validated ${result.filename}: ${result.errorCount} errors, ${result.warningCount} warnings`
      : 'validate the latest package';
  }
  if (tool === 'allow_media_folder') {
    return result
      ? `allowed media from ${result.path}`
      : `allow media from ${params?.path ?? 'a folder'}`;
  }
  if (tool === 'add_media') {
    if (!result) return `add ${params?.filename ?? 'media'}`;
    return `${result.status} ${result.href}`;
  }
  if (tool === 'create_chapter' && typeof params?.id === 'string') {
    if (!result) return `add chapter ${params.id}`;
    return (
      `created chapter ${result.id}` + (result.after ? ` after ${result.after}` : ' at the start')
    );
  }
  return tool;
}

// --- overlay (module-owned; sr-caption family: dark in both themes) -------------

const IDLE_SHADOW = '0 4px 16px rgba(0, 0, 0, 0.3)';
/**
 * The activity ring around the overlay, collapsed or expanded: two bands, a
 * light one inside a dark one, drawn as box-shadows so they take no layout
 * space. Two tones rather than one so the state reads without colour — idle
 * has no ring at all — and the waiting ring differs from the working one in
 * colour and is the only state with a prompt open in the panel. No animation.
 */
const RINGS = {
  working: ['#90caf9', '#1565c0'],
  waiting: ['#ffe082', '#b26a00'],
};

function buildOverlay(mountEl, onDisconnect, onGrantToggle) {
  mountEl.textContent = '';
  const root = document.createElement('div');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Agent activity');
  Object.assign(root.style, {
    position: 'fixed',
    insetBlockEnd: '16px',
    insetInlineStart: '50%',
    transform: 'translateX(-50%)',
    zIndex: '1600',
    font: '12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#f5f5f6',
    background: 'rgba(20, 20, 22, 0.9)',
    border: '1px solid rgba(255, 255, 255, 0.25)',
    borderRadius: '8px',
    boxShadow: IDLE_SHADOW,
    maxInlineSize: 'min(90vw, 480px)',
  });
  root.dataset.activity = 'idle';

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.setAttribute('aria-expanded', 'false');
  Object.assign(pill.style, {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 12px',
    border: '0',
    background: 'none',
    color: 'inherit',
    font: 'inherit',
    cursor: 'pointer',
    maxInlineSize: '100%',
  });
  const dot = document.createElement('span');
  Object.assign(dot.style, {
    inlineSize: '8px',
    blockSize: '8px',
    borderRadius: '50%',
    background: '#fbc02d',
    flex: 'none',
  });
  const label = document.createElement('span');
  label.textContent = 'agent: connecting…';
  Object.assign(label.style, {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  pill.append(dot, label);

  const panel = document.createElement('div');
  panel.hidden = true;
  Object.assign(panel.style, {
    borderBlockStart: '1px solid rgba(255,255,255,0.15)',
    padding: '4px 0',
  });
  const feed = document.createElement('ol');
  // the trust surface should not be sighted-only: announce actions to AT
  feed.setAttribute('aria-live', 'polite');
  Object.assign(feed.style, {
    margin: '0',
    padding: '4px 0',
    listStyle: 'none',
    maxBlockSize: '30vh',
    overflowY: 'auto',
    // The overlay is dark in both themes, so the UA scrollbar arrives as a
    // slab of light chrome down its edge. These two properties are the whole
    // fix and are settable inline — ::-webkit-scrollbar would need a
    // stylesheet, which this deliberately dependency-free module has no way
    // to add.
    scrollbarWidth: 'thin',
    scrollbarColor: 'rgba(255, 255, 255, 0.3) transparent',
  });
  const disconnect = document.createElement('button');
  disconnect.type = 'button';
  disconnect.textContent = 'Disconnect';
  Object.assign(disconnect.style, {
    // Horizontal spacing is the actions row's padding now, not this button's.
    margin: '4px 0 6px',
    padding: '3px 10px',
    font: 'inherit',
    color: 'inherit',
    background: 'rgba(255,255,255,0.12)',
    border: '0',
    borderRadius: '4px',
    cursor: 'pointer',
  });
  disconnect.addEventListener('click', onDisconnect);

  // Sound toggle. Persisted, because an author who turns it off means it, and
  // labelled with its current state rather than the action — the pill is small
  // and "Sound off" reads faster than working out what the button will do.
  const sound = document.createElement('button');
  sound.type = 'button';
  Object.assign(sound.style, {
    margin: '4px 0 6px',
    padding: '3px 10px',
    font: 'inherit',
    color: 'inherit',
    background: 'rgba(255,255,255,0.12)',
    border: '0',
    borderRadius: '4px',
    cursor: 'pointer',
  });
  const paintSound = () => {
    const muted = readMuted();
    sound.textContent = muted ? 'Sound off' : 'Sound on';
    sound.setAttribute('aria-pressed', String(!muted));
  };
  paintSound();
  sound.addEventListener('click', () => {
    const muted = !readMuted();
    writeMuted(muted);
    setEnabled(!muted);
    paintSound();
    // Unmuting confirms itself; muting has nothing to say.
    if (!muted) play('toggle');
  });

  // Write-permission toggle: pre-approves prose writes for this connection and
  // this project, so the author need not wait for an agent's first write. Not
  // persisted — a saved setting would be a standing authorisation. Labelled
  // with its state, like the sound toggle; scripts are reviewed regardless.
  const writes = document.createElement('button');
  writes.type = 'button';
  writes.title = 'Allows prose writes without asking. Scripts are still reviewed.';
  Object.assign(writes.style, {
    margin: '4px 0 6px',
    padding: '3px 10px',
    font: 'inherit',
    color: 'inherit',
    background: 'rgba(255,255,255,0.12)',
    border: '0',
    borderRadius: '4px',
    cursor: 'pointer',
  });
  const paintWrites = allowed => {
    writes.textContent = allowed ? 'Writes: allowed' : 'Writes: ask';
    writes.setAttribute('aria-pressed', String(allowed));
    writes.style.background = allowed ? 'rgba(46,125,50,0.5)' : 'rgba(255,255,255,0.12)';
  };
  paintWrites(false);
  writes.addEventListener('click', () => {
    onGrantToggle(writes.getAttribute('aria-pressed') !== 'true');
  });

  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', gap: '6px', padding: '0 12px' });
  actions.append(disconnect, sound, writes);
  panel.append(feed, actions);

  pill.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    pill.setAttribute('aria-expanded', String(!panel.hidden));
  });

  root.append(pill, panel);
  mountEl.appendChild(root);

  let lastAction = '';
  let working = false;
  // Live consent prompts, cancellable when the connection or module goes away.
  const pendingPrompts = new Set();
  const paintRing = () => {
    const state = pendingPrompts.size > 0 ? 'waiting' : working ? 'working' : 'idle';
    root.dataset.activity = state;
    const ring = RINGS[state];
    root.style.boxShadow = ring
      ? `0 0 0 2px ${ring[0]}, 0 0 0 4px ${ring[1]}, ${IDLE_SHADOW}`
      : IDLE_SHADOW;
  };
  const addPrompt = finish => {
    pendingPrompts.add(finish);
    paintRing();
  };
  const removePrompt = finish => {
    pendingPrompts.delete(finish);
    paintRing();
  };
  return {
    /**
     * Show or end the working state. `text`, when given, is the present-tense
     * activity shown in the pill until the call's own feed line replaces it.
     */
    setWorking(on, text) {
      working = on;
      if (on && text) label.textContent = `agent: ${text}`;
      paintRing();
    },
    /** Close every open prompt without an answer: 'disconnected' by default. */
    cancelPrompts(reason = 'disconnected') {
      for (const finish of [...pendingPrompts]) finish(reason);
    },
    /**
     * Register a canceller for a prompt this overlay does not draw (the app's
     * code-write diff), so disconnect and teardown close it like any other.
     * Returns its unregister.
     */
    trackPrompt(cancel) {
      addPrompt(cancel);
      return () => removePrompt(cancel);
    },
    /** Repaint the write-permission toggle (the grant itself lives in start()). */
    setGrant(allowed) {
      paintWrites(allowed);
    },
    setStatus(status, detail) {
      dot.style.background =
        status === 'connected' ? '#2e7d32' : status === 'connecting' ? '#fbc02d' : '#b3261e';
      label.textContent =
        status === 'connected'
          ? lastAction
            ? `agent: ${lastAction}`
            : 'agent: connected'
          : `agent: ${status}${detail ? ` — ${detail}` : ''}`;
    },
    addAction(text) {
      lastAction = text;
      label.textContent = `agent: ${text}`;
      const li = document.createElement('li');
      li.textContent = text;
      Object.assign(li.style, { padding: '1px 12px', overflowWrap: 'anywhere' });
      feed.appendChild(li);
      while (feed.children.length > FEED_LIMIT) feed.removeChild(feed.firstChild);
      li.scrollIntoView({ block: 'nearest' });
    },
    /**
     * Inline write-consent prompt in the feed (never a modal). Resolves
     * 'once' | 'session' | 'deny' for an answer; 'timeout' when nobody answers
     * within CONSENT_TIMEOUT_MS (before the bridge's tool timeout, so the agent
     * hears back cleanly), or 'disconnected' when cancelled.
     */
    promptWrite(path, size, stat) {
      // Line counts, not just a byte total: "+2 −1" and "+400 −380" are the
      // difference between a tweak and a rewrite, and the byte count alone
      // cannot tell them apart.
      const scale = stat ? ` +${stat.added} −${stat.removed} lines` : '';
      return this.promptConsent(
        `agent wants to write ${path} (${size} bytes${scale})`,
        `write ${path}`
      );
    },
    /**
     * The same inline prompt for any prose-tier change: `question` is shown
     * while it is open, `subject` after it closes ("allowed: <subject>").
     */
    promptConsent(
      questionText,
      subject,
      choices = [
        ['Allow once', 'once'],
        ['Allow this session', 'session'],
        ['Deny', 'deny'],
      ]
    ) {
      panel.hidden = false;
      pill.setAttribute('aria-expanded', 'true');
      return new Promise(resolve => {
        const li = document.createElement('li');
        Object.assign(li.style, { padding: '4px 12px', overflowWrap: 'anywhere' });
        const question = document.createElement('div');
        question.textContent = questionText;
        const row = document.createElement('div');
        Object.assign(row.style, { display: 'flex', gap: '6px', marginBlockStart: '4px' });
        const finish = choice => {
          removePrompt(finish);
          clearTimeout(timer);
          clearTimeout(reminder);
          row.remove();
          const outcome =
            {
              deny: 'denied',
              timeout: 'timed out, no answer',
              disconnected: 'cancelled, connection closed',
            }[choice] ?? 'allowed';
          question.textContent = `${outcome}: ${subject}`;
          resolve(choice);
        };
        addPrompt(finish);
        const timer = setTimeout(() => finish('timeout'), CONSENT_TIMEOUT_MS);
        const reminder = setTimeout(() => play('whisper'), CONSENT_REMINDER_MS);
        play('chime');
        for (const [labelText, choice] of choices) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = labelText;
          Object.assign(button.style, {
            padding: '2px 8px',
            font: 'inherit',
            color: 'inherit',
            background: choice === 'deny' ? 'rgba(255,255,255,0.12)' : 'rgba(46,125,50,0.5)',
            border: '0',
            borderRadius: '4px',
            cursor: 'pointer',
          });
          button.addEventListener('click', () => finish(choice));
          row.append(button);
        }
        li.append(question, row);
        feed.appendChild(li);
        li.scrollIntoView({ block: 'nearest' });
      });
    },
    destroy() {
      root.remove();
    },
  };
}
