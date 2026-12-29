/**
 * TransformEngine contract tests. The engine's frame cannot exist in the unit
 * env (happy-dom loads no blob: documents and runs no iframe scripts), so the
 * tests drive the engine's public API and play the frame's side: `appendChild`
 * is stubbed, the frame's `load` is dispatched by hand, and MessageChannel is a
 * fake whose app-side port records what the engine posts. What a real frame
 * lets a script reach is tested in transform-engine.browser.test.ts.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TransformEngine, type TransformBrokerContext } from './transform-engine.js';
import type { ExtensionManager } from '../extensions/extension-manager.js';
import type { ExtensionInfo } from '../extensions/types.js';
import type { ManifestItem } from '../epub/opf-utils.js';
import { FileStorageAPI } from '../storage/index.js';
import { createVitestMockFileStorage } from '../test/mocks/file-storage-vitest.mock.js';

const SCRIPTS = {
  textTransform: 'function transformText(t){return t;}',
  domTransforms: ['function transformDOM(d){return d;}'],
};

/* ------------------------------------------------------------------------- */
/* Full-protocol harness                                                     */
/* ------------------------------------------------------------------------- */

/** A message the engine posted toward the (simulated) iframe. */
interface PostedMessage {
  type: string;
  messageId?: number;
  payload?: unknown;
  [key: string]: unknown;
}

/** One frame the engine opened, with the test playing the frame's side. */
interface FakeFrame {
  element: HTMLIFrameElement;
  /** Everything the engine posted to this frame, in order. */
  posted: PostedMessage[];
  reply: (data: unknown) => void;
  /** The frame's page loads and answers. */
  start: () => void;
  removed: ReturnType<typeof vi.fn>;
}

interface EngineHarness {
  engine: TransformEngine;
  frames: FakeFrame[];
  /** What the engine posted to its first frame. */
  posted: PostedMessage[];
  replyFromIframe: (data: unknown) => void;
}

/** An engine whose frames the test plays; `autoStart` answers for each new one. */
function makeEngine(extensionManager?: ExtensionManager, autoStart = true) {
  const frames: FakeFrame[] = [];
  const ports: { posted: PostedMessage[]; port: { onmessage: ((e: unknown) => void) | null } }[] =
    [];
  vi.stubGlobal(
    'MessageChannel',
    class {
      port1: unknown;
      port2 = {};
      constructor() {
        const posted: PostedMessage[] = [];
        const port = {
          onmessage: null,
          postMessage: (message: PostedMessage) => posted.push(message),
          close: () => undefined,
        };
        this.port1 = port;
        ports.push({ posted, port });
      }
    }
  );
  vi.spyOn(document.body, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
    const element = node as unknown as HTMLIFrameElement;
    const { posted, port } = ports[frames.length];
    const reply = (data: unknown) => port.onmessage?.({ data });
    const frame: FakeFrame = {
      element,
      posted,
      reply,
      start: () => {
        element.dispatchEvent(new Event('load'));
        reply({ type: 'IFRAME_READY' });
      },
      removed: vi.fn(),
    };
    element.remove = frame.removed;
    frames.push(frame);
    if (autoStart) queueMicrotask(frame.start);
    return node;
  });
  return { engine: new TransformEngine(extensionManager), frames };
}

async function makeInitializedEngine(extensionManager?: ExtensionManager): Promise<EngineHarness> {
  const { engine, frames } = makeEngine(extensionManager);
  await engine.initialize();
  return { engine, frames, posted: frames[0].posted, replyFromIframe: frames[0].reply };
}

/** Wait until the engine has posted `count` messages to a frame. */
async function untilPosted(posted: PostedMessage[], count = 1): Promise<void> {
  await vi.waitFor(() => expect(posted).toHaveLength(count), { interval: 1 });
}

