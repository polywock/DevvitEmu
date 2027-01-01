# Config and seed

`devvit-emu.config.ts` at the project's root, or `.js`, `.mjs` or `.mts`. `--config <file>` names one somewhere else.
It's optional. It's loaded with the project's Vite, so it can import anything the project can.

```ts
import { defineConfig } from "devvit-emu"

export default defineConfig({
	users: [{ name: "mod_mia", id: "t2_abc123", moderator: true }, { name: "alice" }],
	settings: { openaiApiKey: process.env.OPENAI_API_KEY },
	async seed(emu) {
		const poll = emu.createPost({ title: "A poll", postData: { question: "Tea?" } })
		emu.addComment({ on: poll, author: "alice", text: "First" })
	},
})
```

`defineConfig` types the config and refuses a key nothing reads, saying where a misplaced one goes. A JavaScript config
can `export default { ... }`.

## Options

| Option | |
| --- | --- |
| `subreddit` | The subreddit's name. Defaults to `dev.subreddit` in `devvit.json`. |
| `subreddits` | The subreddits the app is installed on: `["main", { name: "other", moderators?: [...], settings?: {...}, type?: "public" }]`, each dressed as it's given, below. One entry dresses the only one. See "Several subreddits" and "How a subreddit is dressed" below. |
| `elsewhere` | Other subreddits there are on this Reddit, which the app isn't installed on: `["askanything", { name: "members_only", type: "private" }]`. The app reads them and can't change them. See "Several subreddits" below. |
| `subredditType` | What `subreddit.type` tells the app: `"public"`, `"restricted"`, `"private"` and Reddit's other names. Defaults to `"private"`, as a playtest's subreddit is. |
| `users` | Who's on this Reddit: `{ name, id?, moderator?, owner?, snoovatar? }`, and what their profile says if it matters (see "People" below). The first is who the shell views as, and the app's owner unless another says `owner: true`. An id is made from the name when left out, so give one when the app compares ids. Defaults to one moderator and one other user. |
| `appUserId` | The `t2_…` id of the app's own account, for an app that checks it's running as itself. Defaults to one made from the app's name. |
| `settings` | App settings, by name. One left out is read from the environment under its name in capitals (`openaiApiKey` is `OPENAI_API_KEY`). `.env` and then `.env.local` are loaded before the config runs, the second winning over the first, and what the environment already has winning over both. |
| `server` | The server's entry file, when it isn't `src/api/index.ts`, `src/server/index.ts` or `src/index.ts`, or the same as `.js` or `.mjs`. A `.cjs` file is taken for the bundle the project's build made, `"dist/server/index.cjs"` say, which is what Reddit runs: Node runs it as it is, and it's loaded again whenever the build writes it. Keep the build going with `alongside`. The source is quicker to change and is run by default; the bundle is for when the two differ, as [reddit.md](reddit.md) says they can. |
| `port` | The shell's port. The post's pages are served from the next one. Defaults to 5300, or the next free pair. |
| `cron` | `false` stops `devvit.json`'s cron tasks firing on schedule. They can still be run by hand. A recurring job the app starts itself, with `scheduler.runJob({ cron })`, still runs. |
| `installTrigger` | `false` stops `onAppInstall` being sent at startup. |
| `freshStorage` | `false` lets the pages keep their `localStorage` between runs. By default each run starts them empty. |
| `alongside` | Other commands to keep running beside the emulator, like a watcher that regenerates a file. Each runs in the project's folder and stops with the emulator. |
| `built` | `true` runs the bundle the project's build makes of its server, in place of its source: the file devvit.json's `server` names, `dist/server/index.cjs` unless it says otherwise, kept built by devvit.json's `dev` script, which runs beside the emulator. It's what Reddit runs, and [reddit.md](reddit.md) says where it differs from the source. |
| `quiet` | `true` keeps what the app writes to the console out of the terminal. It's kept with the run it was written in, and printed for a run that fails. For tests, where a busy app's lines bury the results: `startEmulator({ quiet: true })` says it for one run. |
| `keepServerMemory` | `true` keeps the server's memory for the whole run. By default it's dropped after two idle seconds, so an app that leans on it fails here every time and not now and then, as on Reddit. |
| `devOptions` | The project's own switches, menus, text boxes and buttons for its debug tools, shown in the shell's General tab and read by its pages. See "Switches for them in the shell" below. |
| `latency` | How long the app waits for what it asks, as a share of how long Reddit takes. `1` has each of a page's requests, and each call the server makes of Redis, the Reddit API and the rest, wait as long as on Reddit, as recorded there, `0.5` half as long, and `2` twice. `1` when left out. `0` has everything answered at once, for browser tests say. The shell's General tab changes it while the emulator runs. The seed never waits. See "How long things take" in [reddit.md](reddit.md). |
| `pagePolicy` | `false` has the browser only report what Reddit's policy for a page would block, and block nothing. See [rules.md](rules.md). |
| `frameAllow` | What a post's page may use that Reddit's frame doesn't give one, by the names in an iframe's `allow`: `["microphone"]`. For a tool of the app's own that's only there in development, such as one that records notes: on Reddit the page still won't have it. |
| `experiments` | Which variant of each experiment the app is given: `{ new_onboarding: "enabled" }`, in a page and from the server's `experiments.experimentVariant`. Only for experiments `devvit.json` names under `featureConfig.experiments`, as on Reddit. |
| `approved` | `true` once Reddit has approved this version of the app. Until then it's a prerelease, as in a playtest: its notifications reach only its owner, and it can't badge a post in the games drawer. See "What Reddit has to let an app have" below. |
| `granted` | What Reddit has let the app have, which asking in `devvit.json` isn't enough for: `{ notifications?, blob?, externalEndpoints?, globalRedis? }`, each `true` for an app that has it. See below. |
| `limits` | Reddit's limits, to change or drop: `{ redisStorage: 5e9 }`, or `false` for none. The names are in [rules.md](rules.md). |
| `sites` | What answers the app's server in place of a site it fetches from, by the site's name: `{ "discord.com": () => new Response(null, { status: 204 }) }`, so a webhook or an API is answered here and not by the real one. Reddit's rules on `fetch` hold first. What was sent is in `emu.fetched()`. See "The server's `fetch`" in [rules.md](rules.md). |
| `beforeInstall` | `(emu) => void`, for what was there before the app was installed and its `onAppInstall` reads: a flair template, a wiki page, something kept in `redis.global` for every installation. Runs before any subreddit is sent `onAppInstall`, and again on Reset. Gets the same `emu` as `seed`. |
| `seed` | `(emu) => void`, which fills the subreddit. Runs after `onAppInstall`. |

