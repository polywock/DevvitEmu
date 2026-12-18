import assert from "node:assert/strict"
import fs from "node:fs"
import { once } from "node:events"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import type { AddressInfo } from "node:net"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { clock } from "../src/clock.ts"
import { communityStatusOf } from "./support.ts"
import { warnIfUntested } from "../src/tested.ts"
import { defineBase } from "../src/config.ts"
import { createTestPlatform } from "../src/testing.ts"
import { triggersOf } from "../src/triggers.ts"
import { World } from "../src/world.ts"
import subredditsBase from "./fixtures/subreddits.base.ts"

/** The platform on its own, as a project's unit tests would use it. Borrows the SDK from a project, like sdk.test.ts. */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(process.env.EMU_TEST_PROJECT ?? path.join(here, "fixtures/app"))
const skip = fs.existsSync(path.join(root, "devvit.json")) ? false : `no Devvit project at ${root}`

const devvit = skip ? undefined : await import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve("@devvit/web/server")).href)
const platform = skip ? undefined : createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }, { name: "bob" }] })

beforeEach(() => platform?.reset())

test("code runs as a user looking at a post, against the real SDK", { skip }, async () => {
	const post = platform!.createPost({ title: "Poll", postData: { question: "?" } })
	await platform!.as("bob", post).run(async () => {
		assert.equal(devvit.context.username, "bob")
		assert.deepEqual(devvit.context.postData, { question: "?" })
		await devvit.redis.hIncrBy(`votes:${devvit.context.postId}`, "yes", 1)
		const comment = await devvit.reddit.submitComment({ id: post.id, text: "Voted", runAs: "USER" })
		assert.equal(comment.authorName, "bob")
		const created = await devvit.reddit.submitCustomPost({ title: "Made by the app" })
		assert.equal(created.authorName, "demo")
	})
	assert.equal(platform!.world.commentsOf(post.id).length, 1)
	assert.equal(platform!.world.feed().length, 2)
})

test("reset empties everything between tests", { skip }, async () => {
	assert.equal(platform!.world.feed().length, 0)
	await platform!.as().run(async () => {
		assert.equal(devvit.context.username, "alice")
		assert.equal(await devvit.redis.hGet("votes:t3_emu001", "yes"), undefined)
	})
})

test("the live context follows platform.context, even when it changes mid-run", { skip }, async () => {
	const live = platform!.context
	await platform!.run(async () => {
		assert.equal(devvit.context.username, "alice")
		await devvit.redis.set("mine", "alice's")

		live.userId = "t2_bob"
		assert.equal(devvit.context.userId, "t2_bob")
		assert.equal(devvit.context.username, "bob")
		assert.equal((await devvit.reddit.getCurrentUser()).username, "bob")

		// Someone the platform has never heard of, looking at a post it doesn't hold.
		Object.assign(live, { userId: "t2_stranger", postId: "t3_elsewhere", postData: { kind: "poll" } })
		assert.equal(devvit.context.username, "stranger")
		assert.equal(devvit.context.postId, "t3_elsewhere")
		assert.deepEqual(devvit.context.postData, { kind: "poll" })

		Object.assign(live, { userId: "", loid: "visitor-1" })
		assert.equal(devvit.context.userId, undefined)
		assert.equal(devvit.context.loid, "visitor-1")
		live.loid = null
		assert.equal(devvit.context.loid, undefined)
		assert.equal(await devvit.redis.get("mine"), "alice's")

		// A form opened by a menu item on a comment is about that comment.
		live.commentId = "t1_reported"
		assert.equal(devvit.context.commentId, "t1_reported")
		delete live.commentId
		assert.equal(devvit.context.commentId, undefined)

		// A signed-in user Reddit sent no name for.
		Object.assign(live, { userId: "t2_bob", username: "" })
		assert.equal(devvit.context.userId, "t2_bob")
		assert.equal(devvit.context.username, undefined)
	})
})

test("a post can be made with a chosen id", { skip }, async () => {
	const post = platform!.createPost({ id: "t3_chosen", title: "Named" })
	assert.equal(post.id, "t3_chosen")
	assert.throws(() => platform!.createPost({ id: "t3_chosen", title: "Again" }), /already a post/)
	platform!.context.postId = "t3_chosen"
	await platform!.run(async () => assert.equal((await devvit.reddit.getPostById("t3_chosen")).title, "Named"))
	assert.equal(platform!.createPost({ title: "Next" }).id, "t3_emu001")
})

test("another subreddit has its own Redis, and posts made there belong to it", { skip }, async () => {
	const live = platform!.context
	await platform!.run(async () => {
		await devvit.redis.set("where", "home")
		live.subredditName = "Elsewhere"
		assert.equal(devvit.context.subredditName, "Elsewhere")
		assert.notEqual(devvit.context.subredditId, platform!.world.subreddit.id)
		assert.equal(await devvit.redis.get("where"), undefined)
		const post = await devvit.reddit.submitCustomPost({ title: "Posted elsewhere" })
		assert.equal(post.subredditName, "Elsewhere")
		assert.equal((await devvit.reddit.getCurrentSubreddit()).name, "Elsewhere")
		await assert.rejects(() => devvit.reddit.submitCustomPost({ title: "Not here", subredditName: "demo_test" }), /this action is only allowed inside the current subreddit: r\/Elsewhere/)

		live.subredditName = "demo_test"
		assert.equal(await devvit.redis.get("where"), "home")
		assert.equal((await devvit.reddit.getPostById(post.id)).subredditName, "Elsewhere")
	})
})

test("a post can be archived from the world, and reset returns the context to the first user", { skip }, async () => {
	const post = platform!.createPost({ title: "Old one" })
	platform!.world.post(post.id)!.archived = true
	platform!.context.userId = "t2_bob"
	await platform!.run(async () => {
		assert.equal((await devvit.reddit.getPostById(post.id)).archived, true)
	})
	platform!.reset()
	assert.equal(platform!.context.userId, "t2_alice")
	assert.equal(platform!.context.postId, "")
	await platform!.run(() => assert.equal(devvit.context.username, "alice"))
})

test("who's muted is one list, whichever way it's written or read", { skip }, async () => {
	const p = platform!
	const bob = p.world.userNamed("bob")
	const muted = () => p.run(async () => (await devvit.reddit.getMutedUsers({ subredditName: p.world.subreddit.name }).all()).map((user: { username: string }) => user.username))
	// The code under test mutes someone, and both the SDK and the world say so.
	await p.run(() => devvit.reddit.muteUser({ subredditName: p.world.subreddit.name, username: "bob", note: "Modmail spam" }))
	assert.deepEqual(await muted(), ["bob"])
	assert.equal(p.world.standing("muted", bob)?.note, "Modmail spam")
	assert.ok(p.world.modLog.some((entry) => entry.action === "muteuser"))
	await p.run(() => devvit.reddit.unmuteUser("bob", p.world.subreddit.name))
	assert.deepEqual([await muted(), p.world.standing("muted", bob)], [[], undefined])

	// A test sets it up, for code that only reads the list, and the SDK reads the same.
	p.mute("bob", "Set up by the test")
	assert.deepEqual(await muted(), ["bob"])
	assert.equal(p.world.standing("muted", bob)?.note, "Set up by the test")
	p.unmute("bob")
	assert.deepEqual(await muted(), [])
	// Banning is the same, and someone who's banned can't post as themself.
	p.ban("bob", "Spamming")
	await p.run(async () => assert.deepEqual((await devvit.reddit.getBannedUsers({ subredditName: p.world.subreddit.name }).all()).map((user: { username: string }) => user.username), ["bob"]))
	p.unban("bob")
	assert.equal(p.world.standing("banned", bob), undefined)
	// And starting again clears whatever's left with everything else.
	p.mute("bob")
	p.reset()
	assert.deepEqual(await muted(), [])
})

test("an id Reddit would never issue is refused, as the real SDK refuses it", { skip }, async () => {
	platform!.context.userId = "bob"
	await assert.rejects(() => platform!.run(() => devvit.context.userId), /t2_/)
})

test("a test changes settings as it goes, and reset puts them back", { skip }, async () => {
	const p = platform!
	await p.run(async () => {
		assert.equal(await devvit.settings.get("greeting"), undefined)
		p.settings.greeting = "Hello"
		assert.equal(await devvit.settings.get("greeting"), "Hello")
		// Partway through the same request, the next read has the new value.
		p.settings.greeting = "Hi"
		assert.equal(await devvit.settings.get("greeting"), "Hi")
		delete p.settings.greeting
		assert.equal(await devvit.settings.get("greeting"), undefined)
	})
	const held = p.settings
	held.greeting = "Kept"
	p.reset()
	// The same object, emptied, so a test that held on to it is still changing the live one.
	assert.equal(p.settings, held)
	assert.deepEqual(p.settings, {})
})

test("settings declared in devvit.json come from the environment only when asked", { skip }, async () => {
	const devvitJson = { name: "demo", settings: { global: { openaiApiKey: { type: "string" }, retries: { type: "number", defaultValue: 3 }, action: { type: "select", options: [{ label: "Ban", value: "ban" }], defaultValue: "ban" }, tone: { type: "select", options: [{ label: "Dry", value: "dry" }] } } } }
	process.env.OPENAI_API_KEY = "sk-env"
	process.env.TONE = "dry"
	try {
		// Not asked: what a test finds doesn't hang on the shell it's run from.
		await createTestPlatform(devvit, { devvitJson }).run(async () => {
			assert.equal(await devvit.settings.get("openaiApiKey"), undefined)
			assert.equal(await devvit.settings.get("tone"), undefined)
			assert.equal(await devvit.settings.get("retries"), 3)
		})
		const declared = createTestPlatform(devvit, { devvitJson, env: true })
		await declared.run(async () => {
			assert.equal(await devvit.settings.get("openaiApiKey"), "sk-env")
			assert.equal(await devvit.settings.get("retries"), 3)
			// Reddit keeps a select's choice as a list, whether it's the default or given as one word.
			assert.deepEqual(await devvit.settings.get("action"), ["ban"])
			assert.deepEqual(await devvit.settings.get("tone"), ["dry"])
		})
	} finally {
		delete process.env.OPENAI_API_KEY
		delete process.env.TONE
	}
})

