# Governance status

## Update 2026-12-22

On explicit owner confirmation, required approving reviews on main changed from 1 to 0 because the owner is the only collaborator and cannot approve their own PR. Re-read through the GitHub API after the change: `verify` and `database` required, strict up-to-date checks, stale-review dismissal, admin enforcement and resolved conversations remain on; force-push and deletion remain disallowed. Consequence: a PR can merge without a second person reviewing it, so CI and owner authorization are the remaining gates. Restore the count to 1 when an independent reviewer is available.

The section below is the 2026-11-23 record; its one-approval statements are superseded.

## Record 2026-11-23

M1.0 remotely confirmed at fda899348c0740242c67ad46307c1232b9fdd598, main and v1.0.0. Governance is an unmerged development change, carried into M1.1 integration.

GitHub API successfully configured main protection: required checks `verify` and `database`, strict up-to-date checks, one approving review, stale approvals dismissed, admin enforcement enabled, resolved conversations required, force-push/deletions disallowed. This is actual API-confirmed enforcement, not only documentation. No main updates after establishing protection.

The repository owner is also the PR author for token-created PRs; GitHub will not count the author's self-approval. A separate authorized reviewer may be necessary to satisfy the configured approval requirement. Agent will not weaken protection or bypass it without explicit owner direction.

CI/PR template and workflow docs exist on the development line. CI execution status is reported only after GitHub runs; local checks are not passed off as hosted CI.

VERSION is authoritative; `pnpm version:sync` updates root/mobile manifests and `pnpm version:check` detects drift. `app.config.ts` derives Expo numeric version plus milestone/dev/SHA metadata from VERSION and Git, and uses unknown for source archives without Git. No manually fabricated SHA. A new bundle/config evaluation is required after a new commit to refresh build metadata.

Web verification showed Expo Constants did not expose the dynamic extra build field in this configuration. `scripts/build-metadata.mjs` therefore derives a Git-ignored JSON bundle input from the same VERSION/Git sources. Root typecheck/UI/build scripts and mobile start/web/build commands generate it before use; Settings reads that bundled metadata consistently on Web and native. Generated build.json is not committed. CI checks PRs and main pushes; feature push + PR duplicate runs were removed.
