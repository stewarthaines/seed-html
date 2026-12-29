/**
 * Transform Engine - Infrastructure Layer
 *
 * Runs a book's transforms, generators and extension libraries in a hidden
 * frame that is fenced off from the app (process/SCRIPT_EXPOSURE.md): the
 * sandbox gives it an origin of its own, so it can reach neither storage nor
 * the page. File access goes through the broker below.
 *
 * The network is blocked as far as browsers allow. The Content Security Policy
 * stops requests, an outer frame stops the inner one going to another address,
 * and editor.js removes WebRTC. What is left is WebKit's `preconnect` hint,
 * which can send a server name a script made up: a hostile transform could leak
 * its own book's text that way, in pieces.
 *
 * One frame serves one book. It stays for as long as that book's work does, and
 * another book gets a new one, so nothing a script leaves behind meets another
 * book's text.
 */

import type { TransformResult, TransformScripts, TransformError } from '../types/spine-editor.js';
import type { ExtensionManager } from '../extensions/extension-manager.js';
import type { ManifestItem, SpineItem } from '../epub/opf-utils.js';
import { FileStorageAPI } from '../storage/index.js';
import {
  resolveManifestStoragePath,
  manifestMediaType,
  resolveSourceReadPath,
  resolveSourceWritePath,
} from '../transform/transform-broker.js';

// Import iframe assets as raw text for blob URL creation
import editorCss from '../../assets/iframe/editor.css?raw';
import editorJs from '../../assets/iframe/editor.js?raw';
import fenceJs from '../../assets/iframe/fence.js?raw';
import { sha256Base64 } from '../utils/sha256.js';

/**
 * Context the parent uses to broker file access for transform scripts. Built per
 * transform run from the active workspace; the parent never trusts the iframe to
 * name a workspace, so broker requests resolve against THIS object only.
 */
export interface TransformBrokerContext {
  workspaceId: string;
  basePath: string;
  manifest: ManifestItem[];
  /** The book's primary dc:language tag (empty/absent when the OPF has none). */
  language?: string;
  /** The package's unique identifier (dc:identifier; empty/absent when unknown). */
  identifier?: string;
  /** The OPF spine in reading order (idref + linear), so a transform can walk
   *  chapters in order and combine per-chapter data (e.g. a page index). */
  spine?: SpineItem[];
  /** The chapter's parsed frontmatter (the leading `---` YAML block, already
   *  stripped from the text the transform receives); `null` when it has none.
   *  See src/lib/source/frontmatter.ts. */
  frontmatter?: unknown;
  /** The page size of a fixed-layout book (`seedhtml:viewport`), or null for
   *  a reflowable one; see bookViewport in src/lib/epub/fixed-layout.ts. */
  viewport?: { width: number; height: number } | null;
}

/** Content equality for transform-script bundles (drives the send dedup). */
function sameTransformScripts(a: TransformScripts, b: TransformScripts): boolean {
  const aDom = a.domTransforms ?? [];
  const bDom = b.domTransforms ?? [];
  return (
    a.textTransform === b.textTransform &&
    aDom.length === bDom.length &&
    aDom.every((script, i) => script === bDom[i])
  );
}

/** Result of running a generator: the produced source text (to insert at the caret). */
export interface GeneratorResult {
  success: boolean;
  text: string;
  executionTime?: number;
}

/** An extension library to load into the frame as a global. */
interface LibraryScript {
  name: string;
  text: string;
}

interface PendingMessage {
  resolve: (value: any) => void;
  reject: (error: any) => void;
  timeout: ReturnType<typeof setTimeout>;
}

