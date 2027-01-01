---
name: devvit-emu
description: Run, seed and test Reddit Devvit Web apps locally with devvit-emu, which runs an app's real client and server on the real @devvit/web SDK against an in-memory Reddit. Use when a project has a devvit.json and you need to start the app without a subreddit, fill it with posts and users, open or drive it in a browser, write unit tests with createTestPlatform from devvit-emu/testing, replace a hand-written @devvit/web mock, add a debug panel or a development-only tool with switches for it (devOptions, useDevOption), or make sense of an error the emulator raised (a Reddit limit, a missing permission, a refused fetch, a call that isn't emulated). Also when you need to find out what real Reddit does with a call, such as whether it takes a GIF upload, with devvit-emu probe.
license: BSD-3-Clause
---

# devvit-emu

devvit-emu is a local Reddit for Devvit Web apps. It doesn't mock `@devvit/web`. The project's own client and server
run unchanged on the real SDK, and the emulator stands in for Reddit underneath them: Redis, the Reddit API, settings,
the scheduler, triggers, realtime, media uploads and blob storage, all in memory. It comes in two forms:

- **The emulator**, the `devvit-emu` command: a page in the browser with a feed, a page per post and the expanded
  view, with the app running inside as it does on Reddit.
- **The test platform**, `devvit-emu/testing`: the same Reddit inside the test's own process, with no browser and no
  emulator server to start, for unit tests.

Both start empty on every run, and need no subreddit or login. It's for Devvit Web apps (`@devvit/web` 0.14 or
newer), not Blocks apps (`@devvit/public-api`). `devvit playtest` is still the last check before a
release.

## Start the app

```bash
npm install --save-dev devvit-emu
```

Add `"emu": "devvit-emu"` to the project's `scripts`, then run it from the folder `devvit.json` is in:

```bash
npm run emu -- --no-open
```

`--no-open` stops it opening a browser. It keeps running, so start it in the background and read what it prints:

| Line | Means |
| --- | --- |
| `emu r/<name>  http://localhost:5300   (pages on http://localhost:5301)` | The shell's address. 5300 is the default, and it takes the next free pair if that one's in use. |
| `emu ✓ r/<name> is ready: 3 posts, 2 comments` | The server loaded and the seed ran. |
| `The app's server failed to load:` or `Seeding failed:` | It didn't. The error follows. |

It needs no config. It reads `devvit.json`, finds the server entry (`src/api/index.ts`, `src/server/index.ts` or
`src/index.ts`, or the same as `.js` or `.mjs`), sends `onAppInstall`, and serves the post's pages:

- Built with Vite and Devvit's plugin, from `src/client` by the project's own Vite, so they hot-reload.
- Built another way, from `devvit.json`'s `post.dir` as it is, with `devvit.json`'s `scripts.dev` run alongside.
- An app with no post, like a mod tool, gets a sample post with a few comments for its menu items to act on.

Options: `--port <n>`, `--no-open`, `--env <file>` (after `.env` and `.env.local`, repeatable), `--config <file>`,
`--root <dir>`, `--from <file>` (start from a snapshot, as an upgrade), `--save <file>` (set up, save a snapshot, and
stop).

devvit-emu is tested with Devvit's latest minor and the one before it. If the install fails on a peer dependency,
the project's Devvit is older than that: upgrade Devvit rather than force it, or install the devvit-emu that was
tested with it, which its changelog says. A `-next` pre-release of Devvit is the one case for `--legacy-peer-deps`.
Node has to be 22 or newer.

## Check on it without looking

```bash
curl -s http://localhost:5300/__emu/state
```

That's the JSON the shell draws from. The useful parts: `phase` (`starting`, `seeding`, `ready` or `error`), `error`,
`serverError`, `posts`, `comments`, `users`, `entrypoints` and `log`. Each `log` entry has a `kind` and a `text`, and
the ones with `kind: "error"` are what the emulator refused or the app got wrong. It's not a promised API: read it,
don't build on it.