test("Reddit's limits are the platform's: post data, Redis and the scheduler", { skip }, async () => {
	// A platform of its own: making one installs it as Devvit's runtime, so the one above is no longer in place.
	const strict = createTestPlatform(devvit, { appName: "demo" })
	await strict.as().run(async () => {
		// Post data: 2,000 bytes as Reddit counts it, which is the JSON and 47 bytes more. So 1,953 of an app's own.
		const sized = (bytes: number) => ({ text: "x".repeat(bytes - '{"text":""}'.length) })
		const fits = sized(1_953)
		const post = await devvit.reddit.submitCustomPost({ title: "Fits", postData: fits })
		// Reddit's own words, which differ for a new post and a change to one, then the emulator's note.
		await assert.rejects(
			() => devvit.reddit.submitCustomPost({ title: "Too much", postData: sized(1_954) }),
			/^LimitError: 3 INVALID_ARGUMENT: grpc invocation failed with status 3; custom post data size 2001 exceeds the limit of 2000 bytes \(devvit-emu: "limits\.postData" in the emulator config changes this limit\.\)$/,
		)
		await assert.rejects(() => post.setPostData(sized(2_100)), /error validating UpdateDevvitPostRequest: rpc error: code = InvalidArgument desc = custom post data size 2147 exceeds the limit of 2000 bytes/)
		assert.deepEqual(await post.getPostData(), fits)
		assert.equal(strict.world.feed().length, 1)

		// One Redis command: 5,000,000 bytes as it's sent, which for a set is the key, the value and ten more.
		await devvit.redis.set("big", "x".repeat(5_000_000 - 10 - "big".length))
		await assert.rejects(() => devvit.redis.set("big", "x".repeat(5_000_000 - 10 - "big".length + 1)), /^LimitError: 2 UNKNOWN: app demo exceeded max request size limit on method:\/devvit\.plugin\.redis\.RedisAPI\/Set \(devvit-emu:/)

		// Transactions: as many open at once as an app likes. Reddit's documentation says 20, and Reddit took 200.
		const open = []
		for (let i = 0; i < 50; i++) open.push(await devvit.redis.watch("counter"))
		for (const tx of open) await tx.unwatch()

		// The scheduler: 60 calls to runJob a minute.
		for (let i = 0; i < 60; i++) await devvit.scheduler.runJob({ name: "a-task", runAt: new Date(Date.now() + 3_600_000) })
		await assert.rejects(() => devvit.scheduler.runJob({ name: "a-task", runAt: new Date(Date.now() + 3_600_000) }), /^LimitError: 2 UNKNOWN: grpc invocation failed with status 2; limit exceeded: new action rate \(devvit-emu:/)
	})
	// Each refusal is in the activity log too, for whoever is looking at the shell.
	assert.ok(strict.world.log.some((entry) => entry.kind === "error" && /custom post data size 2001 exceeds the limit of 2000 bytes/.test(entry.text)))
})

test("limits can be changed one at a time, or dropped", { skip }, async () => {
	const tight = createTestPlatform(devvit, { appName: "demo", limits: { redisStorage: 50_000, recurringJobs: 2, mediaUpload: 100 } })
	await tight.as().run(async () => {
		// Redis fills up, refuses what would grow it, and takes writes again once something is deleted.
		let written = 0
		await assert.rejects(async () => {
			for (; written < 200; written++) await devvit.redis.set(`key:${written}`, "x".repeat(1_000))
		}, /Redis holds \d+ KB\. Reddit allows an installation 50 KB/)
		assert.ok(written >= 50 && written < 200, `filled after ${written} writes`)
		assert.equal(await devvit.redis.get("key:0"), "x".repeat(1_000))
		await devvit.redis.del(...Array.from({ length: written }, (_, i) => `key:${i}`))
		await devvit.redis.set("room again", "yes")

		await devvit.scheduler.runJob({ name: "a-task", cron: "* * * * *" })
		await devvit.scheduler.runJob({ name: "a-task", cron: "*/5 * * * *" })
		await assert.rejects(() => devvit.scheduler.runJob({ name: "a-task", cron: "0 * * * *" }), /limit exceeded: cron actions \(devvit-emu: "limits\.recurringJobs" in the emulator config changes this limit\.\)/)

		await assert.rejects(() => devvit.media.upload({ url: `data:image/png;base64,${Buffer.alloc(200).toString("base64")}`, type: "image" }), /This upload is 200 bytes\. Reddit's limit is 100 bytes/)
	})

	const loose = createTestPlatform(devvit, { appName: "demo", limits: false })
	await loose.as().run(async () => {
		await devvit.reddit.submitCustomPost({ title: "Anything goes", postData: { text: "x".repeat(50_000) } })
		await devvit.redis.set("huge", "x".repeat(6_000_000))
		for (let i = 0; i < 30; i++) await devvit.redis.watch("counter")
	})
})

test("what the app sends in realtime is kept, for a test to look at", { skip }, async () => {
	const live = createTestPlatform(devvit, { appName: "demo" })
	await live.as().run(async () => {
		await devvit.realtime.send("scores", { top: 12 })
		await devvit.realtime.send("scores", { top: 14 })
		await devvit.realtime.send("not a channel!", "lost")
	})
	assert.deepEqual(live.world.realtime.map(({ channel, msg }) => [channel, msg]), [["scores", { top: 12 }], ["scores", { top: 14 }], ["not a channel!", "lost"]])
	// The log has one line for the busy channel, and says what's wrong with the name nothing can connect to.
	assert.deepEqual(live.world.log.filter((entry) => entry.kind === "realtime").map((entry) => entry.text), ['"scores"', '"not a channel!"'])
	assert.ok(live.world.log.some((entry) => entry.kind === "error" && /no page can connect to that/.test(entry.text)))
	live.reset()
	assert.equal(live.world.realtime.length, 0)
})

test("blob storage is S3, through Devvit's own client", { skip }, async () => {
	const { newS3Client } = await import("@devvit/blob")
	const s3 = await import("@aws-sdk/client-s3")
	const store = createTestPlatform(devvit, { appName: "demo" })
	const bytes = (from: number, count: number) => Uint8Array.from({ length: count }, (_, i) => (from + i) % 256)
	const named = (name: string) => (error: Error) => error.name === name

	await store.as().run(async () => {
		const client = await newS3Client()
		const send = client.send.bind(client) as (command: unknown) => Promise<any>

		await send(new s3.PutObjectCommand({ Bucket: "", Key: "audio/a.mp3", Body: bytes(1, 10), ContentType: "audio/mpeg", Metadata: { by: "alice" } }))
		const whole = await send(new s3.GetObjectCommand({ Bucket: "", Key: "audio/a.mp3" }))
		assert.deepEqual([...(await whole.Body.transformToByteArray())], [...bytes(1, 10)])
		assert.deepEqual([whole.ContentType, whole.ContentLength, whole.Metadata], ["audio/mpeg", 10, { by: "alice" }])

		// A range is how an audio player seeks.
		const part = await send(new s3.GetObjectCommand({ Bucket: "", Key: "audio/a.mp3", Range: "bytes=2-5" }))
		assert.deepEqual([[...(await part.Body.transformToByteArray())], part.ContentRange], [[3, 4, 5, 6], "bytes 2-5/10"])
		const tail = await send(new s3.GetObjectCommand({ Bucket: "", Key: "audio/a.mp3", Range: "bytes=-3" }))
		assert.deepEqual([...(await tail.Body.transformToByteArray())], [8, 9, 10])
		await assert.rejects(() => send(new s3.GetObjectCommand({ Bucket: "", Key: "audio/a.mp3", Range: "bytes=50-" })), named("InvalidRange"))
		await assert.rejects(() => send(new s3.GetObjectCommand({ Bucket: "", Key: "audio/missing.mp3" })), named("NoSuchKey"))

		assert.equal((await send(new s3.HeadObjectCommand({ Bucket: "", Key: "audio/a.mp3" }))).ContentLength, 10)
		await assert.rejects(() => send(new s3.HeadObjectCommand({ Bucket: "", Key: "audio/missing.mp3" })), named("NotFound"))

		// Listing gives the paths the app wrote, by folder if asked.
		await send(new s3.PutObjectCommand({ Bucket: "", Key: "audio/b.mp3", Body: bytes(0, 4) }))
		await send(new s3.PutObjectCommand({ Bucket: "", Key: "saves/one.json", Body: "{}" }))
		const audio = await send(new s3.ListObjectsV2Command({ Bucket: "", Prefix: "audio/" }))
		assert.deepEqual(audio.Contents.map((object: any) => [object.Key, object.Size]), [["audio/a.mp3", 10], ["audio/b.mp3", 4]])
		const folders = await send(new s3.ListObjectsV2Command({ Bucket: "", Delimiter: "/" }))
		assert.deepEqual(folders.CommonPrefixes.map((folder: any) => folder.Prefix), ["audio/", "saves/"])
		const paged = await send(new s3.ListObjectsV2Command({ Bucket: "", MaxKeys: 2 }))
		assert.deepEqual([paged.Contents.length, paged.IsTruncated], [2, true])
		const rest = await send(new s3.ListObjectsV2Command({ Bucket: "", ContinuationToken: paged.NextContinuationToken }))
		assert.deepEqual(rest.Contents.map((object: any) => object.Key), ["saves/one.json"])

		await send(new s3.DeleteObjectCommand({ Bucket: "", Key: "audio/b.mp3" }))
		await assert.rejects(() => send(new s3.GetObjectCommand({ Bucket: "", Key: "audio/b.mp3" })), named("NoSuchKey"))

		// Something big goes up in parts.
		const { UploadId } = await send(new s3.CreateMultipartUploadCommand({ Bucket: "", Key: "replays/long.bin", ContentType: "application/octet-stream" }))
		const first = await send(new s3.UploadPartCommand({ Bucket: "", Key: "replays/long.bin", UploadId, PartNumber: 1, Body: bytes(0, 6) }))
		const second = await send(new s3.UploadPartCommand({ Bucket: "", Key: "replays/long.bin", UploadId, PartNumber: 2, Body: bytes(100, 3) }))
		assert.equal((await send(new s3.ListPartsCommand({ Bucket: "", Key: "replays/long.bin", UploadId }))).Parts.length, 2)
		await send(new s3.CompleteMultipartUploadCommand({ Bucket: "", Key: "replays/long.bin", UploadId, MultipartUpload: { Parts: [{ PartNumber: 1, ETag: first.ETag }, { PartNumber: 2, ETag: second.ETag }] } }))
		const joined = await send(new s3.GetObjectCommand({ Bucket: "", Key: "replays/long.bin" }))
		assert.deepEqual([...(await joined.Body.transformToByteArray())], [0, 1, 2, 3, 4, 5, 100, 101, 102])

		// What Reddit's storage doesn't do, this doesn't either.
		await assert.rejects(() => send(new s3.CopyObjectCommand({ Bucket: "", Key: "audio/copy.mp3", CopySource: "x/audio/a.mp3" })), named("AccessDenied"))

		// Another installation has a folder of its own.
		store.context.subredditName = "Elsewhere"
	})
	await store.run(async () => {
		const client = await newS3Client()
		assert.equal((await (client.send as (command: unknown) => Promise<any>)(new s3.ListObjectsV2Command({ Bucket: "" }))).Contents, undefined)
	})

	const tight = createTestPlatform(devvit, { appName: "demo", limits: { blobRequest: 100, blobStorage: 150, blobPath: 20 } })
	await tight.as().run(async () => {
		const client = await newS3Client()
		const send = client.send.bind(client) as (command: unknown) => Promise<any>
		await assert.rejects(() => send(new s3.PutObjectCommand({ Bucket: "", Key: "big", Body: bytes(0, 200) })), /200 bytes\. Reddit's limit is 100 bytes/)
		await assert.rejects(() => send(new s3.PutObjectCommand({ Bucket: "", Key: "a/very/long/path/indeed/for/this", Body: "x" })), /path of this object is 32 bytes\. Reddit's limit is 20/)
		await send(new s3.PutObjectCommand({ Bucket: "", Key: "one", Body: bytes(0, 90) }))
		await assert.rejects(() => send(new s3.PutObjectCommand({ Bucket: "", Key: "two", Body: bytes(0, 90) })), /past the 150 bytes Reddit allows/)
	})
})

test("payments: a test buys something with the app's own handler, which decides the order as on Reddit", { skip }, async () => {
	if (!devvit.payments) return
	const shop = createTestPlatform(devvit, {
		users: [{ name: "alice" }, { name: "bob" }],
		devvitJson: {
			name: "demo",
			payments: { products: [{ sku: "gems_100", displayName: "100 gems", price: 50, accountingType: "CONSUMABLE", metadata: { gems: "100" } }, { sku: "cursed", displayName: "A cursed thing", price: 5, accountingType: "INSTANT" }] },
		},
	})
	// The app's handler for `fulfillOrder`, as a route would have it: it's run as the buyer, with Reddit's order.
	const fulfill = async (order: { products: { sku: string; metadata: Record<string, string> }[] }) => {
		const [product] = order.products
		if (product!.sku === "cursed") return { success: false, reason: "It bit back" }
		await devvit.redis.incrBy(`gems:${devvit.context.userId}`, Number(product!.metadata.gems))
		return { success: true }
	}
	await shop.run(async () => {
		const bought = await shop.purchase("gems_100", { by: "bob", metadata: { from: "test" }, fulfill })
		assert.deepEqual([bought.delivered, bought.order.status, bought.order.products[0]!.displayName, bought.order.metadata], [true, "PAID", "100 gems", { from: "test" }])
		assert.equal(await devvit.redis.get("gems:t2_bob"), "100")
		// A handler that answers as a route does, with a Response, is read the same way. One that says no turns it back.
		assert.equal((await shop.purchase("gems_100", { by: "bob", fulfill: () => Response.json({ success: true }) })).delivered, true)
		assert.deepEqual((({ delivered, reason }) => [delivered, reason])(await shop.purchase("cursed", { by: "bob", fulfill })), [false, "It bit back"])
		// With no handler it's simply delivered, which is enough for code that only asks what someone owns.
		await shop.purchase("gems_100")
		await assert.rejects(() => shop.purchase("not_for_sale"), /no product with the sku "not_for_sale"\. It has gems_100, cursed\./)

		// The code under test asks as itself: bob's orders are bob's, and alice has her one.
		const mine = async () => (await devvit.payments.getOrders({ limit: 10 })).orders.map((order: { status: number; products: { sku: string }[] }) => [order.products[0]!.sku, order.status])
		assert.deepEqual(await shop.as("bob").run(mine), [["cursed", 6], ["gems_100", 4], ["gems_100", 4]])
		assert.deepEqual(await shop.as("alice").run(mine), [["gems_100", 4]])
		assert.deepEqual((await devvit.payments.getProducts({ skus: ["cursed"] })).products.map((product: { name: string }) => product.name), ["A cursed thing"])

		// A refund, with the app's handler for it run as the buyer.
		let told: string | undefined
		await shop.refund(bought.orderId, (order: { status: string }) => void (told = `${order.status} for ${devvit.context.username}`))
		assert.equal(told, "REVERTED for bob")
		assert.deepEqual(shop.world.orders.map((order) => order.status), ["REVERTED", "DELIVERED", "REVERTED", "DELIVERED"])
		// As in the emulator: only an order that was paid for is given back, and once.
		await assert.rejects(() => shop.refund(bought.orderId), /is reverted, and only one that was paid for can be refunded/)
		await assert.rejects(() => shop.refund("order_none"), /There's no order order_none/)
	})
	shop.reset()
	assert.equal(shop.world.orders.length, 0)
})

test("what devvit.json doesn't ask for is refused, as in the emulator, where it's read as Devvit reads it", { skip }, async () => {
	// Devvit's reading of devvit.json says `false` of whatever wasn't asked for. As written, it says nothing, and all is allowed.
	const strict = createTestPlatform(devvit, { devvitJson: { schema: "v1", name: "demo", permissions: { redis: false, media: false, realtime: true, reddit: { enable: true, asUser: [] } } } })
	await strict.as().run(async () => {
		await assert.rejects(() => devvit.media.upload({ url: "https://i.redd.it/x.png", type: "image" }), /This app uses media uploads without asking for it\. Add "media": true under "permissions" in devvit\.json/)
		await devvit.reddit.getCurrentSubreddit()
		// Redis isn't held to it: Reddit gave an app that hadn't asked for it Redis all the same.
		await devvit.redis.set("kept", "yes")
		assert.equal(await devvit.redis.get("kept"), "yes")
	})
	assert.ok(strict.world.log.some((entry) => /uses media uploads without asking for it/.test(entry.text)))
	const loose = createTestPlatform(devvit, { devvitJson: { name: "demo" } })
	await loose.as().run(() => devvit.redis.set("fine", "yes"))
})

test("with hideUserFromContext, nobody is anybody to the app, as in the emulator", { skip }, async () => {
	const hidden = createTestPlatform(devvit, { devvitJson: { name: "demo", permissions: { hideUserFromContext: true } }, users: [{ name: "alice" }] })
	await hidden.run(async () => assert.equal(devvit.context.userId, undefined))
	await hidden.as("alice").run(async () => assert.equal(devvit.context.username, undefined))
	// The platform still knows who it is, for a test to say.
	assert.equal(hidden.as("alice").user?.name, "alice")
})

test("with the app's server handed over, what the code does sends its triggers, and a test sends them and runs tasks by hand", { skip }, async () => {
	const sent: unknown[] = []
	// A server as Hono's is: a Request in, a Response out.
	const server = {
		async fetch(request: Request) {
			const body = (await request.json()) as { type: string; post: { title: string }; subreddit: { name: string }; data: unknown }
			const route = new URL(request.url).pathname
			if (route === "/internal/triggers/post") {
				sent.push([body.type, body.post.title, body.subreddit.name, devvit.context.userId ?? null])
				await devvit.redis.incrBy("seen", 1)
				return Response.json({})
			}
			if (route === "/internal/tasks/tick") return Response.json({ ticked: body.data })
			return new Response("nope", { status: 500 })
		},
	}
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice" }],
		server,
		devvitJson: {
			name: "demo",
			triggers: { onPostSubmit: "/internal/triggers/post", onCommentSubmit: "/internal/triggers/broken" },
			scheduler: { tasks: { tick: { endpoint: "/internal/tasks/tick", data: { from: "devvit.json" } } } },
		},
	})
	await p.as("alice").run(() => devvit.reddit.submitCustomPost({ title: "Hello" }))
	await p.settled()
	// The trigger is a request of its own, the platform's and nobody's, about the subreddit the post is on.
	assert.deepEqual(sent, [["PostSubmit", "Hello", "demo_test", null]])
	assert.equal(await p.as().run(() => devvit.redis.get("seen")), "1")
	assert.equal(p.world.log.filter((entry) => entry.kind === "trigger").length, 1)

	// By hand: about the newest post, unless it's told which.
	assert.deepEqual(await p.trigger("onPostSubmit"), {})
	assert.deepEqual(sent.at(-1), ["PostSubmit", "Hello", "demo_test", null])
	await assert.rejects(() => p.trigger("onAppInstall"), /devvit\.json has no trigger onAppInstall\. It has onPostSubmit, onCommentSubmit\./)

	assert.deepEqual(await p.runTask("tick"), { ticked: { from: "devvit.json" } })
	assert.deepEqual(await p.runTask("tick", 5), { ticked: 5 })
	await assert.rejects(() => p.runTask("nope"), /Job nope not found/)

	// An answer Reddit's bridge wouldn't take fails the test that set it off, in the bridge's words, and only once.
	const post = p.world.feed()[0]!
	await p.as("alice", post).run(() => devvit.reddit.submitComment({ id: post.id, text: "Hi" }))
	await assert.rejects(() => p.settled(), /onCommentSubmit: Failed to POST to Node\.js server endpoint \/internal\/triggers\/broken; server responded with HTTP status 500/)
	await p.settled()
	await assert.rejects(() => p.trigger("onCommentSubmit"), /HTTP status 500/)
})

test("the runs of a server are kept: what set each off, what the app said in it, and the keys it used", { skip }, async () => {
	const server = {
		async fetch(request: Request) {
			const route = new URL(request.url).pathname
			const body = (await request.json()) as { post: { id: string; title: string } }
			if (route === "/internal/triggers/post") {
				console.log(`Saw ${body.post.title}`)
				await devvit.redis.hSet("seen", { [body.post.id]: "new" })
			}
			// The task finds what the trigger left, and removes it: which Reddit tells the app of, in another trigger.
			if (route === "/internal/tasks/review") for (const id of Object.keys(await devvit.redis.hGetAll("seen"))) await devvit.reddit.remove(id as `t3_${string}`, false)
			return Response.json({})
		},
	}
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice" }],
		server,
		devvitJson: { name: "demo", triggers: { onPostSubmit: "/internal/triggers/post", onModAction: "/internal/triggers/mod" }, scheduler: { tasks: { review: { endpoint: "/internal/tasks/review" } } } },
	})
	const post = await p.as("alice").run(() => devvit.reddit.submitCustomPost({ title: "Hello" }))
	await p.settled()
	await p.runTask("review")
	await p.settled()

	const [saw, review, told] = p.runs()
	assert.deepEqual([saw!.kind, saw!.name, saw!.subreddit, saw!.cause, saw!.ok], ["trigger", "onPostSubmit", "demo_test", undefined, true])
	assert.deepEqual(saw!.said, [{ level: "log", text: "Saw Hello" }])
	assert.deepEqual(saw!.wrote, [{ scope: "demo_test", key: "seen", parts: [post.id] }])
	// The task read what the trigger's run wrote, and the trigger that followed came of the task.
	assert.deepEqual([review!.kind, review!.name, review!.read], ["task", "review", [{ scope: "demo_test", key: "seen", parts: [], by: [saw!.id] }]])
	assert.deepEqual([told!.name, told!.cause], ["onModAction", review!.id])
	assert.deepEqual(p.runs({ about: post.id }).map((run) => run.id), [saw!.id, review!.id])
	assert.deepEqual(p.runs({ kind: "task" }).map((run) => run.name), ["review"])

	assert.equal(
		p.why(post.id).replace(/\d+ ms/g, "N ms"),
		[
			`#${review!.id} task review on r/demo_test → 200, N ms`,
			`  called Moderation.Remove id=${post.id} spam=false`,
			`  did    u/demo moderated "Hello" (${post.id}): removelink`,
			`  read   seen, written by #${saw!.id}`,
			"",
			`#${saw!.id} trigger onPostSubmit on r/demo_test → 200, N ms`,
			"  said   Saw Hello",
			`  wrote  seen (${post.id})`,
		].join("\n"),
	)
	// A copy has them, and its own from then on.
	const copy = p.clone()
	await copy.runTask("review")
	await copy.settled()
	// The task, and the trigger for what it did.
	assert.deepEqual([copy.runs().length, p.runs().length], [5, 3])
	// What's given back is a copy too: changing it changes nothing kept.
	p.runs()[0]!.said.length = 0
	assert.equal(p.runs()[0]!.said.length, 1)
})

test("the app comments on one thing once every five seconds, on the emulator's clock, as Reddit held the probe to", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice" }] })
	const post = p.createPost({ title: "Talk", author: "alice" })
	try {
		await p.run(async () => {
			const first = await devvit.reddit.submitComment({ id: post.id, text: "One." })
			await assert.rejects(() => devvit.reddit.submitComment({ id: post.id, text: "Two." }), /^LimitError: 8 RESOURCE_EXHAUSTED: RatelimitError\(TimeString="5 seconds"\) \(devvit-emu: "limits\.commentSeconds" in the emulator config changes this limit\.\)$/)
			// A reply is on something new, and so is each reply to the last.
			let last = first
			for (let link = 0; link < 5; link++) last = await devvit.reddit.submitComment({ id: last.id, text: "And?" })
			await p.advance(5_000)
			await devvit.reddit.submitComment({ id: post.id, text: "Two, later." })
		})
		// With no wait, as many as it likes.
		const loose = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice" }], limits: { commentSeconds: 0 } })
		const there = loose.createPost({ title: "Talk", author: "alice" })
		await loose.run(async () => {
			for (let said = 0; said < 3; said++) await devvit.reddit.submitComment({ id: there.id, text: "Again." })
		})
	} finally {
		clock.reset()
	}
})

test("the clock isn't moved under a Date that something else has put in place, as Vitest's fake timers do", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo" })
	const ours = globalThis.Date
	globalThis.Date = class extends ours {} as DateConstructor
	try {
		await assert.rejects(() => p.advance(1_000), /^Error: Date has been replaced by something else here, as Vitest's fake timers replace it \(vi\.useFakeTimers\)/)
	} finally {
		globalThis.Date = ours
		clock.reset()
	}
	// Given back, it moves.
	const before = Date.now()
	await p.advance(60_000)
	assert.ok(Date.now() - before >= 60_000)
	clock.reset()
})

test("a key nothing reads is refused, saying where it went if it moved", { skip }, async () => {
	const { defineBase, defineConfig } = await import("../src/config.ts")
	// What Reddit has let an app have was once beside everything else.
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", globalRedis: true } as never), /^Error: The test platform's options: `globalRedis` isn't read there, so it would do nothing\. What Reddit has let the app have is under `granted`: `granted: \{ globalRedis: true \}`\.$/)
	// A misspelling, in a user or a limit, is told what there is.
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", karma: 50 }] } as never), /The test platform's options, user "alice": `karma` isn't read there, so it would do nothing\. What's read there is name, id, moderator, .*linkKarma, commentKarma/)
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", limits: { redisStorag: 1 } } as never), /in `limits`: `redisStorag` isn't read there.* What's read there is postData, .*redisStorage/)
	assert.throws(() => defineConfig({ granted: { globalRedis: true, blobs: true } } as never), /^Error: The config, in `granted`: `blobs` isn't .* What's read there is notifications, blob, externalEndpoints, globalRedis\.$/)
	// The emulator's own isn't a base's, which the tests take too.
	assert.throws(() => defineBase({ port: 5300, colour: "red" } as never), /^Error: The base: `port` is the emulator's alone/)
	assert.throws(() => defineBase({ colour: "red" } as never), /^Error: The base: `colour` isn't read there/)
	// What's the emulator's own, from a config spread into the tests say, is said to be.
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", port: 5300 } as never), /^Error: The test platform's options: `port` isn't read there, so it would do nothing\. `port` is the emulator config's, and nothing here reads it\.$/)
	// None of that for what's known, and limits turned off altogether.
	createTestPlatform(devvit, { appName: "demo", limits: false, granted: { blob: true }, users: [{ name: "alice", linkKarma: 5 }] })
})

test("an app that keeps setting off what it's answering is stopped, and the test is told why", { skip }, async () => {
	// Whenever a post's flair changes, this app changes it again: its own change included, which Reddit tells it of too.
	const server = {
		async fetch(request: Request) {
			const { post } = (await request.json()) as { post: { id: string; linkFlair?: { text?: string } } }
			await devvit.reddit.setPostFlair({ subredditName: devvit.context.subredditName, postId: post.id, text: post.linkFlair?.text === "Hot" ? "Cold" : "Hot" })
			return Response.json({})
		},
	}
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }], quiet: true, server, devvitJson: { name: "demo", triggers: { onPostFlairUpdate: "/internal/triggers/flair" } } })
	for (const text of ["Mild", "Hot", "Cold"]) p.createFlairTemplate({ text })
	const post = p.createPost({ title: "Weather", author: "alice" })
	// What somebody does waits for the app to be done with it. Where that would be never, it's told, in a few words
	// and then the runs that did it.
	const told = await p.as("alice").flair(post, "Mild").then(
		() => "",
		(error: Error) => error.message,
	)
	assert.match(told, /^devvit-emu: onPostFlairUpdate isn't sent again: the app has set it off by answering it 10 times in a row, and would go on doing it for ever\./)
	assert.match(told, /What the app did, last first:\n\n#\d+ trigger onPostFlairUpdate on r\/demo_test/)
	// Sent for somebody's change and the app's first nine. The app's tenth, Cold again, isn't.
	assert.equal(p.runs({ kind: "trigger" }).length, 10)
	assert.equal(p.world.post(post.id)!.flair?.text, "Cold")
	assert.ok(p.world.log.some((entry) => entry.kind === "error" && entry.text === "onPostFlairUpdate isn't sent: the app keeps setting it off by answering it"))
	// Said once: waiting again finds nothing more.
	await p.settled()
	// Sent by hand, it goes, being nobody's answer to anything.
	await p.trigger("onPostFlairUpdate", { post: post.id })
	await assert.rejects(() => p.settled(), /set it off by answering it 10 times in a row/)
	assert.equal(p.runs({ kind: "trigger" }).length, 20)
})

test("a run that never answered isn't a good one, and a run that's gone doesn't take another with it", { skip }, async () => {
	const { beginRun, clearRuns, endRun, newRuns } = await import("../src/runs.ts")
	const runs = newRuns()
	const before = beginRun(runs, { subreddit: "s", kind: "request", name: "GET /slow" })
	// Everything is emptied while a page's request is still going. What begins after doesn't share its number,
	// and when the request ends, having left nothing, it's the one that's forgotten and not the newest.
	clearRuns(runs)
	const after = beginRun(runs, { subreddit: "s", kind: "task", name: "later" })
	assert.notEqual(after.id, before.id)
	assert.equal(endRun(runs, before, 200), false)
	assert.deepEqual(runs.list, [after])
	// No status is no answer: one the emulator dropped, or a call that never arrived.
	endRun(runs, after, 0)
	assert.equal(after.ok, false)

	// A server that throws ends its run, as one that answers does, and a run that says a great deal keeps how it
	// began and how it ended.
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice" }],
		quiet: true,
		devvitJson: { name: "demo", scheduler: { tasks: { boom: { endpoint: "/boom" }, chatty: { endpoint: "/chatty" } } } },
		server: {
			fetch(request: Request) {
				if (new URL(request.url).pathname === "/boom") throw new Error("the server fell over")
				for (let line = 1; line <= 250; line++) console.log(`line ${line}`)
				return Response.json({})
			},
		},
	})
	await assert.rejects(() => p.runTask("boom"), /the server fell over/)
	const fell = p.runs().at(-1)!
	assert.deepEqual([fell.name, fell.ok, fell.status, typeof fell.took], ["boom", false, 0, "number"])
	await p.runTask("chatty")
	const said = p.runs().at(-1)!.said.map((line) => line.text)
	assert.deepEqual([said.length, said[0], said[99], said[100], said[101], said.at(-1)], [201, "line 1", "line 100", "… 50 lines left out …", "line 151", "line 250"])
})

