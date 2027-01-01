import assert from "node:assert/strict"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { ask } from "./support.ts"

/**
 * A project with no TypeScript in it: `devvit-emu.config.js` and `src/server/index.js`, both found by name. It has
 * a file to itself for the reason the mod tool does: an emulator is the whole of Devvit's runtime for its process.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

test("a project written in JavaScript has its config and its server found", async () => {
	const emulator = await startEmulator({ root: path.join(here, "fixtures/js-app"), open: false })
	try {
		assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
		const base = new URL(emulator.url)
		const state = (await ask(base, "/__emu/state")).body
		assert.equal(state.serverError, undefined)

		// All of this is the config's: devvit.json names another subreddit, and the defaults are other people and another port.
		assert.equal(base.port, "5910")
		assert.equal(state.subreddit.name, "emu_js_test")
		// It says nothing of `latency`, which is Reddit's then. Every other test's config has none, to be quick.
		assert.equal(state.latency.now, 1)
		assert.deepEqual(state.users.map(({ id, name, moderator }: any) => ({ id, name, moderator })), [
			{ id: state.users[0].id, name: "js_mod", moderator: true },
			{ id: state.users[1].id, name: "js_player", moderator: false },
		])

		// Its seed ran, against the server: one visit already, and the post it made is the only one.
		assert.deepEqual(state.posts.map((post: any) => [post.title, post.id, post.kind]), [["Seeded from a JavaScript config", "t3_seeded", "self"]])
		assert.deepEqual(await emulator.emu.as("js_mod").get("/api/visit"), { visits: 2, as: "js_mod", subreddit: "emu_js_test" })
	} finally {
		await emulator.close()
	}
})
