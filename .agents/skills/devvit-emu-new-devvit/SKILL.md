---
name: devvit-emu-new-devvit
description: For devvit-emu's own maintainers. Use when a new @devvit/web release or next build is out, when the nightly workflow fails on Devvit's latest or next, when a project warns that devvit-emu isn't tested with its Devvit, or before raising TESTED_DEVVIT. Covers testing devvit-emu on it, diffing it against the release before, finding what the emulator leans on that changed, and claiming the new version.
metadata:
  internal: true
---

# A new Devvit

The emulator leans on parts of Devvit that aren't public: the services the SDK asks the platform for, the headers
its server reads, the script Reddit puts in a page, how `devvit.json` is parsed, and the bridge between Reddit and
an app's server. Any release can change one. This is how to find out what a release changed, and what to do about it.

You hear about one from the nightly workflow (`.github/workflows/test.yml`, the `upstream` job, on `latest` and
`next`), from someone's project warning `devvit-emu is tested with …`, or from Devvit's own announcement. `next` is
Devvit's build of what it will release, so a failure there is notice, not yet breakage. `npm view @devvit/web
dist-tags` says what `latest` and `next` are now.

Every release looked at so far is in [references/checked.md](references/checked.md), newest first, with what it
needed of the emulator, "nothing" included. Start from the newest one there, and add each release you check.

Do all four steps. Passing tests aren't the end of it: they only call what the fixtures call, and on the first
`next` this was tried on, all 580 passed while the SDK had begun calling a service the emulator doesn't answer.

## 1. Run the tests on it

The tests use the `@devvit/web` in this repository's `node_modules`, so swapping it there is most of it. Blob
storage has to be the same release, or it brings a second copy of Devvit's server with it. The probe has
`node_modules` of its own once anything has been recorded, and there it shadows the swap: the probe's tests, which
hold the emulator to most of Reddit's records, would go on testing the old release. Swap it there too, all three
packages it pins: the `devvit` CLI pins every `@devvit/*` package to its own release, so swapping `@devvit/web` alone
leaves the old server at the top beside the new one, and notifications, realtime and external endpoints, which find
the top one, see no request ("No context found"). `npm ls @devvit/server` there should name one version. CI has no
`probe/node_modules`, so it doesn't meet this.

```bash
npm install --no-save @devvit/web@next @devvit/blob@next
```

```bash
(cd probe && npm install --no-save devvit@next @devvit/web@next @devvit/blob@next)
```

```bash
npm test
```

A failure in a test held to a record (`probe.test.ts`, `redis.test.ts` and the others in AGENTS.md's table) is
either the emulator answering a changed SDK wrongly, or the SDK now asking something differently. A failure in
`sdk.test.ts`, `http.test.ts` or `browser.test.ts` is usually one of the parts in step 3.

`tools/smoke.ts` runs a project on the project's own Devvit, not this repository's, so it tries a release only in a
project that has it installed. Ask before swapping one into somebody's project.

## 2. See what changed

What npm has is what people install, so start there. The script beside this file fetches both releases with
`npm pack`, unpacks them without installing or running anything, and prints what the emulator cares about:

```bash
bash .agents/skills/devvit-emu-new-devvit/scripts/diff-devvit.sh 0.15.6 next
```

1. **Services the SDK reaches**, in one release and not the other. This is the one most likely to need work, and
   the one nothing else shows: in `next` after 0.15.6, `@devvit/server` began calling the `Experiments` service,
   which had been in the protos since 0.15.6 unused, so no `.proto` changed.
2. **`.proto` files that changed**, with each `rpc` added or taken away.
3. **Every other file that changed**, leaving out what's built from another (`.min.js`, `.map`, `.d.ts`). Read
   `devvit-global.js`, `telemetry.js` and the like rather than `scripts/devvit.v1.min.js`, which is them bundled.

It names the folder it unpacked into. Read a change with `diff -u <old>/<package>/package/<file>
<new>/<package>/package/<file>` there.

**The source is on GitHub**, in [reddit/devvit](https://github.com/reddit/devvit), as TypeScript under
`packages/<name>/src`, which reads better than what npm has. A release's commit is the one where
`packages/web/package.json` took its version:

```bash
gh api "repos/reddit/devvit/commits?path=packages/web/package.json&per_page=10" --jq '.[].sha' | while read sha; do echo "$sha $(gh api "repos/reddit/devvit/contents/packages/web/package.json?ref=$sha" --jq .content | base64 -d | grep '"version"')"; done
```

Then `gh api repos/reddit/devvit/compare/<that commit>...main --jq '.files[] | "\(.status) \(.filename)"'` is
roughly what `next` changed, and `/compare/<one release>...<another>` what a release did. Use it to read, and npm to
know:

- **Its history says nothing.** Every commit is "Project import generated by Copybara", copied from Reddit's own
  monorepo. There are no tags or releases, and the hash in a `next` version is the monorepo's, not one of these.
- **The protos aren't there**, only in npm's `@devvit/protos`.
- **The source at a release's commit isn't always what was published.** At the commit that made 0.15.6,
  `errors.v1.ts` already held a Sentry client. The 0.15.6 on npm has a stub there, and the client arrived in `next`.

## 3. What each part touches here

| Package | What to read | What leans on it here |
| --- | --- | --- |
| `@devvit/protos` | `schema/devvit/plugin/**/*.proto`: every service the SDK can ask the platform for, each `rpc` a call | `src/plugins/`. A call nobody answers throws `notEmulated` from the proxy in `installPlatform` (`src/runtime.ts`). A changed message is a field an answer may need. |
| `@devvit/server`, `reddit`, `redis` and the rest | Which services each `use`s, and what it sends | `src/plugins/`, and `requestMetadataOf` in `src/runtime.ts` |
| `@devvit/server` | How `createServer` wraps the listener, and how `Context` reads the `devvit-*` headers | `captureAppServer` (finds Devvit's wrapper by `@devvit/server/` in the stack), `headersFor` |
| `@devvit/web-view-scripts` | `devvit-global.js` (what the page reads from the context its frame is named with), and what it posts to its host | `bridgeContext` in `src/runtime.ts`, and `ui/src/host.ts`. The emulator serves the project's own `scripts/devvit.v1.min.js` (`src/emulator.ts`), so a project gets the new one without the emulator changing. |
| `@devvit/client` | The effects a page asks for: expanded mode, forms, toasts, navigation, purchases | `ui/src/host.ts` |
| `@devvit/shared-types` | `schemas/config-file.v1`, how `devvit.json` is read | `readAppConfig` in `src/installation.ts`, which loads `parseAppConfigJson` by that path |
| `@devvit/build-pack` | `esbuild/templatizer/fetch-webbit.js` and `payments.js`: which answers from an app's server Reddit takes | `takeAnswer` in `src/triggers.ts`, which follows `fetch-webbit.js` line for line, and `src/installation.ts` for orders |

What each release came to is in [references/checked.md](references/checked.md), as a guide to weighing each line.

## 4. Do something about it

- **A call the SDK now makes**: answer it in `src/plugins/`. If it can be asked of Reddit, add a case first and
  record it (the `devvit-emu-dev` skill, "Something Reddit does that the emulator doesn't"), so the answer is
  Reddit's and not a guess. Until then, follow Devvit's types and say so in
  `skills/devvit-emu/references/emulated.md`. A call that only a release after the newest claimed one makes is still
  worth answering early, since nothing on an older release asks for it.
- **Something that moved** (a header, a field in the frame's context, a path the emulator loads by name): change the
  emulator to work with every release it claims, the oldest included. The CI matrix runs the first and last of each
  minor, so both are checked.
- **Answers that changed in a record**: record again on the new release (`npm run record`, which writes the Devvit
  version into each record), and make the emulator answer the new way. A record only holds the emulator on the
  Devvit it was made with: an older client missing a command is let off (`heldToReddit` in `test/on-reddit.ts`).
- **Nothing**: often the case for a patch release. Say so in [references/checked.md](references/checked.md), with what
  was read, so the next look starts from there.

## 5. Claim it

When `latest` moves to a new minor and the tests pass on it:

- Raise `through` in `TESTED_DEVVIT` (`src/emulator.ts`). Projects on the new minor stop getting the startup warning.
- Add the minor's first release to the `devvit` matrix in `.github/workflows/test.yml`, and keep its newest there as
  releases come.
- Say so in `CHANGELOG.md`.

Dropping an old minor is the other way round: raise `from` in `TESTED_DEVVIT`, the `@devvit/web` peer range in
`package.json`, and take it out of the matrix. That's a `minor` release of devvit-emu, since a project has to change
for it.

## Put it back

```bash
npm install
```

```bash
(cd probe && npm install)
```

Each puts the lockfile's Devvit back where step 1 swapped it.
