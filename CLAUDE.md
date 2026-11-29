# Machloket

Machloket (מחלוקת, "discord") is a Discord-like web client for [Spacebar](https://spacebar.chat) instances — a fork of **Fermo** (AGPL-3.0, vanilla TypeScript + Vite), forked at `371e601`.

## Hard constraints

- **Never contribute upstream.** Fermo's README asks that no AI-assisted work touch its repo: no PRs, issues or contact with its maintainer from here. `upstream` (`https://git.sovrahi.com/oh64/Fermo.git`) is fetch-only; its push URL is disabled on purpose. Agent fetch tools get a Cloudflare 403 there; plain `git`/`curl` work.
- **Licence:** keep the AGPL notices (`LICENSE`, author credits).
- **Donor code** may come from Fuzzy (AGPL-3.0; the look-and-feel reference), Flicker (GPL-3.0), Lucide (ISC; the vendored icon set — `src/webpage/public/icons/LUCIDE-LICENSE`), Fluxer (AGPL-3.0, fluxerapp/fluxer) and Stoat (Lila 10-25: reference with attribution; check Stoat's licence file at first donor use). Refactor donor code freely.
- **Parity bar:** someone switching from Discord should have "minimal headache": same layout, interaction patterns and shortcuts. Decompiling Discord's client is out.
- **Server-side questions** (Web Push, instance config, gateway, interaction routes) belong to the server project that hosts the instance, not to this client.

## Commands

Node 24 (LTS), npm (the repo ships `package-lock.json`; don't switch it to pnpm).

| What                               | Command                                                         |
| ---------------------------------- | --------------------------------------------------------------- |
| Install                            | `npm ci`                                                        |
| Format check / fix                 | `npm run format:check` / `npm run format`                       |
| Type check                         | `npm run check`                                                 |
| Tests (headless Chromium)          | `npm test`                                                      |
| e2e type check                     | `npm run check:e2e`                                             |
| e2e (builds, then Playwright)      | `npm run test:e2e`                                              |
| Production build → `dist/webpage/` | `npm run build`                                                 |
| Dev server                         | `npx vite --port 8080` (add `--host 0.0.0.0` for other devices) |

- **The gate before every commit:** `npm run format:check && npm run check && npm test && npm run build` (CI checks the format too; `npm run format` fixes it, and `.prettierignore` keeps the translatewiki locale files in their own layout). Every unit also runs the e2e tier (`npm run check:e2e && npm run test:e2e`) — it builds first, so it never green-lights code the tests did not see; CI's gate job runs the tier on every PR too. Its harness (e2e/fixtures.ts + e2e/mock/) fails any spec whose page makes an off-origin request or a same-origin request the mock doesn't answer; `PW_REUSE_SERVER=1` opts into reusing a running preview server. `E2E_SHOTS=1` opts into the documentation-capture spec (`e2e/ux-shots.spec.ts`, shot PNGs into git-ignored `docs/local/`) when running Playwright directly; the tier always skips it. The screenshot pins run through `pinShot` (e2e/fixtures.ts) and only fire locally — the committed baselines are Deck-local (font rendering), so `CI=1` (or the CI runner) skips them with a report annotation while the DOM asserts still run.
- **Real-server tier (opt-in, local):** `MACHLOKET_SERVER_HARNESS=<instance harness file of a built server checkout> npm run test:e2e:real` runs `e2e-real/` against a throwaway instance that harness boots (needs podman; each spec registers its own accounts). Use it where the server's own rule decides the outcome; everything else belongs in the mock tier. The specs stay out of CI and the commit gate because the server repo is private, though `check:e2e` type-checks them. Never commit a path into, or a copy of, the harness. It shares `dist/` with the mock tier, so don't run the two at once.
- Tests are Vitest in browser mode (`vite.config.js` → `test`). The app's modules import each other in cycles that only evaluate correctly under native browser ESM; Vitest's default module runner (tried with happy-dom) fails at import. A test imports `./localuser` before anything else, in the entry's order (see `src/webpage/instancePicker.test.ts`). `src/webpage/test/setup.ts` answers instance discovery in memory (`addInstance`, `acceptLogins`); other same-origin requests reach the Vitest server. First run on a new machine: `npx playwright install chromium`.
- The instance list is `src/webpage/public/instances.json`. A git-ignored `docs/local/instances.json`, when present, is merged in at build and dev-serve time with its entries first (they become the default pick; `utils/instanceOverlay.ts`). `{hostname}` in a `url` is replaced with the host serving the client.
- Dev only: `/login?instance=` hits a Vite module-resolution error; use `/login.html?instance=`. Production builds are unaffected.
- The build is Vite (`vite.config.js`), the only pipeline; the pre-Vite one (`build.ts`, the Node server, the Dockerfile) was removed.

## Workflow

- Every change lands by PR, never straight to `main`: branch → push → PR (open it as the owner, not as a draft — `automerge` only fires for those). The `claude-review` job reviews it, and the `automerge` job merges once the review passes and all checks are green. Never merge by hand — a hand merge skips the review gate — except a PR that changes `.github/workflows/claude-code-review.yml`: it gets no review (the action skips itself), so the owner merges it by hand after reading it. (Owner ruling 2026-10-27.) One exception (owner ruling 2026-11-19): a commit touching only `backlog/**` goes straight to `main` after `npx backlog doctor`, with no PR. Everything else still lands by PR. The `main` ruleset lets the repo admin bypass its PR rule for this, and the machine-local `.git/hooks/pre-push` refuses any direct push to `main` whose commits touch a path outside `backlog/`, and any delete or rewrite of `main`. CodeQL skips those backlog-only pushes (`paths-ignore` in `.github/workflows/codeql.yml`); what it scans at all is set by the `paths-ignore` list in `.github/codeql/codeql-config.yml` (test code is left out).
- Every change gets a fresh-context review agent before it's committed. A reviewer that runs the gate does it in a scratch copy of the tree (on disk, `node_modules` symlinked), never in the working tree.
- Before asking for that review, sweep the change's class (grep a second naming variant, include test code), and check what calls the code automatically and what attacker-controlled input reaches it.
- Every behaviour fix lands red-first: write the test, watch it fail on the assertion the fix is about, then fix.
- On the owner's Steam Deck, where `worker-dispatch` is installed, a headless worker launch goes through `worker-dispatch NAME --spec FILE --base origin/main --provision 'npm ci --no-audit --no-fund'`; it does the routing, worktree, spec staging and preflight (`--help`, `--dry-run`).
- Task tracking is the `backlog/` store (`backlog.md` CLI, pinned exact; `SYG_TRACKING_SURFACE=backlog-md` in `.claude/settings.json`): file found work there via the CLI, run `npx backlog doctor` after store edits, and let the CLI own the task-file layout (`backlog/` is prettier-ignored). `docs/local/` (git-ignored) keeps machine-local evidence, session notes, pre-store tracker history and the private tracker for withheld security work; withheld findings never enter `backlog/` — not in task bodies, not in titles, not as hints; hostile-input work splits the same way (crash/display-class hardening is trackable, shared-state write primitives and cross-account risks are private-tracker only). Store line anchors are as-of the migration commit — re-grep the named file at unit time. The tracked `.claude/settings.json` applies to every session in this repo, CI included — treat any future `permissions`/`hooks` entry there as CI-affecting and review it as code.
- Merged-unit agent worktrees under `.claude/worktrees/` are judged by the Deck-side `safe-worktree-clean`; `.claude/worktree-regenerable` lists the artifact paths it may treat as regenerable (see the file — currently npm modules, build output, and vitest/Playwright artifacts; add a new artifact folder there when one appears). `docs/local/` and the generated `src/webpage/translations/*.json` stay out on purpose (per-tree data).
