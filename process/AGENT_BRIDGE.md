# Agent bridge: core-app design (Option B)

Design of record for the live-session agent bridge — an author working in SEED.html grants a terminal coding agent read (later write) access to the open project. **Canonical**: supersedes the plugin-framed spike, the dock-plugin sketch, and the retired workflow survey (`process/AGENT_AUTHORING_WORKFLOWS.md`, deleted; its durable non-bridge material is in the appendix here, and its full text is in git history). Status: proposed, for review — nothing below is built except where marked.

## Decision summary

- **Core app owns the socket, not a plugin.** The consent gesture ("allow agent assistance") is an app-level act, and tool execution belongs next to the app services that make writes correct (state propagation, track-changes copy-on-write). Localhost-only (revised 2026-08-03; originally dev-only, when the only other target was the hosted site): the button and loader stub ship in every build behind a runtime `location.hostname` gate — `localhost`/`127.0.0.1` covers the dev server and the npm package (`npx seed-html`), and is also the only place the feature can work, since the socket dials the author's own `ws://localhost:8747`. The module stays an external asset (dev middleware serves it from source; the build copies it to `dist/agent-bridge/`), inert on the hosted site. The bridge process verifies the WebSocket `Origin` header is a localhost origin — WebSockets are not CORS-gated, and without that check any web page open in a browser on the machine could impersonate the tab (poisoned reads to the agent, agent writes delivered to the attacker); pages cannot forge Origin, and a hostile local process is outside the threat model.
- **Chat stays in the terminal; the app contributes pointing and consent.** The agent's conversation loop, context, and approvals live in Claude Code (or any MCP client). The app's unique contributions are deixis — "what is the author pointing at" as a tool over the existing click-to-source pipeline — and the visible record of agent actions.
- **Topology (three parts, two legs):**

```
terminal agent ── MCP over stdio ── scripts/agent-bridge.mjs ── WebSocket (localhost:8747) ── app module
```

The agent registers the bridge once: `claude mcp add seed-bridge -- node scripts/agent-bridge.mjs`. The agent never sees the WebSocket; the app never speaks MCP.

**Bridge lifetime = agent-session lifetime.** Stdio MCP servers are spawned by the session that uses them and killed when it ends — the bridge is not a daemon. Practical consequence: start the interactive agent session first and leave it running, then click "Allow agent assistance"; when the session exits, the pill parking at "disconnected — bridge closed the connection" is expected behavior. (A `claude mcp list` health check spawns the bridge for only a couple of seconds — connecting inside that window drops immediately.) A shared long-lived bridge process would need an HTTP/SSE MCP transport instead; noted as an option if the session-bound lifetime proves annoying in practice.

## UX

### The gesture: "Allow agent assistance"

- Button in the sidebar footer (`src/lib/Sidebar.svelte`, `.sidebar-footer`, line ~503), left of Package EPUB. Icon: `Robot` from the phosphor-svelte set. The button renders when the app is served from localhost (runtime `location.hostname` gate — was `import.meta.env.DEV` until 2026-08-03; the predicted "one-line gate change" is what shipped the feature to the npm distribution).
- Click fetches the module (first time) and connects the WebSocket; the button shows a pressed/active state while allowed. Click again disconnects and tears down the overlay.
- Consent is **per-session, never persisted** — each session's first connection is a deliberate human act. This is the foundation the write-approval model builds on.
- Bridge not running → transient failure state on the button naming the command (`node scripts/agent-bridge.mjs`).
- **No auto-reconnect, ever** (decided): the gesture means "this app session may be assisted", but any dropped socket — bridge exited, agent restarted — parks the overlay at disconnected, and reattaching is a fresh click. One click, no ceremony, since session consent stands; write grants (phase 2) are per-connection and reset on every new connection regardless.
- Dev-only strings stay untranslated (no catalog cost): the module's strings live in the served asset outside the lint scan; the button's label/tooltip carry the linter's inline `<!-- i18n-ignore -->` with a brief why-comment.

