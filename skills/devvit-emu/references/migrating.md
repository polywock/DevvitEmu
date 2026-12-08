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
   `globalThis.devvit = { config: {} }` put there for the same reason.

Expect a few tests to change: a missing Redis key is `undefined`, SDK methods need their `this`, a call about a post
needs one that exists (`platform.createPost`), scans come a page at a time, a lost transaction throws, and
`post.delete()` is refused for a post the app didn't write. The app may also fail where the mock was more lenient
than Reddit, as [rules.md](rules.md) lists. Those failures are real.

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
