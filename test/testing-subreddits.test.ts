import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { beforeEach, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createTestPlatform } from "../src/testing.ts"

/**
 * The platform on its own, with the app installed on two subreddits. It has a file to itself because a platform is
 * the whole of Devvit's runtime for its process, as an emulator is.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(process.env.EMU_TEST_PROJECT ?? path.join(here, "fixtures/app"))
const skip = fs.existsSync(path.join(root, "devvit.json")) ? false : `no Devvit project at ${root}`

const devvit = skip ? undefined : await import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve("@devvit/web/server")).href)
const platform = skip
	? undefined
	: createTestPlatform(devvit, {
			appName: "demo",
			subreddits: ["demo_home", { name: "demo_away", moderators: ["bob"], settings: { greeting: "Bonjour" }, type: "restricted" }],
			elsewhere: ["demo_elsewhere"],
			subredditType: "public",
			users: [{ name: "alice", moderator: true }, { name: "bob" }],
			settings: { greeting: "Hello" },
		})

beforeEach(() => platform?.reset())

test("the app is on each subreddit, with its own posts, and code runs on whichever the context says", { skip }, async () => {
	const p = platform!
	assert.deepEqual(p.subreddits.map((one) => one.name), ["demo_home", "demo_away"])
	assert.equal(p.world.subreddit.name, "demo_home")
	assert.throws(() => p.in("demo_nowhere"), /isn't installed on r\/demo_nowhere/)

	// A post is made on the subreddit the context is in, which is the first until it's said to be another.
	const first = p.createPost({ title: "On the first" })
	p.context.subredditName = "demo_away"
	const second = p.createPost({ title: "On the other" })
	assert.deepEqual([p.world.feed().map((post) => post.title), p.in("demo_away").world.feed().map((post) => post.title)], [["On the first"], ["On the other"]])
	assert.notEqual(first.id, second.id)

	await p.run(async () => {
		// The app's own code finds itself there, and what it posts and reads is that subreddit's.
		assert.equal(devvit.context.subredditName, "demo_away")
		assert.equal((await devvit.reddit.getCurrentSubreddit()).name, "demo_away")
		await devvit.reddit.submitCustomPost({ title: "Made there" })
		await devvit.redis.set("kept", "there")
	})
	assert.deepEqual(p.in("demo_away").world.feed().map((post) => post.title).sort(), ["Made there", "On the other"])
	assert.equal(p.world.feed().length, 1)
	// Redis is each subreddit's own, as it's always been.
	p.context.subredditName = "demo_home"
	await p.run(async () => assert.equal(await devvit.redis.get("kept"), undefined))
})

test("each subreddit has its own moderators and settings, and `in` runs code as someone there", { skip }, async () => {
	const p = platform!
	const moderators = (of: typeof p.world) => [...of.users.values()].filter((user) => user.listed && user.moderator).map((user) => user.name)
	assert.deepEqual([moderators(p.world), moderators(p.in("demo_away").world)], [["alice"], ["bob"]])
	await p.as("alice").run(async () => {
		assert.equal(devvit.context.subredditName, "demo_home")
		assert.equal(await devvit.settings.get("greeting"), "Hello")
	})
	await p.in("demo_away").as("bob").run(async () => {
		assert.equal(devvit.context.subredditName, "demo_away")
		assert.equal(await devvit.settings.get("greeting"), "Bonjour")
		// Banned on one, someone is still welcome on the other.
		await devvit.reddit.banUser({ subredditName: "demo_away", username: "alice", reason: "Testing" })
	})
	assert.deepEqual([p.in("demo_away").world.standing("banned", p.in("demo_away").world.userNamed("alice")), p.world.standing("banned", p.world.userNamed("alice"))].map(Boolean), [true, false])
})

test("a test changes the settings every subreddit has and one subreddit's own, and reset puts both back", { skip }, async () => {
	const p = platform!
	const greeting = (subreddit: string) => p.in(subreddit).as().run(() => devvit.settings.get("greeting"))
	p.settings.greeting = "Hi"
	p.in("demo_away").settings.greeting = "Salut"
	assert.deepEqual([await greeting("demo_home"), await greeting("demo_away")], ["Hi", "Salut"])
	// Without one of its own, a subreddit has what every subreddit has.
	delete p.in("demo_away").settings.greeting
	assert.equal(await greeting("demo_away"), "Hi")
	p.reset()
	assert.deepEqual([await greeting("demo_home"), await greeting("demo_away")], ["Hello", "Bonjour"])
})

test("one subreddit's wiki is read from the other and written from it, the app being on both", { skip }, async () => {
	const p = platform!
	await p.as("alice").run(async () => {
		await devvit.reddit.createWikiPage({ subredditName: "demo_home", page: "shared/words", content: "atlas", reason: "" })
	})
	await p.in("demo_away").as("bob").run(async () => {
		assert.equal((await devvit.reddit.getWikiPage("demo_home", "shared/words")).content, "atlas")
		// The wiki is the one thing an app writes outside the subreddit its request is for.
		await devvit.reddit.updateWikiPage({ subredditName: "demo_home", page: "shared/words", content: "basin", reason: "" })
		// Where it isn't installed, it reads and doesn't write.
		await assert.rejects(() => devvit.reddit.updateWikiPage({ subredditName: "demo_elsewhere", page: "shared/words", content: "mine", reason: "" }), /403 Forbidden.*isn't installed on r\/demo_elsewhere/)
	})
	assert.equal(p.world.wiki.get("v1:shared/words")?.revisions.at(-1)?.content, "basin")

	// Anything else of another subreddit's is read, and nothing of it changed, in Reddit's words.
	const post = p.elsewhere("demo_elsewhere").createPost({ title: "Somebody else's", text: "Nothing of the app's." })
	assert.deepEqual([post.kind, post.authorName, post.subredditName], ["self", "alice", "demo_elsewhere"])
	await p.run(async () => {
		const read = await devvit.reddit.getPostById(post.id)
		assert.deepEqual([read.subredditName, read.authorName, read.body], ["demo_elsewhere", "alice", "Nothing of the app's."])
		assert.equal((await devvit.reddit.getSubredditByName("demo_elsewhere")).type, "public")
		assert.deepEqual((await devvit.reddit.getNewPosts({ subredditName: "demo_elsewhere" }).all()).map((one: { id: string }) => one.id), [post.id])
		await assert.rejects(() => devvit.reddit.submitComment({ id: post.id, text: "From here." }), /this action is only allowed inside the current subreddit: t5_/)
		await assert.rejects(() => read.lock(), /this action is only allowed inside the current subreddit: t5_/)
		await assert.rejects(() => devvit.reddit.submitPost({ subredditName: "demo_elsewhere", title: "From here", text: "" }), /this action is only allowed inside the current subreddit: r\/demo_home/)
		// One there isn't, in neither list, is as Reddit answers a name nobody has.
		await assert.rejects(() => devvit.reddit.getSubredditByName("demo_nowhere"), /404 Not Found/)
	})
	// Named for the first time, it's made, as a subreddit the app can read and isn't on.
	assert.deepEqual([p.elsewhere("demo_nowhere").world.subreddit.name, p.elsewhere("demo_nowhere").world.feed().length, p.elsewhere("demo_nowhere").world.app], ["demo_nowhere", 0, false])
	// Starting again empties every subreddit.
	p.reset()
	assert.equal(p.world.wiki.size, 0)
	assert.equal(p.in("demo_away").world.feed().length, 0)
	assert.equal(p.elsewhere("demo_elsewhere").world.feed().length, 0)
})

test("a subreddit lets in who the options say, and a test can say otherwise for itself", { skip }, async () => {
	const p = platform!
	const type = () => p.run(async () => (await devvit.reddit.getCurrentSubreddit()).type)
	assert.equal(await type(), "public")
	p.context.subredditName = "demo_away"
	assert.equal(await type(), "restricted")

	p.in("demo_away").world.subreddit.type = "private"
	assert.equal(await type(), "private")
	p.reset()
	p.context.subredditName = "demo_away"
	assert.equal(await type(), "restricted")
})
