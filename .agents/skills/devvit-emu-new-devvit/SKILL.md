---
name: devvit-emu-new-devvit
description: For devvit-emu's own maintainers. Use when a new @devvit/web release or next build is out, when the nightly workflow fails on Devvit's latest or next, when a project warns that devvit-emu isn't tested with its Devvit, or before raising TESTED_DEVVIT. Covers testing devvit-emu on it, diffing it against the release before, finding what the emulator leans on that changed, asking Reddit what's unclear, logging what was checked, moving the repository and the probe to it, and claiming the new version. Also which Devvits devvit-emu claims and why so few, and what to do where the emulator has to answer two Devvits differently.
metadata:
  internal: true
---

# A new Devvit

The emulator leans on parts of Devvit that aren't public: the services the SDK asks the platform for, the headers
its server reads, the script Reddit puts in a page, how `devvit.json` is parsed, and the bridge between Reddit and
an app's server. Any release can change one. This is how to find out what a release changed, and what to do about it.

You hear about one from the nightly workflow (`.github/workflows/test.yml`, the `upstream` job, on `latest` and
`next`), from someone's project warning `devvit-emu is tested with …`, or from Devvit's own announcement. `next` is
Devvit's build of what it will release, so a failure there is notice, not yet breakage.

Passing tests aren't the end of it: they only call what the fixtures call. On the first `next` this was tried on,
all 580 passed while the SDK had begun calling a service the emulator doesn't answer. Do every step.

Which Devvits devvit-emu claims (two minors), and what's done where two Devvits have to be answered differently, is
in [references/versions.md](references/versions.md). Read it before step 4 and step 7.

## 0. Where to start

[references/checked.md](references/checked.md) is every release looked at, newest first, each line of it **done**,
**nothing** or **open**. Read its newest entry and its open items first, then see what's come since:

```bash
npm view @devvit/web dist-tags
```

```bash
npm view @devvit/web time --json | node -e 'const t=JSON.parse(require("fs").readFileSync(0,"utf8"));for (const [v,d] of Object.entries(t)) if (/^\d+\.\d+\.\d+$/.test(v)) console.log(v, d.slice(0,10))' | tail -8
```

