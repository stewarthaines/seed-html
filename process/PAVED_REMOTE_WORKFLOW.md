# Paved remote workflow

Status: draft, 2026-12-20. Validation, update prompt, plugin toggles, wording, the overwrite warning, which destinations Books lists and when it refreshes decided the same day; nothing built yet.

## Why

A book's working copy lives in browser storage (OPFS, or IndexedDB in the Safari lineage). That storage belongs to the site's origin: no other origin can read it, a lapsed domain would strand it, and the browser may evict it. `navigator.storage.persist()` is requested on Package EPUB (since 2026-11-10), but a refusal is silent.

The aim is to make remote storage the recommended way to manage books. The working copy stays in the browser; the definitive version of a book is its latest package on a destination the author controls. Once that is the normal way of working, losing local storage costs only the work done since the last send.

This is the data-sovereignty case for individual authors. The book is an EPUB carrying its own source (`SOURCE/`), on storage the author owns, readable and re-editable by any SEED.html instance without the app's maker.

## Settled in discussion

Sending and publishing are one operation: Send. Sending a package to a destination puts the definitive copy there, makes it available to the author's other SEED.html instances and to anyone else who edits the book, and (through catalogs) shares it with readers. There is no separate "publish" function.

Catalogs decide who sees a book. A destination may carry several feeds already: for example one for work in progress shared with friends and co-editors, one for finished read-only books. A book may appear in both.

Who can reach a book at all is the destination's business, set up by its owner, and outside the app. A private bucket is the owner's choice.

A package without its source is already an option on the Share tab. That is the edition for retailers or anyone who should not get the source; it needs nothing new here.

Sending stays in the publish-to-remote plugin. The publishing code is small (about 65 kB gzipped; the plugin's weight is epubcheck, about 90% of it), so weight is no reason to move it, and remote storage needs a served https origin anyway, so the single-file build gains nothing from it. The single file remains the download-only edition.

What the core app needs is to know remote state, not to do the sending. The plugin reports a few facts over the plugin contract; the core shows them.

This is still "books move by EPUB", as decided before: no background sync, no checkpoints or rollback, no syncing of sidecars. The destination replaces the Downloads folder as the place the EPUB goes. The shared-shelf decision (2026-11-03) stands: each browser owns the catalog entries it packaged.

## Wording

Decided: the word is "sent", always tied to the destination's name. "Sent to Gorani, 2 hours ago"; "Changed since you sent it to Gorani"; "Newer copy on Gorani". The button is already Send, so the state matches the action, and the place name does the explaining: the author knows what Gorani is because they set it up.

Words not to use. "Synced" promises automatic two-way updating, which this is not, and an author who believes edits flow by themselves is the author who loses work. "Saved" already means saved in the editor, and "saved to Gorani" blurs the two. "Stored" and "kept" describe the destination's job rather than anything the author did. "Backed up" says the browser copy is the real one and the remote a spare, the opposite of the aim.

## Collaboration

A book on a shared destination may be edited by more than one person: the Gorani songbook on its WebDAV server has two likely co-editors besides its author, and any of them may get to it first.

The line between software and people: the software notices and says; the people decide. Less software is the direction. No locks, no merging, no presence ("someone is editing"), no ownership of a book.

The one trouble a person can get into on the paved path is a silent overwrite. Two people get the same copy, both edit, one sends, the other sends later, and the first person's work is replaced. Nobody did anything wrong; packages usually keep one filename and both pressed Send.

Decided: Send warns before replacing a copy someone else sent. When the destination's package is newer than the one this browser last sent or got, Send says so ("The copy on Gorani has changed since you last got it. Sending replaces it.") and the author chooses. It mirrors the prompt on Update.

Everything else is for the people: who edits when, telling each other, and reconciling by hand when two people did edit. Reconciling is possible today: Import's "Import a fresh copy" puts both versions side by side.

Parked: showing who sent a newer copy ("Nino sent a newer copy to Gorani yesterday"). It would help people sort things out among themselves, but packages carry no sender, so it means adding one (probably in the catalog entry). Leave it until the plain version has been used.

## The exchange record

Several pieces below rest on one small record, kept per book in this browser: for each destination, the package this browser last exchanged with it (sent or got) and that package's timestamp.

From it: newer there (the destination's package is later than the record); changed since you sent it (the working copy has changed since the recorded send); the overwrite warning (the destination's package is later than the record at the moment of sending); and where a book counts as sent (a destination with a record for it).

Built (step 2, branch `exchange-record`): the plugin keeps it as `exchanges.json` in its own OPFS, beside remotes.json, keyed by dc:identifier then destination id. Each entry: the file's key, sent or got, when (this device's clock), the destination's own time for the file from its listing (`remoteModified`), and for a send the local package's write time. Later comparisons use `remoteModified` against the same destination's listing, so two clocks are never compared.

