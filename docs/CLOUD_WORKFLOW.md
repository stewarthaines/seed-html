# Working with cloud sessions

Claude's cloud sessions work on GitHub; Codeberg is the project's home. A branch is written, checked and tried out without the laptop, and is reviewed, merged and released on it.

| Where | What happens there |
| --- | --- |
| Cloud session | Writes the branch, brings in the latest `main`, runs every check, puts it on staging |
| GitHub | Runs the same checks by itself (`.github/workflows/checks.yml`) and records the result against the commit |
| Cloudflare | Builds the `staging` branch to the staging address |
| Laptop | Review of the code, real devices and the seed-bridge, the merge, the release |

## For a cloud session

1. Start from the latest `main`. Push only your own `claude/…` branch and `staging`. Never push `main`, and never merge a pull request: `main` changes on the laptop and goes to both hosts from there.
2. When the work is done, merge the latest `main` into your branch, so that what is checked is what will be merged.
3. Run `npm run validate`, then what it leaves out: `npm run build && npm run check:held-book`, `npm run test:storage` and `npm run test:plugins`. They run side by side when there is the memory for it.
4. Push the branch. GitHub runs the checks again, and the merge waits for its result.
5. Report what changed, what you could not check, and anything a reader or author will notice. Do not bump the version or release.

## Staging

```bash
npm run staging -- claude/some-branch
```

This puts the latest `main` with that branch merged in on the `staging` branch of GitHub, and Cloudflare builds it. Name several branches to try them together, or `main` to go back to `main` alone. Push the branch first. It changes nothing in your checkout, and stops if a branch does not merge cleanly.

There is one staging address and it always shows the last thing put there, so the author's books stay set up in it. A yellow label along the bottom of the page names the branches, the commit and the date. If the label is an old one, the build is still going or the app's offline copy has not caught up: wait, and reload.

- Put something on staging only when the author asks for it, since it replaces what they may be trying.
- The books there are copies, but they are the author's. Say before staging a branch that changes how books are stored.
- `staging` is never merged into anything.

## Merging, on the laptop

1. Fetch the branch from GitHub and review it. Passing checks are not a review: branches have passed them all and still broken a book.
2. See that the checks passed for the branch's last commit: `gh run list --repo stewarthaines/seed-html --commit <full sha>`.
3. See that `main` has not moved since the branch took it in: `git merge-base --is-ancestor main <branch>`. Then the merge has exactly the content that was checked, and validation is not run again. Otherwise `main` is merged into the branch and it is checked afresh.
4. Merge with `--no-ff` on the author's word, and push.

`npm run metrics` stays on the laptop, so its timings compare from one release to the next.

## Setting up

**The laptop.** `origin` is Codeberg and pushes to both hosts; `github` is GitHub alone. The Codeberg repository is private and GitHub is public, so `git push origin <branch>` publishes that branch.

```bash
git remote add github git@github.com:stewarthaines/seed-html.git
git remote set-url --add --push origin ssh://git@codeberg.org/stewarthaines/seed-html.git
git remote set-url --add --push origin git@github.com:stewarthaines/seed-html.git
```

**Codeberg** has no push mirror to GitHub. A mirror makes GitHub an exact copy, which deletes every branch a cloud session has pushed.

**Cloudflare Pages** has a project for staging, apart from `readitinabook`, which takes its builds from the laptop. It must be a Pages project, not a Workers one, because the site uses `functions/`. The dashboard leads to Workers first; the link to Pages is at the bottom of its Create application page.

| Setting | Value |
| --- | --- |
| Repository | `stewarthaines/seed-html` on GitHub |
| Production branch | `staging` |
| Preview branches | None |
| Build command | `npm run build:site` |
| Build output directory | `dist` |
| Environment variable | `NODE_VERSION` = `22` |
