# Vespoli UI distribution and owner checklist

There are two independent decisions. A public source repository can support
provenance. Each npm version still needs release qualification and approval.
Local development and signed private reviews can continue while either is held.

## 1. Approving public source

Use only `susanbdev/vespoli-ui` (repository 1455515324, owner 355701240).
Record the date, reviewer, current protected main SHA, rule and group IDs, and
each result in the private decision record. Keep secret values and signed
download URLs out of receipts. A missing view or insufficient permission is
an unresolved check.

### Exclude private runners before changing visibility

- [ ] **Repository > Settings > Actions > Runners.** Inspect every available
  runner, including offline ones. With its owner, retire or remove every
  direct registration for this repository. Do not delete a shared runner.
- [ ] **Organization > Settings > Actions > Runner groups.** Inspect Default
  and every custom group, including empty groups, matching organization
  policies and scale sets. For groups with private runners, use selected
  repository access excluding this repository. Check broad grants, including
  all private repositories while the source is still private. Disable public
  repository access to private runners. A workflow allowlist alone cannot
  establish exclusion.
- [ ] **Enterprise > Settings > Policies > Actions** and the enterprise runner
  group settings, where applicable. Have the enterprise owner check inherited
  grants to this organization. Remove the repository's effective access at
  the appropriate group boundary. Preserve access for unrelated repositories.
  Confirm any organization policy restricting direct runner registration.
- [ ] Return to the repository runner inventory and independently confirm
  zero accessible private runners, including inherited and offline runners.
  Record the effective scope of each group. All seven jobs currently select
  GitHub-hosted Ubuntu. Passing jobs alone prove only what ran.

### Protect contributions and the disclosure boundary

- [ ] **Settings > Actions > General.** Require approval for all outside
  collaborators' fork runs. Keep the default workflow token read-only.
  Disable sending write tokens or secrets to fork pull requests. Keep actions
  pinned to full commits. Confirm the ordinary PR workflow has no privileged
  trigger, deployment or publish permission. Check organization secret,
  variable, artifact and cache access before exposure.
- [ ] **Settings > Rules > Rulesets** and **Branches**. Check the effective
  branch rules including inherited rules for `main`. Require a PR, resolved
  discussions, successful `verify`, `performance` and
  `performance (candidate harness)` checks from GitHub Actions. Keep squash
  integration, deletion and force-push protection, existing review counts
  and independent technical review of both revisions. Check **General >
  Pull Requests** for the merge method. Do not add a bypass.
- [ ] Check the current tree, MIT and third-party notices, visible discussion
  attachments, retained Actions logs and artifacts, and the effective Pages
  destination and readers. Confirm private vulnerability reporting under
  **Settings > Security**. Keep the private Pages workflow closed to public
  dispatch. Approving source does not promote a site.
- [ ] Obtain a separate owner decision for visibility. After any approved
  transition, recheck the effective runner access, fork controls, rules,
  environments, private reporting and Pages state before accepting outside
  work. Stop if any control changed.

## 2. Qualifying a distribution

The package selector equals the directory below `packages/`. Preserve
subpaths when moving from the legacy names. Use no registry aliases.
The root, documentation and fixture projects are private. The compiler bundles
the UI style manifest. When UI styles change, qualify the matching compiler
and UI together before authorizing their individual versions.

| Selector | Previous import | Distribution | Environment | Variable prefix |
| --- | --- | --- | --- | --- |
| state | @susanbdev/state | @susanbdev/state | npm-state | STATE |
| ui | vespoli-ui | @susanbdev/ui | npm-ui | UI |
| contracts | @vespoli/contracts | @susanbdev/contracts | npm-contracts | CONTRACTS |
| data | @vespoli/data | @susanbdev/data | npm-data | DATA |
| lifecycle | @vespoli/lifecycle | @susanbdev/lifecycle | npm-lifecycle | LIFECYCLE |
| styled | @vespoli/styled | @susanbdev/styled | npm-styled | STYLED |
| styled-compiler | @vespoli/styled-compiler | @susanbdev/styled-compiler | npm-styled-compiler | STYLED_COMPILER |