A version can be skipped (there's no 0.15.5). Check each release after the newest in the log, against the release
before it, and then `next` against the newest release.

**When it's the nightly that failed**, read what failed before anything else. Which job says which Devvit:

```bash
gh run list --workflow test.yml --limit 5
```

```bash
gh run view <run id> --log-failed | grep -E "✖|isn't emulated yet|Error:" | head -60
```

"the Reddit call `<Service>.<Method>` isn't emulated yet" names the call the SDK has begun making, and most of the
failures are usually that one call, seen from every test that reaches it. On 17 December 2026, 23 failures were all
`Subreddits.UpdateSubredditSettings`. Step 2's diff then says what the SDK sends in it.

**Check a release even when its `next` was checked.** A `next` is a snapshot, and the release cut from it can differ:
`rpc Decide` was in a `next` after 0.15.6, then not in 0.15.7, then back in the `next` after it.

## 1. Run the tests on it

Swap it in here and in the probe. The probe has `node_modules` of its own once anything has been recorded, and they
shadow this repository's, so the probe's tests, which hold the emulator to most of Reddit's records, would go on
testing the old release.

```bash
npm install --no-save @devvit/web@next @devvit/blob@next
```

```bash
(cd probe && npm install --no-save devvit@next @devvit/web@next @devvit/blob@next)
```

Swap every package that's pinned, in both places. The probe pins the `devvit` CLI, which pins every `@devvit/*`
package to its own release: leave it out, and the old server stays at the top beside the new one. Notifications,
realtime and external endpoints find the top one, see no request, and nine probe tests fail with "No context found".
That message after a swap means two Devvit servers, not a change in Devvit. Each place should name one version:

```bash
npm ls @devvit/server | grep -o "server@[^ ]*" | sort -u
```

```bash
(cd probe && npm ls @devvit/server | grep -o "server@[^ ]*" | sort -u)
```

Then the suite, which takes some ten minutes. Run it in the background and read the diff meanwhile:

```bash
npm test
```

A fix is held to both Devvits, the swapped one and the lockfile's: run the suite on the swapped one, put the
lockfile's back (below, "Put it back"), and run it again. While a fix is being worked on, the files that failed are
enough, `node --test test/<file>.test.ts`; the whole suite is for the end.

A failure in a test held to a record (`probe.test.ts`, `redis.test.ts` and the others in AGENTS.md's table) is
either the emulator answering a changed SDK wrongly, or the SDK now asking something differently. A failure in
`sdk.test.ts`, `http.test.ts` or `browser.test.ts` is usually one of the parts in step 3.

`tools/smoke.ts` runs a project on the project's own Devvit, not this repository's, so it tries a release only in a
project that has it installed. Ask before swapping one into somebody's project.

## 2. See what changed

The script beside this file fetches both releases with `npm pack`, unpacks them without installing or running
anything, and prints what the emulator cares about:

```bash
bash .agents/skills/devvit-emu-new-devvit/scripts/diff-devvit.sh 0.15.7 next
```

1. **Services the SDK reaches**, in one release and not the other. This is the one most likely to need work, and
   the one nothing else shows: in `next` after 0.15.6, `@devvit/server` began calling the `Experiments` service,
   which had been in the protos since 0.15.6 unused, so no `.proto` changed.
2. **`.proto` files that changed**, with each `rpc` added or taken away.
3. **Every other file that changed**, leaving out what's built from another (`.min.js`, `.map`, `.d.ts`). Read
   `devvit-global.js`, `telemetry.js` and the like rather than `scripts/devvit.v1.min.js`, which is them bundled.

It names the folder it unpacked into. Read a change with `diff -u <old>/<package>/package/<file>
<new>/<package>/package/<file>` there.

**Several releases at once**, one after another, in parallel, sharing a folder so each is fetched once. Under
`bash`: zsh doesn't split a list in a `for`, and the loop runs nothing.

```bash
bash -c 'out=$(mktemp -d); prev=; for v in 0.14.0 0.14.1 0.14.2; do [ -n "$prev" ] && bash .agents/skills/devvit-emu-new-devvit/scripts/diff-devvit.sh $prev $v "$out/packs" > "$out/$prev-$v.txt" 2>&1 & prev=$v; done; wait; echo $out'
```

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

## 3. Weigh each line

| Package | What to read | What leans on it here |
| --- | --- | --- |
| `@devvit/protos` | `schema/devvit/plugin/**/*.proto`: every service the SDK can ask the platform for, each `rpc` a call | `src/plugins/`. A call nobody answers throws `notEmulated` from the proxy in `installPlatform` (`src/runtime.ts`). A changed message is a field an answer may need. |
| `@devvit/server`, `reddit`, `redis` and the rest | Which services each `use`s, and what it sends | `src/plugins/`, and `requestMetadataOf` in `src/runtime.ts` |
| `@devvit/server` | How `createServer` wraps the listener, and how `Context` reads the `devvit-*` headers | `captureAppServer` (finds Devvit's wrapper by `@devvit/server/` in the stack), `headersFor` |
| `@devvit/web-view-scripts` | `devvit-global.js` (what the page reads from the context its frame is named with), and what it posts to its host | `bridgeContext` in `src/runtime.ts`, and `ui/src/host.ts`. The emulator serves the project's own `scripts/devvit.v1.min.js` (`src/emulator.ts`), so a project gets the new one without the emulator changing. |
| `@devvit/client` | The effects a page asks for: expanded mode, forms, toasts, navigation, sharing, purchases | `ui/src/host.ts`, and `ui/src/store.ts` for what a `devvitshare` link carries |
| `@devvit/shared-types` | `schemas/config-file.v1`, how `devvit.json` is read | `readAppConfig` in `src/installation.ts`, which loads `parseAppConfigJson` by that path |
| `@devvit/build-pack` | `esbuild/templatizer/fetch-webbit.js` and `payments.js`: which answers from an app's server Reddit takes | `takeAnswer` in `src/triggers.ts`, which follows `fetch-webbit.js` line for line, and `src/installation.ts` for orders |

Most of a diff is nothing, and can be passed over once its name says so:

- **Protos the SDK never reaches**: `dev_portal`, `admin_portal`, `autoscaler`, `orchestrator`, `gateway`,
  `runtime`, `auto_review`, `llm` (no SDK package reaches `LLM`), and the services in `bundle-app-utils.js`
  (`Hello`, `Timer`, `WrapperTypes`), which are for building a bundle.
- **An `rpc` losing its REST options** (`option ... method`, `path`): how Reddit routes the call, not what the SDK
  sends.
- **Telemetry, and `errors.v1.js`**: what a page reports to Reddit. The emulator serves neither, on purpose.
- **Mocks and tests inside a package** (`mocks/`, `tests/utils/`), and `tsconfig.tsbuildinfo`, `*.meta.json`.

What isn't nothing:

- **An `rpc` added to a service the SDK reaches.** Find out whether it's answered:
  `grep -rn "<RpcName>" src/plugins`. Nothing there is a call that throws "isn't emulated yet".
- **A comment in a proto that changes what Reddit takes.** It can be news even when no field changes: in the
  `next` after 0.15.7, `linksandcomments_msg.proto` began to say `text` is used for a `link` as well as `self`.
  Look whether the SDK already passes it on (0.15.7's `Post.submit` spreads `...opts` into the request), because
  then it can be asked of Reddit on the release you have, and an app on it can already do it.
- **A new option on a page's effect** (`navigateTo`, `share`, `requestExpandedMode`): what does the shell do with
  it? And if the page script doesn't hand it to the app, it's for Reddit's own client, which only a page on Reddit
  can show. See step 4.
- **Anything an app can now change that Reddit shows.** The shell shows it, in the place Reddit does (AGENTS.md,
  "What an app can change, the shell shows"), and the playground gets a use for it.

## 4. Do something about it

- **A call the SDK now makes**: answer it in `src/plugins/`. If it can be asked of Reddit, add a case first and
  record it (the `devvit-emu-dev` skill, "Something Reddit does that the emulator doesn't"), so the answer is
  Reddit's and not a guess. Until then, follow Devvit's types and say so in
  `skills/devvit-emu/references/emulated.md`. A call that only a release after the newest claimed one makes is still
  worth answering early, since nothing on an older release asks for it.
- **Something that moved** (a header, a field in the frame's context, a path the emulator loads by name): change the
  emulator to work with every release it claims, the oldest included. The CI matrix runs the first and last of each
  minor, so both are checked. Tell the two apart by what the SDK sends, never by asking which Devvit is installed.
- **Answers that changed in a record**: record again on the new release, and make the emulator answer the new way.
  A record only holds the emulator on the Devvit it was made with: an older client missing a command is let off
  (`heldToReddit` in `test/on-reddit.ts`). Where the new client asks Reddit another way, so Reddit answers the old
  client and the new one differently, keep the old record in `test/fixtures/on-reddit/before-<the new release>/`, as
  [references/versions.md](references/versions.md) says, with the other ways two Devvits come to be answered
  differently.
- **Nothing**: often the case for a patch release. Say so in the log, with what was read.

### Asking Reddit, as it was done

- **One suite on its own** is quicker than all of them, a couple of minutes: `node tools/record.ts --only api`. Add
  the case to `test/cases/<suite>.ts` first. A case's answer is text that reads the same every run, so read it back
  through `shown` and name what's made with `called`.
- **From `next`, before it's released.** The probe takes it as step 1 swaps it in, and the recorder uploads it with
  `next`'s CLI; Reddit already answers its new calls. What's learned is the pre-release's: see
  [references/versions.md](references/versions.md), "A pre-release".
- **One refusal can hide everything.** The first recording of the settings suites from 0.15.9's pre-release had
  every change refused for the same reason, `allowChatPostCreation`, which the cases sent with everything else, so
  nothing was learned of what Reddit takes. A case that sends each thing alone ("each setting sent alone, as it
  already is", in `test/cases/setup.ts`) names every refusal in one recording, and the next recording, without
  them, answers the question. When a recording comes back all one refusal, ask the pieces alone before anything
  else.
- **What Reddit changed on its side shows up too.** A recording for one thing may find answers changed that have
  nothing to do with the release, as modmail did while the settings were recorded: tell it from the SDK's diff, and
  it's every Devvit's ([references/versions.md](references/versions.md)). A failure on Reddit's side, a 500, twice in a row is still to be
  asked again on another day before it's trusted.
- **An answer that changed for the subreddit's sake, not Reddit's**, isn't kept. Recording `api` once found the
  probe's subreddit had lost its banner and icon, which "the subreddit, as it's dressed" showed. The record is meant
  to show a dressed subreddit, so that one answer was put back from git and the person told. Read every "changed"
  the recorder prints, and ask which it is.
- **What only Reddit's own client does** (where a link opens, what a page is handed) needs the probe's page on
  Reddit, and somebody to press it. Give the page a button for it in `probe/src/client/` (the strip along the
  bottom, `moves.js`, says which page is showing and logs what it was handed), and where the SDK doesn't have the
  option yet, make what it would send by hand: the "Link: other" button builds the `devvitshare` link that `next`'s
  `navigateToPost(id, { path })` makes, so it was asked on 0.15.7. Then `node tools/record.ts --page`, which returns
  once the probe is up and leaves it there.
- **The person presses, not you.** Reddit is refused in the built-in browser pane. Say which button (not RUN TEST,
  which takes minutes and sends them notifications, unless it's the page suite you want), and what to read off the
  page afterwards, as exactly as a word in the strip.
- **What Reddit's site lets a person do**, which the probe can't, since it acts as the app: ask the person to look
  (whether the submit form's Link tab has a body box), and to post nothing.

### When the SDK's types are behind Reddit

An app on the release you have can send what its types don't allow yet, and so can a fixture. Where the playground
or a fixture does it, cast through `unknown` (`as unknown as Parameters<typeof reddit.submitPost>[0]`), since a
plain `as` is refused when the types don't overlap, and say which release documents it. A test can say `as any`.

## 5. Log it

Add the release to [references/checked.md](references/checked.md), newest first, as the ones there are: what it was
checked against and when, whether the tests passed here and in the probe, and a line for each change that could
reach the emulator, marked **done** (what changed, and where), **nothing** (why it doesn't reach the emulator) or
**open** (what isn't known, and how to find out). When an open item is settled later, change it where it is.

## 6. Move the repository to it

When `latest` is newer than the lockfile's, move both to it, so the tests and the next recording run on what people
install. Recording writes the Devvit version into each record.

```bash
npm install -D @devvit/web@^0.15.7 @devvit/blob@^0.15.7
```

```bash
(cd probe && npm install -D -E devvit@0.15.7 @devvit/web@0.15.7 @devvit/blob@0.15.7)
```

Then `npm run check`, since the types change too, and the suite. In `.github/workflows/test.yml`, the `devvit`
matrix holds the newest release of each minor: move it to this one.

The playground runs on this repository's `node_modules`, so it has what the lockfile has. Something only a newer
Devvit has shows there once the repository has moved to it, and until then the playground calls it only where it's
there.

## 7. Claim it

When `latest` moves to a new minor and the tests pass on it:

- Raise `through` in `TESTED_DEVVIT` (`src/tested.ts`). Projects on the new minor stop getting the warning, from the emulator and the test platform.
- Add the minor's first release to the `devvit` matrix in `.github/workflows/test.yml`, and keep its newest there as
  releases come.
- Drop the oldest minor, so two are claimed: [references/versions.md](references/versions.md), "Claiming a minor,
  and dropping one", which is more than the range.
- Say both in `CHANGELOG.md`. It's a `minor` release of devvit-emu, since a project on the dropped minor has to
  change: pin the devvit-emu before it, or move up.

## Put it back

Where step 1 swapped a release in and step 6 didn't move to it:

```bash
npm install
```

```bash
(cd probe && npm install)
```

Each puts the lockfile's Devvit back.
