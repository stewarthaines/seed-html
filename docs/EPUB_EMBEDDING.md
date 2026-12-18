# EPUB Embedding Guide

This guide explains what a book packaged by SEED.html carries besides its content: its source, and optionally the editor itself.

## Table of Contents

1. [SEED EPUB Format](#seed-epub-format)
2. [Extraction Instructions](#extraction-instructions)

## SEED EPUB Format

### Overview

A SEED EPUB is a standard EPUB that also carries the plain-text source it was made from, and optionally SEED.html, so the book can be edited and made again.

### Structure

The book's source travels as a `SOURCE/` folder of plain files at the **EPUB root**, alongside `mimetype` and `META-INF/`, with a generated `SOURCE/README.txt` saying what the folder is. The editor itself (SEED.html) sits at the root when the project embeds it. Neither is listed in the OPF manifest:

```
SEED-EPUB/
├── mimetype
├── META-INF/
│   └── container.xml
├── OEBPS/
│   ├── content.opf          # manifest (publication resources only) + link to SOURCE/README.txt
│   ├── nav.xhtml
│   └── [book content files]
├── SOURCE/                  # the book's source (non-manifest data files)
│   ├── README.txt           # generated on every package; says what the folder is
│   ├── settings.json        # editor configuration
│   ├── text/                # plain-text chapters
│   ├── scripts/             # transform scripts
│   └── extensions/          # extensions the book uses
└── SEED.html                # the editor application (optional, non-manifest)
```

Unzipping the book shows the source directly. Books packaged before this layout carry the same tree inside a `SEED.zip` (or older, `SOURCE.zip`) at the root; SEED.html still imports those.

### Key Components

1. **SOURCE/** - The workspace's `SOURCE/` tree, file for file: plain-text chapters, transform scripts, settings, extensions, and any data plugins keep. Track-changes base snapshots (`SOURCE/main/<path>`) travel as a diff (`<path>.patch`) when that is smaller, and are rebuilt on import. Files SEED.html would refuse on import (`.DS_Store`, `Thumbs.db`, reserved Windows names) are left out.
2. **SOURCE/README.txt** - Written fresh on every package, in English, listing the parts of the source this book has. It is never kept in the workspace: import skips it, and a workspace file of that name (in any case) is not packaged.
3. **SEED.html** - The complete single-file editor application. Embedding it is opt-in per project (Project Settings → "Add SEED.html to package").

A plain export ("without SEED") leaves out `SOURCE/`, the README and the link.

#### The source link

The package document points to the README with a linked resource in its metadata ([EPUB 3.3 §5.5.6](https://www.w3.org/TR/epub-33/#sec-link-elem)), so the source can be found from the OPF:

```xml
<package … prefix="… seedhtml: https://readitinabook.com/vocab/#">
  <metadata …>
    …
    <link rel="seedhtml:source" href="../SOURCE/README.txt" media-type="text/plain"/>
```

The `href` is relative to the package document. The link is added as the OPF goes into the package and removed on import, so the stored OPF never carries it. EPUB 2 packages get no link. `seedhtml:` is SEED.html's own vocabulary, defined at https://readitinabook.com/vocab/.

#### Manifest treatment

`SOURCE/` and SEED.html are **non-publication data files** and are intentionally **not** listed in the OPF manifest; do not add them. EPUB 3.3 lets files sit anywhere in the container except `META-INF/`, which is reserved for the OCF files ([§4.2.2](https://www.w3.org/TR/epub-33/#sec-container-file-and-dir-structure), [§4.2.6](https://www.w3.org/TR/epub-33/#sec-container-metainf)); the manifest lists only publication resources, and a linked resource must not be in it.

Validation: reading systems ignore undeclared container files. Java EPUBCheck reports each undeclared file as `OPF-003`, whose severity is _usage_, shown only when usage reports are asked for; the README, named by the link, counts as declared. The bundled checker (`@likecoin/epubcheck-ts`) emits nothing for them. Source filenames are visible to EPUBCheck's filename checks (`PKG-009` characters, `PKG-010` spaces), which they were not inside an archive.

Why not a nested archive: a ZIP stored inside the EPUB puts a second end-of-central-directory record near the end of the file, and KOReader's crengine takes the earlier one and cannot open the book. For the same reason packaging deflates any `.zip` file a book contains.

## Extraction Instructions

Create a new Spine Item with instructions like this:

```text
EXTRACTING THE SEED.html EDITOR
===============================

This EPUB contains SEED.html, a browser-based editor that can modify this book.

To extract and use the editor:

METHOD 1 - Manual Extraction
----------------------------
1. Make a copy of this EPUB file
2. Change the file extension from .epub to .zip
3. Extract the ZIP file to a folder
4. Find SEED.html at the root of the extracted folder
5. Copy SEED.html to your preferred location

USING THE EDITOR
----------------
1. Open SEED.html in a modern web browser
2. The editor works completely offline
3. Import this EPUB to begin editing
4. Export your changes as a new EPUB

SYSTEM REQUIREMENTS
-------------------
- Chrome/Edge 119+, Firefox 119+, or Safari 17+
- No installation required
- All editing happens in your browser
```