test("subreddits with long names that begin alike are still two, and a transaction runs every command", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo", subreddits: ["bot_bouncer_dev", "bot_bouncer_test"], users: [{ name: "alice" }] })
	assert.notEqual(p.world.subreddit.id, p.in("bot_bouncer_test").world.subreddit.id)
	await p.run(() => devvit.redis.set("kept", "by dev"))
	p.context.subredditName = "bot_bouncer_test"
	assert.equal(await p.run(() => devvit.redis.get("kept")), undefined)
	// Two that would come to the same id can't both be, since everything tells subreddits apart by it.
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", subreddits: ["some__sub", "some_sub"] }), /r\/some_sub and r\/some__sub would be given the same id here/)

	// One command of a transaction that's refused doesn't stop the ones after it, whatever it was refused for.
	await p.run(async () => {
		const tx = await devvit.redis.watch()
		await tx.multi()
		await tx.set("first", "1")
		await tx.set("second", "2", { nx: true, xx: true } as never)
		await tx.set("third", "3")
		await assert.rejects(() => tx.exec())
		assert.deepEqual(await devvit.redis.mGet(["first", "second", "third"]), ["1", null, "3"])
	})
})

test("emptying and copying keep what several subreddits share straight", { skip }, async () => {
	// Two dressed subreddits, emptied: each picture has an id of its own again, as before.
	const png = path.join(here, "../probe/pictures/icon.png")
	const dressed = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice" }], subreddits: [{ name: "alpha", icon: png, banner: png }, { name: "beta", icon: png }] })
	const icons = () => [dressed.world.subreddit.icon, dressed.in("beta").world.subreddit.icon]
	const before = icons()
	assert.notEqual(before[0], before[1])
	dressed.reset()
	assert.deepEqual(icons(), before)
	assert.equal(new Set([...dressed.world.media.keys(), ...dressed.in("beta").world.media.keys()]).size, 3)
	// A copy of a picture's bytes is still bytes to read as a file's.
	assert.ok(Buffer.isBuffer([...dressed.clone().world.media.values()][0]!.bytes))

	// A subreddit nobody named until something was put in it is in a copy too.
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }, { name: "bob", moderator: true }] })
	p.createPost({ title: "Out there", in: "somewhere_new" })
	assert.deepEqual(p.clone().elsewhere("somewhere_new").world.feed().map((post) => post.title), ["Out there"])

	// What an app narrows a moderator to is the subreddit's: it's copied with it, and gone when it's emptied.
	const permitted = (on: typeof p) => on.world.modPermissions.get(on.world.userNamed("bob")!.id)?.toSorted()
	await p.run(() => devvit.reddit.setModeratorPermissions("bob", p.world.subreddit.name, ["posts", "wiki"]))
	assert.deepEqual(await permitted(p), ["posts", "wiki"])
	assert.deepEqual(await permitted(p.clone()), ["posts", "wiki"])
	p.reset()
	assert.equal(await permitted(p), undefined)

	// A job waits to be cancelled, however long the test takes: nothing comes due in one.
	await p.run(() => devvit.scheduler.runJob({ name: "later", runAt: new Date(Date.now() + 20) }))
	await new Promise((resolve) => setTimeout(resolve, 80))
	assert.equal((await p.run(() => devvit.scheduler.listJobs())).length, 1)
})