Send writes it after the upload, from the listing that follows; a book without an identifier is not recorded, and a failure to record never fails the send. Import on Published writes a `got` only when the host answers that the bytes became a book here: `import-epub` now carries a request id and the host replies `imported` with the outcome and the identifier. Choosing "Open it" (the copy already here) records nothing. Removing a destination forgets its entries. Two frames writing at once can lose one update; the next send or get repairs it.

## What exists

Send uploads the open book's latest package to a destination; Package and send packages first and sends only when epubcheck finds no errors.

The Send row knows three states for the open book on each destination: not sent, current, and newer here.

The Published page lists every EPUB on a destination and offers Import… for books not on this device. Import goes through the host's `importOrReopenEpub`: a book whose dc:identifier matches a project here gets "Open it" or "Import a fresh copy", never an update in place.

Since `SOURCE/` went into the container, an imported package rebuilds the whole project: sources, transforms, settings and the book's own copies of its extensions.

READ.html follows catalogs as living copies: it checks saved catalogs and offers updates to books on a reader's shelf.

## What is missing

### 1. Newer there

Nothing tells this browser that a destination holds a newer package of a book it has, whether sent from the author's other machine or by a co-editor. The send-state model has "newer here" but no "newer there".

Proposal: the plugin computes it from the exchange record, and the Send row shows it.

### 2. Update from the destination

There is no deliberate action to bring this browser's copy up to date from a destination. Import for a book that is here leads to the reopen-or-duplicate prompt.

Proposal: an Update action, wherever newer-there shows, that replaces this browser's working copy with the destination's package and updates the exchange record.

Decided: when this copy has changes it has not sent, the update is not silent. At the least a confirm prompt says this copy has unsent changes that the update will replace, and the author chooses.

### 3. Overwrite warning on Send

Decided, see Collaboration. Needs the exchange record.

Built (step 3a, branch `exchange-record`): the Send row has a fourth state, newer there, when the book's newest file on the destination is later than the exchange record's `remoteModified` (both the destination's own times); it reads "Newer copy on {destination} · sent {when}". Before every Send from the Share band (and Package and send), the plugin lists the destination afresh and checks the same thing; when the copy there is newer, the row holds the send and says "The copy on {destination} is newer than yours. Sending replaces it.", with Send anyway and Cancel.

Without a record (books sent before the record existed, or a book this browser has never exchanged with that destination), newer there cannot be told and the row keeps its old states; the first send or get writes the record. Published's Send for packages not on the destination does not check yet.

Built (step 3b): a newer-there row offers Update, which downloads the newer copy and sends `import-epub` with `replace` (the open book's identifier) and `source` (the destination's name). The host checks the copy has the same identifier, always asks ("Replace this browser's copy of “{title}” with the newer one from {destination}? Changes you haven't sent will be lost."), and replaces the project's contents in place: the copy is unpacked into a staging project first, so a bad download changes nothing, then swapped in, keeping `.workspace-metadata.json` (linked folder, draft number). The project keeps its id. The prompt is unconditional because this browser cannot tell reliably whether the book changed since it was last sent or got (the workspace's times move on preview renders). A `got` is recorded when the host answers `updated`.

### 4. Changed since you sent it

The author cannot see, from the editor, when the open book was last sent or whether it has changed since. That gap is the thing actually at risk.

Proposal: badges that appear only when something needs the author, never a permanent status line.