/** One frame and everything that lives and dies with it. */
interface TransformFrame {
  /** The outer frame; the one that runs the book's scripts is inside it. */
  element: HTMLIFrameElement;
  /** Stop listening for the outer frame's word that the inner one was left. */
  unwatch: () => void;
  /** The app's end of the channel. The frame only listens to its own end, so a
   *  page the frame navigates to can neither hear the app nor answer it. */
  port: MessagePort;
  /** The book this frame serves; null until the first book claims it. */
  workspaceId: string | null;
  /** Settles once the frame answers and its book's libraries are loaded. */
  ready: Promise<void>;
  /** Fails `ready` for a frame discarded before it answered. */
  abort: (error: Error) => void;
  /** Why the frame was discarded; null while it is in use. */
  discarded: string | null;
  pending: Map<number, PendingMessage>;
  /** The scripts the frame holds, so an identical set isn't sent again. */
  scripts: TransformScripts | null;
  /** File-access scope of the run in progress; null means no file access. */
  brokerContext: TransformBrokerContext | null;
}

/**
 * What both frames may load. No network, no remote files and no other address
 * for a frame inside. The only inline scripts are the engine's own two, by hash
 * (not by nonce, which a script could read from a violation report), so a frame
 * a script makes runs nothing. `eval` is how transforms run, and libraries load
 * from blob URLs the frame makes itself.
 */
const FRAME_POLICY = [
  "default-src 'none'",
  "frame-src 'none'",
  `script-src 'sha256-${sha256Base64(editorJs)}' 'sha256-${sha256Base64(fenceJs)}' 'unsafe-eval' blob:`,
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  'connect-src data: blob:',
].join('; ');

const READY_TIMEOUT_MS = 10000;
/** Libraries run to megabytes, which a slow tablet takes seconds to parse. */
const LIBRARIES_TIMEOUT_MS = 30000;

export class TransformEngine {
  private initialized = false;
  private frame: TransformFrame | null = null;
  private messageId = 0;
  /** The last scripts set for each book, so a new frame gets them again. */
  private bookScripts = new Map<string | null, TransformScripts>();

  constructor(private extensionManager?: ExtensionManager) {}

  /**
   * Initialize the transform engine once at app startup
   */
  async initialize(): Promise<void> {
    this.initialized = true;
    await this.openFrame(null).ready;
  }

  /**
   * Set the scripts a book's transforms run (when switching spine items or
   * loading new scripts). Costs nothing when the frame already holds them.
   */
  async setTransformScripts(scripts: TransformScripts, workspaceId?: string): Promise<void> {
    const frame = await this.frameFor(workspaceId);
    this.bookScripts.set(frame.workspaceId, {
      ...scripts,
      domTransforms: [...(scripts.domTransforms ?? [])],
    });
    await this.sendScripts(frame);
  }

  /** Bring the frame's scripts up to the ones last set for its book. */
  private async sendScripts(frame: TransformFrame): Promise<void> {
    const wanted = this.bookScripts.get(frame.workspaceId);
    if (!wanted || (frame.scripts && sameTransformScripts(frame.scripts, wanted))) return;
    frame.scripts = null;
    await this.sendMessage(frame, 'SET_TRANSFORM_SCRIPTS', wanted);
    frame.scripts = wanted;
  }

  /**
   * Execute transform on plain text.
   *
   * `brokerContext` (when provided) enables the script-facing file-access API:
   * the manifest + base path are forwarded to the iframe for the `ctx` object,
   * and retained here so BROKER_REQUEST I/O is scoped to that workspace.
   */
  async executeTransform(
    plainText: string,
    timeout = 3000,
    idref?: string,
    brokerContext?: TransformBrokerContext
  ): Promise<TransformResult> {
    const frame = await this.frameFor(brokerContext?.workspaceId);
    await this.sendScripts(frame);

    frame.brokerContext = brokerContext ?? null;
    // The script-facing half of ctx (data only; the iframe attaches the async
    // capability methods). Sending the manifest lets scripts enumerate items.
    const transformCtx = brokerContext
      ? {
          idref,
          basePath: brokerContext.basePath,
          manifest: brokerContext.manifest,
          language: brokerContext.language ?? '',
          identifier: brokerContext.identifier ?? '',
          spine: brokerContext.spine ?? [],
          frontmatter: brokerContext.frontmatter ?? null,
          viewport: brokerContext.viewport ?? null,
        }
      : {
          idref,
          basePath: '',
          manifest: [] as ManifestItem[],
          language: '',
          identifier: '',
          spine: [] as SpineItem[],
          frontmatter: null,
          viewport: null,
        };

    // The transform may now await brokered file I/O, so the message round-trip can
    // outlast the default 5s — give it the transform timeout plus headroom.
    const messageTimeout = Math.max(5000, timeout + 5000);
    try {
      return await this.sendMessage(
        frame,
        'EXECUTE_TRANSFORM',
        { plainText, timeout, idref, transformCtx },
        messageTimeout
      );
    } finally {
      frame.brokerContext = null;
    }
  }

