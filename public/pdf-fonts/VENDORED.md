# Vendored: default PDF fonts

- **What**: Noto Serif (Regular, Bold, Italic, Bold Italic), Noto Sans (the same four) and Noto Sans Mono (Regular, Bold): static, unhinted TrueType. Noto Serif and Noto Sans are version 2.015, Noto Sans Mono 2.014.
- **Upstream**: https://github.com/notofonts/latin-greek-cyrillic, under the SIL Open Font License 1.1 (see `LICENSE`, the upstream `OFL.txt`).
- **Source of these copies**: `notofonts/notofonts.github.io` at `28b15b4` (2024-11-21), `fonts/<Family>/unhinted/ttf/`, taken 2026-12-16 and unchanged.
- **Why here**: every PDF path (the print preview, Save as PDF, the accessible PDF) sets a book in these fonts unless the book names its own print fonts (`process/PDF_DEFAULT_FONTS.md`). They are served from the app, not put in books; the accessible PDF embeds subsets of them.
- **Why TrueType, not WOFF2**: PDFKit's subsetter cannot read WOFF2's transformed glyph table, so the accessible PDF could not embed them.
- **Updating**: replace the files from the same path, keep the file names (`src/lib/pdf/pdf-fonts.ts` and the service worker's precache list name them), and record the new commit here.