For example, migrate `vespoli-ui/Button` to `@susanbdev/ui/Button` and
`@vespoli/styled-compiler/vite` to `@susanbdev/styled-compiler/vite`.
Use `npm ci --ignore-scripts`, `npm run build` and
`node scripts/check-consumers.mjs` under the locked toolchain. For
reproduction use a private outer directory with ordinary Git file modes
inside (umask 0022). npm archives record those modes. Compare all seven
SHA-256 values against an independent build and the exact CI job.

For stable UI acceptance, keep the [retained comparison](packages/docs/src/benchmarks/README.md)
separate from fresh results. Preserve raw trials from `npm run bench:canvas -- --headed`
on an idle Chromium host with measured worker clock headroom above 60 Hz.
Each pair uses one warmup and ten 120 ms transitions per side. Require at
least 60 worker draws/s, one mount, zero React update commits and pixel
readback. Report baseline, drops and all failures. Never normalize by the
baseline. Physical frame presentation needs separate instrumentation.
The [ten recorded trials](bench/canvas-trials.json) include the empty clock,
warmups and every measured transition. Two of five foreground trials and
zero of five headless trials reached the draw threshold. Stable canvas
acceptance remains open.
Track native assistive-technology interaction, human screen-reader speech
and authorized hosted-edge checks separately. An automated accessibility
score or local workerd run cannot supply the latter evidence.

### Owner controls for each selected package

- [ ] Confirm npm account recovery, 2FA, registration eligibility, package
  write access and Trusted Publishing rights. Namespace ownership alone
  cannot grant all these permissions. If a first registration needs owner
  action, obtain a provenance-compatible decision before proceeding.
- [ ] In the organization, require tag creation protection for precisely
  `refs/tags/<selector>/v*` with no exclusions and only the
  `OrganizationAdmin` always exception. Separately prevent update and deletion
  with no bypass actors. The creation rule must contain only the creation
  restriction. Keep both rules active and scoped to this repository.
  Permit the `chore/release/<selector>-vX.Y.Z` preparation branch.
- [ ] In **Settings > Environments** preconfigure the matching environment
  with independent required review, prevent self-review, disable admin bypass
  and permit only the explicit branch `main`. Under **Actions > Variables**
  set the public OpenPGP certificate and fingerprint as `<PREFIX>_SIGNER_PUBLIC_KEY`
  and `<PREFIX>_SIGNER_FINGERPRINT`. Leave `<PREFIX>_PUBLICATION_ENABLED` off.
- [ ] Bind each npm Trusted Publisher to GitHub Actions, owner `susanbdev`,
  repository `vespoli-ui`, file `publish-state.yml`, its exact environment
  and Allow Publish. The filename stays fixed for State compatibility.
  Time setup for the two-day initial binding window. Require GitHub-hosted
  OIDC and npm provenance. Do not create static npm credentials.

### One workflow, one selected package per run

Use the [manual workflow](.github/workflows/publish-state.yml) on protected
main. Choose the same package for all three operations. The selector defaults
to State. A second package requires its own release decision.

1. After authorization, `prepare` creates the version and changelog branch.
   If Actions cannot open the PR, have the owner open it from that branch.
   Keep workflow approval requirements intact and confirm all checks ran. Only
   the selected workspace version may also change in the root lockfile.
   State is independently built and has no workspace lock entry. Current
   manifest versions identify development builds. Registry status is separate.
2. Review the exact pair, merge through protection and verify push CI.
   With separate signing authority, follow the [signed tag procedure](packages/state/README.md#run-a-release)
   using the selected directory for the rules snapshot and tag prefix, its
   package name in the annotation and its authorized signer. Keep the tag
   immutable. Never use a State tag or proof for another selector.
3. Run `verify` with the signed version and exact push run ID. Check the
   reproduced archive, installed consumers, SHA-256 and SHA-512 integrity.
   Keep main at the signed commit. Verification grants no publication right.
4. Only with explicit final approval, enable the selected switch, dispatch
   `publish` with identical inputs and obtain independent environment review.
   Verify registry bytes, npm signatures and provenance for the same
   repository, workflow, package and commit. Record the receipt and return
   the switch to disabled through its owner.