### The connection surface: agent activity overlay

- **Module-owned** (decided): core provides only a mount element at the app root (beside the toast host); the fetched module paints and updates the pill/feed itself — hand-rolled DOM in the spike's style, themed via the context object's theme field. No overlay component exists in core (a core Svelte component would ship as dead code in every production bundle, since the asset gate is a runtime fact).
- Position: bottom edge, above navigation (toast z-token family). Styling: the sr-caption family — dark translucent, rounded, monospace lines — not toast styling; it is a persistent surface, not a notification.
- **Collapsed (default): a pill** — state dot (connected / agent active / disconnected) + the most recent action line ("read `OEBPS/Styles/page.css`"), brief pulse on activity.
- **Expanded (click): the action feed** — one line per tool call, scrolling, newest last; disconnect button. Every tool invocation appears here; the feed is the trust surface ("literally everything the agent has done"), and later the write-approval prompts render inline in the feed rather than as modals. **Partly revised since**: prose and asset writes still prompt inline, but a write to code is reviewed as a full diff in a modal (`process/BRIDGE_WRITE_REVIEW.md`). The no-modal rule was aimed at frequent, low-stakes writes and holds for those; where review is the entire point, a diff does not fit on a feed line.
- **The bottom edge belongs to the agent overlay.** Companion change (decided): toasts move to the top of the screen and all auto-dismiss on a timer — notifications are transient and glanceable; the bottom is for persistent surfaces. The sr-caption stays inside the preview viewport and doesn't collide.

### Audio cues (built)

The overlay is a small pill at the foot of one tab, and consent prompts time out after ninety seconds. That combination loses writes whenever the author's attention is in another application — it did, twice, before this existed. Nothing visual solves it, because the problem is that the author is not looking at the screen.

**The feed is the activity log; sound is the summons.** A cue fires only for something that needs the author, never to narrate what the agent did. Sounding routine traffic would train the author to ignore the one cue that matters, which is worse than silence.

| Event                                 | Cue       | Why it earns a sound                                                                       |
| ------------------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| connected                             | `ready`   | confirmation, and a self-test — see below                                                  |
| consent prompt raised                 | `chime`   | the summons; the event the author misses                                                   |
| code diff review raised               | `bloom`   | deliberately unlike the routine ask: modal, no session grant, and about code that will run |
| 15s before the timeout                | `whisper` | the failure is not missing the prompt, it is missing it for the full ninety seconds        |
| write failed (not a refusal)          | `error`   | a stale hash or dirty editor is otherwise discovered much later                            |
| unexpected disconnect                 | `release` | the agent is gone and only the pill says so                                                |
| reads, inspections, successful writes | _silent_  | that is what the feed is for; the author who just clicked Allow already knows              |

Two decisions inside that table are load-bearing:

- **The connect cue is a self-test.** Web Audio needs a user gesture, and clicking "Allow agent assistance" is one — so playing a cue there proves the audio path works. A silent connect tells the author now that notifications will not reach them, instead of an hour later by missing a prompt.
- **A refusal is not a fault.** `writeFile` flags the error it throws on denial, so the error cue can stay silent for it. Sounding a failure at someone who has just pressed Deny reports a problem where there is none — and the distinction is structural rather than a match on message text. An unanswered prompt (a timeout, or a disconnect) is flagged the same way, and reaches the agent as its own error rather than a denial, because a timeout usually means the author is away and the write is still wanted.

**Sound is a second channel, never the only one.** The `aria-live` feed and the visible prompt are untouched: a sound-only cue is no cue at all to a deaf author. The overlay carries a persisted toggle (`seedhtml_agent_bridge_muted`), labelled by state rather than action.