/** Answer every request on every frame with success, until the promise settles. */
async function answering<T>(harness: { frames: FakeFrame[] }, promise: Promise<T>): Promise<T> {
  let done = false;
  const settled = promise.finally(() => (done = true));
  settled.catch(() => undefined);
  const answered = new Set<unknown>();
  while (!done) {
    for (const frame of harness.frames) {
      for (const message of frame.posted) {
        if (!message.messageId || answered.has(message)) continue;
        answered.add(message);
        frame.reply({
          type: 'TRANSFORM_RESULT',
          messageId: message.messageId,
          payload: { result: { success: true } },
        });
      }
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return settled;
}

const types = (frame: FakeFrame) => frame.posted.map(m => m.type);

/** Reply success for the engine's most recent request message. */
function resolveLastRequest(harness: EngineHarness, result: Record<string, unknown>): void {
  const last = harness.posted[harness.posted.length - 1];
  harness.replyFromIframe({
    type: 'TRANSFORM_RESULT',
    messageId: last.messageId,
    payload: { result },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/* ------------------------------------------------------------------------- */
/* Initialization                                                            */
/* ------------------------------------------------------------------------- */

describe('TransformEngine initialization', () => {
  it('opens a hidden, sandboxed frame and resolves once it answers', async () => {
    const { engine, frames } = makeEngine(undefined, false);
    const initPromise = engine.initialize();

    const { element, start } = frames[0];
    expect(element.tagName).toBe('IFRAME');
    expect(element.getAttribute('sandbox')).toBe('allow-scripts');
    expect(element.src.startsWith('blob:')).toBe(true);
    expect(element.style.visibility).toBe('hidden');

    start();
    await expect(initPromise).resolves.toBeUndefined();
  });

  it('rejects when the frame never answers', async () => {
    vi.useFakeTimers();
    const { engine } = makeEngine(undefined, false);
    const assertion = expect(engine.initialize()).rejects.toThrow(
      'Transform engine initialization timeout'
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
  });
});

/* ------------------------------------------------------------------------- */
/* setTransformScripts                                                       */
/* ------------------------------------------------------------------------- */

describe('setTransformScripts', () => {
  it('skips the round-trip when the scripts are content-identical', async () => {
    const h = await makeInitializedEngine();
    await answering(h, h.engine.setTransformScripts(SCRIPTS));
    // Same content, fresh objects — the render path rebuilds the bundle.
    await answering(
      h,
      h.engine.setTransformScripts({ ...SCRIPTS, domTransforms: [...SCRIPTS.domTransforms] })
    );
    expect(h.posted).toHaveLength(1);
  });

  it('re-sends when any script content changes', async () => {
    const h = await makeInitializedEngine();
    await answering(h, h.engine.setTransformScripts(SCRIPTS));
    await answering(h, h.engine.setTransformScripts({ ...SCRIPTS, domTransforms: ['v2'] }));
    await answering(h, h.engine.setTransformScripts({ ...SCRIPTS, domTransforms: [] }));
    expect(h.posted).toHaveLength(3);
  });

  it('is immune to caller mutation of the sent bundle', async () => {
    const h = await makeInitializedEngine();
    const bundle = { textTransform: 'a', domTransforms: ['b'] };
    await answering(h, h.engine.setTransformScripts(bundle));
    bundle.domTransforms.push('c');
    await answering(
      h,
      h.engine.setTransformScripts({ textTransform: 'a', domTransforms: ['b', 'c'] })
    );
    expect(h.posted).toHaveLength(2);
  });

  it('a failed send is not recorded — the retry goes through', async () => {
    const h = await makeInitializedEngine();
    const failed = h.engine.setTransformScripts(SCRIPTS);
    await untilPosted(h.posted);
    resolveLastRequest(h, { success: false, error: { message: 'no' } });
    await expect(failed).rejects.toMatchObject({ message: 'no' });

    const retry = h.engine.setTransformScripts(SCRIPTS);
    await untilPosted(h.posted, 2);
    resolveLastRequest(h, { success: true });
    await retry;
  });
});

/* ------------------------------------------------------------------------- */
/* One frame for each book                                                   */
/* ------------------------------------------------------------------------- */

describe('one frame for each book', () => {
  const manager = { listWorkspaceExtensions: async () => [] } as unknown as ExtensionManager;
  const ctx = (workspaceId: string): TransformBrokerContext => ({
    workspaceId,
    basePath: '',
    manifest: [],
  });

  it('gives the startup frame to the first book, and another book a new one', async () => {
    const h = await makeInitializedEngine(manager);
    await answering(h, h.engine.setWorkspaceExtensions('one'));
    await answering(h, h.engine.setWorkspaceExtensions('one'));
    expect(h.frames).toHaveLength(1);

    await answering(h, h.engine.setWorkspaceExtensions('two'));
    expect(h.frames).toHaveLength(2);
    expect(h.frames[0].removed).toHaveBeenCalled();
  });

  it('a run names its book: libraries and scripts are there before the text', async () => {
    const h = await makeInitializedEngine(manager);
    await answering(h, h.engine.setTransformScripts(SCRIPTS, 'one'));
    await answering(h, h.engine.setTransformScripts(SCRIPTS, 'two'));
    // Another book has taken the frame since; its own scripts must not run here.
    await answering(h, h.engine.executeTransform('text', 1000, 'ch1', ctx('one')));

    expect(h.frames).toHaveLength(3);
    expect(types(h.frames[2])).toEqual([
      'SET_EXTENSION_SCRIPTS',
      'SET_TRANSFORM_SCRIPTS',
      'EXECUTE_TRANSFORM',
    ]);
  });

  it('opening another book fails the run in progress', async () => {
    const h = await makeInitializedEngine(manager);
    await answering(h, h.engine.setWorkspaceExtensions('one'));
    const run = h.engine.executeTransform('text', 1000, 'ch1', ctx('one'));
    const assertion = expect(run).rejects.toThrow('Another book was opened');
    await untilPosted(h.posted, 2);
    await answering(h, h.engine.setWorkspaceExtensions('two'));
    await assertion;
  });

  it('a frame discarded before it answers fails its waiters at once', async () => {
    const { engine, frames } = makeEngine(manager, false);
    const init = engine.initialize();
    frames[0].start();
    await init;
    await answering({ frames }, engine.setWorkspaceExtensions('one'));

    const waiting = engine.setTransformScripts(SCRIPTS, 'two');
    const assertion = expect(waiting).rejects.toThrow('Another book was opened');
    void engine.setTransformScripts(SCRIPTS, 'three').catch(() => undefined);
    await assertion;
    engine.cleanup();
  });
});

/* ------------------------------------------------------------------------- */
/* A frame that leaves its page, or stops answering                          */
/* ------------------------------------------------------------------------- */

describe('a frame that goes wrong', () => {
  it('is replaced when it tries to leave, and the next run gets its scripts', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const h = await makeInitializedEngine();
    await answering(h, h.engine.setTransformScripts(SCRIPTS));
    const run = h.engine.executeTransform('text');
    const assertion = expect(run).rejects.toThrow('left its page');
    await untilPosted(h.posted, 2);
    const left = (source: MessageEventSource | null) =>
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'LEFT' }, source }));
    left(window);
    expect(h.frames[0].removed).not.toHaveBeenCalled();
    left(h.frames[0].element.contentWindow);
    await assertion;
    expect(h.frames[0].removed).toHaveBeenCalled();

    await answering(h, h.engine.executeTransform('text'));
    expect(types(h.frames[1])).toEqual(['SET_TRANSFORM_SCRIPTS', 'EXECUTE_TRANSFORM']);
  });

  it('is replaced after a message times out', async () => {
    vi.useFakeTimers();
    const h = await makeInitializedEngine();
    const assertion = expect(h.engine.executeTransform('text', 1000)).rejects.toThrow(
      'Message timeout: EXECUTE_TRANSFORM'
    );
    // messageTimeout = max(5000, timeout + 5000) = 6000
    await vi.advanceTimersByTimeAsync(6000);
    await assertion;
    expect(h.frames[0].removed).toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------------- */
/* Uninitialized guards                                                      */
/* ------------------------------------------------------------------------- */

describe('uninitialized engine guards', () => {
  const ctx: TransformBrokerContext = { workspaceId: 'ws', basePath: '', manifest: [] };

  it('every iframe-backed method throws before initialize()', async () => {
    const engine = new TransformEngine();
    const notInitialized = 'Transform engine not initialized';

    await expect(engine.setTransformScripts(SCRIPTS)).rejects.toThrow(notInitialized);
    await expect(engine.executeTransform('text')).rejects.toThrow(notInitialized);
    await expect(engine.executeGenerator('script', {}, ctx)).rejects.toThrow(notInitialized);
    await expect(engine.setDebugMode(true)).rejects.toThrow(notInitialized);
    await expect(engine.ping('hello')).rejects.toThrow(notInitialized);
  });
});

/* ------------------------------------------------------------------------- */
/* executeTransform                                                          */
/* ------------------------------------------------------------------------- */

const MANIFEST: ManifestItem[] = [
  { id: 'img', href: 'Images/pic.png', mediaType: 'image/png' },
  { id: 'ch1', href: 'Text/ch1.xhtml', mediaType: 'application/xhtml+xml' },
];

const BROKER_CONTEXT: TransformBrokerContext = {
  workspaceId: 'ws1',
  basePath: 'OEBPS',
  manifest: MANIFEST,
  language: 'de',
  identifier: 'urn:uuid:book-1',
  spine: [{ idref: 'ch1', linear: true }],
};

describe('executeTransform', () => {
  it('posts EXECUTE_TRANSFORM with an empty ctx and resolves with the iframe result', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('hello world');
    await untilPosted(harness.posted);

    expect(harness.posted).toHaveLength(1);
    expect(harness.posted[0].type).toBe('EXECUTE_TRANSFORM');
    expect(harness.posted[0].payload).toEqual({
      plainText: 'hello world',
      timeout: 3000,
      idref: undefined,
      transformCtx: {
        idref: undefined,
        basePath: '',
        manifest: [],
        language: '',
        identifier: '',
        spine: [],
        frontmatter: null,
        viewport: null,
      },
    });

    resolveLastRequest(harness, { success: true, html: '<p>hi</p>' });
    await expect(promise).resolves.toEqual({ success: true, html: '<p>hi</p>' });
  });

  it('forwards the broker context as the script-facing ctx', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('text', 2000, 'ch1', BROKER_CONTEXT);
    await untilPosted(harness.posted);

    expect(harness.posted[0].payload).toEqual({
      plainText: 'text',
      timeout: 2000,
      idref: 'ch1',
      transformCtx: {
        idref: 'ch1',
        basePath: 'OEBPS',
        manifest: MANIFEST,
        language: 'de',
        identifier: 'urn:uuid:book-1',
        spine: [{ idref: 'ch1', linear: true }],
        frontmatter: null,
        viewport: null,
      },
    });

    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('forwards a fixed-layout page size in the ctx', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('text', 2000, 'ch1', {
      ...BROKER_CONTEXT,
      viewport: { width: 320, height: 460 },
    });
    await untilPosted(harness.posted);
    const payload = harness.posted[0].payload as {
      transformCtx: { viewport: unknown };
    };
    expect(payload.transformCtx.viewport).toEqual({ width: 320, height: 460 });
    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('forwards the chapter frontmatter in the ctx when the caller supplies it', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('body only', 2000, 'ch1', {
      ...BROKER_CONTEXT,
      frontmatter: { display: 'Thomas Pattenden', birth: 1821 },
    });
    await untilPosted(harness.posted);

    const payload = harness.posted[0].payload as {
      plainText: string;
      transformCtx: { frontmatter: unknown };
    };
    expect(payload.plainText).toBe('body only');
    expect(payload.transformCtx.frontmatter).toEqual({ display: 'Thomas Pattenden', birth: 1821 });

    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('rejects with the normalized TransformError from the iframe', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('text');
    await untilPosted(harness.posted);

    resolveLastRequest(harness, {
      success: false,
      error: { stage: 'dom', message: 'boom', line: 3, column: 7, stack: 'trace' },
    });

    await expect(promise).rejects.toMatchObject({
      stage: 'dom',
      message: 'boom',
      line: 3,
      column: 7,
      stack: 'trace',
    });
  });

  it('normalizes a failure without error details to an unknown-stage error', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('text');
    await untilPosted(harness.posted);

    resolveLastRequest(harness, { success: false });

    await expect(promise).rejects.toMatchObject({
      stage: 'unknown',
      message: 'Unknown transform error',
    });
  });
});

/* ------------------------------------------------------------------------- */
/* executeGenerator                                                          */
/* ------------------------------------------------------------------------- */

describe('executeGenerator', () => {
  it('posts EXECUTE_GENERATOR with structured-clone-safe options and resolves', async () => {
    const harness = await makeInitializedEngine();
    const options = { depth: 2, title: 'Index' };
    const promise = harness.engine.executeGenerator(
      'export function generateText() {}',
      options,
      BROKER_CONTEXT,
      'ch1'
    );
    await untilPosted(harness.posted);

    expect(harness.posted[0].type).toBe('EXECUTE_GENERATOR');
    const payload = harness.posted[0].payload as {
      script: string;
      options: Record<string, unknown>;
      timeout: number;
      idref?: string;
      transformCtx: { basePath: string };
    };
    expect(payload.script).toBe('export function generateText() {}');
    expect(payload.timeout).toBe(5000);
    expect(payload.idref).toBe('ch1');
    expect(payload.transformCtx.basePath).toBe('OEBPS');
    // Options are JSON round-tripped so $state proxies survive postMessage.
    expect(payload.options).toEqual(options);
    expect(payload.options).not.toBe(options);

    resolveLastRequest(harness, { success: true, text: '- generated -' });
    await expect(promise).resolves.toEqual({ success: true, text: '- generated -' });
  });
});

/* ------------------------------------------------------------------------- */
/* setDebugMode / ping                                                       */
/* ------------------------------------------------------------------------- */

describe('setDebugMode and ping', () => {
  it('setDebugMode posts SET_DEBUG_MODE with the flag', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.setDebugMode(true);
    await untilPosted(harness.posted);

    expect(harness.posted[0]).toMatchObject({ type: 'SET_DEBUG_MODE', payload: true });
    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('ping posts PING and resolves with the iframe result', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.ping({ probe: 1 });
    await untilPosted(harness.posted);

    expect(harness.posted[0]).toMatchObject({ type: 'PING', payload: { probe: 1 } });
    resolveLastRequest(harness, { success: true, echoed: { probe: 1 } });
    await expect(promise).resolves.toEqual({ success: true, echoed: { probe: 1 } });
  });
});

/* ------------------------------------------------------------------------- */
/* Message filtering and global errors                                       */
/* ------------------------------------------------------------------------- */

describe('iframe message handling', () => {
  it('ignores replies that do not come over the channel', async () => {
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('text');
    await untilPosted(harness.posted);
    const messageId = harness.posted[0].messageId;

    // A page the frame went to could still post to the window: never heard.
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'TRANSFORM_RESULT',
          messageId,
          payload: { result: { success: true, html: 'forged' } },
        },
        source: harness.frames[0].element.contentWindow as unknown as MessageEventSource,
      })
    );
    resolveLastRequest(harness, { success: true, html: 'genuine' });

    await expect(promise).resolves.toEqual({ success: true, html: 'genuine' });
  });

  it('logs iframe global errors without rejecting in-flight work', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = await makeInitializedEngine();
    const promise = harness.engine.executeTransform('text');
    await untilPosted(harness.posted);

    harness.replyFromIframe({ type: 'GLOBAL_ERROR', payload: { message: 'script blew up' } });
    harness.replyFromIframe({ type: 'UNHANDLED_REJECTION', payload: { message: 'late failure' } });
    expect(errorSpy).toHaveBeenCalledTimes(2);

    resolveLastRequest(harness, { success: true, html: 'still fine' });
    await expect(promise).resolves.toEqual({ success: true, html: 'still fine' });
  });
});

