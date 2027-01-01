import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { startEmulator, type Emulator } from "../src/emulator.ts"

/**
 * Drives a project's own `@devvit/web/server` against the emulator, so what's checked is that the real SDK accepts
 * what the emulated platform answers. The SDK is the fixture app's, which is this repository's own copy, or that of
 * the project `EMU_TEST_PROJECT` names.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(process.env.EMU_TEST_PROJECT ?? path.join(here, "fixtures/app"))
const skip = fs.existsSync(path.join(root, "devvit.json")) ? false : `no Devvit project at ${root}`

let emulator: Emulator
let sdk: Record<string, any>

before(async () => {
	if (skip) return
	emulator = await startEmulator({ root, open: false, configFile: path.join(here, "fixtures/app.config.ts") })
	await emulator.ready
	sdk = await import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve("@devvit/web/server")).href)
})
after(() => emulator?.close())

test("context is who the actor is and what they're looking at", { skip }, async () => {
	const { emu } = emulator
	const post = emu.createPost({ title: "A post", postData: { kind: "demo", emoji: "héllo ✓" } })
	await emu.as("player_two", post).run(() => {
		assert.equal(sdk.context.username, "player_two")
		assert.equal(sdk.context.userId, "t2_player_two")
		assert.equal(sdk.context.postId, post.id)
		assert.equal(sdk.context.subredditName, "emu_test")
		assert.deepEqual(sdk.context.postData, { kind: "demo", emoji: "héllo ✓" })
	})
	await emu.as(null).run(() => assert.equal(sdk.context.userId, undefined))
})

test("a seed acts as someone else on the same post, asks without stopping at a refusal, and imports emu", { skip }, async () => {
	const { emu } = emulator
	const post = emu.createPost({ title: "Seen by two" })
	const owner = emu.as("mod_one").viewing(post)
	// Someone made up, looking at what the first is looking at. Their id comes as an app's own data keeps one.
	const player = owner.as({ id: "abc123", name: "made_up" })
	assert.deepEqual([player.user?.id, player.user?.name, player.viewedPost?.id], ["t2_abc123", "made_up", post.id])
	await player.run(() => assert.deepEqual([sdk.context.userId, sdk.context.postId], ["t2_abc123", post.id]))
	assert.equal(emu.as({ id: "t2_abc123", name: "made_up" }).user, player.user)

	// A request that answers either way, where `get` and `post` throw at anything but a 2xx.
	const answered = await player.ask<{ username: string; postId: string }>("/api/whoami")
	assert.deepEqual([answered.ok, answered.status, answered.data?.username, answered.data?.postId], [true, 200, "made_up", post.id])
	assert.equal((await player.ask<{ count: number }>("/api/count", { by: 2 })).data?.count, 2)
	const refused = await player.ask("/api/nothing-of-the-kind", { some: "thing" })
	assert.deepEqual([refused.ok, refused.data], [false, undefined])
	assert.ok(refused.status >= 400)
	await assert.rejects(() => player.post("/api/nothing-of-the-kind"), /answered \d+/)

	// The same API, imported by whatever a seed calls, with nothing handed down to it.
	const { emu: imported } = await import("../src/index.ts")
	assert.equal(imported.subreddit.name, emu.subreddit.name)
	assert.equal(imported.posts().some((one) => one.id === post.id), true)
	assert.equal(imported.as("mod_one").user?.name, "mod_one")
})

test("redis: strings, hashes, sorted sets and expiry", { skip }, async () => {
	const { redis } = sdk
	await emulator.emu.as("mod_one").run(async () => {
		assert.equal(await redis.get("missing"), undefined)
		assert.equal(await redis.set("a", "1"), "OK")
		assert.equal(await redis.get("a"), "1")
		assert.equal(await redis.incrBy("a", 4), 5)
		assert.equal(await redis.set("a", "x", { nx: true }), "")
		assert.equal(await redis.exists("a", "missing"), 1)
		assert.deepEqual(await redis.mGet(["a", "missing"]), ["5", null])
		await redis.expire("a", 100)
		// How long it has left, in seconds. Not the time it goes, whatever the name says.
		assert.equal(await redis.expireTime("a"), 100)
		await redis.del("a")
		assert.equal(await redis.get("a"), undefined)

		assert.equal(await redis.hSet("h", { x: "1", y: "2" }), 2)
		assert.equal(await redis.hGet("h", "x"), "1")
		// The SDK asks for this one without saying whose request it is. The emulator has to know anyway.
		assert.equal(await redis.hLen("h"), 2)
		assert.equal(await redis.hGet("h", "nope"), undefined)
		assert.deepEqual(await redis.hMGet("h", ["x", "nope"]), ["1", null])
		assert.equal(await redis.hIncrBy("h", "x", 2), 3)
		assert.deepEqual(await redis.hGetAll("h"), { x: "3", y: "2" })
		assert.deepEqual((await redis.hKeys("h")).sort(), ["x", "y"])
		assert.equal(await redis.hDel("h", ["x", "y"]), 2)
		assert.equal(await redis.type("h"), "none")

		assert.equal(await redis.zAdd("z", { member: "b", score: 2 }, { member: "a", score: 1 }, { member: "c", score: 3 }), 3)
		assert.deepEqual(await redis.zRange("z", 0, -1), [{ member: "a", score: 1 }, { member: "b", score: 2 }, { member: "c", score: 3 }])
		assert.deepEqual((await redis.zRange("z", 0, 1, { reverse: true })).map((m: any) => m.member), ["c", "b"])
		assert.deepEqual((await redis.zRange("z", 2, "+inf", { by: "score" })).map((m: any) => m.member), ["b", "c"])
		assert.deepEqual((await redis.zRange("z", "-inf", "+inf", { by: "score", reverse: true, limit: { offset: 1, count: 1 } })).map((m: any) => m.member), ["b"])
		assert.equal(await redis.zScore("z", "b"), 2)
		assert.equal(await redis.zScore("z", "nope"), undefined)
		assert.equal(await redis.zRank("z", "c"), 2)
		assert.equal(await redis.zIncrBy("z", "a", 10), 11)
		assert.equal(await redis.zCard("z"), 3)
		assert.deepEqual((await redis.zScan("z", 0)).members.map((m: any) => m.member), ["b", "c", "a"])

		// A scan comes in pages: each holds `count` names and the cursor for the next, which is 0 at the end.
		for (let i = 0; i < 25; i++) await redis.zAdd("big", { member: `m${String(i).padStart(2, "0")}`, score: i })
		const seen: string[] = []
		let cursor = 0
		let pages = 0
		do {
			const page = await redis.zScan("big", cursor, "m*", 10)
			// Whatever is removed mid-scan is left out, and what stays turns up exactly once.
			if (pages++ === 0) await redis.zRem("big", ["m24"])
			seen.push(...page.members.map((m: any) => m.member))
			cursor = page.cursor
		} while (cursor)
		assert.equal(pages, 3)
		assert.equal(seen.length, 24)
		assert.equal(new Set(seen).size, 24)
		assert.equal((await redis.zScan("big", 0, "m0*", 100)).members.length, 10)
		await redis.hSet("bigHash", Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, String(i)])))
		const firstFields = await redis.hScan("bigHash", 0)
		assert.equal(firstFields.fieldValues.length, 10)
		assert.equal((await redis.hScan("bigHash", firstFields.cursor)).fieldValues.length, 2)
		assert.equal(await redis.zRemRangeByScore("z", 0, 2), 1)
		assert.equal(await redis.zRem("z", ["c", "a"]), 2)
		assert.equal(await redis.zCard("z"), 0)

		// Each subreddit's keys are its own; `global` is shared.
		await redis.global.set("shared", "yes")
		assert.equal(await redis.get("shared"), undefined)
		assert.equal(await redis.global.get("shared"), "yes")

		const long = JSON.stringify({ text: "compress me ".repeat(40) })
		await sdk.redisCompressed.set("packed", long)
		assert.equal(await sdk.redisCompressed.get("packed"), long)
		assert.ok((await redis.get("packed")).startsWith("__gz:b64__:"))
	})
})

test("redis: the shell reads and changes the global keys, for an app that has them", { skip }, async () => {
	const { redis } = sdk
	const shell = async (pathname: string, body?: Record<string, unknown>): Promise<any> => (await fetch(`${emulator.url}${pathname}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: "t2_mod_one", ...body }) } : {})).json()
	// The fixture's config says the app has `redis.global`, so the shell offers the global keys beside the subreddit's.
	const listed = await shell("/__emu/redis")
	assert.deepEqual(listed.scopes, [emulator.emu.subreddit.id, "global"])

	// What the shell sets there, the app reads there, and not among the subreddit's own keys.
	await shell("/__emu/act", { type: "redisSet", scope: "global", key: "shared:word", contents: "atlas" })
	await emulator.emu.as("mod_one").run(async () => {
		assert.equal(await redis.global.get("shared:word"), "atlas")
		assert.equal(await redis.get("shared:word"), undefined)
		// And what the app writes there is listed as global, and read back whole.
		await redis.global.hSet("shared:scores", { alice: "3" })
	})
	const found = (await shell(`/__emu/redis?${new URLSearchParams({ match: "shared:" })}`)).keys as { scope: string; key: string; type: string }[]
	assert.deepEqual(found.map((entry) => [entry.scope, entry.key, entry.type]), [["global", "shared:scores", "hash"], ["global", "shared:word", "string"]])
	assert.deepEqual((await shell(`/__emu/redis/key?${new URLSearchParams({ scope: "global", key: "shared:scores" })}`)).contents, { alice: "3" })

	await shell("/__emu/act", { type: "redisDelete", scope: "global", key: "shared:word" })
	await emulator.emu.as("mod_one").run(async () => assert.equal(await redis.global.get("shared:word"), undefined))
})

test("redis: a transaction commits, and aborts when a watched key changes", { skip }, async () => {
	const { redis } = sdk
	await emulator.emu.as("mod_one").run(async () => {
		await redis.set("count", "1")
		const tx = await redis.watch("count")
		await tx.multi()
		await tx.set("count", "2")
		await tx.hIncrBy("tally", "n", 1)
		await tx.get("count")
		assert.deepEqual(await tx.exec(), ["OK", 1, "2"])
		assert.equal(await redis.get("count"), "2")

		const loser = await redis.watch("count")
		await redis.set("count", "changed underneath")
		await loser.multi()
		await loser.set("count", "3")
		// Redis answers a transaction that lost with nothing. Reddit makes it an error.
		await assert.rejects(() => loser.exec(), /^Error: 2 UNKNOWN: redis: transaction failed$/)
		assert.equal(await redis.get("count"), "changed underneath")
	})
})

test("reddit: posts, post data, comments and moderation", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	await emu.as("player_two").run(async () => {
		const post = await reddit.submitCustomPost({ title: "From the SDK", postData: { round: 1 }, styles: { heightPixels: 300 } })
		assert.match(post.id, /^t3_/)
		assert.equal(post.authorName, emu.appName)
		assert.equal(post.subredditName, "emu_test")
		assert.match(post.url, /^https:\/\/www\.reddit\.com\/r\/emu_test\/comments\//)
		assert.deepEqual(await post.getPostData(), { round: 1 })
		await post.setPostData({ round: 2 })
		assert.deepEqual(await (await reddit.getPostById(post.id)).getPostData(), { round: 2 })
		assert.equal(emu.post(post.id)?.styles?.heightPixels, 300)

		const asUser = await reddit.submitCustomPost({ title: "Mine", runAs: "USER", userGeneratedContent: { text: "Mine" } })
		assert.equal(asUser.authorName, "player_two")

		const comment = await reddit.submitComment({ id: post.id, text: "First!", runAs: "USER" })
		assert.match(comment.id, /^t1_/)
		assert.equal(comment.authorName, "player_two")
		assert.equal(comment.postId, post.id)
		const reply = await reddit.submitComment({ id: comment.id, text: "Welcome" })
		assert.equal(reply.parentId, comment.id)
		await reply.distinguish(true)

		// A post's comments come as a tree: each comment's replies inside it, oldest first.
		const second = await reddit.submitComment({ id: post.id, text: "Second!" })
		const deeper = await reddit.submitComment({ id: reply.id, text: "Thanks" })
		const top = await (await reddit.getPostById(post.id)).comments.all()
		assert.deepEqual(top.map((found: any) => found.id), [comment.id, second.id])
		const replies = await top[0].replies.all()
		assert.deepEqual(replies.map((found: any) => found.id), [reply.id])
		assert.deepEqual((await replies[0].replies.all()).map((found: any) => found.body), ["Thanks"])
		assert.deepEqual((await top[1].replies.all()).length, 0)
		// And one comment can be asked for with what's under it.
		const fetched = await reddit.getCommentById(reply.id)
		assert.deepEqual((await fetched.replies.all()).map((found: any) => found.id), [deeper.id])
		await deeper.lock()
		assert.equal((await reddit.getCommentById(deeper.id)).isLocked(), true)
		await deeper.delete()
		await second.delete()
		assert.equal(emu.post(post.id)?.id && (await reddit.getCommentById(reply.id)).isStickied(), true)

		await post.lock()
		await post.approve()
		const locked = await reddit.getPostById(post.id)
		assert.equal(locked.locked, true)
		assert.equal(locked.approved, true)
		assert.equal(locked.numberOfComments, 2)

		// The SDK itself won't let the app delete what a user posted, emulator or not.
		await assert.rejects(() => asUser.delete(), /not the author/)
		await post.delete()
		// A deleted post can still be read back, as Reddit lets it be: its text gone, and no address of its own.
		const gone = await reddit.getPostById(post.id)
		assert.deepEqual([gone.body, gone.url, gone.removedByCategory], ["[deleted]", "", undefined])
		assert.equal(emu.post(post.id)?.deleted, true)
		await assert.rejects(() => reddit.getPostById("t3_nope"), /no post/)
	})
})

test("reddit: users, moderators and the subreddit", { skip }, async () => {
	const { reddit } = sdk
	await emulator.emu.as("player_two").run(async () => {
		assert.equal((await reddit.getCurrentUser()).username, "player_two")
		assert.equal((await reddit.getUserByUsername("mod_one")).id, "t2_mod_one")
		const moderators = (await reddit.getModerators({ subredditName: "emu_test" }).all()).map((user: any) => user.username)
		assert.ok(moderators.includes("mod_one") && !moderators.includes("player_two"))
		assert.deepEqual((await reddit.getModerators({ subredditName: "emu_test", username: "player_two" }).all()).length, 0)
		assert.equal((await reddit.getCurrentSubreddit()).name, "emu_test")
		await reddit.subscribeToCurrentSubreddit()
		assert.equal((await reddit.getCurrentSubreddit()).numberOfSubscribers, 1)
		assert.ok((await reddit.getNewPosts({ subredditName: "emu_test", limit: 10 }).all()).length >= 1)
		// A sidebar starts with the widget that shows the rules.
		assert.deepEqual((await reddit.getWidgets("emu_test")).map((widget: { name: string }) => widget.name), ["Rules"])
	})
})

test("a comment is kept as it was written, rich text and its pictures included, for the shell to draw", { skip }, async () => {
	const { reddit, media, RichTextBuilder } = sdk
	const post = emulator.emu.createPost({ title: "Scores", text: "Post yours **below**.\n\n* one\n* two" })
	const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
	const made = await emulator.emu.as("mod_one").run(async () => {
		// As a game does it: the picture is uploaded, and the comment written around it.
		const uploaded = await media.upload({ url: pixel, type: "image" })
		const pictured = await reddit.submitComment({ id: post.id, richtext: new RichTextBuilder().paragraph((p: any) => p.text({ text: "Solved in 36 sec", formatting: [[1, 0, 6]] })).image({ mediaUrl: uploaded.mediaUrl }) })
		// Under the first: Reddit takes one of the app's on the post every five seconds.
		const marked = await reddit.submitComment({ id: pictured.id, text: "Fun one\n\n---\n\n^(Score: 4)" })
		// What the app reads back is its text, as before.
		assert.equal((await reddit.getCommentById(marked.id)).body, "Fun one\n\n---\n\n^(Score: 4)")
		return { uploaded, pictured: pictured.id, marked: marked.id }
	})
	const name = made.uploaded.mediaUrl.split("/").at(-1)
	type Told = { comments: { id: string; rich: unknown }[]; posts: { id: string; rich: unknown }[]; media: boolean }
	const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as Told
	const rich = (id: string) => state.comments.find((one) => one.id === id)?.rich
	// The page is told what to draw, with the picture where the emulator keeps it and not on Reddit's host, which hasn't got it.
	assert.deepEqual(rich(made.pictured), [
		{ kind: "paragraph", children: [{ kind: "bold", children: ["Solved"] }, " in 36 sec"] },
		{ kind: "image", src: `/__emu/media/${name}`, caption: "" },
	])
	assert.deepEqual(rich(made.marked), [{ kind: "paragraph", children: ["Fun one"] }, { kind: "rule" }, { kind: "paragraph", children: [{ kind: "super", children: ["Score: 4"] }] }])
	assert.deepEqual(state.posts.find((one) => one.id === post.id)?.rich, [
		{ kind: "paragraph", children: ["Post yours ", { kind: "bold", children: ["below"] }, "."] },
		{ kind: "list", ordered: false, items: [[{ kind: "paragraph", children: ["one"] }], [{ kind: "paragraph", children: ["two"] }]] },
	])

	// What's been uploaded is listed for the Media panel, newest first, and served from there.
	assert.equal(state.media, true)
	const { uploads } = (await (await fetch(`${emulator.url}/__emu/media`)).json()) as { uploads: { id: string; url: string; src: string; contentType: string; size: number }[] }
	assert.deepEqual([uploads[0]!.url, uploads[0]!.src, uploads[0]!.contentType, uploads[0]!.size], [made.uploaded.mediaUrl, `/__emu/media/${name}`, "image/png", 70])
	const served = await fetch(`${emulator.url}${uploads[0]!.src}`)
	assert.deepEqual([served.status, served.headers.get("content-type")], [200, "image/png"])
})

test("reddit: hiding, passing over reports and highlights are kept, and what changes nothing says so", { skip }, async () => {
	const { reddit } = sdk
	await emulator.emu.as("mod_one").run(async () => {
		const made = await Promise.all(Array.from({ length: 7 }, (_, index) => reddit.submitCustomPost({ title: `Highlight ${index + 1}` })))
		const [first] = made
		// These used to be taken and do nothing. Each is read back now.
		await first.hide()
		assert.equal((await reddit.getPostById(first.id)).hidden, true)
		await first.unhide()
		assert.equal((await reddit.getPostById(first.id)).hidden, false)
		await first.ignoreReports()
		assert.equal((await reddit.getPostById(first.id)).ignoringReports, true)
		await first.unignoreReports()
		assert.equal((await reddit.getPostById(first.id)).ignoringReports, false)

		// Highlights: the newest first, six at most, and the seventh puts the last out.
		const subreddit = await reddit.getCurrentSubreddit()
		// An older Devvit has no highlights to ask for.
		if (typeof first.highlight === "function") {
			const until = new Date(Date.now() + 3_600_000)
			await first.highlight({ highlightUntil: until })
			assert.equal(await first.isHighlighted(), true)
			assert.deepEqual(await subreddit.getHighlightedPosts(), [{ postId: first.id, highlightedUntil: new Date(Math.floor(until.getTime() / 1000) * 1000) }])
			for (const post of made.slice(1)) await post.highlight()
			const ids = async () => (await subreddit.getHighlightedPosts()).map((one: { postId: string }) => one.postId)
			assert.deepEqual(await ids(), made.slice(1).reverse().map((post) => post.id))
			assert.equal(await first.isHighlighted(), false)
			await subreddit.reorderHighlightedPosts([made[1].id, made[6].id])
			assert.deepEqual((await ids()).slice(0, 2), [made[1].id, made[6].id])
			await made[1].unhighlight()
			assert.equal((await ids()).includes(made[1].id), false)
			// One whose time has run out isn't highlighted any more.
			await first.highlight({ highlightUntil: new Date(Date.now() + 60_000) })
			assert.equal(await first.isHighlighted(), true)
			await emulator.emu.advance(61_000)
			assert.equal(await first.isHighlighted(), false)
		}

		// What the app can't read back is kept where the shell shows it, the post's page opening in that sort, and
		// said in the log.
		await first.setSuggestedCommentSort("NEW")
		assert.equal(emulator.emu.post(first.id)?.suggestedSort, "NEW")
		for (const post of made) await post.delete()
	})
	const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { log: { kind: string; text: string; detail?: string }[] }
	const line = state.log.find((entry) => /suggested sort/.test(entry.text))
	assert.match(line?.text ?? "", /^The app set the suggested sort of t3_\w+ to NEW/)
})

test("media, settings, the scheduler and notifications", { skip }, async () => {
	const { media, settings, scheduler, notifications } = sdk
	await emulator.emu.as("mod_one").run(async () => {
		const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
		const uploaded = await media.upload({ url: pixel, type: "image" })
		assert.match(uploaded.mediaUrl, /^https:\/\/i\.redd\.it\/[\w.-]+\.png$/)
		// The server can fetch what it uploaded, as it can from Reddit.
		const fetched = await fetch(uploaded.mediaUrl)
		assert.equal(fetched.headers.get("content-type"), "image/png")
		assert.equal((await fetched.arrayBuffer()).byteLength, 70)

		assert.equal(await settings.get("openaiApiKey"), "sk-from-config")

		const jobId = await scheduler.runJob({ name: "a-task", runAt: new Date(Date.now() + 60_000), data: { n: 1 } })
		// devvit.json's own cron task is a job like any other, and listed with what the app started, as on Reddit.
		assert.deepEqual((await scheduler.listJobs()).map((job: any) => job.name), ["tick", "a-task"])
		await scheduler.cancelJob(jobId)
		assert.deepEqual((await scheduler.listJobs()).map((job: any) => [job.name, job.cron]), [["tick", "* * * * *"]])

		assert.equal(await notifications.isOptedIn("t2_mod_one"), false)
		assert.equal((await notifications.optInCurrentUser()).success, true)
		assert.equal(await notifications.isOptedIn("t2_mod_one"), true)
		assert.equal((await notifications.optOutCurrentUser()).success, true)
		assert.equal(await notifications.isOptedIn("t2_mod_one"), false)
		await notifications.optInCurrentUser()
		const sent = await notifications.enqueue({ title: "Hi", body: "There", recipients: [{ userId: "t2_mod_one", link: "t3_emu001" }] })
		assert.equal(sent.successCount, 1)
	})
})

test("blob storage, from the app's server as the emulator runs it", { skip }, async () => {
	const { newS3Client } = await import("@devvit/blob")
	const { GetObjectCommand, PutObjectCommand } = await import("@aws-sdk/client-s3")
	await emulator.emu.as().run(async () => {
		// The client reaches its bucket with fetch, which the emulator answers though the bucket is in no devvit.json.
		const client = await newS3Client()
		const send = client.send.bind(client) as (command: unknown) => Promise<any>
		await send(new PutObjectCommand({ Bucket: "", Key: "saves/slot1.json", Body: JSON.stringify({ level: 3 }), ContentType: "application/json" }))
		const read = await send(new GetObjectCommand({ Bucket: "", Key: "saves/slot1.json" }))
		assert.deepEqual(JSON.parse(await read.Body.transformToString()), { level: 3 })
	})
	// The shell lists what's there, under the path the app gave it.
	const { objects } = (await (await fetch(`${emulator.url}/__emu/blob`)).json()) as { objects: { key: string; size: number; type: string }[] }
	assert.deepEqual(objects.map((object) => [object.key, object.size, object.type]), [["saves/slot1.json", 11, "application/json"]])
	assert.equal(((await (await fetch(`${emulator.url}/__emu/state`)).json()) as { blob: boolean }).blob, true)
})

test("reddit: flair, for posts and for people", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	const post = emu.createPost({ title: "Flair me", postData: { kind: "counter" }, author: "player_two" })
	await emu.as("mod_one").run(async () => {
		// Templates, which moderators set up to pick from.
		const solved = await reddit.createPostFlairTemplate({ subredditName: "emu_test", text: "Solved", backgroundColor: "#46d160", textColor: "light" })
		const winner = await reddit.createUserFlairTemplate({ subredditName: "emu_test", text: "Winner" })
		// An id like Reddit's, which is all an app should take it for.
		assert.match(solved.id, /^[0-9a-f-]{36}$/)
		assert.deepEqual((await reddit.getPostFlairTemplates("emu_test")).map((template: any) => [template.text, template.backgroundColor, template.textColor]), [["Solved", "#46d160", "light"]])
		assert.deepEqual((await reddit.getUserFlairTemplates("emu_test")).map((template: any) => template.text), ["Winner"])
		await solved.edit({ text: "Solved!" })
		assert.equal((await reddit.getPostFlairTemplates("emu_test"))[0].text, "Solved!")

		// A post's flair, from a template or spelled out, and gone again.
		await reddit.setPostFlair({ subredditName: "emu_test", postId: post.id, flairTemplateId: solved.id })
		// The SDK sends "dark" for the text colour unless told otherwise, template or no template, so that's what's set.
		assert.deepEqual((await reddit.getPostById(post.id)).flair, { backgroundColor: "#46d160", cssClass: "", text: "Solved!", type: "text", templateId: solved.id, richtext: [], textColor: "dark" })
		await reddit.setPostFlair({ subredditName: "emu_test", postId: post.id, text: "Closed", cssClass: "closed" })
		assert.equal((await reddit.getPostById(post.id)).flair.text, "Closed")
		await reddit.removePostFlair("emu_test", post.id)
		assert.equal((await reddit.getPostById(post.id)).flair, undefined)

		// A person's flair shows on what they write.
		await reddit.setUserFlair({ subredditName: "emu_test", username: "player_two", flairTemplateId: winner.id })
		const player = await reddit.getUserByUsername("player_two")
		assert.deepEqual(await player.getUserFlairBySubreddit("emu_test"), { flairCssClass: "", user: "player_two", flairText: "Winner" })
		const comment = await reddit.submitComment({ id: post.id, text: "gg", runAs: "APP" })
		assert.equal(comment.authorFlair, undefined)
		assert.equal((await reddit.getPostById(post.id)).authorFlair.text, "Winner")

		// Many at once, a row each.
		const batch = await reddit.setUserFlairBatch("emu_test", [{ username: "mod_one", text: "Host" }, { username: "player_two" }])
		assert.deepEqual(batch.map((row: any) => [row.ok, row.status]), [[true, "added flair for user mod_one"], [true, "removed flair for user player_two"]])
		assert.equal((await (await reddit.getUserByUsername("mod_one")).getUserFlairBySubreddit("emu_test")).flairText, "Host")
		assert.equal(await player.getUserFlairBySubreddit("emu_test"), undefined)
		await reddit.deleteFlairTemplate("emu_test", winner.id)
		assert.deepEqual(await reddit.getUserFlairTemplates("emu_test"), [])
		// A template's own delete() hands the SDK's helper its id and subreddit the wrong way round, as of Devvit 0.15.
		// So its id is taken for another subreddit, and refused as one.
		await assert.rejects(() => solved.delete(), /this action is only allowed inside the current subreddit: r\/emu_test/)
	})
})

test("reddit: private messages, and what someone has posted", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	await emu.as("player_two").run(async () => {
		await reddit.sendPrivateMessage({ to: "player_two", subject: "You won", text: "Round 3 was yours." })
		await reddit.sendPrivateMessageAsSubreddit({ fromSubredditName: "emu_test", to: "mod_one", subject: "Weekly report", text: "12 games played." })
		// The app's own account sees what it sent.
		const sent = await (await reddit.getMessages({ type: "sent" })).all()
		assert.deepEqual(sent.map((message: any) => [message.from.username, message.body]), [[emu.appName, "Round 3 was yours."]])

		const mine = await reddit.submitCustomPost({ title: "By me", runAs: "USER", userGeneratedContent: { text: "By me" } })
		const said = await reddit.submitComment({ id: mine.id, text: "And a comment", runAs: "USER" })
		const posts = await reddit.getPostsByUser({ username: "player_two" }).all()
		assert.ok(posts.some((found: any) => found.id === mine.id))
		assert.ok(posts.every((found: any) => found.authorName === "player_two"))
		const comments = await reddit.getCommentsByUser({ username: "player_two" }).all()
		assert.ok(comments.some((found: any) => found.id === said.id))
		const karma = await (await reddit.getUserByUsername("player_two")).getUserKarmaFromCurrentSubreddit()
		assert.ok(karma.fromPosts >= 1 && karma.fromComments >= 1)
	})
	// Each message is in its recipient's inbox, which the shell shows them.
	const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { messages: { from: string; to: string; subject: string }[] }
	assert.deepEqual(state.messages.map((message) => [message.from, message.to, message.subject]), [[emu.appName, "player_two", "You won"], ["r/emu_test", "mod_one", "Weekly report"]])
})

test("reddit: modmail with somebody in it, which wasn't asked of Reddit: what's done from the conversation is done to them", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	if (typeof reddit.modMail?.createConversation !== "function") return
	await emu.as("mod_one").run(async () => {
		const { conversation } = await reddit.modMail.createConversation({ subredditName: "emu_test", subject: "About your post", body: "It was **fine**.", to: "player_two" })
		const id = conversation.id as string
		assert.deepEqual([conversation.conversationType, conversation.isInternal, conversation.participant?.name, conversation.state], ["sr_user", false, "player_two", "New"])
		// A reply puts it in progress. It's listed with the rest, and not among the moderators' own.
		const replied = await reddit.modMail.reply({ conversationId: id, body: "One more thing." })
		assert.deepEqual([replied.conversation.state, replied.conversation.numMessages], ["InProgress", 2])
		const listed = async (state: string) => (await reddit.modMail.getConversations({ subreddits: ["emu_test"], state: state as never })).conversationIds.includes(id)
		assert.deepEqual([await listed("all"), await listed("inprogress"), await listed("mod")], [true, true, false])

		// Muting from the conversation mutes them, as the moderators' list shows, and the conversation says who did.
		const muted = await reddit.modMail.muteConversation({ conversationId: id, numHours: 72 })
		assert.equal(muted.user?.muteStatus?.isMuted, true)
		assert.deepEqual((await reddit.getMutedUsers({ subredditName: "emu_test" }).all()).map((user: { username: string }) => user.username), ["player_two"])
		assert.deepEqual(Object.values(muted.conversation.modActions).map((action: any) => action.actionType), ["Muted"])
		await reddit.modMail.unmuteConversation(id)
		assert.deepEqual(await reddit.getMutedUsers({ subredditName: "emu_test" }).all(), [])

		// Filed away and taken out again, which the moderators' own can't be.
		assert.equal((await reddit.modMail.archiveConversation(id)).conversation.state, "Archived")
		assert.equal(await listed("archived"), true)
		assert.equal((await reddit.modMail.unarchiveConversation(id)).conversation.state, "InProgress")
		assert.equal((await reddit.modMail.getUserConversations(id)).name, "player_two")
		await assert.rejects(() => reddit.modMail.createConversation({ subredditName: "emu_test", subject: "To nobody", body: "Hello?", to: "nobody_by_this_name" }), /3 INVALID_ARGUMENT: Bad request: that user doesn't exist/)
	})
	// What was written to them is in their inbox, from the subreddit.
	const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { messages: { from: string; to: string; subject: string }[] }
	const theirs = state.messages.filter((message) => message.to === "player_two" && message.from === "r/emu_test").map((message) => message.subject)
	assert.deepEqual(theirs.slice(-2), ["About your post", "re: About your post"])
})

test("reddit: the queues moderators work through", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	const post = emu.createPost({ title: "Queued", text: "Is this allowed?", author: "player_two" })
	const ids = async (listing: any) => (await listing.all()).map((found: any) => found.id)
	await emu.as("mod_one").run(async () => {
		const comment = await reddit.submitComment({ id: post.id, text: "Buy my course" })
		assert.ok((await ids(reddit.getUnmoderated({ subreddit: "emu_test", type: "post" }))).includes(post.id))

		// A report puts something in front of the moderators, and approving it takes it away again.
		await reddit.report(comment, { reason: "Spam" })
		assert.deepEqual(await ids(reddit.getReports({ subreddit: "emu_test", type: "comment" })), [comment.id])
		assert.ok((await ids(reddit.getModQueue({ subreddit: "emu_test", type: "all" }))).includes(comment.id))
		assert.deepEqual(await ids(reddit.getModQueue({ subreddit: "emu_test", type: "post" })), [])
		await comment.approve()
		assert.deepEqual(await ids(reddit.getReports({ subreddit: "emu_test", type: "comment" })), [])
		assert.equal((await reddit.getCommentById(comment.id)).isApproved(), true)

		// What's been removed, and what's been edited.
		await comment.remove()
		assert.ok((await ids(reddit.getSpam({ subreddit: "emu_test", type: "comment" }))).includes(comment.id))
		// An edit in a post's first three minutes, a ninja edit, isn't marked as one, on Reddit or here.
		await (await reddit.getPostById(post.id)).edit({ text: "Is this allowed? (edit: maybe)" })
		assert.equal((await reddit.getPostById(post.id)).edited, false)
		assert.equal((await ids(reddit.getEdited({ subreddit: "emu_test", type: "post" }))).includes(post.id), false)
		await emulator.emu.advance(181_000)
		await (await reddit.getPostById(post.id)).edit({ text: "Is this allowed? (edit: yes)" })
		assert.ok((await ids(reddit.getEdited({ subreddit: "emu_test", type: "post" }))).includes(post.id))
		await (await reddit.getPostById(post.id)).approve()
		assert.equal((await ids(reddit.getUnmoderated({ subreddit: "emu_test", type: "post" }))).includes(post.id), false)
	})
})

test("reddit: bans, mutes and who's approved", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	const post = emu.createPost({ title: "Open thread", postData: { kind: "counter" } })
	await emu.as("player_two").run(async () => {
		await reddit.banUser({ subredditName: "emu_test", username: "player_two", reason: "Spam", message: "Three days off.", note: "second time", duration: 3 })
		const banned = await reddit.getBannedUsers({ subredditName: "emu_test" }).all()
		assert.deepEqual(banned.map((user: any) => [user.username, user.note, user.daysLeft]), [["player_two", "second time", 3]])
		// While it lasts, nothing can be posted as them.
		await assert.rejects(() => reddit.submitComment({ id: post.id, text: "Let me in", runAs: "USER" }), /u\/player_two is banned from r\/emu_test/)
		await reddit.submitComment({ id: post.id, text: "The app still can" })
		await reddit.unbanUser("player_two", "emu_test")
		assert.deepEqual(await reddit.getBannedUsers({ subredditName: "emu_test" }).all(), [])
		await reddit.submitComment({ id: post.id, text: "Back", runAs: "USER" })

		await reddit.muteUser({ subredditName: "emu_test", username: "player_two", note: "modmail spam" })
		assert.deepEqual((await reddit.getMutedUsers({ subredditName: "emu_test" }).all()).map((user: any) => user.username), ["player_two"])
		await reddit.unmuteUser("player_two", "emu_test")
		await reddit.approveUser("player_two", "emu_test")
		assert.deepEqual((await reddit.getApprovedUsers({ subredditName: "emu_test", username: "player_two" }).all()).map((user: any) => user.username), ["player_two"])
		await reddit.removeUser("player_two", "emu_test")
		assert.deepEqual(await reddit.getApprovedUsers({ subredditName: "emu_test" }).all(), [])

		// All of it is in the moderation log, which can be read by kind or by moderator.
		const bans = await reddit.getModerationLog({ subredditName: "emu_test", type: "banuser" }).all()
		assert.deepEqual(bans.map((entry: any) => [entry.moderatorName, entry.type, entry.target?.author, entry.details]), [[emu.appName, "banuser", "player_two", "Spam"]])
		const mine = (await reddit.getModerationLog({ subredditName: "emu_test", moderatorUsernames: [emu.appName] }).all()).map((entry: any) => entry.type)
		for (const action of ["banuser", "unbanuser", "muteuser", "unmuteuser", "addcontributor", "removecontributor"]) assert.ok(mine.includes(action), `${action} is in the log`)
	})
	// The message that came with the ban is in their inbox, from the subreddit.
	const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { messages: { from: string; to: string; body: string }[]; banned: string[] }
	assert.ok(state.messages.some((message) => message.from === "r/emu_test" && message.to === "player_two" && message.body === "Three days off."))
	assert.deepEqual(state.banned, [])
})

test("reddit: removal reasons and the notes moderators keep", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	const post = emu.createPost({ title: "Off topic", text: "Anyone selling a bike?", author: "player_two" })
	await emu.as("mod_one").run(async () => {
		const reasonId = await reddit.addSubredditRemovalReason("emu_test", { title: "Off topic", message: "This belongs elsewhere." })
		await reddit.addSubredditRemovalReason("emu_test", { title: "Spam", message: "No selling." })
		assert.deepEqual((await reddit.getSubredditRemovalReasons("emu_test")).map((reason: any) => reason.title), ["Off topic", "Spam"])

		const found = await reddit.getPostById(post.id)
		await found.remove()
		await found.addRemovalNote({ reasonId, modNote: "Third off-topic post this week" })
		assert.equal(emu.posts().some((listed) => listed.id === post.id), false)

		// Removing it left a note about its author, and a moderator can add their own.
		const added = await reddit.addModNote({ subreddit: "emu_test", user: "player_two", note: "Warned by message", label: "SPAM_WARNING", redditId: post.id })
		assert.deepEqual([added.user.name, added.operator.name, added.userNote.note, added.userNote.label, added.userNote.redditId, added.type], ["player_two", emu.appName, "Warned by message", "SPAM_WARNING", post.id, "NOTE"])
		const notes = await reddit.getModNotes({ subreddit: "emu_test", user: "player_two" }).all()
		assert.deepEqual(notes.map((note: any) => [note.type, note.userNote.note]), [["NOTE", "Warned by message"], ["REMOVAL", "Third off-topic post this week"]])
		assert.deepEqual((await reddit.getModNotes({ subreddit: "emu_test", user: "player_two", filter: "REMOVAL" }).all()).length, 1)
		assert.equal(await reddit.deleteModNote({ subreddit: "emu_test", user: "player_two", noteId: added.id }), true)
		assert.equal((await reddit.getModNotes({ subreddit: "emu_test", user: "player_two" }).all()).length, 1)

		await reddit.deleteSubredditRemovalReason("emu_test", reasonId)
		assert.deepEqual((await reddit.getSubredditRemovalReasons("emu_test")).map((reason: any) => reason.title), ["Spam"])
		await assert.rejects(() => found.addRemovalNote({ reasonId, modNote: "gone" }), /no removal reason/)
	})
})

test("reddit: another subreddit's wiki can be read, which is where an app on many keeps what they share", { skip }, async () => {
	const { reddit } = sdk
	const { emu } = emulator
	// The seed puts a page in another subreddit's wiki, as that subreddit's own installation of the app would have.
	emu.writeWiki("shared/words", "{\"today\": \"atlas\"}", { subreddit: "Emu_Home" })
	assert.equal(emu.wikiPage("shared/words", { subreddit: "emu_home" }), "{\"today\": \"atlas\"}")
	await emu.as("mod_one").run(async () => {
		// The app reads it from where it's installed, whatever way the name is capitalised.
		const page = await reddit.getWikiPage("emu_home", "shared/words")
		assert.deepEqual([page.name, page.content], ["shared/words", "{\"today\": \"atlas\"}"])
		assert.deepEqual(await reddit.getWikiPages("emu_home"), ["shared/words"])
		// It isn't a page of this subreddit's wiki, and a page that isn't in the other's is as much not there.
		await assert.rejects(() => reddit.getWikiPage("emu_test", "shared/words"), /404 Not Found/)
		await assert.rejects(() => reddit.getWikiPage("emu_home", "shared/nothing"), /404 Not Found/)
		// And it can't be changed from here: an app changes the wiki only of a subreddit it's installed on.
		await assert.rejects(() => reddit.updateWikiPage({ subredditName: "emu_home", page: "shared/words", content: "mine now", reason: "" }), /403 Forbidden.*it isn't installed on r\/emu_home/)
		await assert.rejects(() => reddit.createWikiPage({ subredditName: "emu_home", page: "shared/new", content: "", reason: "" }), /403 Forbidden/)
		assert.equal((await reddit.getWikiPage("emu_home", "shared/words")).content, "{\"today\": \"atlas\"}")
	})
	// What the seed writes again is what's read next.
	emu.writeWiki("shared/words", "{\"today\": \"basin\"}", { subreddit: "emu_home" })
	await emu.as("mod_one").run(async () => assert.equal((await reddit.getWikiPage("emu_home", "shared/words")).content, "{\"today\": \"basin\"}"))
})

test("reddit: the wiki, where mod tools keep things", { skip }, async () => {
	const { reddit } = sdk
	await emulator.emu.as("mod_one").run(async () => {
		// A page that isn't there is an error, which is how a tool finds out it has to make one.
		await assert.rejects(() => reddit.getWikiPage("emu_test", "config/tool"), /no wiki page "config\/tool"/)
		const made = await reddit.createWikiPage({ subredditName: "emu_test", page: "config/tool", content: "{\"limit\": 3}", reason: "first" })
		assert.deepEqual([made.name, made.content, made.revisionReason, made.revisionAuthor.username], ["config/tool", "{\"limit\": 3}", "first", emulator.emu.appName])
		const updated = await reddit.updateWikiPage({ subredditName: "emu_test", page: "config/tool", content: "{\"limit\": 5}", reason: "raised" })
		assert.equal((await reddit.getWikiPage("emu_test", "config/tool")).content, "{\"limit\": 5}")
		assert.deepEqual(await reddit.getWikiPages("emu_test"), ["config/tool"])

		// Every write is a revision, any of which can be read or gone back to.
		const revisions = await reddit.getWikiPageRevisions({ subredditName: "emu_test", page: "config/tool" }).all()
		assert.deepEqual(revisions.map((revision: any) => [revision.reason, revision.id === updated.revisionId]), [["raised", true], ["first", false]])
		// Reddit gives a revision's time in seconds and the SDK reads it as milliseconds, so its `date` is in 1970.
		// The page's own `revisionDate` is read rightly.
		assert.equal(revisions[0].date.getUTCFullYear(), 1970)
		assert.ok(Math.abs(updated.revisionDate.getTime() - Date.now()) < 60_000)
		await reddit.revertWikiPage("emu_test", "config/tool", made.revisionId)
		assert.equal((await reddit.getWikiPage("emu_test", "config/tool")).content, "{\"limit\": 3}")
		assert.equal((await reddit.getWikiPageRevisions({ subredditName: "emu_test", page: "config/tool" }).all()).length, 3)

		// Who may see and edit it.
		const page = await reddit.getWikiPage("emu_test", "config/tool")
		const settings = await page.updateSettings({ listed: false, permLevel: 2 })
		assert.deepEqual([settings.listed, settings.permLevel], [false, 2])
		await page.addEditor("player_two")
		assert.deepEqual((await page.getSettings()).editors.map((editor: any) => editor.username), ["player_two"])
		await page.removeEditor("player_two")
		assert.deepEqual((await page.getSettings()).editors, [])

		// The newer wiki has pages of its own.
		assert.equal(await reddit.isWikiV2Enabled("emu_test"), true)
		await assert.rejects(() => reddit.getWikiPage("emu_test", "config/tool", { wikiVersion: "v2" }), /no wiki page/)
		await reddit.createWikiPage({ subredditName: "emu_test", page: "welcome", content: "Hello", wikiVersion: "v2" })
		assert.deepEqual(await reddit.getWikiPages("emu_test", { wikiVersion: "v2" }), ["welcome"])
		assert.deepEqual(await reddit.getWikiPages("emu_test"), ["config/tool"])
	})
})
