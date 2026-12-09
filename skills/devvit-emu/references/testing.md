# In unit tests

`devvit-emu/testing` is the same platform inside the test's own process, with no shell, Vite or emulator server to
start, for tests that call the app's code directly. The code under test imports the real `@devvit/web/server`.
Nothing is mocked.

One line in a setup file does it, for Vitest 4.1 or newer:

```ts
// vitest.setup.ts, named in the Vitest config's `setupFiles`
import * as vitest from "vitest"
import { setupTestPlatform } from "devvit-emu/testing"

await setupTestPlatform(vitest, { users: [{ name: "alice" }, { name: "bob" }] })
```

That finds the project's own `@devvit/web/server` and `devvit.json`, makes the platform, and runs each test in a copy
of its own, inside a Devvit request. A test reaches its copy by importing `platform`:

```ts
import { platform } from "devvit-emu/testing"

it("keeps drafts private", async () => {
	expect((await router.request("/api/drafts/save", { method: "POST", body })).status).toBe(200)
	// Become someone else partway through. The code under test sees it on its next read of `context`.
	platform.context.userId = "t2_bob"
	expect(await (await router.request("/api/drafts")).json()).toEqual([])
})
```

`setupTestPlatform` takes the options below, and five of its own: `seed` and `beforeInstall` (below), `entry` (in
"Triggers and tasks"), `root`, when the project isn't where the tests are run from, and `devvit`, the project's
`@devvit/web/server` itself, for a Vitest config that bundles the SDK into the tests (`server.deps.inline`). Vitest is
handed in so that the project's own copy is used.

To do the same by hand, or with another runner:

```ts
import * as devvit from "@devvit/web/server"
import { createTestPlatform } from "devvit-emu/testing"
import devvitJson from "../devvit.json"

const platform = createTestPlatform(devvit, { devvitJson, users: [{ name: "alice" }, { name: "bob" }] })

aroundEach(async (runTest) => {
	platform.reset()
	await platform.run(runTest)
})
```

With a runner that has no `aroundEach`, wrap each test's body in `platform.run(async () => { ... })`.

Make the platform before the code under test is imported: in a setup file, as above, or ahead of a dynamic
`import()`. A test file's own `import`s all run before any of its code does, and a library that reads Devvit's
config as it loads fails there with "Devvit config is not available". It's what a project's own mock worked around
with `vi.hoisted(() => { globalThis.devvit = { config: {} } })`, which goes with the mock.

## A base, shared with the emulator

What Reddit is like for the app, who's there, the subreddits it's on, what Reddit has approved and granted, is the
same in the shell and in the tests. Write it once, in a base beside the emulator's config, and spread it into both:
see "A base for the shell and the tests" in [config.md](config.md).

```ts
import base from "../devvit-emu.base"

await setupTestPlatform(vitest, { ...base })
```

A key written after it wins, for what one set of tests does differently: `{ ...base, granted: { ...base.granted, blob: true } }`.
A test setup that wants a world of its own leaves the base out.

## Starting from a seed

Every test starts from a copy of one platform, empty unless a seed fills it. It starts as the emulator does:
`beforeInstall`, what was there before the app, then `onAppInstall` sent to each subreddit where there's a `server` to
send it to, then `seed`.

```ts
await setupTestPlatform(vitest, {
	...base,
	async seed(platform) {
		await createGame({ players: 4 }) // the app's own code, on the real SDK
		platform.createPost({ title: "Someone else's post", author: "bob" })
	},
})
```

The platform is the same `emu` the emulator's seed is given, so the emulator's own `seed` and `beforeInstall` can be
handed here as they are, to test on the world the shell shows. Import them from where the config does, and not from
the config, which brings in the shell's settings and whatever else it imports.

Each runs once, inside a request as the first user, and can go through the app's own code. Each test has its own
copy of everything it left, so tests can run side by side with `test.concurrent`. A test starts as the first user
looking at nothing, whoever the seed ended as.

By hand, `clone()` does the same:

```ts
const base = createTestPlatform(devvit, { devvitJson, users: [{ name: "alice" }] })
await base.run(seedEverything)

test.concurrent("one", () => base.clone().run(async () => { ... }))
test.concurrent("two", () => base.clone().run(async () => { ... }))
```