To find out why the app did something, ask about what it did it to, by name, id or Redis key:

```bash
curl -s "http://localhost:5300/__emu/why?about=some_user"
```

That's the run of the app's server that last did something to it, what the app wrote to the console in it, and
behind it the runs it came of: the trigger that queued the job, the run that wrote the Redis key it read. In a seed
or a test it's `emu.why("some_user")` and `emu.runs({ about: "some_user" })`. See
[references/runs.md](references/runs.md).

In a browser, a post opens by its id alone, wherever it is: `http://localhost:5300/comments/<id>`, as Reddit has it
(`emu001`, or `t3_emu001`, or the id a seed gave it). Its full address, `/r/<subreddit>/comments/<id>/<title>/`,
works with or without the title, and so does `/?post=<id>`. Each takes two more, for opening it straight into what's
to be tried:

- `?expanded=mobile`, `desktop` or `fullscreen` opens it in the expanded view at that size. `?expanded=isolated` is its
  page alone, filling the window, with nothing of Reddit around it: the easiest for browser tools, and the shell still
  answers what the page asks, toasts and forms and the rest. Left out, it's inline, in its post.
- `?user=` views it as somebody, by name or `t2_` id, or `none` for logged out.

```
http://localhost:5300/comments/emu001?expanded=isolated&user=alice
```

The app is in a frame served from the second port. Use `localhost`, `127.0.0.1` or `[::1]`: any other name gets a
403.

To start it from code, for browser tests of the app say, `startEmulator` is in `devvit-emu/emulator`:

```ts
import { startEmulator } from "devvit-emu/emulator"

const emulator = await startEmulator({ open: false, port: 5400 })
await emulator.ready
emulator.emu.createPost({ title: "A quiz", id: "quiz" })
await page.goto(`${emulator.url}/?post=quiz`) // `page` is the browser tool's, such as a Playwright page
// ...
await emulator.reset() // empties it and seeds again
await emulator.close()
```

It takes `root`, `port`, `open`, `configFile`, `envFiles` and `quiet`, which keeps the app's console lines out of
the test's output until a run fails. `emu.until(condition)` moves the clock on until something is so, and
`emu.as(mod).menu(label, on)` and `.flair(post, text)` do what a moderator does: see
[references/config.md](references/config.md). `emulator.emu` is the seed's API, `url` the shell's
address and `webviewUrl` the pages'. One emulator is the whole of Devvit's runtime for its process, so start one per
test file.

In Vitest, such tests go in a project of their own, apart from unit tests that use `devvit-emu/testing`: the
setup file that makes the test platform would put a second Devvit in the same process.

```ts
// vitest.config.ts
export default defineConfig({
	test: {
		projects: [
			{ extends: true, test: { name: "unit", include: ["src/**/*.test.ts"], setupFiles: ["./vitest.setup.ts"] } },
			{ extends: true, test: { name: "flows", include: ["emu/**/*.test.ts"], pool: "forks", testTimeout: 120_000 } },
		],
	},
})
```

One config, so the project's `npm test` (`vitest run`) runs both, and `vitest run --project unit` or
`--project flows` one. In a flows file, start the emulator at the top with
`await startEmulator({ open: false, quiet: true })`, close it in `afterAll`, and let the tests run in order, each
from where the last left Reddit. Flows files run side by side, a process each, and each emulator finds ports of its
own, and a Vite cache of its own in `node_modules/.vite`, so none needs a port given.

Type-check what's written for the emulator as the app's code is: put `devvit-emu.config.ts`, `devvit-emu.base.ts`,
the seed's files and the test folders (`emu/`, `tests/`) in a tsconfig the project's check reads. Left out, a seed
that no longer fits the app only fails when it runs.

## Seed it

`devvit-emu.config.ts` at the project's root says who's on the subreddit and what's on it. It's optional, and loaded
with the project's Vite, so it can import anything the project can.