  /**
   * Run a generator on demand and return the produced source text.
   *
   * Like executeTransform, `brokerContext` scopes the generator's ctx file access to
   * the active workspace — generators are project-wide readers, so they rely on it
   * (manifest + SOURCE reads). The script is passed per call (one generateText per
   * script); `idref` tells the generator which chapter it was invoked in.
   */
  async executeGenerator(
    script: string,
    options: Record<string, unknown>,
    brokerContext: TransformBrokerContext,
    idref?: string,
    timeout = 5000
  ): Promise<GeneratorResult> {
    const frame = await this.frameFor(brokerContext.workspaceId);

    frame.brokerContext = brokerContext;
    const transformCtx = {
      idref,
      basePath: brokerContext.basePath,
      manifest: brokerContext.manifest,
      language: brokerContext.language ?? '',
      identifier: brokerContext.identifier ?? '',
      spine: brokerContext.spine ?? [],
      // A generator has no chapter text, so no block of its own; the invoking
      // chapter's record is readable from the store like any other's.
      frontmatter: brokerContext.frontmatter ?? null,
      viewport: brokerContext.viewport ?? null,
    };

    // Options often arrive as a Svelte $state proxy, which postMessage can't
    // structured-clone (DataCloneError). The values are JSON-safe primitives, so a
    // round-trip yields a plain, cloneable object.
    const plainOptions = JSON.parse(JSON.stringify(options ?? {}));

    // The generator may await brokered file I/O, so allow the round-trip to outlast
    // the default — give it the generator timeout plus headroom (as executeTransform).
    const messageTimeout = Math.max(5000, timeout + 5000);
    try {
      return await this.sendMessage(
        frame,
        'EXECUTE_GENERATOR',
        { script, options: plainOptions, timeout, idref, transformCtx },
        messageTimeout
      );
    } finally {
      frame.brokerContext = null;
    }
  }

  /**
   * Set debug mode for transform execution
   */
  async setDebugMode(enabled: boolean): Promise<void> {
    await this.sendMessage(await this.frameFor(), 'SET_DEBUG_MODE', enabled);
  }

  /**
   * Ping transform engine for connectivity testing
   */
  async ping(payload: any): Promise<any> {
    return await this.sendMessage(await this.frameFor(), 'PING', payload);
  }

  /**
   * Load a book's extension libraries, on opening the book or after its
   * extensions changed. Another book's frame is replaced.
   */
  async setWorkspaceExtensions(workspaceId: string): Promise<void> {
    const current = this.frame;
    if (current?.workspaceId === workspaceId) {
      // Runs that arrive meanwhile wait for the new set.
      this.whenReady(current, () => this.loadLibraries(current, workspaceId));
    }
    try {
      await this.frameFor(workspaceId);
    } catch (error) {
      console.error('Failed to load workspace extensions:', error);
    }
  }

  /** Load the book's libraries into its frame. A failure leaves them out. */
  private async loadLibraries(frame: TransformFrame, workspaceId: string): Promise<void> {
    if (!this.extensionManager) return;
    try {
      const scripts = await this.loadExtensionScripts(workspaceId);
      await this.sendMessage(frame, 'SET_EXTENSION_SCRIPTS', scripts, LIBRARIES_TIMEOUT_MS);
    } catch (error) {
      console.error('Failed to load workspace extensions:', error);
      // Continue without extensions rather than breaking transforms
    }
  }

