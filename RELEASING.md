# Vespoli UI distribution

## Install a private candidate

The first proposed distribution is **UI and State**. Each is independent.
Install either archive or both alongside React. The existing seven build
targets stay intact while their public boundaries are under review.

Download the private CI artifact named for the selector and reviewed head.
Use its signed source revision and compare the extracted tarball SHA-256
with the independent release build before installing. For example, with
the two accepted run IDs and their full commit IDs:

```sh
gh run download "$ui_run" -R susanbdev/vespoli-ui -n "ui-$ui_sha" -D candidate
gh run download "$state_run" -R susanbdev/vespoli-ui -n "state-$state_sha" -D candidate
shasum -a 256 candidate/*.tgz
npm install --ignore-scripts ./candidate/susanbdev-ui-1.0.1-rc.1.tgz ./candidate/susanbdev-state-0.1.1-rc.1.tgz
```

Private CI retains the tested files for 14 days. This path requires no
registry account or tag. The artifacts are for evaluation. Official release
archives are always rebuilt and verified on the promoted commit.

## Public surface under review

| Current target | Existing functionality | Proposed distribution |
| --- | --- | --- |
| @susanbdev/ui | Native React primitives, CSS, SCSS, tokens, fonts, accessibility, transitions, canvas | Publish UI first. Preserve component and asset subpaths. |
| @susanbdev/state | Scoped stores, selectors, SSR, atomic indexed records, readonly snapshots | Publish State independently. Preserve the optional records entry. |
| @susanbdev/data | Typed fetch, retry, cancellation, validation hooks, queries, mutations, pagination, SSR | Keep the transport independent in a future API client. Isolate React and TanStack Query in optional adapters. |
| @susanbdev/contracts | Schema and endpoint descriptions, validators, OpenAPI and generated bindings | Share a schema and validation entry with the client. Keep generation, AJV, formats, esbuild and optional type generation in build tooling. |
| @susanbdev/lifecycle | Timers, operation outcomes, paint, motion and render measurements | Keep UI hooks with UI. Use generic timing as a basis for observability. |
| @susanbdev/styled | Tokens, presets, style tags and global styles | Offer an optional UI subpath with static extraction. Preserve ordinary CSS use without a compiler. |
| @susanbdev/styled-compiler | TypeScript extraction, Rust CSS and font tools, Vite and esbuild integrations | Keep an optional build-time compiler. Version its UI manifest compatibility explicitly. |

There are no package-to-package install edges or ordinary runtime dependencies
between these seven manifests. Both proposed products need only the React
peer (UI 18.3 or 19, State 18 or 19). For the existing tooling, test the
compiler against the matching UI and styled sources because it embeds UI
metadata and carries styled declarations. This is a build relationship.
The other five names have no publication order requirement and remain held.

Consolidate duplicate endpoint and validator shapes before moving client
imports. Preserve the query cache adapter. Avoid charging a transport user
for its React peers or a validator user for code generation. Browser routing,
authentication, trace propagation, logging and exporters remain separate
product gaps. HTTP route descriptions and credential callbacks cover only
part of those needs. Changing entry points, peer requirements, static
extraction imports or generated bindings would require a migration and
consumer tests. No alias or package move is implied by this proposal.

## Public source and independent promotion

Use the canonical repository only. Its owner must separately approve public
visibility. The infrastructure owner prepares effective access through
Bootstrap, including direct, inherited, offline and scale-set runner access.
Require zero access to private runners, isolated fork contributions with
read-only tokens and no secrets, and preserved check, review, discussion,
deletion and force-push protections. A missing administrative view leaves
that control unresolved. Preserve MIT and third-party notices, review
externally visible attachments, logs and artifacts, and keep private Pages
and publication disabled. Recheck effective controls after any transition.

Use independent review and signing on the protected shadow. Promote the
exact accepted single-parent object by authorized fast-forward. A squash-only
main rule needs owner reconciliation before promotion. Never substitute a
fresh merge commit, force push or bypass. Check the successful main push CI
on the resulting SHA. Keep the release at the tip through verification and
publication, so complete one package before promoting the next.

