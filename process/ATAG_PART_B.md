# SEED.html against ATAG 2.0, Part B

First pass, 2026-12-24, SEED.html 0.37.0. A working assessment, not a conformance claim.

[ATAG 2.0](https://www.w3.org/TR/ATAG20/) is W3C's standard for authoring tools. Part B asks whether the tool helps every author make accessible content. Part A asks whether disabled authors can use the tool itself; that is a later goal and nothing here speaks to it.

## Where it stands

SEED.html does not meet Part B at Level A yet. Two Level A criteria are clear misses, and a third is a partial miss:

- **B.2.3.2** The file name is used as a picture's description.
- **B.4.1.1** Accessibility checking is off until the author opens the panel.
- **B.3.1.1** Some problems an author can create are neither checked for nor covered by instructions for checking by hand.

The foundations are sound: structure comes from the plain text, descriptions are editable and survive into the EPUB and the PDF, and there is a working check, a screen reader preview and how-tos for both. The misses are mostly about when the author is asked, not about missing machinery.

## Findings

Items 1 to 4 were reproduced in the 0.37.0 build in a clean browser profile.

1. **The tick shows when nothing has been checked.** A chapter with a skipped heading level showed "✓", labelled "Nothing to fix", until the panel was opened; then it said "1 to fix". The count treats "not checked" as zero (`fixCount` in `PreviewPane.svelte`). The how-to walk-through had already noted this (`docs/user/seed.html-how-to/outline.md`). Changed on branch `reader-panels`: one Reader button that makes no claim, and a panel that says when a check is running or could not run.
2. **The result goes stale.** With the panel closed, "1 to fix" stayed after the text was fixed, and carried over to a newly added chapter that had never been checked. Changed on the same branch: the count clears when the text or chapter changes. A stylesheet edit with the panel closed does not clear it.
3. **A file name passes as a description.** Dropping `IMG_2034.png` inserts `![IMG_2034](…)`. The text is selected so that typing replaces it, but if it is left, the check reports "Nothing to fix". The same default is used when picking from Images and when importing images as chapters (`EditorPane.svelte:405`, `EditorPane.svelte:475`, `ChapterActions.svelte:244`). Importing chapters selects nothing, so nothing prompts the author at all.
4. **An empty description passes too.** In djot and Markdown, `![](…)` becomes `alt=""`, which means "decorative". The check can't tell a decorative picture from a forgotten one, so in these formats it never reports a missing description.
5. **Uncertain results are dropped.** The checker (axe) returns a second list of things a person must judge. The panel discards it; only the agent bridge passes it on (`PreviewPane.svelte`, `runA11yCheck` and `runChecksForAgent`).
6. **Nothing looks at the whole book.** The check covers the open chapter only. Package and send checks the file with EPUBCheck, but nothing in the Share step mentions accessibility.

## Criteria

"Likely" means the code or docs support the answer but it was not tested. Criteria marked (WCAG) are graded against WCAG 2.0 at A, AA or AAA; only Level A was considered.

| Criterion                                | Level | Met?               | Evidence and gaps                                                                                                                                                                                                             |
| ---------------------------------------- | ----- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B.1.1.1 Generated after a session        | A+    | Not applicable     | Nothing is generated once the author stops.                                                                                                                                                                                   |
| B.1.1.2 Generated during a session       | A+    | Not settled        | Starter chapters checked in all nine text formats: no WCAG failures reported. AsciiDoc, Fountain, LaTeX and Org drew one best-practice finding, no level-one heading. Contents page, cover and extension output not assessed. |
| B.1.2.1 Converting between formats       | A+    | Likely             | Headings, lists and language carry into the EPUB and the accessible PDF, which lists what it leaves out. The browser's own Save as PDF was not assessed.                                                                      |
| B.1.2.2 Copy and paste                   | A+    | Yes                | The source is plain text, so the markup travels with it.                                                                                                                                                                      |
| B.1.2.3 Optimising                       | A     | Not settled        | No optimising step was found, but it was not searched for thoroughly.                                                                                                                                                         |
| B.1.2.4 Descriptions preserved           | A     | Yes                | Present in the preview and EPUB markup; in the accessible PDF of the Polyphony Bulletin all 28 figures are labelled.                                                                                                          |
| B.2.1.1 Accessible content possible      | A+    | Likely             | No restriction found that prevents it. Video captions need hand-written markup.                                                                                                                                               |
| B.2.2.1 Accessible option as prominent   | A+    | Likely             | No font menu; a heading mark is the direct way to make a title.                                                                                                                                                               |
| B.2.2.2 Setting accessibility properties | A+    | Likely             | Descriptions, language and accessibility metadata can all be set.                                                                                                                                                             |
| B.2.3.1 Descriptions editable            | A+    | Yes                | They are part of the source line.                                                                                                                                                                                             |
| B.2.3.2 Automatic descriptions           | A     | **No**             | Finding 3. The criterion names file names as unsuitable. It could be argued that a selected placeholder is not a "repair", but importing chapters has no such defence.                                                        |
| B.2.3.3 Descriptions saved for reuse     | AAA   | No                 | A reused picture starts again from its file name.                                                                                                                                                                             |
| B.2.4.1 Accessible templates             | A+    | Likely             | Starter chapters, as B.1.1.2.                                                                                                                                                                                                 |
| B.2.4.2 Template accessibility shown     | AA    | Not settled        | Depends on whether any starter or theme falls short.                                                                                                                                                                          |
| B.2.4.3 Author-made templates            | AA    | Not settled        | Needs a check of what authors can add to the selection.                                                                                                                                                                       |
| B.2.4.4 All templates accessible         | AAA   | Not settled        | As B.2.4.2.                                                                                                                                                                                                                   |
| B.2.5.1 Accessible sample content        | AA    | Not settled        | The sample books have not been assessed.                                                                                                                                                                                      |
| B.2.5.2 Sample accessibility shown       | AA    | Not settled        | As B.2.5.1.                                                                                                                                                                                                                   |
| B.3.1.1 Checking                         | A+    | **Partly**         | axe covers part of WCAG. Instructions for checking by hand would satisfy the rest, but there are none for undescribed pictures, captions or meaning carried by colour alone. Findings 3 and 4.                                |
| B.3.1.2 Help authors decide              | A     | Not applicable yet | Applies once uncertain results are shown (finding 5) or manual checks are added.                                                                                                                                              |
| B.3.1.3 Help authors locate              | A     | Not applicable yet | As B.3.1.2.                                                                                                                                                                                                                   |
| B.3.1.4 Status report                    | AA    | Partly             | A list for one chapter; none for the book.                                                                                                                                                                                    |
| B.3.1.5 Results tied to content          | AA    | Likely             | Problems are outlined in the preview, and clicking one finds it in the text.                                                                                                                                                  |
| B.3.2.1 Repair suggestions               | A+    | Likely             | Each finding links to axe's help page. That page is about HTML, not djot, and needs a connection.                                                                                                                             |
| B.4.1.1 On by default                    | A     | **No**             | Findings 1 and 2. The check runs only while its panel is open.                                                                                                                                                                |
| B.4.1.2 Can be turned back on            | A     | Yes                | The panel can always be reopened.                                                                                                                                                                                             |
| B.4.1.3 Warning when turned off          | AA    | Not applicable     | There is no off setting.                                                                                                                                                                                                      |
| B.4.1.4 As prominent as other checks     | AA    | **No**             | Package and send runs EPUBCheck without being asked; accessibility has no equivalent.                                                                                                                                         |
| B.4.2.1 Examples model good practice     | A+    | Likely             | Pictures in the manuals carry full descriptions, and Add a picture teaches writing one.                                                                                                                                       |
| B.4.2.2 Instructions                     | A     | Yes                | How-tos for finding problems, the screen reader preview and accessibility metadata.                                                                                                                                           |
| B.4.2.3 Tutorial                         | AAA   | No                 | Your first book only mentions checking as a next step.                                                                                                                                                                        |
| B.4.2.4 Index of instructions            | AAA   | No                 | The how-tos have no accessibility index.                                                                                                                                                                                      |

## Suggested order of work

1. **Make the button honest.** Done on branch `reader-panels`. B.4.1.1 is still unmet, because the check still waits to be opened.
2. **Stop using file names as descriptions.** Leave the description empty and ask for it. This depends on item 3, because an empty one currently passes silently.
3. **Tell "decorative" from "not described yet".** This needs a design decision: how an author says a picture is decorative, in every text format.
4. **Check without being asked.** Run the check as the author writes, subject to its effect on preview speed.
5. **Check the whole book before it is shared**, beside the EPUBCheck result.
6. **Show uncertain results** as questions for the author, in plain words.

Items 1 to 4 address the Level A misses, though B.3.1.1 also needs short instructions for what software can't check.

`process/DECISIONS.md` (2026-10-28) declines checks of the app's own on metadata. Item 3 concerns content, not metadata, but it would be the first finding that doesn't come from axe or EPUBCheck, so it needs a decision.

## Still to assess

Contents page and cover, output of each extension, code themes, the sample books, the browser's Save as PDF, and WCAG at Level AA throughout.
