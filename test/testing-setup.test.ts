import assert from "node:assert/strict"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { clock } from "../src/clock.ts"
import { context, platform, setupTestPlatform, type TestRunner } from "../src/testing.ts"

/**
 * The platform as a project's setup file makes it, in one line. It has a file to itself because a platform is the
 * whole of Devvit's runtime for its process. The runner here is a stand-in that keeps what it's given, so what
 * Vitest would do with each hook can be done by hand.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "fixtures/app")

test("one line sets the platform up from the project: its SDK, its devvit.json, and the runner's hooks", async () => {
	// Before it's set up, the platform a test would import says what's missing.
	assert.throws(() => platform.world, /setupTestPlatform makes, and it hasn't been called/)
	await assert.rejects(() => setupTestPlatform({ beforeEach: () => {} }, { root }), /needs a test runner with aroundEach/)

	const hooks: ((runTest: () => Promise<unknown>) => Promise<unknown>)[] = []
	const runner: TestRunner = { aroundEach: (fn) => hooks.push(fn) }
	const made = await setupTestPlatform(runner, { root, granted: { blob: true }, users: [{ name: "alice", moderator: true }, { name: "bob" }] })
	assert.equal(hooks.length, 1)
	// The project's own devvit.json was read: the app's name, and the subreddit it's tried on.
	assert.deepEqual([made.world.appName, made.world.subreddit.name], ["emu-fixture", "emu_test"])
	// Outside a test, the platform a test imports is the one that was made.
	assert.equal(platform.world, made.world)

	// A test is run inside a request, as the runner would run it, with the project's own SDK, in a copy of its own.
	const sdk = await import(path.join(root, "node_modules/@devvit/web/server/index.js")).catch(() => import("@devvit/web/server"))
	await hooks[0]!(async () => {
		assert.notEqual(platform.world, made.world)
		assert.equal(sdk.context.username, "alice")
		await sdk.redis.set("kept", "yes")
		await sdk.reddit.submitCustomPost({ title: "Made in a test" })
		platform.context.userId = "t2_bob"
		assert.equal(sdk.context.username, "bob")
		assert.equal(platform.world.feed().length, 1)
	})
	// None of it is left for the next.
	assert.equal(made.world.feed().length, 0)
	await hooks[0]!(async () => {
		assert.equal(sdk.context.username, "alice")
		assert.equal(await sdk.redis.get("kept"), undefined)
		assert.equal(platform.world.feed().length, 0)
	})
})

test("the context a test imports is the running test's, however early it was kept", async () => {
	const sdk = await import(path.join(root, "node_modules/@devvit/web/server/index.js")).catch(() => import("@devvit/web/server"))
	const hooks: ((runTest: () => Promise<unknown>) => Promise<unknown>)[] = []
	await setupTestPlatform({ aroundEach: (fn) => hooks.push(fn) }, { root, granted: { blob: true }, users: [{ name: "alice" }, { name: "bob" }] })
	// Kept as a helper file would keep it, before any test runs.
	const kept = context
	await hooks[0]!(async () => {
		assert.equal(kept.userId, platform.context.userId)
		kept.userId = "t2_bob"
		assert.equal(platform.context.userId, "t2_bob")
		assert.equal(sdk.context.username, "bob")
		Object.assign(kept, { postId: "t3_abc" })
		assert.equal(sdk.context.postId, "t3_abc")
		assert.equal({ ...kept }.postId, "t3_abc")
		assert.ok("subredditName" in kept)
		// Logged out, as a test does by taking the user away.
		Reflect.deleteProperty(kept, "userId")
		assert.equal(sdk.context.userId, undefined)
	})
	// The next test is as it began, and so is the platform every test starts from.
	await hooks[0]!(async () => {
		assert.equal(sdk.context.username, "alice")
		assert.equal(kept.postId, "")
	})
	assert.equal(kept.userId, platform.context.userId)
	assert.notEqual(platform.context.userId, "t2_bob")
})

test("devvit.json is read as Devvit reads it: a setting inside a group is a setting", async () => {
	const sdk = await import(path.join(root, "node_modules/@devvit/web/server/index.js")).catch(() => import("@devvit/web/server"))
	await platform.run(async () => {
		assert.equal(await sdk.settings.get("dailyGames"), 10)
		platform.settings.dailyGames = 3
		assert.equal(await sdk.settings.get("dailyGames"), 3)
	})
})

test("a seed is made once, and every test starts from a copy of what it left, side by side", async () => {
	const sdk = await import(path.join(root, "node_modules/@devvit/web/server/index.js")).catch(() => import("@devvit/web/server"))
	const hooks: ((runTest: () => Promise<unknown>) => Promise<unknown>)[] = []
	let seeded = 0
	await setupTestPlatform(
		{ aroundEach: (fn) => hooks.push(fn) },
		{
			root,
			granted: { blob: true },
			users: [{ name: "alice" }, { name: "bob" }],
			async seed(seeding) {
				seeded++
				// Through the app's own SDK, as whoever the seed likes: it ends as bob, and tests still start as alice.
				await sdk.reddit.submitCustomPost({ title: "Seeded" })
				await sdk.redis.set("count", "0")
				seeding.context.userId = "t2_bob"
			},
		},
	)
	const test = async (times: number) => {
		let said: unknown
		await hooks[0]!(async () => {
			assert.equal(sdk.context.username, "alice")
			for (let i = 0; i < times; i++) {
				await sdk.redis.incrBy("count", 1)
				await new Promise((resolve) => setTimeout(resolve, 1))
			}
			said = [await sdk.redis.get("count"), platform.world.feed().map((post) => post.title)]
		})
		return said
	}
	// Two at once, each with its own copy of the seed.
	assert.deepEqual(await Promise.all([test(4), test(2)]), [
		["4", ["Seeded"]],
		["2", ["Seeded"]],
	])
	assert.equal(seeded, 1)
	assert.equal(await platform.run(() => sdk.redis.get("count")), "0")
})

test("every test starts at the time the seed left, whatever the test before moved the clock to", async () => {
	const hooks: ((runTest: () => Promise<unknown>) => Promise<unknown>)[] = []
	const made = await setupTestPlatform(
		{ aroundEach: (fn) => hooks.push(fn) },
		{ root, granted: { blob: true }, users: [{ name: "alice" }, { name: "new_here", createdAt: "2 hours ago" }], seed: (seeding) => seeding.advance(3_600_000) },
	)
	const hoursOld = () => Math.round((Date.now() - platform.world.userNamed("new_here")!.createdAt) / 3_600_000)
	try {
		// The process has one clock, and a test moves it a day on.
		await hooks[0]!(() => platform.advance(86_400_000))
		assert.equal(clock.offset, 25 * 3_600_000)
		// The next starts an hour on, where the seed left it, and somebody two hours old is three hours old again.
		await hooks[0]!(async () => assert.equal(hoursOld(), 3))
		// A copy of a copy starts where the copy had got to.
		await hooks[0]!(async () => {
			await platform.advance(3_600_000)
			const own = platform.clone()
			clock.reset()
			own.clone()
			assert.equal(clock.offset, 2 * 3_600_000)
		})
		assert.equal(made.world.feed().length, 0)
	} finally {
		clock.reset()
	}
})

test("an entry that starts its own server is imported, and its server caught and sent what Reddit sends", async () => {
	const jsApp = path.join(here, "fixtures/js-app")
	const hooks: ((runTest: () => Promise<unknown>) => Promise<unknown>)[] = []
	const runner: TestRunner = { aroundEach: (fn) => hooks.push(fn) }
	// Not both: one is the server, and the other starts one.
	await assert.rejects(() => setupTestPlatform(runner, { root: jsApp, server: { fetch: () => new Response() }, entry: async () => {} }), /takes the app's `server` or its `entry`, not both/)
	await assert.rejects(() => setupTestPlatform(runner, { root: jsApp, entry: async () => {} }), /the `entry` was imported and never called createServer\(\)/)
	// As Devvit runs it: imported, starting its server with createServer(...).listen(getServerPort()), which binds nothing.
	const made = await setupTestPlatform(runner, { root: jsApp, users: [{ name: "js_player" }], entry: () => import(path.join(jsApp, "src/server/index.js")) })
	await hooks.at(-1)!(async () => {
		assert.deepEqual(await platform.as("js_player").get("/api/visit"), { visits: 1, as: "js_player", subreddit: made.world.subreddit.name })
		assert.deepEqual(await platform.as("js_player").get("/api/visit"), { visits: 2, as: "js_player", subreddit: made.world.subreddit.name })
	})
})
