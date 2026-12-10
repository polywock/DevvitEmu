---
name: devvit-emu-dev
description: For working on devvit-emu itself, not for using it in a Devvit project. Use when changing the emulator's code, asking Reddit something with the probe app and recording what it answered (npm run record and its --setup, --across, --blob, --external, --payments and --page recordings), holding the emulator to a record, or emulating a Reddit call it doesn't answer yet. A new Devvit release has a skill of its own, devvit-emu-new-devvit.
metadata:
  internal: true
---

# Working on devvit-emu

[AGENTS.md](../../../AGENTS.md) is the always-loaded part: how the emulator stands in for Reddit, several subreddits,
the layout, the checks, the shell, docs and releasing. This skill has the procedures, which are needed only when
doing them. It's marked `internal`, so `npx skills add` on this repository leaves it out, and it isn't in the npm
package, which ships only `skills/`. So is `devvit-emu-new-devvit`, beside it, for a new Devvit release.

## Where a change goes

| To change | Look in |
| --- | --- |
| What a Reddit API call answers | `src/plugins/reddit*.ts`, by what it's about. A call nobody answers throws `notEmulated` (`src/plugins/reddit.ts`), from the proxy in `installPlatform` (`src/runtime.ts`). The newer services are read through Devvit's own decoding, `DECODED` in `src/runtime.ts`. |
| Redis, blob, media, scheduler, realtime, payments | `src/plugins/redis.ts`, `blob.ts`, `platform.ts`, `payments.ts` |
| What a request on the server is said to be | `headersFor` in `src/runtime.ts`, the `devvit-*` headers Devvit's `Context` reads |
| What a page is told it is | `bridgeContext` in `src/runtime.ts`, the context the shell names each frame with |
| What a page asks of Reddit | `ui/src/host.ts`, which answers the page script's `postMessage`s |
| What somebody does on Reddit, and the rules they're held to | `src/acting.ts`, which the shell's buttons and a seed's `submit`, `comment` and the rest both go through |
| The seed's API, `emu` | `src/seed.ts`, which the emulator and the test platform each give a `Stage` |
| How `devvit.json` is read, permissions, settings, selling | `src/installation.ts`, which both the emulator and the test platform use |
| What a trigger carries, and which answers the bridge takes | `src/triggers.ts` |
| Reddit's limits | `src/limits.ts` |
| The page the emulator serves | `ui/src`, built to `shell/` with `npm run build:ui` |
| The test platform | `src/testing.ts` |
| What a snapshot holds, and the step from each of its formats to the next | `src/snapshot.ts`, and "Snapshots" in AGENTS.md |
| Docs for people using it | `skills/devvit-emu`, and `CHANGELOG.md` |

## What the shell is for

The shell is where a developer sees what their app did, and prods it to see what it does. It isn't where a situation
is built. That's code: the config and its seed, which can be read, kept in git, set up again by Reset, and run in
tests. `npm run playground` is the model: everything in it is set up by its seed, and the shell is for looking around
in it. So something new in the shell is weighed by what it's for:

- **Looking** belongs. Everything the app has changed, where Reddit shows it (AGENTS.md's "What an app can change,
  the shell shows"), what's in Redis and blob storage, the activity log, who someone is and what they've posted
  everywhere, and why the app did what it did.
- **What anybody on Reddit could do** belongs: posting, commenting, voting, reporting, a moderator's buttons,
  modmail, the app's menu items and forms, buying, and who to view as. These hold to Reddit's rules and send the
  triggers Reddit sends, so they're how a developer pokes at the app.
- **What a moderator sets up on Reddit** belongs too: the app's settings and flair. Not the wiki, which is looked at
  only, in Mod Tools: what's in it is the app's to write, or the seed's with `emu.writeWiki`, and a page the app keeps
  its data in is set up better in code than typed into a form.
- **Prodding, for a moment**, belongs: sending a trigger by hand, running a job now, moving the clock, changing a
  Redis key to see what the app makes of it, Reset. It's thrown away at the next Reset, and meant to be.
- **Making the world doesn't.** What nobody on Reddit can do from inside it: an account's age or karma, a
  suspension or a shadowban, a post backdated or given a score, what somebody posted before the app came. That's the
  seed's, with `emu.user(name, { ... })`, `posted`, `commented` and `createPost`. A form for it is slow to fill in,
  gone at the next Reset, and a second way of doing what code does. The People panel had a profile editor and
  forms for someone's history, and they were taken out for this: it shows who someone is, and the seed says.

When something new is asked of the shell, ask which of these it is. If it's making the world, give the seed a way to
do it, and the shell a way to see it.

The seed's API keeps the same line within itself. What was already there is said in the past tense, `posted`,
`commented`, `createPost`: it takes anything, sends nothing, and holds to no rule. What somebody does now is an
actor's or a user's `submit`, `comment`, `vote` and the rest: it goes through the shell's own actions, so it's held to
the same rules and sends the same triggers as a click in the shell.

## Something Reddit does that the emulator doesn't

Don't settle it from documentation, Reddit's, Redis's or `@devvit/test`'s. Ask Reddit:

1. **Write a case** in the suite it belongs to, in `test/cases/` (`api.ts`, `tail.ts`, `redis.ts`, `limits.ts`,
   `triggers.ts`, or `setup.ts` and `across.ts` for the suites that need setting up). A case is a few calls through
   the SDK and what came back, written with the helpers there (`withPost`, `withComment`, `shown`, `say`), so that
   the answer is text that reads the same every time: no ids, no dates.
2. **Record it**: `npm run record`, or the recording its suite needs (see below). The record is
   `test/fixtures/on-reddit/<suite>.json`, and the recorder says which answers changed since the last one.
3. **Run the test that holds the emulator to that suite** (`probe.test.ts` for most, the table in AGENTS.md says
   which). It fails on the new case until the emulator answers it word for word. Make the emulator do what Reddit
   did. Where it differs on purpose, pass the case to `heldToReddit` as `apart`, with why. The test fails once Reddit
   stops differing.
4. **Say so** in the skill for users, and in `CHANGELOG.md` under "Asked of Reddit".

A case that has nothing to look at, or a check nobody pressed, says it wasn't asked, and the record keeps what it had.

## Recording

| Command | Records | Needs |
| --- | --- | --- |
| `npm run record` | Every ordinary suite, about five minutes | `probe/.env`, and `npx devvit login` in `probe/` |
| `node tools/record.ts --only <suite>` | One ordinary suite alone, the others' records left as they are | The same |
| `node tools/record.ts --setup` | Settings, widgets, modmail | `PROBE_THROWAWAY_SUBREDDIT` |
| `node tools/record.ts --across` | What crosses between subreddits | `DEVVIT_OTHER_SUBREDDIT` |
| `node tools/record.ts --blob` | What an app asking for blob storage is answered | Nothing: Reddit refuses the upload unless it has let the app have it |
| `node tools/record.ts --external` | What an app naming an external endpoint is answered | Nothing: Reddit refuses the calls unless it has enabled them |
| `node tools/record.ts --unasked` | Whether an app with no post or menu gets Redis without asking for it | Nothing |
| `node tools/record.ts --payments`, then `--pasted <file>` | Buying something | Somebody pressing each Buy button |
| `node tools/record.ts --page`, then `--pasted <file> [--as page-android] --client "…"` | What only a page can find out | Somebody pressing RUN TEST, on each client |
| `node tools/record.ts --from <log>` | Whatever a playtest's log, kept from before, has | |

How each is done, what to press, and what went wrong before is in
[references/recording.md](references/recording.md). Read it before running any but the first.

What's pressed on Reddit's app on Android can be pressed by an agent, on an emulator with Reddit's app on it:
`npm run android`, in [references/android.md](references/android.md).

## A new Devvit

What to do when a release is out, or the nightly workflow fails on one, is the `devvit-emu-new-devvit` skill,
[../devvit-emu-new-devvit/SKILL.md](../devvit-emu-new-devvit/SKILL.md).