Implementation: cuelume (MIT), synthesized via Web Audio so there are no audio files to serve, **vendored** beside the module rather than depended on. The module is served raw by dev middleware — no bundler, so no bare-specifier resolution — and everything here must stay out of the production build, which rules out `public/`. The middleware serves the second asset alongside the first; the production bundle is byte-identical with no trace of it. Only the recipes and engine are taken; the package's `bind()` scans a document for `data-cuelume-*` attributes and the overlay simply calls `play()`.

## Technical detail

### Packaging: lazy-loaded app-realm module (the axe model)

The module ships as a **lazily fetched static asset**, not core-bundle code — the pattern already proven three times (axe-core, Paged.js, the virtual screen reader), applied to app-realm code instead of iframe-injected code:

- Core carries only the sidebar button plus a loader stub (~0.5KB): clicking "Allow agent assistance" runs `import(new URL('agent-bridge/module.js', document.baseURI))` and hands the module a context object with the stores/services its tools need.
- The asset is served by the **dev middleware only** (same mechanism as the plugins/extensions dev catalogs), and `file:` exclusion falls out of the same http-only gating as axe. Shipping it in production someday means publishing the asset to `public/` plus the one-line button-gate change (see UX) — a trivial rebuild, deferred rather than baked in.
- Cost accounting (measured at phase 1): the loader, module, protocol strings, and button markup are all absent from the production bundle (string-absence canary in `scripts/smoke-build.js`); the residue is ~1KB — the button's scoped CSS rules (Svelte styles aren't branch-folded) and the `Robot` glyph riding in the generated icon subset. The module's real weight is fetched only when the author clicks.
- The module runs in the app realm with full service access — everything that motivated Option B over the plugin framing — while matching a plugin's distribution economics.

### App module (asset: served at `agent-bridge/module.js`; source under `src/assets/` or a dev-middleware-mapped location — decide at build time)

- The module: connection state (`$state` via the handed-in context), the socket, the action log, tool dispatch.
- Wire protocol to the bridge (unchanged from the spike): app → `{ hello: 'seed-agent-bridge', projectId }` on connect; bridge → `{ id, tool, params }`; app → `{ id, ok: true, result }` | `{ id, ok: false, error }`. The bridge process needs no changes for phase 1.
- Tool execution goes through app state and services, not raw OPFS where avoidable. Active workspace comes from app state directly — no init-re-send or workspace-switch protocol (a problem the plugin framing had; dissolved here). Every dispatch appends to the action log the overlay renders.

### Tool inventory

Phase 1 (read-only — parity with the spike, plus the two reads only the app can serve):

| Tool                      | Serves from                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `seed_project_info`       | app state: workspace id, title, book language, connection state                                                                                                                                  |
| `seed_list_files`         | workspace directory walk (as spike; path + size)                                                                                                                                                 |
| `seed_read_file`          | file read; text only, binary/oversized → `{ binary, size }`; traversal rejected (as spike)                                                                                                       |
| `seed_get_rendered_xhtml` | the current chapter's generated XHTML from the transform pipeline state — unreachable from the plugin, trivial here                                                                              |
| `seed_get_selection`      | last click-to-source hit: `{ text, documentPosition, elementType, chapterId }` — deixis; needs PreviewPane to record its `onPreviewClick` payload into a store the module reads (small addition) |