test("ids made from names and from counting don't collide, and a post that's handed back can be written out", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "some-user" }, { name: "someuser" }, { name: "some_user" }] })
	// Three names Reddit tells apart are three people here.
	const ids = ["some-user", "someuser", "some_user"].map((name) => p.world.userNamed(name).id)
	assert.equal(new Set(ids).size, 3, ids.join(" "))
	assert.deepEqual(["some-user", "someuser", "some_user"].map((name) => p.world.userNamed(name).name), ["some-user", "someuser", "some_user"])
	// A post made with the id that was next in line doesn't have it taken by the next that's made.
	const given = p.createPost({ title: "Given an id", id: "t3_emu001" })
	const made = p.createPost({ title: "Made after" })
	assert.notEqual(made.id, given.id)
	assert.equal(p.world.post("t3_emu001")?.title, "Given an id")
	// What's handed back is the post itself, live, and written out or sent somewhere it's all there.
	const written = JSON.parse(JSON.stringify(made))
	assert.deepEqual([written.id, written.title, written.url, written.permalink], [made.id, "Made after", made.url, made.permalink])
	p.world.post(made.id)!.title = "Changed since"
	assert.equal(made.title, "Changed since")
})

test("a trigger still on its way when the platform is emptied is no part of what comes after", { skip }, async () => {
	let answer!: () => void
	const held = new Promise<void>((resolve) => (answer = resolve))
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice" }],
		devvitJson: { name: "demo", triggers: { onPostSubmit: "/internal/triggers/post" } },
		server: {
			async fetch() {
				await held
				return new Response("no", { status: 500 })
			},
		},
	})
	await p.run(() => devvit.reddit.submitPost({ subredditName: p.world.subreddit.name, title: "From the test before", text: "x" }))
	p.reset()
	answer()
	await new Promise((resolve) => setTimeout(resolve, 30))
	await p.settled()
	assert.deepEqual(p.world.log, [])
})

