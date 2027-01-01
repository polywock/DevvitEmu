# Devvit Emu

[![npm](https://img.shields.io/npm/v/devvit-emu)](https://www.npmjs.com/package/devvit-emu)

A local Reddit emulator for building and testing Devvit apps: games, mod tools and interactive posts. Your app is up
in your browser in under a second, with no upload or playtest, and reloads as you edit.

**Emulation**

- Your client and server run unchanged on the real `@devvit/web` SDK, with Reddit emulated in memory.
- Redis, the Reddit API (posts, comments, users, moderation, modmail, the wiki), triggers, scheduled jobs, settings,
  realtime, notifications, payments, media uploads and blob storage.
- Tested to answer as real Reddit does, errors included.
- Reddit's limits and `devvit.json`'s permissions enforced, so what would fail there fails here first.

**Prototyping**

- Vite's hot reload for the pages. The server reloads when you edit it, and the data stays.
- A seed fills the subreddit with people, posts and comments, from code.
- Move the clock, run scheduled jobs by hand, and send triggers.
- Your own debug switches, menus, text boxes and buttons beside the app, from a few lines of config, with React hooks.

**The shell**

- The feed, post pages with comments, and the expanded view, at Reddit's sizes for mobile, desktop and fullscreen.
- View as anyone: a moderator, someone else, or logged out.
- Post, comment, vote, report, remove, ban, flair, write modmail, and use the app's menu items and forms.
- A look inside Redis and blob storage, a log of everything the app did, and why it did it.

**Unit testing**

- `devvit-emu/testing`: the same platform without the browser, for Vitest or any runner.
- Each test gets its own copy of a world seeded once.
- Act as anyone, send triggers, and move the clock, running what comes due on the way.
- Snapshots: test a new version's migration on what the old one left.

Use it to develop, and keep `devvit playtest` as the last check before a release.

## Install

```bash
npm install --save-dev devvit-emu
```

```jsonc
// Add a script to package.json:
"emu": "devvit-emu"
```

```bash
npm run emu
```

Run it from the folder `devvit.json` is in. No config needed: it finds the app's server and pages, sends
`onAppInstall`, and opens the browser. Needs Node 22 and `@devvit/web` 0.14, or newer.

## Seed it

Optional. A `devvit-emu.config.ts` (or `.js`) at the project's root says who's on the subreddit and what's in it:

```ts
import { defineConfig } from "devvit-emu"

export default defineConfig({
	users: [{ name: "mod_mia", moderator: true }, { name: "alice" }],
	async seed(emu) {
		// Through the app's own route, as mod_mia's page would call it.
		await emu.as("mod_mia").post("/api/publish", { title: "A quiz" })

		// Or directly, without the app.
		const poll = emu.createPost({ title: "A poll", postData: { question: "Tea?" } })
		emu.addComment({ on: poll, author: "alice", text: "First" })
	},
})
```

## Your own debug switches

Optional. Name your debug tools in the config, and the emulator's main panel has a control for each:

```ts
export default defineConfig({
	devOptions: {
		debugPanel: { type: "boolean", label: "Debug panel" },
		look: { type: "select", label: "Look", options: [{ label: "Plain", value: "plain" }, { label: "Snow", value: "snow" }] },
		playerName: { type: "string", label: "Player's name" },
		audit: { type: "action", label: "Audit the board" },
	},
})
```

```tsx
import { useDevAction, useDevOption } from "devvit-emu/dev-react"

const look = useDevOption("look")
useDevAction("audit", () => audit(board))
```

The page hears of a change without reloading, and on Reddit every option is `undefined`. There's a version without React,
`devvit-emu/dev`. To keep the tools themselves out of your build, see
[Switches for them in the shell](skills/devvit-emu/references/config.md#switches-for-them-in-the-shell).

## In unit tests

The same Reddit without the browser, for tests that call your code directly:

```ts
// vitest.setup.ts
import * as vitest from "vitest"
import { setupTestPlatform } from "devvit-emu/testing"

await setupTestPlatform(vitest, { users: [{ name: "alice" }, { name: "bob" }] })
```

```ts
import * as devvit from "@devvit/web/server"
import { platform } from "devvit-emu/testing"

it("counts a vote", async () => {
	await vote("yes")
	expect(await devvit.redis.get("votes:yes")).toBe("1")
	// As someone else, partway through.
	platform.context.userId = "t2_bob"
})
```

## For AI agents

```bash
npx skills add polywock/DevvitEmu
```

A skill for coding agents (Claude Code, Cursor, Codex and others): setting the emulator up, seeding it, writing tests
on it and reading its errors. It also ships in the package, for `npx skills sync`.

## Docs

The skill is the full reference, written to be read by people too:

- [Guide](skills/devvit-emu/SKILL.md): starting the app, checking on it, and what catches people out
- [Config, seed and debug switches](skills/devvit-emu/references/config.md)
- [The shell](skills/devvit-emu/references/shell.md)
- [What's emulated](skills/devvit-emu/references/emulated.md), and what isn't
- [How Reddit behaves](skills/devvit-emu/references/reddit.md), where apps are most often caught out
- [Reddit's limits and permissions](skills/devvit-emu/references/rules.md)
- [Redis, as Reddit answers it](skills/devvit-emu/references/redis.md)
- [Unit tests](skills/devvit-emu/references/testing.md)
- [Why the app did that](skills/devvit-emu/references/runs.md)
- [Snapshots](skills/devvit-emu/references/snapshots.md)
- [Asking Reddit itself](skills/devvit-emu/references/probe.md): trying a few calls on real Reddit, with `devvit-emu probe`
- [Moving off your own mock](skills/devvit-emu/references/migrating.md)

[Changelog](CHANGELOG.md). BSD 3-Clause licensed.