## Options

| Option | |
| --- | --- |
| `users` | `{ name, id?, moderator? }`, and what their profile says, as in the emulator's config: see "People" in [config.md](config.md). The first is who code runs as when it isn't told. |
| `appUserId` | The `t2_…` id of the app's own account, for code that checks it's running as itself. |
| `server` | The app's server, which triggers, tasks and orders are sent to at `devvit.json`'s endpoints: a Hono app, or anything with `fetch`, or a Node request listener, such as an Express app. See "Triggers and tasks" below. |
| `devvitJson` | `devvit.json`, for its entrypoints, settings, products or permissions. `setupTestPlatform` reads the project's own as Devvit does. Handed over as written, whatever it doesn't say is allowed. |
| `settings` | App settings, by name. One left out is read from the environment under its name in capitals. |
| `experiments` | Which variant of each experiment the server's `experiments.experimentVariant` answers: `{ new_onboarding: "enabled" }`. Only for those `devvit.json` names under `featureConfig.experiments`, and only to somebody signed in. |
| `limits` | As in the emulator's config: the ones to change, or `false` for none. |
| `approved` | `true` once Reddit has approved this version of the app. Until then its notifications reach only its owner, the first user unless another says `owner: true`, and it can't badge a post in the games drawer. |
| `granted` | What Reddit has let the app have: `{ notifications?, blob?, externalEndpoints?, globalRedis? }`. An app whose `devvit.json` asks for blob storage without `blob` throws as the platform is made, as Reddit refuses to install it. See "What Reddit has to let an app have" in [config.md](config.md). |
| `from` | A snapshot to start from, in place of an empty Reddit: see [snapshots.md](snapshots.md). `setupTestPlatform` sends `onAppUpgrade` in place of `beforeInstall` and `onAppInstall`, then runs `seed`. `reset()` takes the snapshot up again. |
| `quiet` | `true` keeps what the `server` writes to the console, in a trigger or a task it's sent, out of the test's output. It's in `platform.runs()`, and printed for a run that fails. |
| `appName`, `subreddit` | Default to `devvit.json`'s `name` and `dev.subreddit`. |
| `subredditType` | What `subreddit.type` says: `"private"` unless given, as a playtest's is. A test changes it with `platform.world.subreddit.type`. |
| `elsewhere`, `subreddits` | As in the emulator's config: see [config.md](config.md). The first of `subreddits` is where code runs until `context.subredditName` says another, and is `platform.world`. |

## The platform

The platform is a seed's `emu` (see "The seed" in [config.md](config.md)): everything the emulator's seed has, it has, and the
same calls do the same. Somebody acting, `platform.as("bob").submit(...)` or `platform.user("bob").comment(...)`, is
held to Reddit's rules and sends the `server` what Reddit sends. What was already there, `createPost` and `posted`,
sends nothing. Beside that it has what a test needs:

| `platform.` | |
| --- | --- |
| `run(fn)` | Runs `fn` inside a Devvit request, with `context` following `platform.context`. |
| `clone()` | A platform of its own, with the same options and `server` and a copy of everything this one holds now. Triggers still being sent aren't in it: `await settled()` first. |
| `reset()` | Empties Reddit and Redis, puts the users, settings and clock back, and returns `context` to the first user looking at nothing. Made `from` a snapshot, it takes that up again. |
| `snapshot()`, `save(file)` | Everything the platform holds, as a snapshot's text, or saved to a file, once what's been sent to the `server` is answered. `from`, or `devvit-emu --from`, takes it up. See [snapshots.md](snapshots.md). |
| `context` | Who the request is from and what it's looking at. Set its fields at any point, in the middle of a test included. `commentId` is the comment a menu item was chosen on, for testing the menu item or the form it opened. |
| `as(user?, post?)` | Someone, looking at a post: `.run(fn)` runs one block as them, whatever `platform.context` says, and `submit`, `comment`, `vote`, `report`, `menu`, `ban` and the rest are what they do, as in the seed. `get`, `post` and `fetch` call the `server` as a page of theirs would. `null` is logged out. |
| `createPost(input)` | A post that was already there, as the seed's `createPost` takes it: text, a link, or the app's own kind, by anyone, on any subreddit (`in`), at any time (`createdAt: "3 days ago"`), with a `score`. `id` gives it a particular one, for a test that names its post. Nothing is sent for it. |
| `addComment(input)` | A comment that was already there: `{ on?, in?, text, author?, createdAt?, score?, edited? }`, as the seed's. Nothing is sent for it. |
| `user(name, account?)` | Someone by name or id, to look at or change partway through a test: `platform.user("bob").update({ about, linkKarma, suspended })`, on every subreddit, to give a history to, with `.posted(...)` and `.commented(...)`, and to run code as, with `.run(fn)`. A field given as `undefined` goes back to the default. |
| `setUserFlair(user, { template?, text?, cssClass? })` | Gives someone flair, as a moderator does: one of the subreddit's user flair templates, by text or id, or text of its own. `null` takes it away. |
| `subreddits: [{ name, title, description, icon, banner, colors }]` (an option) | Dresses a subreddit as the emulator's config does (see config.md's "How a subreddit is dressed"). A picture's path is read from where the tests are run. |
| `writeModmail({ from, subject, body })` | Writes to the moderators as `from`, which starts a conversation, and sends `onModMail` to the `server`. Resolves with the conversation's id once it's answered. `conversation: id` writes in one that's there, and `internal: true` makes a moderator's a note. |
| `automodFilter(target, reason?)` | Has AutoModerator hold a post or a comment back: the mod queue, removed, and the trigger sent to the `server`. Resolves once it's answered. |
| `createFlairTemplate(input)` | Makes one of the subreddit's flair templates, as in the seed: `{ text, id?, type? }`. Give `id` for one the code names. |
| `purchase(sku, { by?, metadata?, fulfill? })`, `refund(orderId, refund?)` | Has someone buy one of `devvit.json`'s products, the first user unless `by` says who. `fulfill` is the app's handler for `fulfillOrder`, run as the buyer with the order Reddit would send; it may answer with a `Response`. Without one the order goes to the `server`, and without that it's delivered. Answers `{ delivered, orderId, reason, order }`. `refund` puts an order back, through the handler given or the `server`. |
| `trigger(name, { post?, comment?, by? })` | Sends one of `devvit.json`'s triggers to the `server` by hand, with what Reddit would send about the post or comment given, or the newest there is. Answers what the app answered. |
| `runTask(name, data?)` | Runs one of `devvit.json`'s scheduler tasks on the `server` now. Answers what the app answered. |
| `advance(ms)`, `until(condition)` | Moves the clock on, running each job that comes due on the way at its own time, as in the emulator. `reset()` puts it back. |
| `external(path, init?)` | Calls one of the app's external endpoints on the `server`, as a caller with the app's managed token. Callback URLs are the emulator's. |
| `settled()` | Waits for the triggers what the code under test did has sent, and those they set off in turn, and the jobs that came due. Throws if the app didn't take one, or kept setting one off by answering it: the tenth time in a row isn't sent. |
| `runs(filter?)`, `why(of)` | The triggers and tasks the `server` was sent, each with what set it off, what the app said in it and the Redis keys it read and wrote, and why something is as it is, as text to print when a test fails: `platform.why(post.id)`. See [runs.md](runs.md). |
| `mute(user, note?)`, `unmute(user)`, `ban(user, reason?)`, `unban(user)` | Puts someone on the muted or banned list as the app's own account, for code that reads it. A moderator doing it, which sends `onModAction`, is `platform.as("mod").ban(user)`. |
| `settings` | App settings, by name. Change, add or delete one at any point, and the next `settings.get` reads it. One deleted is read from the environment again. |
| `experiments` | The variant of each experiment, by name. Change it at any point to put somebody on the other side. |
| `world` | Reddit's state, to check or change: `platform.world.post(id).archived = true`. With several subreddits, the first one's. |
| `subreddits`, `in(name)` | The subreddits the app is installed on, `{ id, name }` each, and another of them: `platform.in("other")` is everything the platform has, done there, with its `world` and its own `settings`, which win over `platform.settings` there. |
| `elsewhere(name)` | A subreddit the app isn't installed on, made if `elsewhere` doesn't name it: its `world`, and what a seed has for one, `createPost` and `addComment` among them. |

