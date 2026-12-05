# Bridge — a patch-style write for large chapter sources

**Status:** designed 2026-12-05, building on branch `bridge-edit-file`. Raised 2026-11-02 on the Parry book; reviewed 2026-12-05 (a Fable review of this note against the code, its answers adopted below).

## The problem

`seed_write_file` replaces a whole file. To add one paragraph to a 58 KB research chapter (`parry_research.txt`), the agent must read all 58 KB and send back all ~62 KB as one tool argument, copied by hand.

That is slow: the agent spends minutes generating the payload, and in the session that raised this the third such write looked stalled to the author while the two small chapter writes landed at once.

It is also risky: nothing guarantees the untouched 99% comes back byte-identical. On 2026-11-02 the main session had to diff the written file against the original by hand to confirm only the two intended paragraphs had changed (they had).

Research and to-do chapters in family-history books grow past 40–60 KB as a matter of course, so every edit to them pays this cost.

## The evidence from 2026-12-05

The Swing Rioters book (`process/SWING_RIOTERS_BOOK.md`) has register chapters of 25–84 KB and prose chapters of 15–57 KB. About forty one-line corrections went in through `book-editor` sub-agents, one file each, because a whole-file write of that size would flood the main context.

Each took 80–140k agent tokens: `seed_read_file`'s result was too large to display and spilled to a file as one escaped JSON line, the agent re-read it in pieces, un-escaped it by hand, and retyped the whole file into one write.

Twice the retyped file was wrong. One agent re-typed an old line, leaving an intended edit unmade; another silently added a full stop elsewhere, "fixing" an ellipsis inside a quoted letter. Only the expected-hash check caught them; the second needed a third read and a diff to locate the stray byte. The retype errors did not depend on file size.

The agents also had to read every transform script before any chapter write; that gate is per bridge session, so every fresh sub-agent paid it again.

## The design

A new tool, `seed_edit_file { path, expected_hash, edits: [{ old_str, new_str }] }`, and optional line ranges on `seed_read_file`.

**Edits.** Applied in order, each `old_str` matched against the text as the earlier edits left it, and required to occur there exactly once. All or none: a miss rejects the whole call, names the edit by position, says whether it matched none or several times (with the line numbers of the matches), and says nothing was written. Refused as well: an empty `edits` list, an empty `old_str`, an edit whose `new_str` equals its `old_str`, and edits that leave the file unchanged. Not offered: replace-all, regular expressions, line-number addressing, file creation, binary.

**One write path.** The app handler `editFile` checks the path is writable, reads the current bytes, checks `expected_hash`, decodes strictly (UTF-8 with `fatal` and `ignoreBOM`, so a file that would not survive the round trip is refused rather than silently rewritten), applies a pure `applyEdits(text, edits)`, and calls the existing `writeFile` with the full new text. Consent and tiering, the dirty-editor check, the hash recheck after the prompt, track-changes base capture and the read-back ack are all inherited; `writeFile` is unchanged. One extra local read is the price.

**Ranged reads.** `seed_read_file` takes optional `offset` (1-based line) and `limit` (lines) and returns that slice with the file's total line count and the whole file's hash — enough to form an `old_str` and call `seed_edit_file` without the whole chapter. A ranged read does not count as reading a transform script for the chapter-write gate.

**Messages.** Tool errors leave the bridge outside the untrusted-data envelope, so a miss never quotes file content: index, match count, line numbers, "nothing was written". A stale hash uses the existing wording. The edit ack is the bridge's own (in `BRIDGE_OWNED`), and returns the new hash, so chained edits need no re-read.

## The settled questions

- **New tool, not a parameter.** `seed_write_file`'s schema already has two alternative payloads and a long description; once `editFile` delegates to `writeFile`, the consent logic is in one place anyway.
- **Code paths accept edits.** The author's diff review is fed the full current and incoming text either way, so the dialog is the same; and scripts are where a silent retype error does most harm.
- **The guide steers to edits as a rule, with no size threshold:** change an existing text file with `seed_edit_file`; `seed_write_file` is for rewriting most of a file, or binary. A threshold would drift between the guide and the description.
- **Matching happens in the app** (`src/lib/agent-bridge/module.js`), where the authoritative bytes are and where the write path is tested; the MCP server stays plumbing.
- **The transform-read gate stays as it is.** The bigger saving is that small edits no longer need a sub-agent at all.

## What changes

- `src/lib/agent-bridge/module.js`: exported `applyEdits`; `editFile` and `case 'edit_file'`; `offset`/`limit` in `read_file`; feed lines; the error cue covers edits.
- `src/lib/agent-bridge/module.test.ts`: `applyEdits` cases (sequential, missing, duplicate, empty, no-op); an edit lands through `writeTextFile` with the full text; a miss writes nothing and raises no prompt; a stale hash is refused; a code edit reaches the diff review with both full texts; invalid UTF-8 is refused; a ranged read returns the whole-file hash.
- `scripts/agent-bridge.mjs`: the tool definition; `offset`/`limit` on the read schema; one `requireWriteContext(path)` shared by both write tools; `BRIDGE_OWNED`; partial reads not counted by the gate.
- `docs/AGENT_AUTHORING.md`, `docs/agent-recipes/family-history.md` and its hosted page, `.claude/agents/book-editor.md`: the steering sentence, the recipe's whole-file wording, the agent's tool list.

A tab loaded before the change answers `unknown tool: edit_file` to a new bridge; reload the app. The guide is read when the bridge starts, so restart it to test.