test("a base says what Reddit is like once, for the emulator's config and for tests", { skip }, async () => {
	// As a project's devvit-emu.base.ts has it, which its devvit-emu.config.ts spreads too.
	const base = defineBase({
		subreddits: [{ name: "control", moderators: ["carol"] }, "client"],
		elsewhere: ["elsewhere_sub"],
		users: [{ name: "carol" }, { name: "dave", linkKarma: 7 }],
		settings: { greeting: "hello" },
		granted: { globalRedis: true },
		appUserId: "t2_theapp",
	})
	// What's the emulator's alone isn't a base's, so a test can't take it by mistake: the shell's seed least of all.
	// @ts-expect-error a base has no seed
	assert.throws(() => defineBase({ seed() {} }), /^Error: The base: `seed` is the emulator's alone, and the tests take the base too\. Put it in the config, after `\.\.\.base`\.$/)
	// @ts-expect-error nor a port
	assert.throws(() => defineBase({ port: 5999 }), /`port` is the emulator's alone/)

	const shared = createTestPlatform(devvit, { appName: "demo", ...base })
	assert.deepEqual(shared.subreddits.map((one) => one.name), ["control", "client"])
	await shared.run(async () => {
		assert.deepEqual([devvit.context.subredditName, devvit.context.username], ["control", "carol"])
		assert.equal((await devvit.reddit.getUserByUsername("dave"))?.linkKarma, 7)
		assert.equal(await devvit.settings.get("greeting"), "hello")
		assert.equal((await devvit.reddit.getAppUser())?.id, "t2_theapp")
		await devvit.redis.global.set("shared", "yes")
		assert.equal((await devvit.reddit.getSubredditInfoByName("elsewhere_sub")).name, "elsewhere_sub")
	})
	// What's said after it wins over it.
	const own = createTestPlatform(devvit, { appName: "demo", ...base, users: [{ name: "erin" }], granted: {} })
	await own.run(async () => {
		assert.equal(devvit.context.username, "erin")
		await assert.rejects(() => devvit.redis.global.set("shared", "yes"), /global redis is not supported on this app/)
	})
	// And a copy is of the same world.
	assert.deepEqual(shared.clone().subreddits.map((one) => one.name), ["control", "client"])

	// The base the two-subreddit emulator is made with (subreddits.config.ts, in subreddits.test.ts) makes the same
	// world here: the same subreddits, each with its own moderators, and the one the app isn't on.
	const fixture = createTestPlatform(devvit, { appName: "demo", ...subredditsBase })
	assert.deepEqual(fixture.subreddits.map((one) => one.name), ["emu_home", "emu_away"])
	await fixture.run(async () => {
		assert.deepEqual([devvit.context.subredditName, devvit.context.username], ["emu_home", "mod_one"])
		// The app's own account moderates too, as on Reddit.
		assert.deepEqual((await devvit.reddit.getModerators({ subredditName: "emu_away" }).all()).map((one: { username: string }) => one.username), ["demo", "player_two"])
		assert.equal((await devvit.reddit.getSubredditInfoByName("emu_elsewhere")).name, "emu_elsewhere")
	})
})

test("the games drawer's badge is refused, as Reddit refuses it, unless the app is approved", { skip }, async () => {
	const refused = createTestPlatform(devvit, { appName: "demo" })
	await refused.run(async () => {
		const post = await devvit.reddit.submitPost({ subredditName: refused.world.subreddit.name, title: "A puzzle", text: "x" })
		await assert.rejects(() => devvit.notifications.requestShowGameBadge({ post: post.id }), /^Error: 7 PERMISSION_DENIED: grpc invocation failed with status 7; app is not authorized to show game badges \(devvit-emu: .*"approved: true"/)
		assert.equal((await devvit.notifications.getGameBadgeStatus()).hasActiveBadge, false)
		// Nor is a notification with nobody to go to.
		await assert.rejects(() => devvit.notifications.enqueue({ title: "Hi", body: "x", recipients: [] }), /recipients list cannot be empty/)
	})
	const authorized = createTestPlatform(devvit, { appName: "demo", approved: true })
	await authorized.run(async () => {
		const post = await devvit.reddit.submitPost({ subredditName: authorized.world.subreddit.name, title: "A puzzle", text: "x" })
		assert.equal((await devvit.notifications.requestShowGameBadge({ post: post.id })).success, true)
		assert.deepEqual([(await devvit.notifications.getGameBadgeStatus()).post, authorized.world.gameBadge?.post], [post.id, post.id])
	})
})

test("a prerelease's notifications reach only its owner, and an approved app's anybody only once it's granted them", { skip }, async () => {
	const sent = async (options: Parameters<typeof createTestPlatform>[1]) => {
		const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "dana" }, { name: "fan" }, { name: "lurker" }], ...options })
		for (const name of ["dana", "fan"]) await p.as(name).run(() => devvit.notifications.optInCurrentUser())
		const ids = ["dana", "fan", "lurker"].map((name) => p.world.userByName(name)!.id)
		const answer = await p.run(() => devvit.notifications.enqueue({ title: "Your turn", body: "x", recipients: ids.map((userId) => ({ userId })) }))
		return { answer, undelivered: p.world.notifications.map((one) => one.undelivered) }
	}
	// As Reddit answered a playtest: whoever hasn't opted in is told so first, and only the owner, the first user here, is sent to.
	const prerelease = await sent({})
	assert.deepEqual(prerelease.answer.errors?.map((one: { message: string }) => one.message), ["user has not opted in to receive push notifications", "prerelease apps can only send push notifications to their owner"])
	assert.deepEqual(prerelease.undelivered, [undefined, "the app isn't approved, and they aren't its owner", "they hadn't opted in"])
	// Somebody else said to be the owner is.
	const owned = await sent({ users: [{ name: "dana" }, { name: "fan", owner: true }, { name: "lurker" }] })
	assert.deepEqual(owned.answer.errors?.map((one: { message: string }) => one.message), ["user has not opted in to receive push notifications", "prerelease apps can only send push notifications to their owner"])
	assert.deepEqual(owned.undelivered, ["the app isn't approved, and they aren't its owner", undefined, "they hadn't opted in"])
	// Granted notifications, and not approved, it's still a prerelease, as Reddit answered of connectle.
	const granted = await sent({ granted: { notifications: true } })
	assert.deepEqual(granted.answer, prerelease.answer)
	// Approved, and not granted notifications: what Reddit says then hasn't been asked, so it's the emulator saying it.
	const approved = await sent({ approved: true })
	assert.match(approved.answer.errors!.find((one: { userId: string }) => one.userId.endsWith("fan"))!.message, /^devvit-emu: Reddit hasn't granted this app notifications/)
	assert.equal(approved.answer.successCount, 1)
	assert.equal((await sent({ approved: true, granted: { notifications: true } })).answer.successCount, 2)
})