```ts
import { defineConfig } from "devvit-emu"

export default defineConfig({
	// The first user is who the shell views as. Give an id when the app compares ids.
	users: [{ name: "mod_mia", id: "t2_abc123", moderator: true }, { name: "alice" }],
	async seed(emu) {
		// Through the app's own route, as a page that mod_mia has open would call it.
		await emu.as("mod_mia").post("/api/publish", { title: "A quiz" })

		// What was already there: made directly, and nothing is sent to the app for it.
		const poll = emu.createPost({ title: "A poll", postData: { question: "Tea?" }, createdAt: "2 hours ago" })
		emu.addComment({ on: poll, author: "alice", text: "First" })

		// What somebody does now: Reddit's rules hold, and the app is sent onCommentCreate.
		const alice = emu.user("alice")
		await alice.comment(poll, "Tea, obviously")

		// As anyone, looking at a post. Inside `run`, redis, reddit and context from @devvit/web/server work.
		await emu.as({ name: "player1" }, poll).run(() => vote("yes"))
	},
})
```

Prefer the app's own routes: the seed then can't drift from what the app makes. It runs after `onAppInstall`, and
again on **Reset**. Every option and `emu.` method is in [references/config.md](references/config.md).

The emulator starts the app as Reddit treats a new one: unapproved, and granted nothing that only Reddit can grant. So
until the config says otherwise, its notifications reach only its owner, and an app whose `devvit.json` asks for blob
storage isn't installed at all. Say what Reddit has let the real app have with `approved: true` and
`granted: { notifications, blob, externalEndpoints, globalRedis }`. What each one changes is in
[references/config.md](references/config.md).

## Give the app's debug tools switches

When an app needs a debug panel, a way to try other looks, or a button that runs a check, don't build the switch into
the page, over the app, or turn it on by editing the code. Name it in the config, and the shell's General tab has it:

```ts
import { defineConfig, defineDevOptions } from "devvit-emu"

const devOptions = defineDevOptions({
	debugPanel: { type: "boolean", label: "Debug panel" },
	look: { type: "select", label: "Look", options: [{ label: "Plain", value: "plain" }, { label: "Snow", value: "snow" }] },
	playerName: { type: "string", label: "Player's name", defaultValue: "somebody" },
	audit: { type: "action", label: "Audit the board" },
})

export default defineConfig({ devOptions })
```

```tsx
import { useDevAction, useDevOption } from "devvit-emu/dev-react" // or devOption, onDevOption, onDevAction from "devvit-emu/dev"

const DebugPanel = import.meta.env.DEV ? lazy(() => import("./dev/DebugPanel")) : null

const on = useDevOption("debugPanel")
useDevAction("audit", () => audit(board)) // while this is mounted
return <Suspense>{DebugPanel && on && <DebugPanel />}</Suspense>
```

- **Keep `import.meta.env.DEV` around the import.** The switch alone doesn't keep a tool out of a build, and it would be
  uploaded with the app.
- A change reaches the page without loading it again, and is kept through a restart and Reset.
- On Reddit, in a build and in unit tests, an option is `undefined` and an action never comes.
- From a browser tool, each control in General has the id `dev-<name>`: `#dev-debugPanel`, `#dev-audit`. A page opened
  with `?expanded=isolated` has no General beside it, and has what was last chosen in that browser.

They're for the developer's tools. What a moderator sets is a setting in `devvit.json`. See "A tool of the app's own, for
development only" in [references/config.md](references/config.md).

## Try a change on what the old version left

A snapshot is everything the emulated Reddit holds, saved to a file. Taking it up starts from there in place of the
seed, at the time it was saved, and sends the app `onAppUpgrade`, as Reddit does when a new version is installed. To
check a migration, or any change to what the app keeps, run the old version in a git worktree under this project's
devvit-emu, save, and take that up here:

```bash
npx devvit-emu --root ../app-before --save before.json
```