## A tool of the app's own, for development only

A debug panel, a recorder for notes, a button that runs a script on this machine: a page can have tools that are there
while it's being worked on and never reach Reddit. It takes two halves, and the emulator needs telling about neither.

**In the page**, load it behind `import.meta.env.DEV`, which is `false` in a build, so the build leaves out the import
and everything only it brings:

```ts
if (import.meta.env.DEV) void import("./dev/notes")
```

**On this machine**, for what a page can't do, such as writing a file or running a command, answer the page from a Vite
plugin. The emulator serves the pages with the project's Vite config, so the plugin's routes are on the page's own
address. `apply: "serve"` keeps it out of a build:

```ts
import fs from "node:fs"
import type { Plugin } from "vite"

export const notes = (): Plugin => ({
	name: "notes",
	apply: "serve",
	configureServer(server) {
		server.middlewares.use("/__notes", async (req, res) => {
			if (req.method !== "POST") return void res.writeHead(405).end()
			const parts: Buffer[] = []
			for await (const part of req) parts.push(part as Buffer)
			fs.appendFileSync("notes.txt", `${Buffer.concat(parts)}\n`)
			res.writeHead(204).end()
		})
	},
})
```

Add `notes()` to `plugins` in `vite.config.ts`, and the page can `fetch("/__notes", { method: "POST", body: "…" })`.
Name the route anything but `/api/…`, which goes to the app's server, `/internal/…` and `/__emu/…`. Another
site's page can't ask it (see "Who the emulator answers" in [rules.md](rules.md)). A change to the plugin needs the
emulator restarted.

- For the microphone, the camera or anything else Reddit's frame keeps from a page, say so in `frameAllow`. The browser
  asks the first time.
- `freshStorage: false` keeps what the tool has in `localStorage` when the emulator restarts, along with the rest of
  what the pages keep there.
- Put what it writes somewhere git ignores. `devvit upload` leaves that out of the source it sends too.

To be sure none of it ships, build, and search `dist` for a word only the tool has.