  /**
   * Read the text of a workspace's extension libraries. Text, not blob URLs:
   * the frame's origin is not the app's, and can't load the app's.
   */
  private async loadExtensionScripts(workspaceId: string): Promise<LibraryScript[]> {
    if (!this.extensionManager) {
      return [];
    }

    const extensions = await this.extensionManager.listWorkspaceExtensions(workspaceId);
    const scripts: LibraryScript[] = [];
    const fileStorage = FileStorageAPI.getInstance();

    for (const extension of extensions) {
      try {
        const prefix = `SOURCE/extensions/${extension.name}/`;
        const allJs = extension.files.filter(f => f.type === 'javascript').map(f => f.filename);

        // Only the 3rd-party LIB scripts load into the iframe as globals; the
        // DOM-transform scripts are executed by the pipeline, not loaded here.
        // Prefer the extension's manifest; otherwise exclude transform*-named .js.
        let libFilenames = allJs.filter(name => !/transform/i.test(name));
        try {
          const meta = JSON.parse(
            await fileStorage.readTextFile(workspaceId, `${prefix}extension.json`)
          );
          if (Array.isArray(meta?.scripts)) {
            // A scripts entry is a bare filename or { file, license? }; flatten to
            // filenames so an object-form lib (e.g. js-yaml) is still recognised.
            const declared = new Set(
              meta.scripts
                .map((s: unknown) =>
                  typeof s === 'string'
                    ? s
                    : s &&
                        typeof s === 'object' &&
                        typeof (s as { file?: unknown }).file === 'string'
                      ? (s as { file: string }).file
                      : null
                )
                .filter((f: string | null): f is string => f !== null)
            );
            libFilenames = allJs.filter(name => declared.has(name));
          }
        } catch {
          // No/!malformed manifest — keep the heuristic list above.
        }

        for (const filename of libFilenames) {
          scripts.push({
            name: `${extension.name}/${filename}`,
            text: await fileStorage.readTextFile(workspaceId, `${prefix}${filename}`),
          });
        }
      } catch (error) {
        console.warn(`Failed to load extension ${extension.name}:`, error);
        // Continue with other extensions
      }
    }

    return scripts;
  }

  /**
   * Clean up resources (only on app shutdown)
   */
  cleanup(): void {
    this.initialized = false;
    this.bookScripts.clear();
    if (this.frame) this.discard(this.frame, 'Transform engine shutting down');
  }

  /**
   * The frame serving `workspaceId`, ready to use. Without an id (a run with no
   * file access), whichever frame there is.
   */
  private async frameFor(workspaceId?: string): Promise<TransformFrame> {
    if (!this.initialized) throw new Error('Transform engine not initialized');

    let frame = this.frame;
    if (!frame) {
      frame = this.openFrame(workspaceId ?? null);
    } else if (workspaceId !== undefined && frame.workspaceId !== workspaceId) {
      if (frame.workspaceId === null) {
        // The frame made at startup, which has run nothing yet.
        const first = frame;
        first.workspaceId = workspaceId;
        this.whenReady(first, () => this.loadLibraries(first, workspaceId));
      } else {
        this.discard(frame, 'Another book was opened');
        frame = this.openFrame(workspaceId);
      }
    }
    await frame.ready;
    if (frame.discarded !== null) throw new Error(frame.discarded);
    return frame;
  }

  /** Add a step that every later run waits for. */
  private whenReady(frame: TransformFrame, step: () => Promise<void>): void {
    frame.ready = frame.ready.then(step);
    // Whoever is waiting gets the failure; nobody may be.
    frame.ready.catch(() => {});
  }