test("an app that asks for blob storage isn't installed, as Reddit refuses it, unless it's been granted it", { skip }, () => {
	const devvitJson = { name: "demo", permissions: { blob: true } }
	assert.throws(() => createTestPlatform(devvit, { devvitJson }), /^Error: Your app bundle failed to link: No plugin typed "devvit\.plugin\.blob\.v1alpha\.BlobService"\. \(devvit-emu: .*"granted: \{ blob: true \}"/)
	createTestPlatform(devvit, { devvitJson, granted: { blob: true } })
})

test("an app's external endpoints are refused, as Reddit refuses them, unless it's been granted them", { skip }, async () => {
	const devvitJson = { name: "demo", server: { externalEndpoints: { hook: { endpoint: "/external/hook", scopes: ["global"] } } } }
	const server = { fetch: () => Response.json({ heard: true }) }
	const refused = createTestPlatform(devvit, { devvitJson, server })
	await assert.rejects(() => refused.external("/external/hook"), /^Error: devvit-emu: Reddit hasn't enabled external endpoints for demo/)
	const granted = createTestPlatform(devvit, { devvitJson, server, granted: { externalEndpoints: true } })
	assert.deepEqual(await (await granted.external("/external/hook")).json(), { heard: true })
})

test("a Node request listener is a server too, and an order is sent to it as the buyer", { skip }, async () => {
	const told: unknown[] = []
	const listener = async (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => {
		let text = ""
		for await (const chunk of req) text += chunk
		const order = JSON.parse(text)
		told.push([req.url, order.products[0].sku, devvit.context.username])
		await devvit.redis.set(`owns:${devvit.context.userId}`, order.products[0].sku)
		const answer = JSON.stringify({ success: true })
		// Without its length, Reddit's bridge refuses an answer: the refund endpoint leaves it off.
		res.writeHead(200, req.url === "/internal/payments/refund" ? { "content-type": "application/json" } : { "content-type": "application/json", "content-length": Buffer.byteLength(answer) })
		res.end(answer)
	}
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice" }, { name: "bob" }],
		server: listener,
		devvitJson: {
			name: "demo",
			payments: {
				products: [{ sku: "hat", displayName: "A hat", price: 5, accountingType: "INSTANT" }],
				endpoints: { fulfillOrder: "/internal/payments/fulfill", refundOrder: "/internal/payments/refund" },
			},
		},
	})
	const bought = await p.purchase("hat", { by: "bob" })
	assert.equal(bought.delivered, true)
	assert.deepEqual(told, [["/internal/payments/fulfill", "hat", "bob"]])
	assert.equal(await p.as("bob").run(() => devvit.redis.get(`owns:${devvit.context.userId}`)), "hat")
	await assert.rejects(() => p.refund(bought.orderId), /Content-Length header "null" but greater than zero required/)
})

test("a clone holds a copy of everything, and from then on the two don't touch", { skip }, async () => {
	const base = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }, { name: "bob" }], settings: { greeting: "Hello" } })
	const post = base.createPost({ title: "Seeded", postData: { round: 1 } })
	await base.as("alice", post).run(async () => {
		await devvit.reddit.submitComment({ id: post.id, text: "First" })
		await devvit.redis.set("score", "10", { expiration: new Date(Date.now() + 60_000) })
		await devvit.redis.hSet("votes", { alice: "1" })
		await (await devvit.reddit.getPostById(post.id)).lock()
		await devvit.scheduler.runJob({ name: "later", runAt: new Date(Date.now() + 3_600_000) })
	})
	base.settings.greeting = "Hi"
	base.context.userId = base.world.userNamed("bob").id

	const copy = base.clone()
	assert.notEqual(copy.world, base.world)
	assert.deepEqual(copy.world.feed().map((one) => one.title), ["Seeded"])
	assert.equal(copy.world.commentsOf(post.id).length, 1)
	// What one part points to in another is still one thing in the copy: the moderator's log entry and its post.
	assert.equal(copy.world.modLog.at(-1)?.post, copy.world.post(post.id))
	await copy.run(async () => {
		assert.equal(devvit.context.username, "bob")
		assert.equal(await devvit.redis.get("score"), "10")
		assert.ok((await devvit.redis.expireTime("score")) > 0)
		assert.deepEqual(await devvit.redis.hGetAll("votes"), { alice: "1" })
		assert.equal(await devvit.settings.get("greeting"), "Hi")
		assert.deepEqual((await devvit.scheduler.listJobs()).map((job: { name: string }) => job.name), ["later"])
		// Changed in the copy, and only there.
		await devvit.redis.set("score", "11")
		await devvit.reddit.submitCustomPost({ title: "Only in the copy" })
	})
	copy.settings.greeting = "Bonjour"
	await base.run(async () => {
		assert.equal(await devvit.redis.get("score"), "10")
		assert.equal(await devvit.settings.get("greeting"), "Hi")
	})
	assert.deepEqual([base.world.feed().length, copy.world.feed().length], [1, 2])
	// Each copy gives out ids from where the original had got to, so two copies may give out the same one.
	const [a, b] = [base.clone(), base.clone()]
	const [madeInA, madeInB] = [a.createPost({ title: "Next" }).id, b.createPost({ title: "Next" }).id]
	assert.equal(madeInA, madeInB)
	assert.notEqual(madeInA, post.id)
})

test("clones run side by side, each answering its own requests", { skip }, async () => {
	const base = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice" }] })
	await base.run(() => devvit.redis.set("count", "0"))
	const one = base.clone()
	const two = base.clone()
	const count = (platform: typeof base, times: number) =>
		platform.run(async () => {
			for (let i = 0; i < times; i++) {
				await devvit.redis.incrBy("count", 1)
				// Each step waits, so the two take turns.
				await new Promise((resolve) => setTimeout(resolve, 1))
			}
			await devvit.reddit.submitCustomPost({ title: `Counted ${times}` })
			return devvit.redis.get("count")
		})
	assert.deepEqual(await Promise.all([count(one, 5), count(two, 3)]), ["5", "3"])
	assert.deepEqual([one.world.feed()[0]?.title, two.world.feed()[0]?.title, base.world.feed().length], ["Counted 5", "Counted 3", 0])
	assert.equal(await base.run(() => devvit.redis.get("count")), "0")
})

test("a community status is the subreddit's, a copy keeps it, it runs out on the emulator's clock, and reset clears it", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo" })
	const status = async () => communityStatusOf(devvit, await devvit.reddit.getCurrentSubreddit())
	try {
		await p.run(async () => (await status()).set({ emojiName: "snoo_smile", text: "Open for questions", expiresAt: new Date(Date.now() + 60_000) }))
		assert.equal(p.world.communityStatus?.emojiName, "snoo_smile")
		assert.equal((await p.clone().run(async () => (await status()).get()))?.emojiName, "snoo_smile")
		assert.ok(p.world.log.some((line) => line.text === "The app set r/" + p.world.subreddit.name + "'s community status: Open for questions"))
		await p.advance(61_000)
		assert.equal(await p.run(async () => (await status()).get()), undefined)
		await p.run(async () => (await status()).set({ emojiName: "snoo_hearteyes" }))
		p.reset()
		assert.equal(await p.run(async () => (await status()).get()), undefined)
	} finally {
		clock.reset()
	}
})

/**
 * The server's `experiments`, from @devvit/server in the release after 0.15.6. On a Devvit without it, the platform is
 * asked as that release's `experiments.js` asks it, so the emulator's answer is held to the same calls either way.
 */
const experimentsOf = (sdk: any) =>
	sdk.experiments ?? {
		experimentVariant: async (name: string, expose = false) => (await (globalThis as any).devvit.config.use({ name: "Experiments" }).GetVariant({ name, expose }, sdk.context.metadata)).variant,
		exposeExperiment: async (name: string) => void (await (globalThis as any).devvit.config.use({ name: "Experiments" }).ExposeExperiment({ name }, sdk.context.metadata)),
	}

test("the server's experiments answer the variant given, for those devvit.json names, to somebody signed in", { skip }, async () => {
	const p = createTestPlatform(devvit, {
		devvitJson: { name: "demo", featureConfig: { experiments: ["new_onboarding", "nobody_set"] } },
		users: [{ name: "alice" }],
		experiments: { new_onboarding: "enabled", never_declared: "on" },
	})
	const experiments = experimentsOf(devvit)
	const variants = () => Promise.all(["new_onboarding", "nobody_set", "never_declared"].map((name) => experiments.experimentVariant(name)))
	assert.deepEqual(await p.run(variants), ["enabled", undefined, undefined])
	// Nobody signed in has no side of an experiment.
	assert.deepEqual(await p.as(null).run(variants), [undefined, undefined, undefined])

	// Being shown it is only noted.
	await p.run(async () => {
		await experiments.experimentVariant("new_onboarding", true)
		await experiments.exposeExperiment("nobody_set")
	})
	assert.deepEqual(
		p.world.log.filter((line) => /experiment/.test(line.text)).map((line) => line.text),
		['The app said it showed the "new_onboarding" experiment', 'The app said it showed the "nobody_set" experiment'],
	)

	// A test moves somebody to the other side, a copy keeps it, and reset puts it back.
	p.experiments.new_onboarding = "control"
	assert.equal(await p.run(() => experiments.experimentVariant("new_onboarding")), "control")
	assert.equal(await p.clone().run(() => experiments.experimentVariant("new_onboarding")), "control")
	p.reset()
	assert.equal(await p.run(() => experiments.experimentVariant("new_onboarding")), "enabled")

	// An app that hides its user is asked by nobody.
	const hidden = createTestPlatform(devvit, { devvitJson: { name: "demo", permissions: { hideUserFromContext: true }, featureConfig: { experiments: ["new_onboarding"] } }, users: [{ name: "alice" }], experiments: { new_onboarding: "enabled" } })
	assert.equal(await hidden.run(() => experiments.experimentVariant("new_onboarding")), undefined)
})

test("a mod tool's tests: people with profiles, the app's own id, and flair templates the subreddit already had", { skip }, async () => {
	const modTool = createTestPlatform(devvit, {
		appName: "demo",
		appUserId: "t2_1cvehhb668",
		users: [{ name: "alice", moderator: true }, { name: "farmer", createdAt: Date.now() - 2 * 86_400_000, linkKarma: 900, about: "deals", socialLinks: [{ outboundUrl: "https://example.com" }] }, { name: "gone", suspended: true }],
	})
	const template = modTool.createFlairTemplate({ id: "fixed-template-id", text: "banned" })
	assert.equal(template.id, "fixed-template-id")
	await modTool.run(async () => {
		assert.equal((await devvit.reddit.getAppUser()).id, "t2_1cvehhb668")
		const farmer = await devvit.reddit.getUserByUsername("farmer")
		assert.deepEqual([farmer.linkKarma, farmer.commentKarma, farmer.about, Math.round((Date.now() - farmer.createdAt.getTime()) / 86_400_000)], [900, 1, "deals", 2])
		assert.deepEqual((await farmer.getSocialLinks()).map((link: any) => [link.type, link.outboundUrl]), [["CUSTOM", "https://example.com"]])
		assert.equal(await devvit.reddit.getUserByUsername("gone"), undefined)
		const post = await devvit.reddit.submitPost({ subredditName: devvit.context.subredditName, title: "Overview", text: "?", flairId: "fixed-template-id" })
		assert.equal(modTool.world.post(post.id)?.flair?.text, "banned")
	})
})

