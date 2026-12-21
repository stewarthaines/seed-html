# Plugin for SEED.html for remote publish

Three surfaces in the host app: the "Publish to the web" band on Share (Send per destination, "In the catalog" switch), the Published page (every book on a destination, importable when not on this device) and Settings › Destinations. See `process/PUBLISH_REWORK.md` in the host repo.

Support for
- S3-compatible buckets (Cloudflare R2, Backblaze B2 and others)
- WebDAV
- Solid pods
- remoteStorage accounts (5apps, or a self-hosted server)
- USB e-readers (Chromium)

All credentials are entered at runtime under Settings › Destinations and stored
per-remote in the browser's private OPFS storage (`remotes.json`); Solid sign-ins and
remoteStorage tokens are kept in the plugin's IndexedDB instead. Nothing is baked into
the build.

## OPDS catalogs

Catalogs publish in one of two formats, chosen per destination under Edit… on the Published page:

- **OPDS 2.0** (JSON, `catalog.json`) — the default. Publications carry full metadata
  including the accessibility block (`metadata.accessibility` per the Readium Web
  Publication Manifest), which Readium-based apps such as Cantook by Aldiko and
  Thorium Reader display when browsing.
- **OPDS 1.2** (Atom XML, `catalog.xml`) — the legacy format, still generated and
  updateable; existing `.xml` catalogs load with this format selected.

The filename's extension picks the parser on load; switching format swaps the extension
when the filename still carries the other format's default extension, and writes a new
file. Membership is the "In the catalog" switch on Share or on Published; each flip
regenerates the feed. A destination may carry several feeds (every `.xml` and
`.json` on it): Published offers a picker, New catalog… and Delete catalog (the books
stay), and the Share row shows one switch per feed.

Send keeps each feed's membership: a new package of a book replaces the old one in
every feed that lists it and is added to no other; a book's first send goes into the
destination's first feed.

## Sharing links

Once a book is on a destination, **Copy link** (on its Share row, and on each book on
Published) copies the EPUB's public address: the Public URL Base joined with the
encoded filename for S3 and WebDAV, the file's address in the pod for Solid, and the file's address under
`/public/seedhtml/` for remoteStorage.
**Copy feed link** on Published
does the same for a catalog.

A destination's **Reader link** (optional, in its settings) is a web reader's address
with a `{url}` placeholder, e.g. `https://readitinabook.com/READ.html?book={url}`.
When it is set, **Copy reader link** puts the EPUB's address, URL-encoded, in place
of `{url}`, giving a link that opens the book in the browser. The reader fetches the
EPUB from the destination, so the bucket or server must allow cross-origin requests
from the reader's site.

> Credentials in OPFS are volatile: not backed up or synced, and lost if the browser's
> storage is cleared. Keep a copy of your keys.