  /** Make the frame current and start it, with its book's libraries. */
  private openFrame(workspaceId: string | null): TransformFrame {
    const element = this.createFrameElement();
    const { port1, port2 } = new MessageChannel();
    const frame: TransformFrame = {
      element,
      unwatch: () => {},
      port: port1,
      workspaceId,
      ready: Promise.resolve(),
      abort: () => {},
      discarded: null,
      pending: new Map(),
      scripts: null,
      brokerContext: null,
    };
    this.frame = frame;
    frame.ready = this.connect(frame, port2);
    this.whenReady(frame, async () => {
      if (workspaceId !== null) await this.loadLibraries(frame, workspaceId);
    });
    document.body.appendChild(element);
    return frame;
  }

  /** Hand the frame its end of the channel, and wait for it to answer. */
  private connect(frame: TransformFrame, framePort: MessagePort): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => this.discard(frame, 'Transform engine initialization timeout'),
        READY_TIMEOUT_MS
      );
      frame.abort = error => {
        clearTimeout(timeout);
        reject(error);
      };

      frame.port.onmessage = event => {
        if (event.data?.type === 'IFRAME_READY') {
          clearTimeout(timeout);
          resolve();
          return;
        }
        this.handleMessage(frame, event.data);
      };

      const onMessage = (event: MessageEvent) => {
        // Only from the outer frame: a script in the inner one can post here too.
        if (event.source !== frame.element.contentWindow || event.data?.type !== 'LEFT') return;
        console.warn('A transform script tried to leave its frame; the frame was replaced.');
        this.discard(frame, 'A transform script left its page');
      };
      window.addEventListener('message', onMessage);
      frame.unwatch = () => window.removeEventListener('message', onMessage);

      frame.element.addEventListener(
        'load',
        () => {
          URL.revokeObjectURL(frame.element.src);
          frame.element.contentWindow?.postMessage({ page: this.createInnerDocument() }, '*', [
            framePort,
          ]);
        },
        { once: true }
      );
    });
  }

  /** Remove a frame and fail what was waiting on it. The next run opens another. */
  private discard(frame: TransformFrame, reason: string): void {
    if (frame.discarded !== null) return;
    frame.discarded = reason;
    if (this.frame === frame) this.frame = null;
    frame.abort(new Error(reason));
    frame.port.close();
    frame.unwatch();
    frame.element.remove();
    for (const pending of frame.pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(new Error(reason));
    }
    frame.pending.clear();
  }

  /** The hidden frame: off screen, but laid out, since transforms measure in it. */
  private createFrameElement(): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.visibility = 'hidden';
    iframe.style.position = 'absolute';
    iframe.style.left = '-9999px';
    iframe.style.top = '0px';
    iframe.style.width = '800px';
    iframe.style.height = '600px';
    iframe.src = URL.createObjectURL(new Blob([this.createOuterDocument()], { type: 'text/html' }));
    return iframe;
  }

  /** The page that holds the inner frame and keeps it from leaving. */
  private createOuterDocument(): string {
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">
  <style>html, body { margin: 0; height: 100%; }</style>
</head>
<body>
  <script>${fenceJs}</script>
</body>
</html>`;
  }

  /** The page that runs the book's scripts. The hashes cover the exact text
   *  between the tags. */
  private createInnerDocument(): string {
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">
  <title>Transform Engine</title>
  <style>
${editorCss}
  </style>
</head>
<body>
  <div id="status" class="transform-status">Transform engine initializing...</div>
  <script>${editorJs}</script>
</body>
</html>`;
  }

  /**
   * Send message to iframe and wait for response. A frame that doesn't answer
   * is replaced: a script stuck in a loop would hold up every later run.
   */
  private sendMessage(
    frame: TransformFrame,
    type: string,
    payload: any,
    timeoutMs = 5000
  ): Promise<any> {
    const id = ++this.messageId;

    return new Promise((resolve, reject) => {
      if (frame.discarded !== null) {
        reject(new Error(frame.discarded));
        return;
      }
      const timeout = setTimeout(() => {
        frame.pending.delete(id);
        reject(new Error(`Message timeout: ${type}`));
        this.discard(frame, 'The transform frame stopped answering');
      }, timeoutMs);
      frame.pending.set(id, { resolve, reject, timeout });
      frame.port.postMessage({ type, payload, messageId: id });
    });
  }

  /**
   * Handle messages from iframe
   */
  private handleMessage(frame: TransformFrame, data: any): void {
    const { type, messageId, payload } = data ?? {};

    if (type === 'BROKER_REQUEST') {
      void this.handleBrokerRequest(frame, data);
      return;
    }

    if (type === 'TRANSFORM_RESULT' && messageId) {
      const pending = frame.pending.get(messageId);
      if (pending) {
        frame.pending.delete(messageId);
        clearTimeout(pending.timeout);

        if (payload?.result?.success) {
          pending.resolve(payload.result);
        } else {
          const error = payload?.result?.error || { message: 'Unknown transform error' };
          const transformError: TransformError = {
            stage: error.stage || 'unknown',
            message: String(error.message || error || 'Transform failed'),
            line: error.line,
            column: error.column,
            stack: error.stack,
          };
          pending.reject(transformError);
        }
      }
    } else if (type === 'GLOBAL_ERROR' || type === 'UNHANDLED_REJECTION') {
      // Log global errors from iframe but don't reject pending messages
      console.error(`Transform engine ${type.toLowerCase()}:`, payload);
    }
  }

  /**
   * Serve a file-access request from a transform script (the brokered capability
   * API). All I/O goes through the path-based FileStorageAPI and is scoped by
   * `transform-broker` helpers; the request's claimed workspace is ignored — only
   * the frame's `brokerContext` (set by executeTransform) is trusted.
   */
  private async handleBrokerRequest(
    frame: TransformFrame,
    message: {
      requestId?: number;
      op?: string;
      args?: { href?: string; path?: string; text?: string };
    }
  ): Promise<void> {
    const { requestId, op, args = {} } = message;
    const respond = (ok: boolean, result?: unknown, error?: string) => {
      frame.port.postMessage({ type: 'BROKER_RESPONSE', requestId, ok, result, error });
    };

    const ctx = frame.brokerContext;
    if (!ctx) {
      respond(false, undefined, 'File access is unavailable for this transform');
      return;
    }

    try {
      const fileStorage = FileStorageAPI.getInstance();

      switch (op) {
        case 'readManifestText': {
          const path = resolveManifestStoragePath(ctx.manifest, ctx.basePath, args.href ?? '');
          if (!path) throw new Error(`Not a manifest item: ${args.href}`);
          respond(true, await fileStorage.readTextFile(ctx.workspaceId, path));
          return;
        }
        case 'readManifestDataURL': {
          const path = resolveManifestStoragePath(ctx.manifest, ctx.basePath, args.href ?? '');
          if (!path) throw new Error(`Not a manifest item: ${args.href}`);
          const bytes = await fileStorage.readFile(ctx.workspaceId, path);
          const mime = manifestMediaType(ctx.manifest, args.href ?? '');
          respond(true, await this.bytesToDataURL(bytes, mime));
          return;
        }
        case 'readSourceText': {
          const path = resolveSourceReadPath(args.path ?? '');
          if (!path) throw new Error(`Invalid SOURCE path: ${args.path}`);
          respond(true, await fileStorage.readTextFile(ctx.workspaceId, path));
          return;
        }
        case 'writeSourceText': {
          const path = resolveSourceWritePath(args.path ?? '');
          if (!path) throw new Error(`Writes are limited to SOURCE/data/: ${args.path}`);
          await fileStorage.writeTextFile(ctx.workspaceId, path, args.text ?? '');
          respond(true, path);
          return;
        }
        default:
          throw new Error(`Unknown broker op: ${op}`);
      }
    } catch (error) {
      respond(false, undefined, error instanceof Error ? error.message : String(error));
    }
  }

  /** Encode bytes as a data: URL (done here: only the app reads the file). */
  private bytesToDataURL(bytes: ArrayBuffer, mime: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('Failed to encode data URL'));
      reader.readAsDataURL(new Blob([bytes], { type: mime || 'application/octet-stream' }));
    });
  }
}