### Switches for them in the shell

A debug panel's own switch covers the app it's there to help with, and a tool turned on by a line in the code is turned
off by changing the code. `devOptions` in the config puts them in the shell's General tab instead:

```ts
import { defineConfig, defineDevOptions } from "devvit-emu"

const devOptions = defineDevOptions({
	debugPanel: { type: "boolean", label: "Debug panel", defaultValue: true },
	fontLab: { type: "boolean", label: "Font lab", helpText: "Tries other fonts on the question card." },
	look: { type: "select", label: "Look", options: [{ label: "Own look", value: "own" }, { label: "Snow", value: "snow" }] },
	playerName: { type: "string", label: "Player's name", defaultValue: "somebody" },
	audit: { type: "action", label: "Audit the board" },
})

export default defineConfig({ devOptions })
```

| `type` | In General | In the page |
| --- | --- | --- |
| `boolean` | A switch, off unless `defaultValue` is `true` | `true` or `false` |
| `select` | A menu, on its first option unless `defaultValue` names another's `value`. With it focused, the up and down arrows go through a long list without opening it | The `value` chosen |
| `string` | A text box. Leaving it, or Enter, gives the page what's typed, and Escape puts back what was there | The text |
| `action` | A **Run** button, which can't be pressed while nothing in a page is listening | Nothing to read: whatever is listening does it |

Each needs a `label`. `helpText` is said when the pointer rests on it. What has a value is an option, and what only
happens is an action. In React:

```tsx
import { useDevAction, useDevOption } from "devvit-emu/dev-react"

const look = useDevOption("look")
useDevAction("audit", () => audit(board))
```

Without it, `devvit-emu/dev` has `devOption(name)` to read one, and `onDevOption(name, listen)` and `onDevAction(name,
act)`, which each give back what stops them.

- A change reaches every page that's showing where it is, without loading it again. An action is done by everything
  that's listening, so with two posts in the feed that are, it's done twice. A component listens while it's mounted.
- What's chosen is kept by the browser, for each app, through a reload, a restart and Reset.
- Anywhere but in the emulator, in a build, on Reddit or in a test, an option is `undefined` and an action never comes.
  A page opened in a tab of its own, with no shell around it, has what each option starts as.

**A switch doesn't keep a tool out of a build.** It's only known while the page runs, so a build has to take in
whatever it might turn on. What leaves a tool out is `import.meta.env.DEV`, around the import itself:

```tsx
const FontLab = import.meta.env.DEV ? lazy(() => import("./dev/FontLab")) : null

const on = useDevOption("fontLab")
return <Suspense>{FontLab && on && <FontLab />}</Suspense>
```

That's also loaded only once it's turned on. With `useDevOption("fontLab") && …` alone, Font Lab would be uploaded with
the app. The hooks themselves are a few lines and harmless in a build.

To have a wrong name or value be an error as it's typed, say in the config what the options are:

```ts
declare module "devvit-emu/dev" {
	interface Register {
		devOptions: typeof devOptions
	}
}
```

Where the page is type-checked apart from the config, put the options and this in a file both take in. Import
`defineDevOptions` from `devvit-emu/dev` there, which has nothing of Node's in it.

## What Reddit has to let an app have

Some of what an app asks for in `devvit.json`, Reddit has to agree to. The emulator refuses each as Reddit does, in
Reddit's words, until the config says Reddit has agreed:

```ts
export default defineConfig({
	users: [{ name: "dev_dana", moderator: true, owner: true }, { name: "alice" }],
	approved: true,
	granted: { notifications: true, blob: true },
})
```

| | Without it, as Reddit answered |
| --- | --- |
| `approved` | A notification to anybody but the app's owner fails, "prerelease apps can only send push notifications to their owner". `requestShowGameBadge` is refused: "app is not authorized to show game badges". |
| `granted.notifications` | Once approved, a notification to anybody but the owner still fails. What Reddit says then hasn't been recorded, so it's the emulator's words. Granted and not approved, it's still a prerelease, as Reddit answered an app that had been granted them. |
| `granted.blob` | An app that asks for blob storage isn't installed: "Your app bundle failed to link: No plugin typed …BlobService". The shell says so, and nothing is seeded. |
| `granted.externalEndpoints` | The app is installed, and `externalEndpoints.getCallbackUrl` and `getExternalUrl` are refused: "7 PERMISSION_DENIED: external endpoints are not enabled for this app". A call from outside is turned away. |
| `granted.globalRedis` | `redis.global` is refused: "9 FAILED_PRECONDITION: global redis is not supported on this app". |

