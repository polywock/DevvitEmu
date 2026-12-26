import assert from "node:assert/strict"
import { createRequire } from "node:module"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { ask, errorsLogged } from "./support.ts"

/**
 * The fixture with no post of its own, as a mod tool is. It has a file to itself because an emulator is the whole of
 * Devvit's runtime for its process: two in one would answer each other's calls.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
/** The fixture's own Devvit, for running a line of app code as someone. */
const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/mod-app/package.json")).resolve("@devvit/web/server")).href)

const modTool = await startEmulator({ root: path.join(here, "fixtures/mod-app"), open: false, port: 5902, configFile: path.join(here, "fixtures/mod-app.config.ts") })
after(() => modTool.close())
const base = new URL(modTool.url)

test("an app with only a server gets a thread to work on, and reads it as a tree", async () => {
	{
		assert.deepEqual(await modTool.ready, { phase: "ready", error: undefined })
		const state = (await ask(base, "/__emu/state")).body
		// Nothing was seeded and the app posts nothing, so the emulator put a sample thread there.
		assert.equal(state.posts.length, 1)
		assert.equal(state.posts[0].kind, "self")
		assert.equal(state.comments.length, 4)
		assert.deepEqual(state.entrypoints, {})
		// What the config has frames give a page beyond what Reddit's do, for the shell to put on them.
		assert.deepEqual((await ask(base, "/__emu/bridge")).body.allow, ["microphone"])
		const top = state.comments.find((comment: any) => comment.parentId === state.posts[0].id)
		const mod = state.users.find((user: any) => user.moderator).id

		const ran = (await ask(base, "/__emu/act", { body: { type: "menu", index: 0, location: "comment", targetId: top.id, userId: mod } })).body
		assert.deepEqual([ran.ok, ran.status, ran.ui], [true, 200, { showToast: "Removed 3 comments" }])
		// The answer says which run of the app's server gave it, and the run has what the app asked of Reddit in it.
		const removing = modTool.emu.runs({ kind: "menu" }).at(-1)!
		assert.equal(removing.id, ran.run)
		assert.ok(removing.calls.some((call) => call.call === "Moderation.Remove" && call.failed === undefined), JSON.stringify(removing.calls))
		const after = (await ask(base, "/__emu/state")).body.comments
		assert.deepEqual(after.map((comment: any) => comment.removed && comment.locked), [true, true, true, false])

		// A menu item on a comment that opens a form. The form's request is about that comment, as the menu item's was:
		// Reddit's bridge passes on what Reddit sends, and Bot Bouncer reads the comment it reports off the form's
		// `context.commentId`. Without it, the form fell back to the post and named the post's author.
		const other = after.find((comment: any) => !comment.removed)
		const opened = (await ask(base, "/__emu/act", { body: { type: "menu", index: 2, location: "comment", targetId: other.id, userId: mod } })).body
		assert.equal(opened.ui.showForm.name, "reportAuthor")
		const report = (body: object) => ask(base, "/__emu/act", { body: { type: "form", name: "reportAuthor", values: { why: "spam" }, userId: mod, ...body } })
		// The select setting was never saved, so it's devvit.json's default, which Reddit hands back as a list of one:
		// `"ban"` would have read as "B". And `shout` came from a CommonJS package Node alone couldn't name.
		const told = `BAN u/${other.author} (spam), on ${other.id} in ${other.postId}`
		// Sent as the shell sends it, as having come of the menu item's run, the form's run is said to come of it.
		const sent = (await report({ commentId: other.id, from: opened.run })).body
		assert.deepEqual([sent.ok, sent.status, sent.ui], [true, 200, { showToast: told }])
		const reporting = modTool.emu.runs({ kind: "form" }).at(-1)!
		assert.deepEqual([reporting.id, reporting.name, reporting.cause], [sent.run, "reportAuthor", opened.run])
		assert.match(modTool.emu.why(sent.run), new RegExp(`set off by #${opened.run}\\n[^]*#${opened.run} menu `))
		const author = state.posts[0].author
		assert.deepEqual((await report({ postId: other.postId })).body.ui, { showToast: `BAN u/${author} (spam), on no comment in ${other.postId}` })
		// Saved from the shell's form, it's a list, as Reddit keeps it.
		assert.deepEqual((await ask(base, "/__emu/act", { body: { type: "settings", values: { action: ["report"] }, userId: mod } })).body, { ok: true })
		assert.match((await report({ commentId: other.id })).body.ui.showToast, /^REPORT u\//)
		// Sent by itself, or as coming of a run there isn't, it came of nothing.
		assert.equal(modTool.emu.runs({ kind: "form" }).at(-1)!.cause, undefined)
		await report({ commentId: other.id, from: 9999 })
		assert.equal(modTool.emu.runs({ kind: "form" }).at(-1)!.cause, undefined)

		// A seed does the same in two lines: the menu item by its label, on the comment, and the form it opens.
		const moderator = modTool.emu.as(state.users.find((user: any) => user.moderator).name)
		const { form, toast } = await moderator.menu("Report author", other.id)
		assert.deepEqual([form?.name, toast], ["reportAuthor", undefined])
		const reported = await form!.submit({ why: "spam, from a seed" })
		assert.equal(reported.toast, `REPORT u/${other.author} (spam, from a seed), on ${other.id} in ${other.postId}`)
		assert.equal(reported.form, undefined)
		assert.equal(modTool.emu.runs({ kind: "form" }).at(-1)!.cause, modTool.emu.runs({ kind: "menu" }).at(-1)!.id)

		// Its config doesn't say it has `redis.global`, which Reddit gives very few apps. So the shell doesn't offer the
		// global keys, and a write there is refused as Reddit refuses the app's own.
		assert.deepEqual((await ask(base, "/__emu/redis")).body.scopes, [modTool.emu.subreddit.id])
		const refused = await ask(base, "/__emu/act", { body: { type: "redisSet", scope: "global", key: "shared", contents: "x", userId: mod } })
		assert.equal(refused.status, 400)
		assert.match(refused.body.error, /global redis is not supported on this app/)

		// Its devvit.json asks for Reddit, and a menu brings Redis with it. It never asked for uploads or realtime.
		await modTool.emu.as().run(async () => {
			await sdk.redis.set("allowed", "yes")
			assert.equal((await sdk.reddit.getCurrentSubreddit()).name, "emu_mod_test")
			await assert.rejects(() => sdk.realtime.send("scores", { top: 1 }), /uses realtime without asking for it\. Add "realtime": true under "permissions" in devvit\.json/)
			await assert.rejects(() => sdk.media.upload({ url: "data:image/png;base64,AAAA", type: "image" }), /uses media uploads without asking for it\. Add "media": true/)
			const { newS3Client } = await import("@devvit/blob")
			await assert.rejects(() => newS3Client(), /uses blob storage without asking for it\. Add "blob": true/)
			// And with no "http" in its permissions, it may not fetch at all.
			await assert.rejects(() => fetch("https://not-asked-for.invalid/"), /7 PERMISSION_DENIED: HTTP request to domain: not-asked-for\.invalid is not allowed \(devvit-emu: This app hasn't asked to make requests\./)
		})
		const errors = await errorsLogged(base)
		assert.ok(errors.some((text) => /uses realtime without asking for it/.test(text)), errors.join("\n"))
	}
})

test("what was there before the app: beforeInstall runs ahead of onAppInstall, and flair templates keep the ids they're given", async () => {
	// The config's beforeInstall made a template under the id the subreddit has it by on Reddit, and the app's
	// onAppInstall, sent after, found it.
	await modTool.emu.as().run(async () => {
		assert.equal(await sdk.redis.get("flairAtInstall"), "0ab378aa-a1a0-11ef-bd1f-fe6cc3602208 banned")
		const subredditName = modTool.emu.subreddit.name
		// A post made with a template's id has its flair from the start.
		const flaired = await sdk.reddit.submitPost({ subredditName, title: "Overview for karma_farmer", url: "https://www.reddit.com/user/karma_farmer", flairId: "0ab378aa-a1a0-11ef-bd1f-fe6cc3602208" })
		assert.equal(modTool.emu.post(flaired.id)!.flair?.text, "banned")
		// One the subreddit doesn't have is refused, saying how to make it.
		await assert.rejects(
			() => sdk.reddit.submitPost({ subredditName, title: "Overview for someone", url: "https://www.reddit.com/user/someone", flairId: "not-a-template" }),
			/has no flair template not-a-template\. If it's one the subreddit has on Reddit, make it here too: emu\.createFlairTemplate/,
		)
		await assert.rejects(() => sdk.reddit.setPostFlair({ subredditName, postId: flaired.id, flairTemplateId: "not-a-template" }), /has no flair template not-a-template/)
	})
})

test("people as a mod tool weighs them up: age, karma, profile and links, and the suspended and shadowbanned are nobody", async () => {
	const lookup = async (username: string): Promise<any> => (await modTool.emu.external(`/external/lookup?username=${username}`)).json()
	const farmer = await lookup("karma_farmer")
	// A call from outside Reddit with the app's token is the app's own account on the installation, which has the id
	// the config gave it.
	assert.equal(farmer.as, "emu-mod-fixture")
	assert.equal(farmer.appId, "t2_1cvehhb668")
	assert.equal(farmer.subreddit, "emu_mod_test")
	assert.equal(farmer.externalUrl, `${modTool.url}/r/emu_mod_test/external/`)
	assert.deepEqual(farmer.user, {
		karma: [5000, 12],
		daysOld: 3,
		displayName: "Hot deals daily",
		about: "Follow my links for deals!",
		nsfw: true,
		verifiedEmail: false,
		links: ["CUSTOM Deals https://example.com/deals"],
	})
	// Somebody nobody dressed up reads as before: their name for a display name, nothing about them, no links.
	assert.deepEqual((await lookup("dev_user")).user, { karma: [1, 1], daysOld: 400, displayName: "dev_user", about: "", nsfw: false, verifiedEmail: true, links: [] })
	assert.equal((await lookup("gone_user")).user, undefined)
	assert.equal((await lookup("hidden_user")).user, undefined)
	// Code that asks Reddit itself, as Bot Bouncer's helpers do, is told nobody's there too, as Reddit answered of an
	// account it had banned.
	await modTool.emu.as().run(async () => {
		const { UserAbout } = (globalThis as any).devvit.config.use({ name: "Users", fullName: "devvit.plugin.redditapi.users.Users", methods: {} })
		await assert.rejects(() => UserAbout({ username: "gone_user" }), /^Error: 5 NOT_FOUND: 404 Not Found$/)
		// In seconds, from when the config was read a moment ago.
		assert.ok(Math.abs((await UserAbout({ username: "karma_farmer" })).data.created - (Date.now() - 3 * 86_400_000) / 1000) < 60)
	})
})

test("external endpoints: a managed token for the global ones, and a callback URL, once, for the rest", async () => {
	const lookup = (init: RequestInit = {}) => fetch(`${modTool.url}/external/lookup?username=dev_user`, init)
	// From outside, on the shell's port. A global endpoint wants a token, and takes any here.
	assert.equal((await lookup()).status, 401)
	assert.match(((await (await lookup()).json()) as any).error, /needs the app's token, as "Authorization: Bearer <token>"/)
	assert.equal((await lookup({ headers: { authorization: "Bearer devvit_at_whatever" } })).status, 200)
	assert.equal((await fetch(`${modTool.url}/r/emu_mod_test/external/lookup?username=dev_user`, { headers: { authorization: "Bearer x" } })).status, 200)
	assert.equal((await fetch(`${modTool.url}/r/elsewhere/external/lookup`, { headers: { authorization: "Bearer x" } })).status, 404)
	assert.equal((await fetch(`${modTool.url}/external/nothing-here`, { headers: { authorization: "Bearer x" } })).status, 404)
	// What the caller sent reaches the app as it was sent: a webhook's signature, and its body byte for byte, which
	// is what the signature is of. The token is Reddit's to read, and nothing of the emulator's own goes with it.
	// What the app answers comes back with the headers it gave.
	const bytes = Buffer.from([0, 255, 254, 10, 13, 128])
	const echoed = await fetch(`${modTool.url}/external/echo`, { method: "POST", headers: { authorization: "Bearer x", "x-hub-signature-256": "sha256=abc", "content-type": "application/octet-stream" }, body: bytes, redirect: "manual" })
	assert.deepEqual([echoed.status, echoed.headers.get("x-echoed"), echoed.headers.get("location")], [200, "yes", "/somewhere"])
	assert.deepEqual(await echoed.json(), { signature: "sha256=abc", authorization: null, ours: [], bytes: [...bytes] })
	// One that isn't global takes only a callback URL the app made.
	const done = await fetch(`${modTool.url}/external/done`, { method: "POST", headers: { authorization: "Bearer x" }, body: "{}" })
	assert.equal(done.status, 401)
	assert.match(((await done.json()) as any).error, /takes only callback URLs the app made with getCallbackUrl/)

	// The app makes one from a menu item on a comment, and whoever is handed it calls back in that context, once.
	const state = (await ask(base, "/__emu/state")).body
	const comment = state.comments.find((one: any) => !one.removed)
	const mod = state.users.find((user: any) => user.moderator)
	const made = (await ask(base, "/__emu/act", { body: { type: "menu", index: 1, location: "comment", targetId: comment.id, userId: mod.id } })).body.ui.showToast
	assert.match(made, new RegExp(`^${modTool.url}/r/emu_mod_test/external/done\\?externalToken=devvit_at_emu[0-9a-f]+$`))
	const called = await fetch(made, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ verdict: "fine" }) })
	assert.deepEqual(await called.json(), { by: mod.name, comment: comment.id, said: { verdict: "fine" } })
	assert.equal((await fetch(made, { method: "POST", body: "{}" })).status, 401)
	// The activity log says what came in from outside.
	const log = (await ask(base, "/__emu/log")).body.log.map((entry: any) => entry.text)
	assert.ok(log.includes("External POST /external/done → 200"), log.join("\n"))
})

test("moving the clock stops at each thing due on the way, so what one job starts for later runs in the same move", async () => {
	await modTool.emu.as().run(() => sdk.redis.zAdd("waiting", { member: "first", score: 1 }, { member: "second", score: 2 }))
	await modTool.emu.advance(5 * 60_000)
	const settled: Record<string, string> = await modTool.emu.as().run(() => sdk.redis.hGetAll("settled"))
	assert.deepEqual(Object.keys(settled).sort(), ["first", "second"])
	// Each sweep, at the start of a minute, set a job for half a minute on, and it ran with the clock at that time: the
	// clock didn't jump to the end and run everything there.
	const [first, second] = [Number(settled.first), Number(settled.second)]
	for (const at of [first, second]) assert.ok(Math.abs((at % 60_000) - 30_000) < 2_000, `settled ${at % 60_000}ms into its minute`)
	assert.ok(Math.abs(second - first - 60_000) < 2_000, `${second - first}ms apart`)
})

test("a seed has AutoModerator hold something back, as the shell's button does", async () => {
	const post = modTool.emu.createPost({ title: "Cheap watches", author: "dev_user", text: "link in bio" })
	await modTool.emu.automodFilter(post, "Shop link")
	await modTool.emu.as("dev_mod").run(async () => {
		assert.equal((await sdk.reddit.getPostById(post.id)).removed, true)
		const queued = await sdk.reddit.getModQueue({ subreddit: modTool.emu.subreddit.name, type: "post" }).all()
		assert.ok(queued.some((thing: any) => thing.id === post.id))
	})
	await assert.rejects(() => modTool.emu.automodFilter("t3_nothing"), /automodFilter: no post or comment matches "t3_nothing"/)
})

test("an app that keeps answering its own comment is stopped, and told why, where it would otherwise go on for ever", async () => {
	const thread = modTool.emu.createPost({ title: "Say something", author: "dev_mod", text: "Go on." })
	// The fixture answers "Echo" with the same words, its own answer included. Somebody's comment still resolves.
	await modTool.emu.as("dev_user").comment(thread, "Echo, echo")
	const said = async (body: string) => (await ask(base, "/__emu/state")).body.comments.filter((comment: { postId: string; body: string }) => comment.postId === thread.id && comment.body === body)
	const echoes = (await said("Echo, echo")).filter((comment: { author: string }) => comment.author !== "dev_user")
	// It answered the comment, and then itself, until the tenth answer's trigger wasn't sent.
	assert.equal(echoes.length, 10)
	const stopped = (await errorsLogged(base)).filter((text) => text.includes("keeps setting it off"))
	assert.deepEqual(stopped, ["onCommentSubmit isn't sent: the app keeps setting it off by answering it"])
	// What the log says of it is why, and what to do, with the runs that did it.
	const entry = (await ask(base, "/__emu/state")).body.log.find((one: { text: string }) => one.text === stopped[0])
	assert.match(String(entry.detail), /^onCommentSubmit isn't sent again: the app has set it off by answering it 10 times in a row, and would go on doing it for ever\./)
	assert.match(String(entry.detail), /author\.id === \(await reddit\.getAppUser\(\)\)\.id/)
	assert.match(String(entry.detail), /#\d+ trigger onCommentSubmit on r\/\w+, still going\n {2}called LinksAndComments\.Comment/)
	// Somebody else's comment that starts the same is answered: it's a new line of triggers.
	await modTool.emu.as("dev_user").comment(thread, "Echo again")
	assert.equal((await said("Echo again")).length, 11)
})
