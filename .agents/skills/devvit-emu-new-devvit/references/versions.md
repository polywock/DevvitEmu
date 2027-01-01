# Which Devvits, and when they differ

What devvit-emu claims to work with, why it's no more than that, and what to do where the emulator has to answer
two Devvits differently.

## What's claimed

**Two minors: the latest and the one before it.** Today that's 0.14 and 0.15. When `latest` moves to a new minor,
it's claimed and the oldest is dropped in the same devvit-emu release, so there are never three.

Few, on purpose:

- **Nobody is stranded.** A project on an older Devvit pins the devvit-emu that claimed it, and the changelog says
  which that is: every release that claims or drops a minor says so there.
- **Nobody stays on an old Devvit for long.** Reddit doesn't approve apps on a Devvit that's too old, so a project
  that ships moves up anyway.
- **Every Devvit claimed is a cost.** Each is a row in the CI matrix, a branch in the emulator where Devvits differ,
  and a record kept where Reddit answers them differently. Two minors keep that to a handful.

A Devvit newer than the latest claimed isn't refused: the peer range in `package.json` has no ceiling, and the
emulator and the test platform warn at startup (`devvitTested` in `src/tested.ts`) until it's claimed. A `-next`
pre-release counts as the release it leads to.

Where the range is said, which move together:

| | |
| --- | --- |
| `TESTED_DEVVIT` in `src/tested.ts` | `from` is the first release of the older minor, `through` the newer minor. |
| `peerDependencies` in `package.json` | `>=` the same `from`. An install on anything older fails, which is what tells a project to pin. |
| The `devvit` matrix in `.github/workflows/test.yml` | The first and the newest release of each claimed minor, and `latest`. The nightly `upstream` job adds `next`. |
| `CHANGELOG.md` | A line when a minor is claimed, and one when one's dropped. |
| `skills/devvit-emu/SKILL.md` | What a project does when its install fails on the peer range. |

## Claiming a minor, and dropping one

Claiming is step 7 of [the skill](../SKILL.md). Dropping the oldest goes with it, and is more than the range:

1. Raise `from` in `TESTED_DEVVIT` and the peer range to the first release of the minor that's left, and take the
   dropped minor's rows out of the matrix.
2. Take out what only the dropped minor needed. Search for the releases by name (`grep -rn "0\.14" src test`), and
   for what's written as "up to" or "before" a release: an answer the emulator gives only to the older client (as
   `SiteAdmin` is, beside `UpdateSubredditSettings`), a field set only for it (`webbitToken` in `bridgeContext`), a
   test's fallback for a method the older SDK lacks (`communityStatusOf`, `experimentsOf`), and any
   `test/fixtures/on-reddit/before-<release>` no claimed Devvit is before any more.
3. A `minor` release of devvit-emu, since a project on the dropped minor has to change: pin, or move up. Say which in
   the changelog.

## When the emulator has to answer two Devvits differently

**The emulator never reads which Devvit it's on to decide an answer.** It answers the call it's given. Two Devvits
are told apart by what their SDK sends: a call one makes and the other doesn't, a field one sets. Only the tests ask
which Devvit is installed (`installedBefore` and `recordFor` in `test/on-reddit.ts`), and only `src/tested.ts`'s
warning in the emulator.

What differs, and what's done:

| What differs | What's done | As it was done |
| --- | --- | --- |
| **The SDK calls Reddit another way** for the same thing | Answer both calls, each as Reddit answers it. Where they share most of it, one function with what differs said by which call it is. | `subreddit.updateSettings`: `SiteAdmin` up to 0.15.8, `UpdateSubredditSettings` after, both through `settingsChanged` in `src/plugins/reddit.ts`, with `TAKEN` saying what Reddit took from each. |
| **Reddit answers the two clients differently** | Record on the new one, and keep the old one's record in `test/fixtures/on-reddit/before-<the new release>/`, copied from git before recording over it. `recordFor` holds every Devvit before that release to it. A case added since isn't in the old record and is skipped there, since that client can't be asked it any more. | `before-0.15.9`, the settings suites as Reddit answered 0.15.7. |
| **Reddit changed, on its side** | One record, and every Devvit is held to it, since every one is answered so. Tell it from the first kind by the diff: if the SDK's code for that call is the same in both, it's Reddit. | Banning somebody in another subreddit, and its modmail, refused by January 2027 with no change to what the SDK sends. A 500 isn't this kind: Reddit fails now and then, as `createConversation` did in December 2026, and it's asked again before it's believed. |
| **Only the newer SDK has a method** | Answer the call regardless, as nothing older makes it. Tests use the method where it's there, and where it isn't, call the platform as the newer SDK's own code does, so both are held to the same calls. The playground calls it only where it's there (`setCommunityStatus?.(...)`), and its test checks only then. | `communityStatusOf` in `test/support.ts`, `experimentsOf` in `test/testing.test.ts`. A class the SDK doesn't export can't be asked for its methods: `@devvit/reddit` doesn't export `Subreddit`, so `playground.test.ts` reads `models/Subreddit.js` for the method's name. |
| **Something moved** (a header, a field in the page's context, a path the emulator loads by name) | Work with every claimed release, the oldest included. The matrix runs the first and newest of each minor. | `bridgeContext` sets `signedRequestContext` and keeps `webbitToken` for the releases before 0.15.7. |
| **The types differ** | Where the playground or a fixture sends what the installed types don't allow, cast through `unknown` and say which release documents it. A test can say `as any`. | A link with a body, before 0.15.8's types had one. |

## A pre-release

`next` is what Devvit will release, and the nightly fails on it first, so work on it starts before the release does.

- **Answer a call `next` makes as soon as it fails**, as plainly as will pass: nothing claimed makes it, so it can't
  be wrong for anyone yet, and the nightly is red until it's answered.
- **Reddit can be asked from `next`.** The probe takes it with `npm install --no-save devvit@next @devvit/web@next
  @devvit/blob@next` in `probe/`, the recorder uploads it with `next`'s own CLI, and Reddit's servers already answer
  `next`'s new calls. Swap the repository's Devvit too while running the tests, or `recordFor` picks the wrong
  record.
- **What's learned from it is provisional.** Behaviour that looks like a mistake on Reddit's part (refusing
  `allowChatPostCreation` sent as it already is) may be gone by the release. Say "the pre-release of 0.15.9" in the
  changelog and the user's guide, not "after 0.15.8" as if settled, and leave an **open** line in the log to ask
  again on the release.
- **Commit it apart**: what fixes the nightly, what Reddit changed on its side, and what follows the pre-release, so
  the last can be undone or reworked alone when the release lands.