Opting in to notifications needs nothing from Reddit, and nor does a notification to the owner. A notification
that isn't delivered is in its recipient's inbox in the shell all the same, saying why.

## A base for the shell and the tests

What Reddit is like for the app is the same in the shell and in the unit tests: who's there, the subreddits it's on,
what Reddit has approved and granted. Write it once, in `devvit-emu.base.ts` beside the config, and spread it into
both:

```ts
// devvit-emu.base.ts
import { defineBase } from "devvit-emu"

export default defineBase({
	users: [{ name: "dev_dana", id: "t2_abc123", moderator: true }, { name: "alice" }],
	subreddits: ["my_game_dev", "MyGame"],
	granted: { notifications: true },
})
```

```ts
// devvit-emu.config.ts
import { defineConfig } from "devvit-emu"
import base from "./devvit-emu.base"
import { seed } from "./src/server/emuSeed"

export default defineConfig({
	...base,
	port: 5183,
	settings: { openaiApiKey: process.env.OPENAI_API_KEY },
	seed,
})
```

```ts
// tests/setup.ts
import { setupTestPlatform } from "devvit-emu/testing"
import * as vitest from "vitest"
import base from "../devvit-emu.base"

await setupTestPlatform(vitest, { ...base })
```

A base takes `users`, `subreddit`, `subreddits`, `subredditType`, `elsewhere`, `settings`, `experiments`, `limits`,
`approved`, `granted`, `sites` and `appUserId`. What's the emulator's alone, its port, its seed, what runs alongside it, isn't
a base's, and `defineBase` says so, so that the tests never take the shell's seed by mistake. In TypeScript the type is
`EmuBase`, for `export default { ... } satisfies EmuBase`.

- **Keep secrets out of it.** It's kept in git and read by tests. The config reads them from the environment.
- **A spread is shallow.** A config that adds settings to the base's writes `settings: { ...base.settings, openaiApiKey }`.
- **It imports nothing heavy.** It's facts, not code, so a test that imports it doesn't load the seed or the app's server.
- **A test setup can leave it out**, for a world of its own, or write a key after it for what those tests do differently.

The CLI doesn't look for it: the config brings it in. A project that doesn't share needs no base.

## People

What a user's profile says, for an app that weighs up who it's dealing with, like a mod tool looking for bots. Each
is optional, and one left out is as an account nobody has dressed up:

```ts
users: [
	{ name: "mod_mia", moderator: true },
	{
		name: "deals_4_u",
		createdAt: "3 days ago", // or milliseconds, or a Date; 400 days ago unless it says
		linkKarma: 5000, // 1 unless it says, as is commentKarma
		commentKarma: 12,
		displayName: "Hot deals daily", // the username unless it says
		about: "Follow my links!",
		nsfw: true,
		socialLinks: [{ outboundUrl: "https://example.com", title: "Shop", type: "CUSTOM" }],
		verifiedEmail: false, // true unless it says
		premium: false,
		admin: false,
	},
	{ name: "gone_now", suspended: true },
	{ name: "quietly_gone", shadowbanned: true },
	{ name: "left_reddit", deleted: true },
]
```

What a trigger says of who did something carries the same: their `description` is the profile's `about`, their
`karma` its two karmas added up, and `isGold` and `suspended` as given. `emu.user(name).update(...)` changes any of it partway through a run, and `emu.user(name, { ... })`
makes somebody new with it. What they've posted before, anywhere, is in "What was already there" below.

A deleted account is as Reddit answered of one: nobody by that name, its posts and comments listed as a 404, and
what it posted read back by `[deleted]`, a post without its text and a comment with it.

A suspended account, which Reddit's profile page calls banned, and a shadowbanned one are as Reddit answered of
each: nobody by that name, to `getUserByUsername` and to Reddit's `UserAbout` asked itself, and their posts and
comments listed as a 404. What they posted is still there, and a post of theirs read by its id is still theirs.

## The seed

The seed runs once the server is up and `onAppInstall` has been sent, and again on **Reset**. It gets `emu`.

A seed says two kinds of thing, and they're kept apart:

- **What was already there**, before the app was looking: a post from last week, what somebody has posted on other
  subreddits, a comment with a score of 40. `emu.createPost`, `emu.addComment`, and someone's `posted` and
  `commented`. These take anything, a time in the past included, on any subreddit, and **send nothing**: the app finds
  them when it looks, as it would on Reddit.
- **What somebody does now**: posting, commenting, voting, reporting, removing. Someone's `submit`, `comment`,
  `vote` and the rest, below. These are held to Reddit's rules, as in the shell, a banned user can't post, and **send
  the triggers Reddit sends**. Each resolves once the app has answered them.

Each person is one object, `emu.user(name)`, to keep for the whole seed. What they'd done is in the past tense,
`posted` and `commented`, and what they do now in the present, `submit` and `comment`:

```ts
async seed(emu) {
	const bot = emu.user("deals_4_u", { createdAt: "1 day ago", linkKarma: 2, verifiedEmail: false })
	const mia = emu.user("mod_mia")

	// Already there: what the bot posted elsewhere before it came here, and last week's thread.
	bot.posted({ in: "FreeKarma4U", title: "Upvote me", link: "https://example.com/deal", createdAt: "20 hours ago", score: 54 })
	bot.commented({ in: "AskReddit", text: "Check my profile", createdAt: "2 hours ago" })
	const thread = mia.posted({ title: "Weekly thread", createdAt: "2 days ago", text: "Say hello." })

	// Now: they comment, and the app hears of it in onCommentCreate.
	const pitch = await bot.comment(thread, "DM me for deals!")
	await mia.moderate("remove", pitch)
}
```

A time is milliseconds, a `Date`, or how long ago, `"3 days ago"`, `"20 minutes ago"`. A subreddit nobody has named
before, like `FreeKarma4U` above, is made when it's first named, as one the app can read and isn't installed on.
Somebody posting can't say when they posted or what score it has: `submit` refuses it, and says to use `createPost`.