/* ------------------------------------------------------------------------- */
/* Broker requests                                                           */
/* ------------------------------------------------------------------------- */

describe('broker requests', () => {
  let mockStorage: ReturnType<typeof createVitestMockFileStorage>;

  beforeEach(async () => {
    mockStorage = createVitestMockFileStorage();
    vi.spyOn(FileStorageAPI, 'getInstance').mockReturnValue(
      mockStorage as unknown as FileStorageAPI
    );
    await mockStorage.addTestFiles('ws1', {
      'OEBPS/Text/ch1.xhtml': '<p>chapter one</p>',
      'OEBPS/Images/pic.png': new Uint8Array([1, 2, 3]).buffer as ArrayBuffer,
      'SOURCE/notes.txt': 'source notes',
    });
  });

  /** Run a broker op inside an in-flight transform; returns the BROKER_RESPONSE. */
  async function brokerRoundTrip(
    op: string,
    args: Record<string, unknown>
  ): Promise<PostedMessage> {
    const harness = await makeInitializedEngine();
    const transform = harness.engine.executeTransform('text', 3000, 'ch1', BROKER_CONTEXT);
    await untilPosted(harness.posted);

    harness.replyFromIframe({ type: 'BROKER_REQUEST', requestId: 42, op, args });
    await vi.waitFor(() => {
      expect(harness.posted.some(m => m.type === 'BROKER_RESPONSE')).toBe(true);
    });

    harness.replyFromIframe({
      type: 'TRANSFORM_RESULT',
      messageId: harness.posted[0].messageId,
      payload: { result: { success: true } },
    });
    await transform;

    const response = harness.posted.find(m => m.type === 'BROKER_RESPONSE');
    expect(response).toBeDefined();
    expect(response?.requestId).toBe(42);
    return response as PostedMessage;
  }

  it('readManifestText serves a declared manifest item', async () => {
    const response = await brokerRoundTrip('readManifestText', { href: 'Text/ch1.xhtml' });
    expect(response.ok).toBe(true);
    expect(response.result).toBe('<p>chapter one</p>');
  });

  it('readManifestText refuses an undeclared href', async () => {
    const response = await brokerRoundTrip('readManifestText', { href: '../settings.json' });
    expect(response.ok).toBe(false);
    expect(response.error).toContain('Not a manifest item');
  });

  it('readManifestDataURL encodes bytes with the declared media type', async () => {
    const response = await brokerRoundTrip('readManifestDataURL', { href: 'Images/pic.png' });
    expect(response.ok).toBe(true);
    expect(response.result).toBe('data:image/png;base64,AQID');
  });

  it('readSourceText reads under SOURCE/', async () => {
    const response = await brokerRoundTrip('readSourceText', { path: 'notes.txt' });
    expect(response.ok).toBe(true);
    expect(response.result).toBe('source notes');
  });

  it('readSourceText rejects path traversal', async () => {
    const response = await brokerRoundTrip('readSourceText', { path: '../OEBPS/content.opf' });
    expect(response.ok).toBe(false);
    expect(response.error).toContain('Invalid SOURCE path');
  });

  it('writeSourceText lands writes under SOURCE/data/', async () => {
    const response = await brokerRoundTrip('writeSourceText', {
      path: 'cache.json',
      text: '{"a":1}',
    });
    expect(response.ok).toBe(true);
    expect(response.result).toBe('SOURCE/data/cache.json');
    expect(mockStorage.writeTextFile).toHaveBeenCalledWith(
      'ws1',
      'SOURCE/data/cache.json',
      '{"a":1}'
    );
  });

  it('writeSourceText refuses writes outside SOURCE/data/', async () => {
    const response = await brokerRoundTrip('writeSourceText', {
      path: 'SOURCE/settings.json',
      text: 'x',
    });
    expect(response.ok).toBe(false);
    expect(response.error).toContain('Writes are limited to SOURCE/data/');
    expect(mockStorage.writeTextFile).not.toHaveBeenCalled();
  });

  it('rejects an unknown op', async () => {
    const response = await brokerRoundTrip('formatDisk', {});
    expect(response.ok).toBe(false);
    expect(response.error).toContain('Unknown broker op: formatDisk');
  });

  it('refuses file access outside a transform run (context cleared after completion)', async () => {
    const harness = await makeInitializedEngine();
    // Run one transform WITH a context to completion…
    const transform = harness.engine.executeTransform('text', 3000, 'ch1', BROKER_CONTEXT);
    await untilPosted(harness.posted);
    resolveLastRequest(harness, { success: true });
    await transform;

    // …then a late broker request must find no context.
    harness.replyFromIframe({
      type: 'BROKER_REQUEST',
      requestId: 7,
      op: 'readSourceText',
      args: {},
    });
    await vi.waitFor(() => {
      expect(harness.posted.some(m => m.type === 'BROKER_RESPONSE')).toBe(true);
    });

    const response = harness.posted.find(m => m.type === 'BROKER_RESPONSE');
    expect(response).toMatchObject({
      requestId: 7,
      ok: false,
      error: 'File access is unavailable for this transform',
    });
  });
});