## Consumer and stable qualification

With Node 24 and the locked Rust toolchain, use ordinary Git file modes
(umask 0022) in a private directory. Run the following from a clean checkout.

```sh
npm ci --ignore-scripts
npm run build
node scripts/check-consumers.mjs
node scripts/check-consumers.mjs --core "$ui_tgz" "$state_tgz"
```

The first consumer run installs all seven packages, including the compiler.
The second uses two reviewed archive paths and restricts the dependency
lock to React, its renderer, types and TypeScript. Both exercise React 18
and 19, subpaths, strict declarations, rendering and tree shaking. After
publication, verify registry bytes, signatures and provenance first, then
repeat with those downloaded archives and confirm exact registry installs.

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

## Release authorization

Use [one workflow](.github/workflows/publish-state.yml). Select a directory
name. The environment is `npm-<selector>` and the variable prefix is the
uppercase selector with hyphens replaced by underscores. The existing
filename is part of the trusted identity.

1. Prepare a signed private PR with one bump and release notes. The first
   rc advances the development patch to rc.1, then increments the RC
   number. Each RC uses the npm tag next. Only an explicit stable bump
   removes the suffix. Ordinary stable patch, minor and major bumps keep
   npm's default protections. A PR may use an ordinary branch name. A
   reserved release name must match its content. Change only version,
   changelog and the workspace lock version where applicable.
2. After protected promotion and separate release-tag authorization, the
   signer captures the active rules and signs the exact version and proof.
   Protect `refs/tags/<selector>/v*` with organization creation restricted
   to OrganizationAdmin and a separate immutable update and deletion rule
   without bypass. Keep the matching signer certificate and fingerprint
   pinned under the selector's SIGNER_PUBLIC_KEY and SIGNER_FINGERPRINT.
   The selected environment requires independent approval, no self-review
   or administrator bypass and only the explicit main branch.
   With the promoted SHA, exact version and authorized signer, the State
   tag procedure generalizes to each approved selector. Run only with
   explicit authorization to create the immutable tag.

   ```sh
   proof=$(node scripts/release/check-rules.mjs snapshot susanbdev/vespoli-ui 1455515324 355701240 "$selector") &&
   git -c gpg.format=openpgp tag -s -u "$signer_fingerprint" \
     -m "@susanbdev/$selector $version" -m "$proof" "$selector/v$version" "$release_sha" &&
   git push origin "refs/tags/$selector/v$version"
   ```

3. Keep `<PREFIX>_PUBLICATION_ENABLED` disabled until owner approval.
   Both `verify` and `publish` validate the signed version, protected main,
   tag, rules, exact push CI and reproducible archive. The workflow selects
   a unique successful push or validates an explicitly supplied run ID.
   A separate `verify` run is optional. Only `publish` checks the live
   source and environment policy, requires independent environment approval,
   checks the registry before writing and verifies integrity and provenance
   afterward. Return the selected switch to disabled after the release.

### Initial registration

[npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust) requires
an existing package, write access and account 2FA. For a new name
[staging](https://docs.npmjs.com/staged-publishing) creates a public
placeholder. This project excludes that path. The native first write
would publish the actual approved archive with public access and the
`next` tag. [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish#provenance-file)
accepts a matching, verifiable provenance bundle via `--provenance-file`.
Registry authorization remains a separate requirement. The owner would
need to approve the first-write authentication path and obtain the bundle
from the approved public workflow for those exact bytes. The current
workflow uses OIDC directly and has no credential fallback. Keep the first
write blocked until both authorization and provenance can be satisfied.

Preview the native mapping offline. Only create the binding for an existing
package once its next approved OIDC release is imminent. The first successful
publish must follow binding within two days. Use the exact selector and
verify the result with `npm trust list`. Keep static credentials out of CI.

```sh
npm trust github "@susanbdev/$selector" --repo susanbdev/vespoli-ui \
  --file publish-state.yml --env "npm-$selector" --allow-publish --dry-run --offline
```