test("a trigger's author is who their profile says, as a mod tool's first look at new content reads them", { skip }, () => {
	const world = new World({ appName: "demo", subreddit: "somewhere" })
	const { userV2 } = triggersOf(world, "demo", () => undefined)
	const dressed = world.addUser({ name: "deals", about: "Deals at example.com", linkKarma: 2, commentKarma: 1, premium: true, suspended: true })
	assert.deepEqual(pick(userV2(dressed)), { description: "Deals at example.com", karma: 3, isGold: true, suspended: true })
	// Nobody dressed up has what Reddit's record has for an account.
	assert.deepEqual(pick(userV2(world.addUser({ name: "plain" }))), { description: "", karma: 0, isGold: false, suspended: false })
})

const pick = (user: any) => ({ description: user.description, karma: user.karma, isGold: user.isGold, suspended: user.suspended })

test("someone's profile changes partway through a test, on every subreddit, and goes back with undefined", { skip }, async () => {
	const two = createTestPlatform(devvit, { appName: "demo", subreddits: ["first", "second"], users: [{ name: "alice", moderator: true }, { name: "bob" }] })
	const bob = two.user("bob")
	const read = (subredditName: string) => {
		two.context.subredditName = subredditName
		return devvit.reddit.getUserByUsername("bob")
	}
	await two.run(async () => {
		assert.equal((await read("first")).about, "")
		bob.update({ about: "Deals daily", linkKarma: 7, createdAt: Date.now() - 86_400_000 })
		for (const subreddit of ["first", "second"]) {
			const seen = await read(subreddit)
			assert.deepEqual([seen.about, seen.linkKarma, Math.round((Date.now() - seen.createdAt.getTime()) / 86_400_000)], ["Deals daily", 7, 1])
		}
		bob.update({ suspended: true })
		assert.equal(await read("second"), undefined)
		// Fields given as undefined go back to what an account nobody dressed up has, and the rest stay.
		bob.update({ suspended: undefined, about: undefined })
		assert.deepEqual(bob.profile, { linkKarma: 7 })
		assert.equal((await read("first")).about, "")
	})
	// Somebody nobody has met is made, and can be dressed up all the same.
	two.user("newcomer").update({ commentKarma: 3 })
	assert.equal(two.world.userByName("newcomer")?.profile?.commentKarma, 3)
})

test("AutoModerator holds something back from a test: the mod queue, removed, and its trigger sent", { skip }, async () => {
	const told: unknown[] = []
	const server = {
		async fetch(request: Request) {
			const body = (await request.json()) as { type: string; reason: string; author: string; post?: { id: string }; comment?: { id: string } }
			told.push([body.type, body.reason, body.author, (body.comment ?? body.post)!.id])
			return Response.json({})
		},
	}
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice", moderator: true }, { name: "bob" }],
		server,
		devvitJson: { name: "demo", triggers: { onAutomoderatorFilterPost: "/internal/triggers/automod", onAutomoderatorFilterComment: "/internal/triggers/automod" } },
	})
	const post = p.createPost({ title: "Buy now", author: "bob", text: "" })
	await p.automodFilter(post, "Link to a shop")
	const comment = await p.as("bob", post).run(() => devvit.reddit.submitComment({ id: post.id, text: "cheap", runAs: "USER" }))
	await p.automodFilter(comment.id)
	assert.deepEqual(told, [
		["AutomoderatorFilterPost", "Link to a shop", "bob", post.id],
		["AutomoderatorFilterComment", "Held back by AutoModerator", "bob", comment.id],
	])
	await p.as("alice").run(async () => {
		const queued = await devvit.reddit.getModQueue({ subreddit: devvit.context.subredditName, type: "all" }).all()
		assert.deepEqual(queued.map((thing: any) => thing.id).sort(), [comment.id, post.id].sort())
		assert.equal((await devvit.reddit.getPostById(post.id)).removed, true)
	})
	await assert.rejects(() => p.automodFilter("t1_nothing"), /automodFilter: no post or comment matches "t1_nothing"/)
})

test("somebody writes in modmail from a test, a moderator answers, and the code reads it as onModMail tells it", { skip }, async () => {
	const told: string[][] = []
	const server = {
		async fetch(request: Request) {
			const body = (await request.json()) as { messageAuthor: { name: string }; messageAuthorType: string; conversationId: string }
			told.push([body.messageAuthor.name, body.messageAuthorType, body.conversationId])
			return Response.json({})
		},
	}
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }, { name: "bob" }], server, devvitJson: { name: "demo", triggers: { onModMail: "/internal/triggers/modmail" } } })
	const id = await p.writeModmail({ from: "bob", subject: "Unban me", body: "I'm a person." })
	await p.writeModmail({ from: "alice", conversation: id, body: "Checking.", internal: true })
	await p.writeModmail({ from: "bob", conversation: `ModmailConversation_${id}`, body: "Please?" })
	assert.deepEqual(told, [
		["bob", "participant_user", `ModmailConversation_${id}`],
		["alice", "moderator", `ModmailConversation_${id}`],
		["bob", "participant_user", `ModmailConversation_${id}`],
	])
	await p.as("alice").run(async () => {
		const { conversation } = await devvit.reddit.modMail.getConversation({ conversationId: id })
		assert.deepEqual(
			Object.values(conversation!.messages).map((message: any) => [message.author.name, message.bodyMarkdown, message.isInternal]),
			[
				["bob", "I'm a person.", false],
				["alice", "Checking.", true],
				["bob", "Please?", false],
			],
		)
	})
	await assert.rejects(() => p.writeModmail({ from: "bob", body: "No subject" }), /a new conversation needs a `subject`/)
	p.user("carol")
	await assert.rejects(() => p.writeModmail({ from: "carol", conversation: id, body: "Me too" }), /u\/carol is neither/)
})

test("AutoModerator is on every Reddit, as it is on Reddit, and can be written to", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }] })
	await p.as("alice").run(async () => {
		const automod = await devvit.reddit.getUserByUsername("AutoModerator")
		assert.deepEqual([automod.id, automod.username, (await devvit.reddit.getUserById("t2_6l4z3")).username], ["t2_6l4z3", "AutoModerator", "AutoModerator"])
		assert.equal((await devvit.reddit.getModerators({ subredditName: devvit.context.subredditName, username: "AutoModerator" }).all()).length, 0)
		// As an app does when a task with nobody behind it writes to whoever it's "by".
		const { conversation } = await devvit.reddit.modMail.createConversation({ subredditName: devvit.context.subredditName, subject: "Digest", body: "Nothing to report.", to: "AutoModerator" })
		assert.deepEqual([conversation?.conversationType, conversation?.participant?.name], ["sr_user", "AutoModerator"])
	})
	// Named in the config, it's the same account, and a moderator if it says so. Who the platform is by default is
	// still the first named.
	const modded = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice" }, { name: "AutoModerator", moderator: true }] })
	assert.deepEqual([modded.user("AutoModerator").id, modded.world.userByName("AutoModerator")?.moderator], ["t2_6l4z3", true])
	await modded.as().run(async () => assert.equal(devvit.context.username, "alice"))
	await modded.as("alice").run(async () => {
		// Written to as a person is, moderator or not, as Reddit wrote to it where it moderates.
		const { conversation } = await devvit.reddit.modMail.createConversation({ subredditName: devvit.context.subredditName, subject: "Hello", body: "Hi.", to: "AutoModerator" })
		assert.deepEqual([conversation?.conversationType, conversation?.authors?.map((author: any) => author.name)], ["sr_user", ["AutoModerator", "demo"]])
	})
})

test("what the code sends a site is answered by sites, and platform.fetched has what it sent", { skip }, async () => {
	const server = {
		async fetch() {
			await fetch("https://hooks.example.org/alert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "a post" }) })
			return Response.json({})
		},
	}
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "bob" }], server, devvitJson: { name: "demo", triggers: { onPostSubmit: "/internal/triggers/post" } }, sites: { "example.org": () => new Response("ok", { status: 201 }) } })
	await p.as("bob").submit({ title: "Hello" })
	const [sent, ...more] = p.fetched("hooks.example.org")
	assert.equal(more.length, 0)
	assert.deepEqual([sent?.method, sent?.url, sent?.body, sent?.status, sent?.bySites], ["POST", "https://hooks.example.org/alert", '{"text":"a post"}', 201, true])
	assert.match(p.why(sent!.run), /^#\d+ trigger onPostSubmit/)
	// Answered in a test's own block too, where there's no run to note it on.
	await p.as("bob").run(async () => assert.equal((await fetch("https://example.org/")).status, 201))
	assert.equal(p.fetched().length, 1)
	// A stand-in that forgets to answer is told what to answer with.
	const forgetful = createTestPlatform(devvit, { appName: "demo", users: [{ name: "bob" }], sites: { "example.org": () => undefined as never } })
	await forgetful.as("bob").run(async () => assert.rejects(() => fetch("https://example.org/"), /sites\["example\.org"\] answered nothing, where it has to answer the request with a Response/))
})