/* ------------------------------------------------------------------------- */
/* Workspace extensions                                                      */
/* ------------------------------------------------------------------------- */

describe('setWorkspaceExtensions', () => {
  let mockStorage: ReturnType<typeof createVitestMockFileStorage>;

  const extensionInfo = (name: string, filenames: string[]): ExtensionInfo => ({
    name,
    files: filenames.map(filename => ({
      filename,
      size: 1,
      type: filename.endsWith('.js') ? ('javascript' as const) : ('license' as const),
    })),
    totalSize: filenames.length,
    location: 'workspace',
  });

  function makeExtensionManager(extensions: ExtensionInfo[] | Error): ExtensionManager {
    const listWorkspaceExtensions =
      extensions instanceof Error
        ? vi.fn().mockRejectedValue(extensions)
        : vi.fn().mockResolvedValue(extensions);
    return { listWorkspaceExtensions } as unknown as ExtensionManager;
  }

  beforeEach(() => {
    mockStorage = createVitestMockFileStorage();
    vi.spyOn(FileStorageAPI, 'getInstance').mockReturnValue(
      mockStorage as unknown as FileStorageAPI
    );
  });

  it('is a no-op without an extension manager', async () => {
    const harness = await makeInitializedEngine();
    await harness.engine.setWorkspaceExtensions('ws1');
    expect(harness.posted).toHaveLength(0);
  });

  it('sends the text of only the manifest-declared lib scripts', async () => {
    await mockStorage.addTestFiles('ws1', {
      'SOURCE/extensions/yaml/extension.json': JSON.stringify({
        scripts: [{ file: 'js-yaml.min.js' }, 'helper.js'],
      }),
      'SOURCE/extensions/yaml/js-yaml.min.js': 'lib code',
      'SOURCE/extensions/yaml/helper.js': 'helper code',
      'SOURCE/extensions/yaml/undeclared.js': 'should not load',
    });
    const manager = makeExtensionManager([
      extensionInfo('yaml', ['js-yaml.min.js', 'helper.js', 'undeclared.js', 'LICENSE.txt']),
    ]);
    const harness = await makeInitializedEngine(manager);

    const promise = harness.engine.setWorkspaceExtensions('ws1');
    await vi.waitFor(() => {
      expect(harness.posted).toHaveLength(1);
    });
    expect(harness.posted[0].type).toBe('SET_EXTENSION_SCRIPTS');
    expect(harness.posted[0].payload).toEqual([
      { name: 'yaml/js-yaml.min.js', text: 'lib code' },
      { name: 'yaml/helper.js', text: 'helper code' },
    ]);

    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('falls back to excluding transform-named scripts when there is no manifest', async () => {
    await mockStorage.addTestFiles('ws1', {
      'SOURCE/extensions/md/markdown-it.min.js': 'lib code',
      'SOURCE/extensions/md/transformText.js': 'pipeline script',
    });
    const manager = makeExtensionManager([
      extensionInfo('md', ['markdown-it.min.js', 'transformText.js']),
    ]);
    const harness = await makeInitializedEngine(manager);

    const promise = harness.engine.setWorkspaceExtensions('ws1');
    await vi.waitFor(() => {
      expect(harness.posted).toHaveLength(1);
    });
    expect(harness.posted[0].payload).toEqual([
      { name: 'md/markdown-it.min.js', text: 'lib code' },
    ]);

    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('a broken extension is skipped; the others still load', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mockStorage.addTestFiles('ws1', {
      // 'broken' declares lib.js but the file is missing from storage.
      'SOURCE/extensions/good/lib.js': 'good lib',
    });
    const manager = makeExtensionManager([
      extensionInfo('broken', ['lib.js']),
      extensionInfo('good', ['lib.js']),
    ]);
    const harness = await makeInitializedEngine(manager);

    const promise = harness.engine.setWorkspaceExtensions('ws1');
    await vi.waitFor(() => {
      expect(harness.posted).toHaveLength(1);
    });
    expect(harness.posted[0].payload).toEqual([{ name: 'good/lib.js', text: 'good lib' }]);
    expect(warnSpy).toHaveBeenCalled();

    resolveLastRequest(harness, { success: true });
    await promise;
  });

  it('swallows a listing failure instead of breaking transforms', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const manager = makeExtensionManager(new Error('storage offline'));
    const harness = await makeInitializedEngine(manager);

    await expect(harness.engine.setWorkspaceExtensions('ws1')).resolves.toBeUndefined();
    expect(harness.posted).toHaveLength(0);
    expect(errorSpy).toHaveBeenCalledWith(
      'Failed to load workspace extensions:',
      expect.any(Error)
    );
  });
});

/* ------------------------------------------------------------------------- */
/* Cleanup                                                                   */
/* ------------------------------------------------------------------------- */

describe('cleanup', () => {
  it('rejects in-flight messages, removes the iframe, and de-initializes', async () => {
    const harness = await makeInitializedEngine();
    const inFlight = harness.engine.executeTransform('text');
    const assertion = expect(inFlight).rejects.toThrow('Transform engine shutting down');

    harness.engine.cleanup();

    await assertion;
    expect(harness.frames[0].removed).toHaveBeenCalledTimes(1);
    await expect(harness.engine.ping('x')).rejects.toThrow('Transform engine not initialized');
  });
});
