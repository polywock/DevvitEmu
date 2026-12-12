# Moving a project over

From a mock of its own, or from tests on Reddit's `@devvit/test`.

## From its own mock

For a project that stands in for `@devvit/web` with its own code: a fake `redis`, a fake `reddit`, a page that
pretends to be Reddit.

1. **Add devvit-emu.** Install it, add the `emu` script, and write a `devvit-emu.config.ts`. Port the seed: wherever
   it swapped a mock context to act as someone, use `emu.as(user, post)`. User ids need their `t2_` prefix, since the
   real SDK checks. A watcher the old script started beside the mock goes in `alongside`.
2. **Delete the mock.** The stand-ins for `@devvit/web/server` and `@devvit/web/client`, the entry point and script
   that started them, and the aliases in the build config that pointed the app at them.
3. **Delete what only existed for the mock.** Branches that asked "is this the mock?", routes that served what
   Reddit would have, and anything that wiped the pages' storage between runs. The emulator starts them empty each
   run.
4. **Move the tests** from `vi.mock("@devvit/web/server", …)` to the test platform, set up once in a setup file. See
   [testing.md](testing.md). Tests of code that never touches Reddit, which mocked the SDK only so the file would
   import, need nothing but the mock taken out: the mock of `@devvit/web/server`, of any library built on it, and a
   `globalThis.devvit = { config: {} }` put there for the same reason. Tests that posted made-up trigger bodies at the
   app's routes do what sets the trigger off instead: see "A mod tool" below.

Expect a few tests to change: a missing Redis key is `undefined`, SDK methods need their `this`, a call about a post
needs one that exists (`platform.createPost`), scans come a page at a time, a lost transaction throws, and
`post.delete()` is refused for a post the app didn't write. The app may also fail where the mock was more lenient
than Reddit, as [rules.md](rules.md) lists. Those failures are real.

## A mod tool

What came up moving published mod tools over, apps that act on triggers by rules about who wrote something, in the
order a move meets it.

**An entry that starts its own server.** Reddit's templates make and start the server in `src/server/index.ts` and
export nothing. Leave it as it is: the emulator loads it, and the test platform takes it as `entry`, which catches
the server it starts. See "Triggers and tasks" in [testing.md](testing.md).

```ts
await setupTestPlatform(vitest, { ...base, entry: () => import("../src/server/index") })
```

**Tests that post trigger JSON at the app's routes.** A test that writes an `onCommentSubmit` body by hand and posts
it at `/internal/triggers/...` checks the app against a guess of what Reddit sends. Do what sets the trigger off
instead, and Reddit's own event is sent, with the author as Reddit has them, and whatever the app does in answer
sends its own triggers in turn:

```ts
const comment = await platform.as("fresh_acct").comment(thread, "First!")
expect(platform.world.comment(comment.id)?.removed).toBe(true)
```

**The people the rules weigh** go in the base, with what the rules read of them, so the shell and the tests have the
same people. A test changes one partway through. A deleted, suspended or shadowbanned account is in "People" in
[config.md](config.md).

```ts
users: [
	{ name: "mod_mia", moderator: true },
	{ name: "regular", createdAt: "2 years ago", linkKarma: 3000, commentKarma: 800 },
	{ name: "fresh_acct", createdAt: "2 days ago", linkKarma: 1, commentKarma: 2 },
],
```

```ts
platform.user("fresh_acct").update({ createdAt: "8 days ago", commentKarma: 50 })
```

**The rules themselves** are seeded where the app reads them from:

- A setting: the base's `settings`.
- A wiki page: `emu.writeWiki(page, text)` in `beforeInstall`, so `onAppInstall` finds it.
- Redis, written by the app's dashboard or a menu item's form: through that route, as a moderator, in the seed.
  Writing the keys by hand skips the app's own checks of them, and drifts from what it saves. Make the seed fail
  when the app turns them down, or every test runs with no rules and passes for the wrong reason:

  ```ts
  const saved = await emu.as("mod_mia").post("/api/config", { files: RULES })
  if (!saved.success) throw new Error(`The rules weren't saved: ${JSON.stringify(saved)}`)
  ```

A flair template the app names by id is made in `beforeInstall` with `emu.createFlairTemplate({ id, text })`. An
app that keeps something for every subreddit in `redis.global` needs `granted: { globalRedis: true }`, and one that
checks it's running as its own account needs `appUserId`.

**What the app does comes back to it.** Its removals, replies and flair send their triggers, as on Reddit. A handler
that doesn't pass over the app's own doing answers itself, and the tenth time in a row the emulator stops sending it
and says so. Compare the author with `(await reddit.getAppUser()).id` and leave the app's own alone.

**Work done later.** A reply queued and posted by a job, a digest on a cron line: nothing comes due until the clock
moves, in a flow or on the test platform. `until` moves it a minute at a time until it's done. A `setTimeout` in the
app waits in real time, whatever the clock says.

```ts
await emu.until(() => emu.modmail().some((one) => one.subject === "Daily digest"), { within: 2 * 60 * 60_000, about: "yaml-runner" })
```

**Alerts to Discord or Slack.** Without a stand-in, a test posts to the real channel. Answer for the site in the
base's `sites`, and read what was sent with `fetched`. See "The server's `fetch`" in [rules.md](rules.md).

```ts
sites: { "discord.com": () => new Response(null, { status: 204 }) },
```

```ts
expect(JSON.parse(emu.fetched("discord.com")[0]!.body!).content).toContain("u/regular")
```

**Reading what the app did.** In a flow, `emulator.emu` has it: `posts()`, every post newest first, to find one by
its title, `post(id)`, with `removed`, `locked`, `flair` and `modReports`, `comments(on?)`, `runs({ failed: true })`, `banned()`, `modmail()` and `fetched()`. On the test platform, `platform.world` has
the rest, mod notes and the moderation log among it. `/__emu/state` is the shell's, and not to build tests on.

**When nothing happened and nothing failed.** A mod tool catches each action's error and logs it, so that one
refused action doesn't stop the rest. Then the run answers 200, Activity has no error, and a test that waited with
`until` only runs out. Name what to ask about with `about`, and the error says why: what the app said in each run,
its `console.error` among it, and the call that failed. Or ask `emu.why(...)` yourself. A last test that only checks
Activity for errors misses these. Check what the app said too:

```ts
expect(emu.runs().flatMap((run) => run.said).filter((line) => line.level === "error")).toEqual([])
```

u/AutoModerator is there, as on Reddit, for an app that names it: as who a task with nobody behind it is by, or as
an author to pass over.

**Flows and unit tests apart.** Tests that start the emulator and tests on the test platform each need a process of
their own, so they go in separate projects of the one Vitest config, which `npm test` runs together: `emu/**/*.test.ts`
for the flows, and `*.platform.test.ts` excluded from them, say. The config is in "Check on it without looking" in the skill's guide, beside `startEmulator`. A flows file starts the emulator in `beforeAll`, closes it in
`afterAll`, and its tests run in order, each from where the last left Reddit. Each test on the test platform starts
from the seed. See "Unit tests" in the skill's guide, and [testing.md](testing.md).

## From `@devvit/test`

Reddit's harness (0.15.6) answers Redis, settings, users, subreddits and posts, and "not implemented" for the rest of
the Reddit API. A file uses one harness or the other. To move one over:

1. **Set the platform up once**, in a setup file, with what `createDevvitTest` was given. See [testing.md](testing.md).

   ```ts
   // vitest.setup.ts, named in the Vitest config's `setupFiles`
   import * as vitest from "vitest"
   import { setupTestPlatform } from "devvit-emu/testing"

   await setupTestPlatform(vitest, { users: [{ name: "alice" }], settings: { enableBanHammer: true } })
   ```

2. **Use Vitest's own `test`.** Take out `createDevvitTest` and the imports from `@devvit/test/server/vitest` and
   `@devvit/test/server`. A test that read `userId` or `subredditName` off its fixtures reads `platform.context`, which
   it can also change partway through.

   ```ts
   // Before
   const test = createDevvitTest({ username: "alice" })
   test("counts", async ({ userId, mocks }) => { ... })

   // After
   import { test } from "vitest"
   import { platform } from "devvit-emu/testing"
   test("counts", async () => { const { userId } = platform.context; ... })
   ```

3. **Replace what the fixtures' `mocks` were used for:**

   | `@devvit/test` | `devvit-emu/testing` |
   | --- | --- |
   | `createDevvitTest({ username, userId })` | `users: [{ name, id? }]`. The first is who code runs as, and there can be more. The default is `test_user`, not `testuser`. |
   | `subredditName`, `subredditId` | `subreddit`, or `devvit.json`'s `dev.subreddit`. The id is made for it: read `platform.world.subreddit.id`. |
   | `settings` | `settings`, by name, as before. |
   | `mocks.settings.set()`, `update()`, `put()`, `remove()` | Change `platform.settings` itself: `platform.settings.enableBanHammer = false`, or `delete` one. The next read has it. |
   | `config`, `headers`, `runWithContext` | Not needed: every test, its hooks included, already runs inside a request. `platform.as(user, post).run(fn)` runs a block as someone else. |
   | `mocks.reddit.users.addUser(...)` | List them in `users`. |
   | `mocks.reddit.subreddits.addSubreddit(...)` | `subreddits` for one the app is installed on, `elsewhere` for one it isn't. |
   | `mocks.reddit.linksAndComments.addPost(...)` | `platform.createPost(...)` |
   | `mocks.reddit.linksAndComments.getPostData(id)` | `platform.world.post(id).postData` |
   | `mocks.redis.clear()` | Nothing: the platform is emptied before every test. |
   | `mocks.scheduler.getScheduledActions()` | `scheduler.listJobs()` from `@devvit/web/server`. A job doesn't run when it comes due in a test: `platform.runTask(name)` runs it, given the app's `server`. |
   | `mocks.realtime.getSentMessages()` | `platform.world.realtime`: `{ at, channel, msg }` for each. |
   | `mocks.notifications.getSentNotifications()` | `platform.world.notifications` |
   | `getOptedInUsers()`, `optInUser(id)` | `platform.world.notificationOptIns`, a `Set` of user ids. |
   | `getActiveBadge()` | `platform.world.gameBadge`: the post and when it runs out, or `undefined`. |
   | `mocks.media.uploads` | `platform.world.media` |
   | `mocks.http`, `vi.spyOn(globalThis, "fetch")` | Spy on `fetch` as before. Without a spy a `fetch` reaches the network: Reddit's harness refused it. `@devvit/blob` talks to its storage with `fetch` too, so a spy sees those requests. |

4. **Restore spies yourself.** `@devvit/test` ran `vi.restoreAllMocks()` after every test. Set `restoreMocks: true` in
   the Vitest config to keep that.

Then expect some results to change, the way Reddit would have them:

- **Redis answers as Reddit's does**, where `@devvit/test`'s follows Redis's documentation. They disagree on 43 of 141
  recorded cases: a transaction that lost runs anyway in `@devvit/test`, and throws on Reddit and here. See
  [redis.md](redis.md).
- **Reddit's limits are enforced.** See [rules.md](rules.md).
- **The rest of the Reddit API answers**, where a test may have expected "not implemented".