**Enforcement principle** (settled after weak-model testing): reads are the learning channel and are never gated; writes are the consequential boundary and are gated on the knowledge that makes them safe — the authoring guide for any write, plus (for chapter sources) `seed_get_project_setup` and a read of every configured transform script this session. Amended 2026-12-05: each script's leading doc comment, served with the setup as `transformDocs`, stands in for its full read; only a script without one must be read whole — and a comment that is only a JSDoc signature or the starter template's summary counts as none, since book scripts begin from that template (an extension's header is a tenth of its file — family history 5 KB of 63 KB — and the full read put the most untrusted content in context just before a write; `process/BRIDGE_PROMPT_INJECTION_ASSESSMENT.md`). Rejected alternatives: exempting `SOURCE/extensions/` by path, hashing installed copies against the catalog, a size threshold, counting partial reads, and gating on setup alone. Refusals are in-band and enumerate exactly what to read, so an agent that skipped the contract is corrected by its first write attempt rather than by a human. Read-gating options (refusing source reads until transforms are read) were considered and rejected: an agent that cannot read freely cannot recover from its own ignorance.

Knowledge tools (**built**, alongside phase 2): `seed_get_authoring_guide` — the bridge process serves `docs/AGENT_AUTHORING.md` (the authoring contract: EPUB CSS fallbacks, progressive-enhancement scripting, the condensed transformText/transformDOM + `ctx` API, Paged.js print quirks, accessibility/epubcheck expectations, write boundaries) before a tab even connects; `seed_get_project_setup` — settings.json with the configured transform list and the read-the-transforms-first hint, because chapter markup is per-project pipeline output. The guide doc is the canonical authoring contract the retired workflow survey called for; future distribution surfaces (context pack, llms.txt, AGENTS.md-in-SOURCE) should serve the same file.

Phase 2 (writes — **built**): **modify-in-place only — debugging existing resources, not content creation.** Implementation notes beyond the design: validation (existence, hash, dirty) runs before the consent prompt _and again after it_ — consent can sit open 90s, and it approves the write that was validated, not whatever the world becomes; the workspace id is pinned at request time so a project switch during the prompt refuses the write; disconnect or teardown cancels open prompts (an orphaned Allow button must not stay actionable). `seed_write_file` may overwrite an **existing, non-generated** file; the boundary is pipeline-shaped, not directory-shaped: the agent writes pipeline _inputs_ and standalone assets (`SOURCE/text/`, `SOURCE/scripts/`, `SOURCE/preview/`, `OEBPS/Styles/`, `OEBPS/Scripts/`, `OEBPS/Images/` and other media), never pipeline _outputs_ (generated `OEBPS/Text/*.xhtml`, the nav) — writing an output invites the delayed-silent-revert trap: the write lands and previews fine, then the next transform run regenerates the file and the work evaporates. Creating files is excluded entirely: a new manifest item is an OPF mutation (entry + derived properties), not a file write — deferred as a future `seed_add_manifest_item` tool wrapping `workspaceService.addManifestItem` (which already handles OPF entry, propagation, and properties). Each write carries the content hash from the agent's prior read, rejected on mismatch ("changed since read"). Writes route through app services so state propagation and track-changes copy-on-write hold by construction; open-editor dirty state refuses the write. OPF/settings stay excluded until service-level mutations exist. Binary overwrites (images, media) get a size cap and a feed line of path + size — the trust surface can't show a reviewable diff for them, stated honestly. Consent steps up: first write per session prompts in the overlay feed (allow once / allow this session).

Phase 2 also owes the overlay an accessibility pass (`aria-live` on the action feed so connected screen reader users hear what the agent does — the trust surface should not be sighted-only).

Phase 3 (capture): geometry (element rects from the preview document — the app has same-origin access), then `getDisplayMedia` pixels. Recorded in W6; not designed here.

### Retirement of the plugin spike

`plugins/agent-bridge/` is deleted when phase 1 lands, along with the `devOnly` manifest support in `scripts/generate-plugin-manifest.js` if nothing else consumes it by then (currently nothing does). The bridge process and its wire protocol survive unchanged; the e2e driver pattern (spawn bridge, speak MCP over stdio, exercise tools) is reused for verification.

## Testing

- Unit: the module's protocol handling against a fake WebSocket (request dispatch, error shaping, log append, disconnect teardown); tool handlers with stubbed services. Vitest + happy-dom.
- E2E: the existing driver approach — spawn `scripts/agent-bridge.mjs`, speak MCP over stdio, exercise every tool against the dev server with assistance enabled; verify the no-consent case (socket refused until the button is clicked).
- Build gate: production build contains no agent-bridge code (string-absence check in the build smoke), `npm run validate` green.

## Open questions for review

1. ~~Overlay placement~~ — resolved: toasts move to the top of the screen and all auto-dismiss on a timer; the agent overlay owns the bottom edge.
2. ~~Auto-reconnect~~ — resolved: **no auto-reconnect.** The gesture means "this app session may be assisted", but a dropped socket (agent restarted, bridge exited) parks the overlay in a disconnected state and reattaching is a fresh click — one click, no ceremony, since session consent stands. Write grants (phase 2) are per-connection regardless: every new connection re-prompts on first write.
3. ~~`lint:i18n` treatment~~ — resolved: the module's strings are a served asset, outside the lint scan; the button's label/tooltip in `Sidebar.svelte` carry `<!-- i18n-ignore -->` with a comment (dev-only, absent from production, deliberately untranslated) — the linter's existing inline opt-out, preferred over growing `ALLOW_EXACT` with feature-specific entries.
4. ~~Selection capture~~ — resolved: **clicks only.** Content workflows are out of scope for the bridge (layout and transforms are the mission), so element-level deixis via the existing click-to-source payload is the design, not just the v1 cut. The tool returns `{ kind: 'click', … }` so a range kind could join later without a schema break, but none is planned.
5. ~~Port collision~~ — resolved: **fixed port 8747, no scanning, single active bridge, fail alive.** On EADDRINUSE the bridge does not crash: it stays up as a working MCP server whose every tool call returns "port 8747 is in use — another agent session or an orphaned bridge is already running", so the error surfaces in-band where the agent reads it and relays it in plain language (a crashed process would leave the user a dead MCP server and a mystery). One agent at a time is the model — the consent gesture approves _an_ agent, singular. Likewise one app tab: newest connection wins, the displaced tab's socket closes and (per the no-auto-reconnect decision) its overlay parks at disconnected.
6. ~~Overlay ownership~~ — resolved: **module-owned.** Core provides only the mount element; the fetched module paints and updates the pill/feed itself (hand-rolled DOM in the spike's style). Rationale: the asset-packaging gate is a runtime fact, so a core-owned Svelte component would ship as dead code in every production bundle — module ownership keeps both zero core bytes and runtime gating, and feed evolutions (write-approval prompts) ship by updating the asset, not the app. The module receives the app theme in its context object so the overlay respects light/dark without token machinery.

## Appendix: other agent pathways (from the retired workflow survey)

Durable material from `process/AGENT_AUTHORING_WORKFLOWS.md` (deleted; full analysis in git history):

- **Context pack / "Copy context for AI"**: one-click assembly of the authoring contract (inlined), a sample chapter source + its generated XHTML, active styles/transforms, settings, manifest media listing, and book language — the clipboard workflow for any chat agent on any device, offline app included. Every transport (clipboard, archive, this bridge) consumes the same capability surface and the same contract; build the pack and the contract once.
- **Project archive in Claude Code**: export `SEED.zip` → agent edits and headlessly tests transforms (harness pattern: `src/lib/transform/test/event-dates-sample.test.ts`) → re-import. Where a generated `AGENTS.md` inside SOURCE/ belongs.
- **Distribution follow-ups**: `/llms.txt` + hosted markdown authoring contract on readitinabook.com; `AGENTS.md` generated into SOURCE/; a seed-authoring Agent Skill. Prerequisite for all of them (and for the context pack): resolve the `settings.json` schema discrepancy (`src/lib/source/types.ts` vs `src/lib/settings/API.md`).
- **Embedded-frame variants** (recorded, unbuilt): a same-origin harness page wrapping the app; a cross-origin embed via postMessage bridge (storage partitioning means the project travels through the bridge) — the "embeddable EPUB engine" shape.