```bash
npx devvit-emu --from before.json
```

Kept in the repository, `before.json` holds every later version to it in a test, with `from`. The shell's General
has **Save snapshot**, and a test has `platform.save(file)`. Snapshots from older devvit-emus are always read. See
[references/snapshots.md](references/snapshots.md).

## Reddit's ways

The emulator holds the app to what Reddit does, which a hand-written mock, and sometimes Devvit's own documentation,
has otherwise: a missing Redis key is `undefined`, a lost transaction throws, the server's memory doesn't last
between requests, only `fetch` reaches the server from a page, an answer can't be streamed, and each of Reddit's
clients keeps a page differently. [references/reddit.md](references/reddit.md) has all of it, most of it recorded from
an app running on Reddit. Read it before writing app code, and when the app fails here and not in a mock.

One thing the emulator lets through, as Reddit does, and Reddit's review doesn't: a post in the feed that catches a
scroll, so the feed stops under it. Scrolling inside a post is for the expanded view. The emulator says so in
Activity when it sees it. A box filling the page with `overscroll-contain` is the usual way it happens by accident:
see "A page" in reddit.md.

## When the emulator refuses something

| The error says | Do this |
| --- | --- |
| `This app uses <service> without asking for it. Add "<name>": true under "permissions" in devvit.json` | Add that permission to `devvit.json`. Reddit would refuse the call too. |
| `7 PERMISSION_DENIED: HTTP request to domain: <host> is not allowed` | Add the host to `permissions.http.domains` in `devvit.json`. Reddit reviews each one when the app is uploaded. |
| `sites["…"] answered nothing, where it has to answer the request with a Response` | A stand-in in the config's `sites` returned nothing. Return what the site would: `new Response(null, { status: 204 })`. |
| `2 UNKNOWN: HTTP request to domain: www.reddit.com is not allowed` | Reddit doesn't let an app fetch reddit.com. Use `reddit` from `@devvit/web/server`. |
| `Fetch access is only allowed for https URLs` | Use https. |
| `ValidationErrors([(Reason="Comment cannot be empty", …)])`, `Errors: TOO_LONG: Post title cannot exceed 300 characters` | Reddit's own refusal of a comment or a title. Check the length before sending it. |
| `custom post data size 2001 exceeds the limit of 2000 bytes`, `exceeded max request size limit`, `limit exceeded: cron actions`, `RatelimitError(TimeString="5 seconds")` | One of Reddit's limits, in Reddit's words. Make the app send or schedule less. Raise `limits` in the config only when the real app has a higher limit, like a published app's Redis. |
| `401` `missing authorization header`, and in Activity "came from the page with nothing to say who's asking" | The page asked its server with something other than `fetch`. Use `fetch`, which Devvit signs. |
| `400` `failed to read request body` | The page sent more than 4 MB. Reddit gives a body only so long to arrive, so send less, or in parts. |
| `500` `failed to call devvit application: … DEADLINE_EXCEEDED` | The request took more than 30 seconds. Break the work up: every request gets 30 seconds, a scheduler task's included. |
| "A page has a script written into it", "A page made text into code", "A page asked `<site>` for …" | Reddit's policy for a page blocked it. Put scripts in files, don't use `eval`, and fetch from other sites through the app's server. See [references/rules.md](references/rules.md). |
| `"<title>" kept a scroll in the feed: a scroll over it didn't move the feed.` | A person scrolled over the post in the feed, and the feed didn't move. Reddit lets a page keep a scroll, and its review turns the app down for it. Find what in the page took it: a listener that cancels the wheel or a swipe, something in the page that scrolls, or a box with `overscroll-behavior: contain` (`overscroll-contain`). Leave scrolling inside a post to the expanded view. |
| `<trigger> isn't sent again: the app has set it off by answering it 10 times in a row` | The app's handler does what it's answering, a reply to a comment say, and Reddit tells an app of what it does itself, so it answers itself without end. On Reddit it would go on too. Leave alone what the app did (`author.id === (await reddit.getAppUser()).id`), or what it has handled already. The Activity log, or the test's error, has the runs that did it. |
| `Failed to POST to Node.js server endpoint …; server responded with …` | A trigger, task, menu item or form answered in a way Reddit won't take. It has to be nothing, or a JSON object with a `Content-Length`, and a 2xx status. See [references/rules.md](references/rules.md). |
| `9 FAILED_PRECONDITION: global redis is not supported on this app` | Reddit gives `redis.global` to very few apps. Keep the data under the subreddit's own keys. Only an app that has it sets `granted: { globalRedis: true }`. |
| `7 PERMISSION_DENIED: … app is not authorized to show game badges` | Reddit badges posts in the games drawer only for an app whose version it has approved. Leave the badge out, or catch the refusal. An approved app sets `approved: true`. |
| `prerelease apps can only send push notifications to their owner`, in `enqueue`'s `errors` | The app isn't approved, so its notifications reach only its owner, as in a playtest. An approved app sets `approved: true`, and `granted: { notifications: true }` once Reddit lets it send to anybody. |
| `Your app bundle failed to link: No plugin typed "devvit.plugin.blob.v1alpha.BlobService"` | `devvit.json` asks for blob storage, which Reddit hasn't granted the app, and Reddit won't install it. Ask Reddit for it, and once it's granted, say so with `granted: { blob: true }`. |
| `7 PERMISSION_DENIED: external endpoints are not enabled for this app` | Reddit enables external endpoints only for an app it has granted them. Once it has, say so with `granted: { externalEndpoints: true }`. |
| `3 INVALID_ARGUMENT: … recipients list cannot be empty` | `notifications.enqueue` was given nobody to send to. Skip the call when there's nobody, as when nobody has opted in. |
| `<file> has the app installed on r/<a>, and here it's installed on r/<b>` | A snapshot is taken up on the subreddits it was saved on. Name the same ones in the config's `subreddits`. |
| `<file> was saved by devvit-emu <version>, in a snapshot format this one … doesn't know` | The snapshot is from a newer devvit-emu. Update this one. |
| `r/<name> has no flair template <id>` | The app names a flair template the subreddit doesn't have here. If it's one the subreddit has on Reddit, make it in the config's `beforeInstall` or `seed`: `emu.createFlairTemplate({ id, text })`. |
| `needs the app's token`, or `takes only callback URLs the app made` | A call to one of the app's external endpoints without what its `scopes` ask for. A `"global"` one wants `Authorization: Bearer <token>`. Any other wants a URL from `externalEndpoints.getCallbackUrl`, used once. |
| `There's nobody with the id <id> on r/<name>. Choose who to view as again.` | The shell asked as somebody who isn't there any more, after a reset say. Choose who to view as in the shell again. |
| `<where>: \`<key>\` isn't read there, so it would do nothing` | A key in the config, a base or the test platform's options that nothing reads: a misspelling, one that's moved, or the emulator's own in a base or a test. The error says where it goes, or what's read there. |
| `No server entry found` | Set `server` in the config to the file that calls `createServer`. |
| `loaded but never called createServer()` | The entry has to call `createServer(...).listen(getServerPort())` from `@devvit/web/server` when it's imported. `WEBBIT_PORT` is set, as Reddit sets it, for an entry that starts its server only then. |
| `the Reddit call <Service>.<Method> isn't emulated yet` | That part of Reddit isn't in the emulator. Check [references/emulated.md](references/emulated.md), and test that path with `devvit playtest`. |
| `This project has Devvit <version>. devvit-emu is tested with ...` | A warning, not a failure. Look for a newer devvit-emu if something then misbehaves. |