| `emu.` | |
| --- | --- |
| `as(user?, post?)` | An actor: someone, optionally looking at a post. `user` is a name, an id, `{ name, id? }` for someone not in `users` (a made-up player), or `null` for logged out. Left out, it's the first user. An id in `{ name, id }` may come with or without its `t2_`. |
| `createPost(input)` | A post that was already there: `{ title, text?, link?, postData?, entry?, heightPixels?, author?, in?, createdAt?, score?, edited?, nsfw?, spoiler?, id?, adPayload?, distinguished? }`. `id` gives it one of its own, which `/?post=<id>` opens. `text` makes a text post and `link` a link post; neither is the app's own kind, which `postData` and `entry` go with. The app's account is the author unless `author` says, and `null` is it too. `in` is the subreddit, any name. `adPayload` makes it a promoted post, whose page reads it with `getAdPayload()` where devvit.json has `"ad": true`, 2 KB at most. Nothing is sent for it. |
| `addComment(input)` | A comment that was already there: `{ on?, in?, text, author?, createdAt?, score?, edited?, distinguished? }`, `distinguished` being `"moderator"` or `"admin"`. `on` is a post or the `t1_` id of a comment it replies to. With only `in`, it's on the newest post there by somebody else, or on one made for it. Nothing is sent for it. |
| `post(ref)`, `posts()` | Find a post by id, URL or permalink. Every post that isn't deleted, newest first. |
| `comments(on?)`, `banned()`, `modmail()` | What there is to read back: every comment in the subreddit, or on one post, oldest first, with `removed` on the ones that are; who's banned; and the modmail, the newest conversation first, each with its `messages`, oldest first, as `{ author, internal, body }`. |
| `writeWiki(page, content, { subreddit? })` | Writes a wiki page, making it if need be. With `subreddit`, it's another subreddit's wiki. |
| `wikiPage(page, { subreddit? })` | What a wiki page holds, or `undefined` if there's none. |
| `user(name, account?)` | Someone by name or id, to keep: who they are, `.id`, `.name`, `.profile`, `.createdAt`, and `.update(changes)`, which changes what their profile says; what they'd done, `.posted(input)` and `.commented(input)`, which are `createPost` and `addComment` with them as the author; and everything an actor does, below, in the subreddit being acted in (`emu.in(name).user(...)` for another). `account` and `update` take what "People" above lists, and `createdAt`; a field given as `undefined` goes back to the default. One nobody has met is made, and the shell lists them, in People and to view as. |
| `setUserFlair(user, { template?, text?, cssClass? })` | Gives someone flair in the subreddit, which `getUserFlairBySubreddit` reads back: one of its user flair templates, by text or id, with its colours, as a moderator picks one, or text of its own. `null` takes it away. |
| `writeModmail({ from, subject, body })` | Writes to the subreddit's moderators as `from`, which starts a conversation, and sends `onModMail`. Resolves with the conversation's id once the app has answered. With `conversation: id` in place of `subject`, writes in that one instead, as whoever it's with or a moderator, and `internal: true` makes a moderator's a note only moderators see. |
| `automodFilter(target, reason?)` | Has AutoModerator hold a post or a comment (`t1_…`) back, as the shell's button does: it's in the mod queue, reads as removed, and `onAutomoderatorFilterPost` or `onAutomoderatorFilterComment` is sent. |
| `createFlairTemplate(input)` | Makes one of the subreddit's flair templates: `{ text, id?, type?: "post" \| "user", modOnly?, textColor?, backgroundColor? }`. Give `id` for one the subreddit has on Reddit and the app names in its code. A `flairId` or `flairTemplateId` the subreddit has no template for is refused. |
| `external(path, init?)` | Calls one of the app's external endpoints as a caller outside Reddit: `emu.external("/external/weather/update", { method: "POST", body: { temp: 3 } })`. It comes with a managed token, unless `path` is a callback URL the app made. Answers with the app's `Response`. See [emulated.md](emulated.md). |
| `trigger(name, { post?, comment?, by? })`, `runTask(name, data?)` | Send one of `devvit.json`'s triggers by hand, with what Reddit would send about the post, comment and person given, or the newest there is, or run one of its scheduler tasks now. Each answers with what the app answered, and throws where Reddit wouldn't have taken that. |
| `advance(ms)` | Moves the clock forward, stopping at each time something comes due on the way, on any subreddit, and running it then: one-off jobs, and cron tasks for each minute of their schedule. A job one run starts for later runs later in the same move, so a queue worked through a job at a time gets worked through. `Date` follows, in the server and the pages. Timers in the app don't jump. |
| `until(condition, { within?, about? })` | Moves the clock on a minute at a time, as `advance` does, until `condition` answers with something true: `await emu.until(() => emu.banned().some((user) => user.name === "spammer"))`. For an app whose work is done by jobs minutes apart, where how many minutes is the app's business. It gives up after `within` milliseconds of the emulator's clock, an hour unless given, and throws, with why `about` is as it is if that's named. |
| `log(text)` | A line in the terminal and the shell's activity log. |
| `fetched(site?)` | What the app's server sent to sites outside Reddit with `fetch`, oldest first, each with its `method`, `url`, `body` where it was text, the `status` that came back or what it `failed` with, whether `sites` answered it (`bySites`), and the `run` it was sent in. `site` keeps one site's and the names under it: `emu.fetched("discord.com")`. |
| `runs(filter?)`, `why(of)` | The runs of the app's server that are kept, each with what set it off, what the app said in it and the Redis keys it read and wrote, and why something is as it is, as text: `emu.why("alice")`. On every subreddit. See [runs.md](runs.md). |
| `subreddits`, `in(name)` | Every subreddit the app is installed on, and the same `emu` for another of them: `emu.in("other").createPost(...)`. |
| `elsewhere(name)` | A subreddit the app isn't installed on, to put things in: `createPost`, `addComment`, `post`, `posts`, `writeWiki` and `wikiPage`. One the config's `elsewhere` doesn't name is made. A post there is a text post by the first user unless it says otherwise. |
| `appName`, `subreddit`, `users` | What the emulator was started with. |

An actor is how the seed does things as someone. `emu.user(name)` is one, and so is `emu.as(...)`, which is also
for nobody logged in, `emu.as(null)`, and for the first user, `emu.as()`:

| Actor | |
| --- | --- |
| `fetch(path, init?)` | Calls the app's server as them, as a page they have open would. |
| `get(path)`, `post(path, body?)` | `fetch` for JSON. They throw unless the answer is 2xx. |
| `ask(path, body?)` | The same, without throwing: `{ ok, status, data }`. A POST of `body` when there is one, a GET otherwise. |
| `purchase(sku, metadata?)` | Buys one of `devvit.json`'s products as them: the app's `fulfillOrder` is asked, and its answer delivers the order or turns it back. Answers `{ delivered, orderId, reason }`, where `reason` is what the page would be told. Nothing is paid. |
| `run(fn)` | Runs code with them as Devvit's `context`, so the app's own imports work in it: `@devvit/web/server`, or one of the app's route handlers called directly. |
| `viewing(post)` | The same actor, looking at another post: `emu.user("alice").viewing(poll)` is `emu.as("alice", poll)`. |
| `as(user)` | Someone else, looking at what this actor is looking at: `owner.viewing(post).as(player)`. |
| `submit({ title, text?, link?, flair?, nsfw?, spoiler? })` | Posts, now, as Reddit's form does: a title, a link if there is one, and text, under the link where there is. `flair` is a post flair template's id. Answers with the post. |
| `comment(on, text)` | Comments on a post, or replies to a comment (`t1_…`). Answers with the comment. |
| `edit(target, text)`, `delete(target)` | Changes the text of their own text post or comment, or deletes it. |
| `vote(target, 1 \| 0 \| -1)`, `report(target, reason?)` | Votes, or takes a vote back, and reports. |
| `moderate(kind, target)` | What a moderator does to a post or comment: `"remove"`, `"spam"`, `"approve"`, `"lock"`, `"unlock"`, `"sticky"`, `"unsticky"`. |
| `removalReason(target, { reason, message?, notify?, as?, note?, lock? })` | Says why something they removed was removed, as "Add removal reason" does: one of the subreddit's removal reasons by title or id, or Reddit's own, "Breaking platform rules", and its message, or `message`, to whoever wrote it, as a locked comment under it unless `notify` says `"modmail"` or `"none"`, and as the subreddit's Mod Team unless `as` says `"moderator"`. |
| `menu(label, on?)` | Chooses one of the app's menu items, by its label: on a post or a comment, or on the subreddit. Answers `{ toast, navigateTo, form }`, what the app had Reddit do. `form.submit(values)` fills in and sends the form it opened, as the same person, about the same thing: `const { form } = await mod.menu("Report author", comment); await form?.submit({ why: "spam" })`. Throws where Reddit wouldn't have taken the app's answer. |
| `flair(post, flair)` | Gives a post one of the subreddit's post flairs, by its text or its id, as Reddit's picker does: a moderator to any post, its author to their own. `null` takes it away. `onPostFlairUpdate` is sent. |
| `ban(user, { reason?, days? })`, `unban(user)`, `mute(user, note?)`, `unmute(user)` | What a moderator does to somebody from Reddit. Each is in the moderation log, so `onModAction` is sent: an app that acts on a moderator's own ban or unban hears of it this way. |

These last are what somebody does now: Reddit's rules hold, and the triggers for it are sent, each resolving once the
app has answered.

```ts
async seed(emu) {
	// Through the app's own route, as a user's page would call it.
	const { url } = await emu.as("mod_mia").post("/api/publish", { title: "A quiz", postData: quizData })

	// Two hundred made-up players, each looking at the post.
	for (let i = 0; i < 200; i++)
		await emu.as({ name: `player${i}` }, url).run(() => app.request("/api/vote", { method: "POST", body: "…" }))
}
```

`emu` can be imported too, by whatever the seed calls, so it needn't be handed down to every helper:

```ts
import { emu } from "devvit-emu"

/** Plays a round as a made-up player, on the post the caller is looking at. */
export const playAs = async (owner: EmuActor, player: { id: string; name: string }, guess: unknown) => {
	const played = await owner.as(player).ask("/api/guess", guess)
	if (!played.ok) emu.log(`A guess as ${player.name} answered ${played.status}`)
}
```

A request through an actor costs about a third of a millisecond, so going through the app's routes is quick too.

## How a subreddit is dressed

A subreddit in `subreddits` can be dressed as its moderators would set it up on Reddit. The shell draws it, and the
app reads it with `getCurrentSubreddit()` (`title`, `description`, and `settings.communityIcon`, `bannerImage`,
`primaryColor`, `bannerBackgroundColor`) and `getSubredditStyles(id)`.

```ts
subreddits: [{
	name: "playground",
	title: "The Playground",
	description: "Where Gatekeeper watches the door.",
	icon: "assets/icon.png",          // a picture in the project, from its root, or an address
	banner: "assets/banner.jpg",
	mobileBanner: "assets/mobile-banner.png",  // what Reddit's apps show, uploaded apart from the banner
	colors: { base: "#4F46E5", key: "#46D160", pinned: "#F5A623", bannerBackground: "#1E1850" },
}],
```

