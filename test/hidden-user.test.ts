import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { ask } from "./support.ts"

/**
 * An app whose devvit.json asks for two things of Reddit that are easy to miss here: not to be told who's looking
 * (`hideUserFromContext`), and which side of an experiment a page is on (`featureConfig.experiments`). It has a
 * file to itself because an emulator is the whole of Devvit's runtime for its process.
 *
 * Neither was asked of Reddit. Both are as Devvit's own schema and client describe them.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

// The emulator reads devvit.json with Devvit's own schema, and an older Devvit's has neither: the keys are passed
// over there, as that Devvit would pass over them.
const schema = fs.readFileSync(path.join(here, "../node_modules/@devvit/shared-types/schemas/config-file.v1.json"), "utf8")
const skip = !schema.includes("hideUserFromContext") && "this Devvit's devvit.json has no hideUserFromContext"

test("an app that hides its user sees everyone as logged out, and is given the experiments it names", { skip }, async () => {
	const said: string[] = []
	const complain = console.error
	console.error = (...parts: unknown[]) => void said.push(parts.map(String).join(" "))
	const emulator = await startEmulator({ root: path.join(here, "fixtures/hidden-app"), open: false })
	try {
		assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
		const shell = new URL(emulator.url)
		const pages = new URL(emulator.webviewUrl)
		const post = emulator.emu.post("post")!

		// Whoever asks, the app's server is told nobody did: a seed acting as someone, and code run as them.
		assert.deepEqual(await emulator.emu.as("seen_mod").get("/api/whoami"), { userId: null, username: null, subreddit: "emu_hidden_test" })
		const sdk = await import("@devvit/web/server")
		await emulator.emu.as("seen_player", post).run(() => assert.deepEqual([sdk.context.userId, sdk.context.postId], [undefined, post.id]))

		// And so is the page: its context names no user, and a request made with its token is nobody's.
		const bridge = JSON.parse((await ask(shell, `/__emu/bridge?${new URLSearchParams({ post: post.id, user: "t2_seen_player", mode: "inline" })}`)).body.name)
		assert.equal(bridge.webViewContext.userId, undefined)
		assert.deepEqual((await ask(pages, "/api/whoami", { headers: { authorization: `Bearer ${bridge.webbitToken}` } })).body, { userId: null, username: null, subreddit: "emu_hidden_test" })
		// The shell still knows who's viewing: it's the app that isn't told.
		assert.deepEqual((await ask(shell, "/__emu/state")).body.users.map((user: any) => user.name), ["seen_mod", "seen_player"])

		// The page is on the side of the experiment the config says, for the one devvit.json names. The other is
		// given to nobody, and the config's author is told why.
		assert.deepEqual(bridge.webViewClientData.featureConfig.experiments, { new_onboarding: "enabled" })
		assert.ok(said.some((line) => /"never_declared".*featureConfig\.experiments/.test(line)), said.join("\n"))
	} finally {
		console.error = complain
		await emulator.close()
	}
})
