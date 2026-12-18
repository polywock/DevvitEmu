import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { startEmulator, type Emulator } from "../src/emulator.ts"
import { ask } from "./support.ts"

/**
 * The playground (`npm run playground`) seeds without a hitch, and leaves something in every panel of the shell,
 * which is what it's for. Nothing else is held of it: it's there to be looked at.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
let emulator: Emulator
let shell: URL

before(async () => {
	emulator = await startEmulator({ root: path.join(here, "../playground"), open: false, port: 5970 })
	await emulator.ready
	shell = new URL(emulator.url)
})
after(() => emulator?.close())

test("the playground seeds both subreddits with no errors, and fills every panel", async () => {
	const state = (await ask(shell, "/__emu/state")).body
	assert.deepEqual([state.phase, state.error, state.serverError], ["ready", undefined, undefined])
	assert.deepEqual(state.log.filter((entry: any) => entry.kind === "error"), [])
	assert.deepEqual(state.subreddits.map((one: any) => one.name), ["playground", "playground_two"])

	// The app's board is at the top, and Gatekeeper has caught what it was meant to.
	assert.equal(state.posts[0].title, "Gatekeeper board")
	assert.equal(state.posts[0].stickied, true)
	const board = await emulator.emu.as("mod_mia", state.posts[0].id).get<{ caught: { name: string }[] }>("/api/board")
	// Gone Gwen posted while her account was an ordinary one, and deleted it after Gatekeeper had looked.
	assert.deepEqual([...new Set(board.caught.map((one) => one.name))].sort(), ["fresh_bot_42", "ghost_gus", "karma_farmer", "listed_lou", "quiet_quinn"])

	assert.ok(state.moderation.queues.modqueue.length > 0)
	assert.deepEqual(state.moderation.lists.map((one: any) => `${one.list} ${one.user}`).sort(), ["banned spam_sam", "contributor regular_rae", "muted karma_farmer"])
	// The notes moderators keep, and the one a removal reason leaves on whoever's post it was.
	assert.deepEqual(state.moderation.notes.map((note: any) => note.type).sort(), ["NOTE", "NOTE", "NOTE", "REMOVAL"])
	assert.deepEqual(state.moderation.notes.filter((note: any) => note.user === "karma_farmer" && note.type === "NOTE").map((note: any) => note.label), ["SPAM_WARNING", "SPAM_WATCH"])
	assert.equal(state.modmail.length, 3)
	assert.equal(state.jobs.length, 1)
	assert.deepEqual(state.payments.orders.map((order: any) => `${order.sku} ${order.status}`), ["supporter DELIVERED"])
	assert.ok(state.messages.some((message: any) => message.to === "mod_mia"))
	// People wear the subreddit's user flair, with its colours, and the regular keeps the class Gatekeeper trusts.
	assert.deepEqual(state.userFlairTemplates.map((one: any) => one.text), ["Regular", "Puzzler", "Mod"])
	const rae = state.users.find((user: any) => user.name === "regular_rae").id
	assert.deepEqual([state.userFlair[rae].text, state.userFlair[rae].backgroundColor, state.userFlair[rae].cssClass], ["Regular", "#46d160", "trustedproof"])
	// Something a moderator took down with a reason, said under it by the Mod Team, and something waiting for one.
	const repost = state.posts.find((post: any) => post.title === "Look at my cat")
	assert.deepEqual([repost.removedBy, repost.removalReason], ["mod_mia", "Avoid reposts"])
	assert.ok(state.comments.some((one: any) => one.parentId === repost.id && one.author === "playground-ModTeam"))
	assert.deepEqual(state.posts.find((post: any) => post.title.startsWith("Free crypto")).removedBy, "mod_mia")
	// The board is badged in the games drawer and tinted, and a moderator who asked hears of each catch.
	assert.equal(state.gameBadge?.postId, state.posts[0].id)
	// Its last catch beside the subreddit's name, on a Devvit that can say it.
	const sdkReddit = path.dirname(createRequire(path.join(here, "../playground/package.json")).resolve("@devvit/reddit/package.json"))
	if (fs.readFileSync(path.join(sdkReddit, "models/Subreddit.js"), "utf8").includes("setCommunityStatus")) assert.match(JSON.stringify(state.communityStatus?.rich), /Gatekeeper caught u\//)
	assert.deepEqual(state.posts[0].background, { light: "#EEF0FFFF", dark: "#15172BFF" })
	const mia = state.users.find((user: any) => user.name === "mod_mia").id
	assert.ok(state.notificationOptIns.includes(mia))
	assert.ok(state.notifications.some((one: any) => one.userId === mia && one.optedIn))
	assert.ok(state.settings.length > 0 && state.triggers.length > 0 && state.menu.length > 0)
	assert.equal((await ask(shell, "/__emu/media")).body.uploads.length, 1)
	assert.equal((await ask(shell, "/__emu/blob")).body.objects.length, 1)
	assert.ok(Object.keys((await ask(shell, "/__emu/redis")).body).length > 0)
	assert.deepEqual(emulator.emu.in("playground_two").posts().map((post) => post.title).includes("Welcome to the other playground"), true)
})

test("the subreddit's look, from the config, is the same to the app, to the shell, and after a reset", async () => {
	const sdk = await import(pathToFileURL(createRequire(path.join(here, "../playground/package.json")).resolve("@devvit/web/server")).href)
	const read = () => emulator.emu.as("mod_mia").run(async () => (await sdk.reddit.getCurrentSubreddit()) as { title: string; description: string; settings: Record<string, string> })
	const shown = async () => (await ask(shell, "/__emu/state")).body.subreddit
	const app = await read()
	const drawn = await shown()
	assert.deepEqual([app.title, drawn.title], ["The Playground", "The Playground"])
	assert.equal(app.description, drawn.description)
	assert.deepEqual([app.settings.primaryColor, drawn.keyColor, drawn.baseColor, drawn.pinnedColor, drawn.bannerBackgroundColor], ["#46d160", "#46D160", "#4F46E5", "#F5A623", "#1E1850"])
	// The app has its icon at Reddit's styles host, as Reddit gives one, and the shell has the same picture from
	// the emulator, as the app's own server does.
	assert.match(app.settings.communityIcon ?? "", /^https:\/\/styles\.redditmedia\.com\/t5_\w+\/styles\/communityIcon_emu[0-9a-z]+\.png\?/)
	const id = /_(emu[0-9a-z]+)\.png\?/.exec(app.settings.communityIcon ?? "")?.[1] ?? ""
	const served = await emulator.emu.as("mod_mia").run(async () => (await fetch(app.settings.communityIcon!)).headers.get("content-type"))
	assert.equal(served, "image/png")
	assert.equal(drawn.icon, `/__emu/media/${id}.png`)
	const picture = await fetch(new URL(drawn.icon, shell))
	assert.deepEqual([picture.status, picture.headers.get("content-type")], [200, "image/png"])
	// It isn't the app's upload, so it isn't in the Media panel.
	assert.equal((await ask(shell, "/__emu/media")).body.uploads.some((one: { id: string }) => one.id === id), false)

	// The app changes the description, and the shell shows it.
	await emulator.emu.as("mod_mia").run(async () => (await sdk.reddit.getCurrentSubreddit()).updateSettings({ description: "Changed by Gatekeeper" }))
	assert.equal((await shown()).description, "Changed by Gatekeeper")
	// Reset puts it back as the config has it, picture and all.
	await ask(shell, "/__emu/act", { body: { type: "reset", userId: "t2_mod_mia" } })
	// Seeded again in full, so that nothing is left running when the emulator closes.
	const settled = async () => {
		const state = (await ask(shell, "/__emu/state")).body
		return state.phase === "ready" && state.subreddit.description === app.description && state.modmail.length === 3
	}
	for (let tries = 0; tries < 200 && !(await settled()); tries++) await new Promise((resolve) => setTimeout(resolve, 50))
	assert.equal((await shown()).description, app.description)
	assert.equal((await fetch(new URL((await shown()).icon, shell))).status, 200)
})
