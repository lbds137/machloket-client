# Versioning and Release Tagging

Machloket stays on `0.x` (`0.MINOR.PATCH`). This policy covers the user-visible app version shown in Settings and the git tags that mark released batches.

## Version scheme

- **`package.json` is the single source of truth.** Its `"version"` field must stay on `0.x` and stay in sync with `package-lock.json` (both the top-level `"version"` and `packages[""].version`).
- **Shown in Settings:** `src/webpage/settings.ts` renders the version in `.settingsBuildInfo` as `Machloket web <version>` (verified by `e2e/settings-nav.spec.ts`).
- **Minor vs. patch bumps:**
  - Bump `MINOR` (`0.x.0`) when completing a batch of user-visible work or a milestone release.
  - Bump `PATCH` (`0.x.y`) for follow-up fixes on an already-released minor.
- **Distinct from build revision:** The per-commit build revision embedded in `/getupdates`, `service.js`, stylesheet cache-busting, and the AGPL source link comes from `VER` / `RAILWAY_GIT_COMMIT_SHA` / `git rev-parse HEAD` — see [docs/hosting.md — Build-time configuration](../hosting.md#build-time-configuration) and [docs/ops/railway-hosting.md](./railway-hosting.md). Routine deploys update that revision automatically without changing `package.json`.

## When to bump

- Only the **PR that completes a batch** bumps `package.json` and `package-lock.json` and includes brief release notes in the PR description.
- Routine mid-batch PRs leave `"version"` untouched.
- Edit the three `"version"` lines directly (preserving tab indentation in `package-lock.json`) rather than running `npm version`, which can reformat unrelated lines or create premature tags.
- `src/webpage/docsConsistency.test.ts` checks that `package.json` stays on `0.x` and matches both `"version"` entries in `package-lock.json`.

## Git tags

- **Start from the first bump (`v0.3.0`):** create annotated `v<version>` tags on `main` starting with `v0.3.0` around the `2027-01-11` public opening.
- **No tags for old versions:** do not create `v0.2.0` or earlier fork tags retroactively.
- **Tag merged `main` only:** never tag a PR branch or draft commit. After `automerge` lands the batch-completing PR on `main`, verify the exact merge commit SHA (so a later backlog push or PR cannot slip under the tag) and tag that commit:

```bash
git fetch origin
git log -5 --oneline origin/main
git tag -a v0.3.0 <merged-sha> -m "Machloket v0.3.0"
git push origin v0.3.0
```

## First release (`0.3.0`) and opening-day merge freeze

`.github/workflows/merge-freeze.yml` holds merges to `main` from `2027-01-10` through `2027-01-12` (`America/New_York`) unless the repository owner adds the `freeze-override` label to their own PR.

- Either land the `0.3.0` bump PR before `2027-01-10`, or merge it with `freeze-override` once approved (if the label is added after `automerge` has already run, re-run `automerge` or merge by hand, since `claude-code-review.yml` does not re-trigger on `labeled`).
- After it merges to `main`, create and push the `v0.3.0` annotated tag on the merged commit SHA using the commands above.