Don't work around a refusal by turning `limits` off or stubbing the SDK: the app would fail on Reddit.

## Unit tests

```ts
// vitest.setup.ts, named in the Vitest config's `setupFiles`
import * as vitest from "vitest"
import { setupTestPlatform } from "devvit-emu/testing"

await setupTestPlatform(vitest, { users: [{ name: "alice" }, { name: "bob" }] })
```

```ts
import { platform } from "devvit-emu/testing"

// Every test, hooks included, runs in a copy of its own, inside a Devvit request. Vitest 4.1+.
it("keeps drafts private", async () => {
	expect((await router.request("/api/drafts/save", { method: "POST", body })).status).toBe(200)
	platform.context.userId = "t2_bob"
	expect(await (await router.request("/api/drafts")).json()).toEqual([])
})
```

The code under test imports the real `@devvit/web/server`. Don't `vi.mock` it. Each test starts from an empty
Reddit, or a copy of what `seed` made once, so tests can run side by side. Who's there and what Reddit has granted
the app is the same as in the shell: write it once in a base (`defineBase`, in `devvit-emu.base.ts`), and spread it
into both the config and `setupTestPlatform`. `platform` is the seed's own `emu`, so the emulator's `seed` can be
handed to the tests too. A helper file that sets
who a test is imports `context` from `devvit-emu/testing`, which is always the running test's, and doesn't keep
`platform.context` as it loads, which is no test's.