In the editor, a dot on the Share tab's navigation item, with an accessible label such as "Changed since you sent it to {destination}, {time}", when the open book has been sent somewhere and has changed since. Share is where Send is, so the badge points at the action that clears it; a dot is quiet enough to sit there through a writing session, and READ.html's dot on its settings button is the same pattern. Opening Share shows the full sentence on the destination's row.

A book never sent anywhere gets no badge. Many books are scratch or one-offs, and a badge on all of them would teach the author to ignore it. The Share band's "Not sent" row and the how-to cover the first send.

### 5. Books shows the destination

Decided in direction: once a destination is configured, the Books view lists the books on it as well as the books in this browser.

Proposal: each card says where the book is: here, on Gorani, or both. A book only on the destination offers Get it, which imports it and starts its exchange record. A book here with a newer copy on the destination carries a text badge beside the existing Current and read-only badges, "Newer copy on {destination}", the same move READ.html makes with its update badge on a cover.

This also answers starting on a new device: add the destination and the books appear.

Decided: with one destination, Books lists it. Once more than one is defined, the author chooses which ones Books lists; the choice is explicit, not inferred from where books have been sent. The choice is made in Books itself, where its effect is seen, not in Settings.

Decided: Books refreshes the destinations' shelves each time the Books view loads, showing the cached shelf at once and updating it when the listing returns.

Decided: Published stays, as the place for catalogs: which books readers see, and in which feed. Books answers "where are my books"; Published answers "what is in each feed".

Published keeps: the catalog picker, identity and Edit…, New, Create and Delete catalog, Copy feed link, Update catalog with its match status, and the stale-entries notice; the books on the destination with a switch per feed, so a feed can be built or pruned across many books without opening each; and housekeeping for files that are not the latest package of any book (older packages, files no book here matches), with Remove, and the file count and size. A USB e-reader's contents are seen here too.

Published moves to Books: presence per book, Import… (Get it on Books), and the per-book newer-copy state.

Decided: Copy link and Copy reader link appear in both places, on a Books card's menu and on Published's rows, so a link can be had without opening the book.

Decided: Published keeps "On this device, not sent here" with its Send, alongside the here-only cards on Books; it is the list to work through when filling a new destination.

Decided: Published should look distinct from Books. Its books become a list (rows: a small cover or none, title, sent time, a switch per feed, row actions), not the cover grid that today reads like a second Books view.

### 6. Remote state in the core app

Items 4 and 5 show outside the plugin's surfaces. Today the plugin is only alive while one of its surfaces is mounted.

Proposal: extend the plugin contract with a status message the core caches, so a card or a dot does not need a live plugin frame. Per destination: the books on it (title, identifier, cover, package time). Per book here: its exchange records. Listing a destination is a network call, so the core shows the cached shelf at once and the plugin refreshes it on each Books view load.

If this proves awkward in practice, that is the point to reconsider moving code into the core, not before.

Built (step 5, Books part): Books mounts the plugin hidden on a `status` surface. It reports the destinations and the whole exchange record (`remote-status`); Books asks it to list the destinations it shows (`list-shelves` → `remote-shelf`, the newest file of each book with its cover and links), and for Get it sends `get-book`, which goes through `import-epub` and records a got. The core caches all of it in localStorage (`src/lib/plugins/remote-shelf.svelte.ts`), so the last known shelves show at once and an unreachable destination keeps its books; the merge is `src/lib/plugins/remote-books.ts`.

On the cards: a book here that a listed destination holds says "On {destination}", or carries the tag "Newer copy on {destination}"; a book only there gets a card with "On {destination}" and Get it (its cover and the button both get it). Copy link and Copy reader link join the card menus. With several destinations a "Show books on" row of checkboxes sits above the shelf, nothing ticked until the author chooses; with one, Books lists it. Built (step 6, first part): a card with a newer copy offers "Update from {destination}", as a button under the card and in its menu. It sends `get-book` with `replace`; the host's Update now finds the project by identifier (the open one first), so it works for a book that is not open, and reloads only when it is.

