# Vespoli UI distribution

## Install

Use the verified version of either product with its React peer. Each has
its own release history. A GitHub release triggers publication. Confirm
the corresponding npm version and its provenance before updating a pin.

```sh
npm install @susanbdev/ui@next
npm install @susanbdev/state@next
```

The next channel contains release candidates. Stable releases use latest.
Before first registration, use the tested tarball from the release run.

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

## Prepare one product

Choose UI or State in [Publish Vespoli packages](.github/workflows/publish.yml)
on main. Manual dispatch prepares a signed version PR only. The default
auto bump reads commits touching just the selected package since its last
version change. Breaking conventional commit subjects select major, features
select minor and other changes select patch. An active RC increments its
candidate number. Explicit rc starts the next patch candidate, and stable
promotes an existing RC. Generated notes are scoped to the selected product.

Review the PR with the existing protected process. Verify the signed
single-parent release revision and its main push CI. This can be an earlier
commit in protected main history. No second product is changed by the PR.

## Publish and retry

Publish a GitHub release targeting that exact commit. Use the package
directory and manifest version as the tag, for example `ui/v1.0.1-rc.1`
or `state/v0.1.1-rc.1`, and mark RCs as prereleases. Use an authorized
maintainer account. Events created with the workflow token can suppress
downstream runs. Both authorization passes verify the existing organization
rule 27139927 still blocks updates and deletion for all tags without bypass.
When a read-only token cannot see bypass actors, the workflow accepts only
the rule revision last updated at 2026-11-12T17:29:44.372Z, verified with an
empty bypass list. A policy change requires rechecking that evidence.

The published event alone selects a product. The workflow checks the
live release, tag target, source signature, protected history, exact CI,
version-only diff and artifact digests. It rebuilds twice and installs
the tested archive. For registered packages, npm uses GitHub-hosted OIDC
and provenance. Only the publishing job can request an identity token.

Retry from the original Actions run. The registry check compares the exact
version, URL, SHA-512, downloaded bytes, npm signatures, workflow, tag and
source commit. An already verified version succeeds without a second write.
Conflicting bytes or missing provenance block the retry.

### First registration

[npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust) requires an
existing package. An unlisted name produces a `register-` artifact holding
the real tested `package.tgz` and its matching `provenance.json`. GitHub OIDC
signs the npm package URL and SHA-512. The run has prepared a distribution
only. It has not written to the registry.

Use npm 11.19.1 in an isolated owner session with 2FA. Check the SHA-256
against the release job before using the extracted files. Set `selector`
to the matching product directory. For a first RC, the native commands are

```sh
npm publish ./package.tgz --provenance-file=./provenance.json --access public --tag next --ignore-scripts
npm trust github "@susanbdev/$selector" --repo susanbdev/vespoli-ui --file publish.yml --allow-publish
npm trust list "@susanbdev/$selector"
```

Use npm's default tag for a first stable release. No environment binding
or static publishing credential is needed. A newly configured publisher
expires if its first successful OIDC write does not occur within two days.
Rerun the original release after registration for registry verification.
