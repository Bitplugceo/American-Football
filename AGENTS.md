# Read this first: the owner's standing rules

These rules are for every person and every model that reviews, audits, fixes or builds anything here.

## Rule 1: a fix for one is a fix for all

There are five engines, and they are one product:

| Engine | Repository |
|---|---|
| Basketball | `Bitplugceo/TheBetCeo-Basketball` |
| Ice hockey | `Bitplugceo/TheBetCeo-Ice-Hockey` |
| American football | `Bitplugceo/TheBetCeo-American-Football` |
| Tennis | `Bitplugceo/TheBetCeo-Tennis` |
| Baseball | `Bitplugceo/TheBetCeo-Baseball` |

This repository is **American football**.

Since 26 December 2026 there is a sixth: **football** (soccer), `Bitplugceo/TheBetCeo-Football`. It belongs to the same product. It has two markets, draw and correct score; its own `CLAUDE.md` says what it does not have.

- Whatever you fix, change or add in one engine, you do in the other five too, as far as they have that part, in the same piece of work. The owner must never have to ask for it.
- Before you say that something is done, look in all six. The same feature has the same name, the same look, the same place and the same behaviour in each.
- **The only exception:** the fix is personal to that engine alone and does not fit the others (a rule of one sport, a market or a data source that only one has). Then say so plainly in your report and in the locked note: which engine, and why it does not fit the rest.
- If you can not reach one of the six repositories, say which one is still open. Do not call the work finished.

## Rule 2: what is fixed stays fixed

- `LOCKED-NOTES.md` lists what was fixed for good. Do not review, reopen or change it. The code carries `LOCKED NOTE #N` at the place.
- Every new fix gets its own note in **each** engine. The numbers are each engine's own and have no gaps: add it to `tools/locked-notes.json`, then run `node tools/locked-notes.mjs --write`.
- Blocks marked `LOCKED INPUT` are changed only when the owner asks for that change in their own words.

## Rule 3: how work is finished

- Commit straight to `main`. A push to `main` deploys the engine.
- Files in `shared/` with the same name in several engines hold the same text. Change all of them, then run `node tools/sync-formula.mjs` to copy them into `index.html`.
- Give each change a test. In this engine a new test must be listed in `.github/workflows/tests.yml`.
- Before a push, run the whole suite, `node tests/locked-notes.test.mjs` and `node tests/locked-inputs.test.mjs`.
- The repositories and their job logs are public: no PIN, key, address or personal data in code, notes, commits or logs.
- Report to the owner in short, plain words, and say honestly what was not done or not tested.