What a project's mock did by hand, the platform has:

- **A site the app fetches from** is answered by `sites` in the base, by its name: `sites: { "api.openai.com":
  (request) => Response.json({ … }) }`. Don't stub `fetch`.
- **The post the app has just made** is `platform.posts()[0]`, newest first. `platform.as("bob", post).run(fn)` goes
  on as bob looking at it. Don't spy on `submitCustomPost` or set `context` by hand.
- **Time** is moved with `platform.advance(ms)`, which runs what comes due on the way. Not Vitest's fake timers.
- **Settings** are what the test gives, and not read from the environment unless it says `env: true`.

See [references/testing.md](references/testing.md).

## Beside `@devvit/test`

Reddit's own harness, `@devvit/test`, also runs the real SDK over stand-ins, and its tests can stay.

- **`@devvit/test` is enough** for logic that only reads and writes Redis or settings as one user.
- **Use `devvit-emu/testing`** for comments, listings, flair, moderation, messages or the wiki, which `@devvit/test`
  (0.15.6) answers with "not implemented", and for anything that depends on who is asking, Reddit's limits, or
  Redis transactions. Its Redis follows Redis's documentation, and disagrees with Reddit's on 43 of 141 recorded
  cases: when a test passes on one and fails on the other, the emulator is the one that matches Reddit.
- **One file, one harness.** Both set up `globalThis.devvit`.

To move a file over, see "From `@devvit/test`" in [references/migrating.md](references/migrating.md).

## More

- [references/config.md](references/config.md): every config option, the seed's `emu` API, and how to give an app a tool
  that's only there in development, with switches for it in the shell.
- [references/shell.md](references/shell.md): what the page in the browser shows and does.
- [references/runs.md](references/runs.md): finding out why the app did something, from the runs of its server.
- [references/emulated.md](references/emulated.md): what's emulated, when each trigger is sent, and what isn't there.
- [references/reddit.md](references/reddit.md): how Reddit behaves, where an app is most often caught out.
- [references/rules.md](references/rules.md): Reddit's limits and permissions as the emulator enforces them.
- [references/redis.md](references/redis.md): where Reddit's Redis differs from Redis, as recorded on Reddit.
- [references/testing.md](references/testing.md): the test platform.
- [references/snapshots.md](references/snapshots.md): saving everything to a file, and starting a new version from it.
- [references/probe.md](references/probe.md): asking real Reddit what a few calls come to, with `devvit-emu probe <file>`.
- [references/migrating.md](references/migrating.md): moving a project's tests over, from its own `@devvit/web` mock or
  from `@devvit/test`, and what a mod tool runs into on the way.