Built (step 6): Published's books are rows (a 32px cover or blank, title, file name, sent time or "Not on this device", a switch per feed, Copy link, Copy reader link, Remove), and "On this device, not sent here" uses the same rows with Send. Import… and its dialog are gone from Published: Get it on Books replaces them. On Books, the books on the destinations it shows come first (the user's ask, 2026-12-20), then the books only here. Published's Send needs no newer-copy check: its list only holds books with nothing on the destination.

Built (step 5, the Share dot): decided 2026-12-20, the dot follows packages, not edits. It shows when the open book has a package here newer than its last send to a destination: the package file's write time against the exchange record's `at`, both this device's clock, a second's grace (`changedSinceSent` in remote-books.ts). Only sends count; a book never sent, or only got, has no dot. Its words, as the tab's title and for screen readers: "Changed since you sent it to {destination}, {time}". Edits not yet packaged do not light it: telling real edits from preview writes would need new tracking, declined for now. Package times are read when the book changes and after each package from the top bar or Share; the sends come from the cached `remote-status`, which the Send band and Published now report too.

### 7. The credentials are now the precious thing

Destination keys live in the plugin's own OPFS, which is the same evictable storage. If it goes, the books are safe but the way back to them is gone until the keys are re-entered. The plugin README already says to keep a copy; the workflow's documentation should say it plainly.

### 8. History

The default package filename template is `<title>-<author>-<date>`, where the date is dc:date, falling back to the packaging date. Repeated packages of one book usually share a name, so each send overwrites the last on the destination and there is no history. That fits "no checkpoints", and bucket versioning is available to an owner who wants history. Decided 2026-12-21: overwrite is as designed; SEED.html keeps no history on a destination.

## Validation

Package and send requires epubcheck to pass today. Under this workflow sending is how the definitive copy is made, so a validation failure would block it.

Decided: Send is not gated on epubcheck. Sending always succeeds; the report advises, as it does on the Share tab now.

Built (step 4): Package and send runs the check without opening the report and sends whatever it finds; the band's head shows the counts and the Report link. A check that cannot run does not stop the send either.

## Plugin toggles

All plugins start switched off (`enabled_plugins: []`), so today the recommended workflow sits behind Settings › Plugins.

Decided: remove the plugin toggles. Every plugin in the served app's manifest is active wherever the browser supports it; the single file has no plugins. The `enabled_plugins` setting and the Settings › Plugins switches go.

Three plugins take the place of a built-in feature when active: publish-to-remote (the core Publish feature), audio-clip-editor (the built-in audio clip editor in the spine item editor) and accessible-pdf (the Make a PDF card; Save as PDF stays). Today the toggle is also the only way to reach the built-in when the plugin is installed.

Decided: a plugin panel with a basic built-in equivalent gets a toggle button beside its close button that switches to the basic version and back. Today that is the audio clip editor. The two view plugins keep their fallbacks as they are: Save as PDF stays beside the accessible PDF, and Share's own packaging and download stay beside the publish plugin's band; check each when the toggles go.

Additive plugins (photo-regions, place-maps, midi-note-entry) would simply appear. To check per plugin: that its frame loads only when its surface or panel is shown, so an unused plugin costs little.

This is its own piece of work and can ship before the workflow; the workflow is not paved while its plugin is off by default.

## Not in scope

Background or automatic sync. Locks, merging, presence or ownership of a book. Checkpoints, rollback or snapshots in the app. Access control on destinations. A separate publish operation. Remote storage in the single-file build. Moving sending into the core app.

## Suggested order

1. Remove the plugin toggles (its own change), with the basic-version toggle on the audio clip editor's panel.
2. The exchange record, written on Send and on Import.
3. Newer there, Update with its prompt, and the overwrite warning on Send.
4. Send no longer gated on epubcheck.
5. The status contract, then Books showing the destination and the Share dot.
6. Published as the catalog page: books as a list, the per-book parts handed to Books.
7. Documentation: the how-to for the workflow, including keeping a copy of the destination's keys. Built: three how-to guides (Set up a destination, Send a book to a destination, Work on a book in another browser), and a pointer from Move a book to another browser or computer.

## Open questions

None at present.