- A picture in the project is kept as Reddit keeps a subreddit's, as was recorded: at
  `https://styles.redditmedia.com/<subreddit id>/styles/communityIcon_<id>.png?width=256&s=…`, the banner in
  `bannerBackgroundImage` with `bannerImage` left empty, and the mobile banner in `mobileBannerImage`, with
  `getSubredditStyles` giving each with a query of its own. The app's server and pages load them from there, and
  the shell draws them. An address stays as it was.
- Colours are 6-digit hex. Anything else, or a picture that isn't there, stops the emulator with what to change.
- The app can change the description, with `subreddit.updateSettings`, and the shell shows it. It can't change the
  title, which Reddit was recorded leaving as it was, nor the icon, banner or colours, which the SDK has no call for.
- Left out, a subreddit is as Reddit gives one nobody has dressed: its name for a title, and the rest empty. Reset
  dresses it again as the config has it.
- The colours are the three a moderator sets on Reddit, as it names them there, and are read back as Reddit was
  recorded giving them: Key in the settings' `primaryColor`, in lower case, with `keyColor` left empty; and in
  `getSubredditStyles`, Base as `backgroundColor`, Key as `primaryColor` and Pinned as `highlightColor`, in capitals.
- The shell colours the subreddit's page by them, light and dark, as Reddit works it out: Base the page, its panels,
  pills and words; Key Join, Mod Tools and the other main buttons, the sidebar's figures, and the "r/" icon where
  there's no picture; Pinned a pinned post, or Base where there's no Pinned. Each part keeps the lightness of
  Reddit's own colour for it, in HSLuv, and takes the subreddit's hue and saturation, so a colour is a tone rather
  than what's painted. Left out, a part is Reddit's own.

## Several subreddits

An app installed on several subreddits may behave differently on each. `subreddits` installs it on several here:

```ts
export default defineConfig({
	subreddits: ["connectle", { name: "connectle_fr", moderators: ["mia"], settings: { language: "fr" } }],
	users: [{ name: "mia", moderator: true }, { name: "alice" }],
	async seed(emu) {
		emu.createPost({ title: "On the first" })
		const fr = emu.in("connectle_fr")
		fr.createPost({ title: "Sur l'autre" })
		await fr.as("mia").post("/api/publish", { title: "Un quiz" })
	},
})
```

- **The first is where the shell opens**, and where the seed's `emu` acts. `emu.in(name)` is the same for another:
  everything it does, it does there.
- **The app has one server**, whose memory all of them share. Each request says which subreddit it's for, as on
  Reddit.
- **Each subreddit has its own** posts and comments, moderators, bans, flair and moderation log, settings, Redis keys,
  scheduled jobs, blob storage and wiki. Each is sent `onAppInstall`, and its own triggers.
- **The same people are on all of them.** Who moderates is that subreddit's `moderators`, or else whoever `users`
  says. Who it lets in is its `type`, or else `subredditType`. The `global` settings in `devvit.json` are shared.
- **What crosses between them** is what crosses on Reddit: most of another subreddit can be read, and little
  changed but its wiki and its mod notes. See [emulated.md](emulated.md).
- **Reset** empties and seeds all of them.

`elsewhere` is for subreddits the app isn't installed on, which an app meets when it's handed a link to a post
somewhere, or reads a wiki that's kept in one place:

```ts
export default defineConfig({
	subreddits: ["connectle"],
	elsewhere: ["geography", { name: "members_only", type: "private" }],
	async seed(emu) {
		const there = emu.elsewhere("geography")
		const post = there.createPost({ title: "Where is this?", text: "A post that's nothing to do with the app." })
		there.addComment({ on: post, text: "Lisbon." })
		there.writeWiki("index", "Their own wiki.")
	},
})
```

- The app reads it and changes nothing there, its wiki included. The wiki can't be read either until the seed has
  put a page in it, as a wiki nobody has opened is closed on Reddit.
- It has no app: no settings, triggers, jobs or pages, and the shell doesn't show it. It's `"public"` unless it says.
- A subreddit in neither list gets the 404 Reddit gives a name nobody has.
- A private one is read like any other here. Reddit wasn't asked about that.