`platform.context` has `userId` (`""` for logged out), `username`, `postId`, `postData`, `subredditName` and `loid`.
It needn't name a user or post the platform holds, though an id Reddit would never issue is refused, as the SDK
refuses it. Another `subredditName` has its own Redis, and where it's one of `subreddits`, everything else is that
subreddit's too.

Each test has a context of its own. So a helper file that keeps `platform.context` as it loads keeps the context of
the platform every test starts from, which no test runs in, and what a test sets on it never reaches the code under
test. Import `context` instead: it's always the running test's, to set, delete, read or spread.

```ts
import { context } from "devvit-emu/testing"

export function viewAs(userId: string, postId: string) {
	Object.assign(context, { userId, postId })
}
```

`platform.world.realtime` is every message the code under test sent with `realtime.send`, and
`platform.world.notifications` every notification. Private messages, flair, the moderation log, mod notes, the
wiki, the sidebar's `widgets`, the `modmail`, the `orders` and the subreddit's `settings` are on `platform.world` too, and
`@devvit/blob` works in tests as it does in the emulator.

What the code under test does with `banUser` or `muteUser` is read with `platform.world.standing("muted", user)`.

## Triggers and tasks

Hand the platform the app's server, and it's sent what Reddit sends it, at the endpoints `devvit.json` names:

```ts
import { app } from "../src/server/app" // a Hono app, or an Express app

await setupTestPlatform(vitest, { server: app, users: [{ name: "alice" }] })
```

An entry that starts its server as it's imported, as Reddit's templates do, and exports nothing to hand over, is
handed over as `entry`. `setupTestPlatform` imports it once the platform is there, and the server it starts with
Devvit's `createServer` is caught, as the emulator catches it: it binds no port, and is sent what Reddit sends.

```ts
await setupTestPlatform(vitest, { ...base, entry: () => import("../src/server/index") })
```

- **What the code under test does sends its triggers**, as on Reddit: a post it makes sends `onPostSubmit` and
  `onPostCreate`, a removal `onModAction`, each a request of its own with the event Reddit sends. `setupTestPlatform`
  waits for them at the end of each test. Otherwise `await platform.settled()`.
- **An answer Reddit wouldn't take fails the test**, in Reddit's words: a status other than 2xx, or a body that isn't a
  JSON object saying its length. A `Response` handed straight back has its length taken from its body.
- **So does an app answering itself.** What a handler does sends triggers too, as on Reddit. One the app keeps
  setting off by answering it isn't sent the tenth time in a row, and the test fails saying so, with the runs that
  did it, where it would otherwise wait for ever.
- **Nothing comes due by itself**, however long a test takes. A job the code schedules is listed by
  `scheduler.listJobs()`, `runTask` runs one of `devvit.json`'s tasks now, and `advance` moves the clock on and runs
  what comes due on the way. One that fails fails the test, as a trigger does.
- **A Node request listener is called as Devvit's `createServer` calls it**, on a loopback port. What it awaits
  keeps the context, and a later event callback doesn't, as on Reddit: read a body with `for await`, or a framework
  that does.

## What to know

- **Many platforms at once.** Each answers the requests made inside its own `run`, `as(...).run` and test. Code
  that runs in no request at all, such as at a module's top level, reaches the platform made last.
- **The app's own memory is shared** by every platform in the process. Tests running side by side that lean on a
  module-level variable will see each other's.
- **So is the clock.** `Date` is the process's, and `advance` moves it for every platform. A test's copy starts at
  the time the seed left, so a test that moves the clock shouldn't run beside others with `test.concurrent`.
- **Limits and permissions are enforced**, as in the emulator, from `devvit.json` as Devvit reads it, `asUser`
  scopes and `hideUserFromContext` included. `fetch` isn't checked: it goes to the network unless the test stubs it,
  or the base's `sites` answers for the site. What the app's server sends while it's handling a trigger, a task or a
  page's request is in `platform.fetched()`.
- **Redis answers as Reddit's does** ([redis.md](redis.md)): a missing key is `undefined`, and a lost transaction
  throws. SDK methods need their `this` (don't pull `redis.get` off into a variable), and a call about a post or
  comment needs one that exists.