test("a real site's answer is taken after Hono's Node server has put a Response of its own in the real one's place", { skip }, async () => {
	const site = createServer((_, answer) => answer.end("tile")).listen(0, "127.0.0.1")
	await once(site, "listening")
	const real = globalThis.Response
	// As @hono/node-server does when it starts: its responses are real ones, and a real one isn't one of its.
	const Hono = class {}
	Object.setPrototypeOf(Hono, real)
	Object.setPrototypeOf(Hono.prototype, real.prototype)
	Object.defineProperty(globalThis, "Response", { value: Hono, configurable: true, writable: true })
	try {
		const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "bob" }] })
		const answer = await p.as("bob").run(async () => (await fetch(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`)).text())
		assert.equal(answer, "tile")
	} finally {
		Object.defineProperty(globalThis, "Response", { value: real, configurable: true, writable: true })
		site.close()
	}
})

test("user flair with a CSS class, which the code reads back as Bot Bouncer reads an allowlist", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }, { name: "bob" }] })
	p.setUserFlair("bob", { text: "Trusted", cssClass: "botbustproof" })
	await p.as("alice").run(async () => {
		// As Bot Bouncer reads it, through the user.
		const flair = await (await devvit.reddit.getUserByUsername("bob")).getUserFlairBySubreddit(devvit.context.subredditName)
		assert.deepEqual([flair.flairText, flair.flairCssClass], ["Trusted", "botbustproof"])
	})
	// A class alone is flair too, and neither takes it away.
	p.setUserFlair("bob", { cssClass: "proof" })
	assert.deepEqual([p.world.userFlair.get("t2_bob")?.text, p.world.userFlair.get("t2_bob")?.cssClass], ["", "proof"])
	p.setUserFlair("bob", null)
	assert.equal(p.world.userFlair.has("t2_bob"), false)

	// One of the subreddit's own, by its text, with its colours, as a moderator picks it, and a class beside it.
	const template = p.createFlairTemplate({ text: "Regular", type: "user", backgroundColor: "#46d160", textColor: "light" })
	p.setUserFlair("bob", { template: "regular", cssClass: "botbustproof" })
	assert.deepEqual(p.world.userFlair.get("t2_bob"), { text: "Regular", cssClass: "botbustproof", templateId: template.id, backgroundColor: "#46d160", textColor: "light" })
	assert.throws(() => p.setUserFlair("bob", { template: "Champion" }), /has no user flair "Champion". It has "Regular"/)
})

test("somebody with a history, made without sending anything, which the code reads", { skip }, async () => {
	const p = createTestPlatform(devvit, { appName: "demo", users: [{ name: "alice", moderator: true }] })
	const bot = p.user("new_bot", { createdAt: "1 day ago", linkKarma: 2 })
	bot.posted({ in: "FreeKarma4U", title: "Upvote me", link: "https://example.com/deal", createdAt: "20 hours ago", score: 54 })
	bot.commented({ in: "AskReddit", text: "Check my profile", createdAt: "2 hours ago" })
	assert.equal(await bot.run(() => devvit.context.userId), bot.id)
	await p.as("alice").run(async () => {
		const history = await devvit.reddit.getCommentsAndPostsByUser({ username: "new_bot" }).all()
		assert.deepEqual(
			history.map((one: { subredditName: string; score: number }) => [one.subredditName, one.score]),
			[
				["AskReddit", 1],
				["FreeKarma4U", 54],
			],
		)
		const account = await devvit.reddit.getUserByUsername("new_bot")
		assert.deepEqual([account!.linkKarma, Math.round((Date.now() - account!.createdAt.getTime()) / 3_600_000)], [2, 24])
	})
})

test("how a subreddit is dressed: what the code reads of it, and the one part it can change", { skip }, async () => {
	const icon = path.join(here, "../playground/assets/icon.png")
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice", moderator: true }],
		subreddits: [{ name: "dressed", title: "Dressed Up", description: "A subreddit with a look", icon, banner: "https://example.com/banner.png", colors: { base: "#4F46E5", key: "#46d160", pinned: "#F5A623", bannerBackground: "#1E1850" } }],
	})
	await p.as("alice").run(async () => {
		const subreddit = await devvit.reddit.getCurrentSubreddit()
		assert.deepEqual([subreddit.title, subreddit.description], ["Dressed Up", "A subreddit with a look"])
		const { communityIcon, bannerImage, bannerBackgroundImage, keyColor, primaryColor, bannerBackgroundColor } = subreddit.settings
		// A picture in the project is kept as Reddit keeps a subreddit's, on its styles host, sized. An address stays
		// as it was. The banner is in `bannerBackgroundImage`, and `bannerImage` is empty, as Reddit answered.
		assert.match(communityIcon, /^https:\/\/styles\.redditmedia\.com\/t5_\w+\/styles\/communityIcon_emu[0-9a-z]+\.png\?width=256&s=\w+$/)
		// The Key color is `primaryColor`, in small letters, and `keyColor` is left empty, as Reddit answered.
		assert.deepEqual([bannerImage, bannerBackgroundImage, keyColor, primaryColor, bannerBackgroundColor], ["", "https://example.com/banner.png", "", "#46d160", "#1E1850"])
		const styles = await devvit.reddit.getSubredditStyles(subreddit.id)
		assert.match(styles.icon, /^https:\/\/styles\.redditmedia\.com\/t5_\w+\/styles\/communityIcon_emu[0-9a-z]+\.png\?width=256&frame=1&auto=webp&s=\w+$/)
		// The styles have Base, Key and Pinned post, in capitals.
		assert.deepEqual([styles.bannerBackgroundImage, styles.backgroundColor, styles.primaryColor, styles.highlightColor, styles.bannerBackgroundColor], ["https://example.com/banner.png", "#4F46E5", "#46D160", "#F5A623", "#1E1850"])
		// The code can change the description, as Reddit took it, and not the title, which Reddit left.
		await subreddit.updateSettings({ description: "Changed by the app", title: "Renamed" })
		const after = await devvit.reddit.getCurrentSubreddit()
		assert.deepEqual([after.title, after.description], ["Dressed Up", "Changed by the app"])
	})
	assert.equal(p.world.subreddit.description, "Changed by the app")
	// One nobody dressed is as Reddit was recorded giving one: its name for a title, and nothing else.
	await platform!.as("alice").run(async () => {
		const plain = await devvit.reddit.getCurrentSubreddit()
		assert.deepEqual([plain.title, plain.settings.communityIcon, plain.settings.keyColor], [plain.name, "", ""])
	})
	// What can't be kept is refused, with what to change.
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", subreddits: [{ name: "badly", colors: { key: "indigo" } }] }), /r\/badly's key color, indigo, isn't one Reddit keeps: write it as 6-digit hex/)
	assert.throws(() => createTestPlatform(devvit, { appName: "demo", subreddits: [{ name: "badly", icon: "nowhere.png" }] }), /r\/badly's icon, nowhere\.png, isn't there/)
})

test("the platform is a seed's `emu`: what somebody does is held to Reddit's rules and sends what Reddit sends, and the clock moves", { skip }, async () => {
	const sent: [string, any][] = []
	const server = {
		async fetch(request: Request) {
			const route = new URL(request.url).pathname
			if (request.method === "GET") return Response.json({ hello: devvit.context.username })
			const body = await request.json()
			sent.push([route, body])
			if (route === "/internal/menu/later") {
				await devvit.scheduler.runJob({ name: "later", runAt: new Date(Date.now() + 60_000), data: { by: devvit.context.username } })
				return Response.json({ showToast: "Later, then" })
			}
			if (route === "/external/hook") return Response.json({ as: devvit.context.username, said: body })
			return Response.json({})
		},
	}
	const p = createTestPlatform(devvit, {
		appName: "demo",
		users: [{ name: "alice", moderator: true }, { name: "bob" }],
		subreddits: [{ name: "demo_open", type: "public", title: "An open one", description: "For everybody" }],
		granted: { externalEndpoints: true },
		server,
		devvitJson: {
			name: "demo",
			triggers: { onPostSubmit: "/internal/triggers/post" },
			menu: { items: [{ label: "Later", description: "", forUserType: "moderator", location: ["post"], endpoint: "/internal/menu/later" }] },
			scheduler: { tasks: { later: { endpoint: "/internal/tasks/later" } } },
			server: { externalEndpoints: { hook: { endpoint: "/external/hook", scopes: ["global"] } } },
		},
	})
	// Somebody posting sends what Reddit sends, about the subreddit as it is.
	const post = await p.user("bob").submit({ title: "Hello" })
	assert.deepEqual(sent.map(([route]) => route), ["/internal/triggers/post"])
	const { title, description, type } = sent[0]![1].subreddit
	assert.deepEqual({ title, description, type }, { title: "An open one", description: "For everybody", type: 5 })

	// A menu item for moderators is theirs, and what it starts runs when its time comes.
	await assert.rejects(() => p.as("bob").menu("Later", post), /"Later" is a menu item for moderators/)
	assert.equal((await p.as("alice").menu("Later", post)).toast, "Later, then")
	await p.advance(60_000)
	assert.deepEqual(sent.at(-1), ["/internal/tasks/later", { name: "later", data: { by: "alice" } }])
	const [menu] = p.runs({ kind: "menu" })
	assert.equal(p.runs({ kind: "task" })[0]!.cause, menu!.id)

	// Modmail's rules are the shell's: somebody muted can't write to the moderators.
	await p.as("alice").mute("bob")
	await assert.rejects(() => p.writeModmail({ from: "bob", subject: "Why?", body: "Hm" }), /u\/bob is muted/)
	// Only whoever wrote something deletes it.
	await assert.rejects(() => p.as("alice").delete(post), /only whoever wrote it can delete it, and that's u\/bob/)

	// The app's pages ask as whoever has them open, and a caller outside Reddit is answered as the app's account.
	assert.deepEqual(await p.as("bob").get("/api/hello"), { hello: "bob" })
	assert.deepEqual(await (await p.external("/external/hook", { body: { ping: 1 } })).json(), { as: "demo", said: { ping: 1 } })

	// Emptied, the clock is back where it was.
	p.reset()
	assert.equal(clock.offset, 0)
})

test("setupTestPlatform starts as the emulator does, from a base: beforeInstall, onAppInstall, then the seed, and every test from what they left", { skip }, async () => {
	const { platform, setupTestPlatform } = await import("../src/testing.ts")
	const installAt = JSON.parse(fs.readFileSync(path.join(root, "devvit.json"), "utf8")).triggers?.onAppInstall
	const order: string[] = []
	const server = { fetch: async (request: Request) => (order.push(new URL(request.url).pathname), Response.json({ status: "success" })) }
	const base = defineBase({
		subreddits: ["control", "client"],
		users: [{ name: "alice", moderator: true }, { name: "bob" }],
		// The fixture app asks for blob storage.
		granted: { blob: true },
	})
	let around: ((runTest: () => Promise<unknown>) => Promise<unknown>) | undefined
	await setupTestPlatform(
		{ aroundEach: (fn) => void (around = fn) },
		{
			...base,
			root,
			devvit,
			server,
			// As the emulator config's own would be, handed here.
			beforeInstall: (emu) => {
				order.push("beforeInstall")
				emu.in("control").createFlairTemplate({ text: "banned", modOnly: true })
			},
			async seed(emu) {
				order.push("seed")
				const post = await emu.in("client").user("bob").submit({ title: "From the seed" })
				await emu.in("client").as("alice").run(() => devvit.redis.set("seeded", post.id))
			},
		},
	)
	// The app is told it's installed on each subreddit, between what was there before it and the seed.
	if (installAt) assert.deepEqual(order.slice(0, 4), ["beforeInstall", installAt, installAt, "seed"])
	await around!(async () => {
		const client = platform.in("client")
		assert.equal(client.posts()[0]!.title, "From the seed")
		assert.equal(await client.as("alice").run(() => devvit.redis.get("seeded")), client.posts()[0]!.id)
		assert.deepEqual([...platform.in("control").world.flairTemplates.values()].map((one) => one.text), ["banned"])
	})
})

test("a Devvit the emulator isn't tested with is said, once however many platforms start on it", () => {
	const said: string[] = []
	const real = console.error
	console.error = (text: string) => void said.push(text)
	try {
		warnIfUntested("0.15.6")
		warnIfUntested(undefined)
		assert.deepEqual(said, [])
		warnIfUntested("0.13.4")
		warnIfUntested("0.13.4")
		assert.equal(said.length, 1)
		assert.match(said[0]!, /This project has Devvit 0\.13\.4\. devvit-emu is tested with 0\.14\.0 through 0\.15\.x/)
	} finally {
		console.error = real
	}
})
