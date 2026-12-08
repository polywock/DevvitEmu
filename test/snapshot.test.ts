import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { clock } from "../src/clock.ts"
import { startEmulator } from "../src/emulator.ts"
import { decode, encode, MIGRATIONS, readSnapshot, SNAPSHOT_FORMAT, type Snapshot } from "../src/snapshot.ts"
import { createTestPlatform } from "../src/testing.ts"
import { newReddit, redditState, World } from "../src/world.ts"
import { ask } from "./support.ts"

// A snapshot saved by the emulator, taken up by its command line as an upgrade and saved again, and taken up by a
// test platform: the emulator runs first and is closed, since one process has one Devvit runtime.

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = path.join(here, "fixtures/app")
const config = path.join(here, "fixtures/app.config.ts")
/** The fixture app asks for blob storage, which Reddit has to grant. */
const granted = { blob: true }
const devvitJson = JSON.parse(fs.readFileSync(path.join(fixture, "devvit.json"), "utf8"))
const sdk = await import(pathToFileURL(createRequire(path.join(fixture, "package.json")).resolve("@devvit/web/server")).href)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devvit-emu-snapshots-"))
const saved = path.join(dir, "saved.json")
const upgraded = path.join(dir, "upgraded.json")
after(() => {
	clock.reset()
	fs.rmSync(dir, { recursive: true, force: true })
})

const read = (file: string): Snapshot => readSnapshot(fs.readFileSync(file, "utf8"), file)
const posts = (snapshot: Snapshot) => [...(snapshot.installed[0]!.world.posts as Map<string, any>).values()].map((post) => [post.id, post.title, post.locked])
const keys = (snapshot: Snapshot) => [...snapshot.redis.get("t5_emuemu_test")!.data.keys()].sort()
const appJobs = (snapshot: Snapshot) => snapshot.installed[0]!.jobs.jobs.filter((job) => job.source === "app").map((job) => [job.name, job.runAt])

test("what a snapshot holds goes through JSON and comes back as it was, each thing held in two places one thing again", () => {
	const user = { id: "t2_one", name: "one" }
	const post = { id: "t3_one", title: "One", by: user, seen: new Set(["t2_one"]) }
	const loop: Record<string, unknown> = { name: "loop" }
	loop.self = loop
	const held = {
		posts: new Map([["t3_one", post]]),
		log: [{ post, by: user }],
		byNumber: new Map([[1, user]]),
		bytes: Buffer.from([0, 1, 2, 255]),
		odd: [undefined, Number.NaN, Number.POSITIVE_INFINITY, -0, 10n],
		when: new Date(5),
		// The app's own, which only look like what a snapshot writes, or like a way into an object's prototype.
		lookalike: { $map: "the app's own" },
		proto: JSON.parse('{"__proto__": {"polluted": true}}'),
		// Taken back in the order they were put in, which an object wouldn't keep for keys like these.
		numbered: new Map([["10", "ten"], ["2", "two"]]),
		loop,
	}
	const back = decode(JSON.parse(JSON.stringify(encode(held)))) as typeof held
	assert.deepStrictEqual(back, held)
	assert.equal(back.log[0]!.post, back.posts.get("t3_one"))
	assert.equal(back.log[0]!.by, back.byNumber.get(1))
	assert.equal(back.loop.self, back.loop)
	assert.deepEqual([...back.numbered.keys()], ["10", "2"])
	assert.equal(({} as Record<string, unknown>).polluted, undefined)
	// A field that's undefined is left out of an object, which reads the same.
	assert.deepEqual(encode({ gone: undefined, kept: 1 }), { kept: 1 })
})

test("a snapshot of an older format is brought up through each step, and one newer than this devvit-emu is refused", () => {
	const file = (format: number, rest: Record<string, unknown> = {}) => JSON.stringify({ format, app: "an-app", ...rest })
	const steps = { 1: (old: any) => ({ ...old, renamed: old.name }), 2: (old: any) => ({ ...old, doubled: `${old.renamed}${old.renamed}` }) }
	const fromOne = readSnapshot(file(1, { name: "x" }), "old.json", steps, 3) as any
	assert.deepEqual([fromOne.format, fromOne.renamed, fromOne.doubled], [3, "x", "xx"])
	assert.equal((readSnapshot(file(2, { renamed: "y" }), "newer.json", steps, 3) as any).doubled, "yy")
	assert.throws(() => readSnapshot(file(4), "new.json", steps, 3), /^Error: new\.json was saved by devvit-emu of a later version, in a snapshot format this one \(.+\) doesn't know: 4, where it reads up to 3\. Update devvit-emu\.$/)
	assert.throws(() => readSnapshot(file(1), "gap.json", {}, 2), /no way to bring a snapshot of format 1 up to 2/)
	assert.throws(() => readSnapshot("<html>", "page.html"), /^Error: page\.html isn't a snapshot: it isn't JSON/)
	assert.throws(() => readSnapshot("{}", "other.json"), /^Error: other\.json isn't a snapshot devvit-emu saved: it has no format and app/)
	// Every format there's been has its step to the next.
	for (let format = 1; format < SNAPSHOT_FORMAT; format++) assert.ok(MIGRATIONS[format], `MIGRATIONS has no step from format ${format}`)
})

test("the emulator saves everything it holds, but for secrets, at the time by its clock", async () => {
	const emulator = await startEmulator({ root: fixture, open: false, port: 5934, configFile: config })
	try {
		assert.equal((await emulator.ready).phase, "ready")
		const { emu } = emulator
		const shell = new URL(emulator.url)
		const counter = await emu.as("mod_one").run(() => sdk.reddit.submitCustomPost({ title: "A counter", postData: { kind: "counter" } }))
		const player = emu.as("player_two")
		const asked = await player.submit({ title: "Is anyone there?", text: "Hello." })
		await player.comment(asked, "Me.")
		await emu.as("mod_one").moderate("lock", asked)
		await player.viewing(counter.id).post("/api/count", { by: 3 })
		// A key that lasts an hour, and a job two hours off.
		await player.post("/api/remember")
		await player.post("/api/later", { ms: 2 * 3_600_000 })
		emu.writeWiki("rules", "Be kind.")
		// As a moderator saves them in the install form, a secret among them.
		const answer = await ask(shell, "/__emu/act", { body: { type: "settings", userId: "t2_mod_one", values: { welcomeMessage: "Hello from before", openaiApiKey: "sk-typed-in" } } })
		assert.equal(answer.body.ok, true)
		await emu.advance(30 * 60_000)
		const savedAround = Date.now()

		const downloaded = await ask(shell, "/__emu/snapshot")
		assert.equal(downloaded.status, 200)
		assert.match(String(downloaded.headers["content-disposition"]), /^attachment; filename="emu-fixture-\d{8}-\d{4}\.json"$/)
		assert.deepEqual([downloaded.body.format, downloaded.body.app], [SNAPSHOT_FORMAT, "emu-fixture"])
		await emulator.save(saved)
		// How the snapshot kept for a new format is made, once: EMU_KEEP_SNAPSHOT=test/fixtures/snapshots/format-<n>.json.
		if (process.env.EMU_KEEP_SNAPSHOT) fs.copyFileSync(saved, process.env.EMU_KEEP_SNAPSHOT)

		const text = fs.readFileSync(saved, "utf8")
		const snapshot = read(saved)
		assert.ok(Math.abs(snapshot.at - savedAround) < 5_000, "saved at the time by the emulator's clock, half an hour on")
		// Neither the secret typed in nor the one from the config is written down.
		assert.ok(!text.includes("sk-typed-in") && !text.includes("sk-from-config"))
		assert.deepEqual(snapshot.installed[0]!.settings, { welcomeMessage: "Hello from before" })
		// What the app keeps is there to read, as it keeps it.
		assert.match(text, /\["remembered",\{"t":"string","v":"yes"\}\]/)
		assert.deepEqual(posts(snapshot).map(([, title, locked]) => [title, locked]), [["A counter", false], ["Is anyone there?", true]])
	} finally {
		await emulator.close()
	}
})

test("--from takes a snapshot up as an upgrade, at the time it was saved, and --save saves what that left", async () => {
	const { stdout } = await promisify(execFile)(process.execPath, [path.join(here, "../bin/devvit-emu.js"), "--root", fixture, "--config", config, "--port", "5936", "--from", saved, "--save", upgraded])
	assert.match(stdout, /taken up from .*saved\.json, saved .* by devvit-emu .*, and sent onAppUpgrade/)
	const before = read(saved)
	const now = read(upgraded)
	// Reddit as it was: the same posts, keys and jobs, and the settings saved.
	assert.deepEqual(posts(now), posts(before))
	assert.deepEqual(keys(now), keys(before))
	assert.deepEqual(appJobs(now), appJobs(before))
	assert.deepEqual(now.installed[0]!.settings, { welcomeMessage: "Hello from before" })
	// At the time it was saved, give or take how long the upgrade took, so what expires an hour on still does.
	assert.ok(now.at - before.at >= 0 && now.at - before.at < 30_000)
	const expires = (snapshot: Snapshot) => snapshot.redis.get("t5_emuemu_test")!.expires.get("remembered")
	assert.equal(expires(now), expires(before))
	// devvit.json's own cron task is the new version's to say, and is there.
	assert.ok(now.installed[0]!.jobs.jobs.some((job) => job.name === "tick" && job.source === "config"))
	// It's the next version that takes it up, as each upload is on Reddit.
	assert.deepEqual([before.reddit.version, now.reddit.version], ["0.0.0-emu", "0.0.0-emu.1"])
	// And the app was told it had been upgraded.
	const upgrades = (snapshot: Snapshot) => (snapshot.reddit.runs.list as any[]).filter((run) => run.kind === "trigger" && run.name === "onAppUpgrade").length
	assert.deepEqual([upgrades(before), upgrades(now)], [0, 1])
})

test("a test platform takes up what the emulator saved, as it was then, and saves it as the emulator does", async () => {
	const snapshot = read(upgraded)
	const platform = createTestPlatform(sdk, { granted, devvitJson, from: upgraded })
	assert.ok(Math.abs(Date.now() - snapshot.at) < 5_000, "it's the time it was saved")
	const asked = [...platform.world.posts.values()].find((post) => post.title === "Is anyone there?")!
	// One post, in the feed and in the moderators' log.
	assert.equal(platform.world.modLog.find((entry) => entry.action === "lock")?.post, asked)
	await platform.run(async () => {
		assert.equal(await sdk.redis.get("remembered"), "yes")
		assert.equal(await sdk.settings.get("welcomeMessage"), "Hello from before")
		assert.equal((await sdk.reddit.getWikiPage("emu_test", "rules")).content, "Be kind.")
		assert.equal((await sdk.reddit.getPostById(asked.id)).locked, true)
		assert.equal(sdk.context.appVersion, "0.0.0-emu.2")
	})
	const again = readSnapshot(await platform.snapshot(), "again")
	assert.deepEqual([posts(again), keys(again), appJobs(again)], [posts(snapshot), keys(snapshot), appJobs(snapshot)])

	// An hour on, the key that lasted an hour from when it was saved has gone, and reset takes it all up again.
	await platform.advance(61 * 60_000)
	await platform.run(async () => assert.equal(await sdk.redis.get("remembered"), undefined))
	platform.reset()
	await platform.run(async () => assert.equal(await sdk.redis.get("remembered"), "yes"))
	assert.throws(() => createTestPlatform(sdk, { granted, devvitJson, from: upgraded, subreddits: ["somewhere_else"] }), /has the app installed on r\/emu_test, and here it's installed on r\/somewhere_else/)
	assert.throws(() => createTestPlatform(sdk, { granted, devvitJson: { ...devvitJson, name: "another-app" }, from: upgraded }), /is a snapshot of emu-fixture, and this is another-app/)
})

test("a snapshot saved by each format there's been is taken up whole, and holds nothing this devvit-emu doesn't know", async () => {
	const kept = path.join(here, "fixtures/snapshots")
	const files = fs.readdirSync(kept).filter((file) => file.endsWith(".json"))
	// One for every format, saved once by the devvit-emu that wrote that format, and never saved again.
	assert.deepEqual(files.sort(), Array.from({ length: SNAPSHOT_FORMAT }, (_, index) => `format-${index + 1}.json`))
	for (const file of files) {
		const platform = createTestPlatform(sdk, { granted, devvitJson, from: path.join(kept, file) })
		const asked = [...platform.world.posts.values()].find((post) => post.title === "Is anyone there?")
		assert.ok(asked, `${file}: its posts`)
		assert.equal(platform.world.modLog.find((entry) => entry.action === "lock")?.post, asked, `${file}: the log's post is the feed's`)
		await platform.run(async () => {
			assert.equal(await sdk.redis.get("remembered"), "yes", `${file}: Redis`)
			assert.equal(await sdk.settings.get("welcomeMessage"), "Hello from before", `${file}: settings`)
			assert.equal((await sdk.reddit.getWikiPage("emu_test", "rules")).content, "Be kind.", `${file}: the wiki`)
			assert.deepEqual((await sdk.reddit.getComments({ postId: asked!.id }).all()).map((comment: any) => comment.body), ["Me."], `${file}: comments`)
		})
		// A field a world or Reddit had then and hasn't now was renamed or taken out, which a step in MIGRATIONS has to see to.
		const snapshot = readSnapshot(fs.readFileSync(path.join(kept, file), "utf8"), file)
		const fresh = new World({ appName: "emu-fixture", subreddit: "fresh_one" })
		assert.deepEqual(Object.keys(snapshot.installed[0]!.world).filter((key) => !(key in fresh.state())), [], `${file}: a world's fields`)
		assert.deepEqual(Object.keys(snapshot.reddit).filter((key) => !(key in redditState(newReddit()))), [], `${file}: what subreddits share`)
		clock.reset()
	}
})

test("setupTestPlatform from a snapshot sends onAppUpgrade in place of the config's install and seed, and then a seed it's given", async () => {
	const { platform, setupTestPlatform } = await import("../src/testing.ts")
	const sent: string[] = []
	const server = { fetch: async (request: Request) => (sent.push(new URL(request.url).pathname), Response.json({ status: "success" })) }
	let around: ((runTest: () => Promise<unknown>) => Promise<unknown>) | undefined
	await setupTestPlatform(
		{ aroundEach: (fn) => void (around = fn) },
		{
			root: fixture,
			devvit: sdk,
			server,
			from: upgraded,
			granted,
			config: {
				beforeInstall: () => assert.fail("beforeInstall is for a Reddit that starts empty"),
				seed: () => assert.fail("the config's seed is for a Reddit that starts empty"),
			},
			seed: async (made) => void (await made.run(() => sdk.redis.set("seeded after", "yes"))),
		},
	)
	// onAppUpgrade goes where devvit.json sends it, the fixture's catch-all, and onAppInstall isn't sent.
	assert.deepEqual(sent, ["/internal/triggers/any"])
	await around!(async () => {
		assert.equal(await sdk.redis.get("remembered"), "yes")
		assert.equal(await sdk.redis.get("seeded after"), "yes")
		assert.ok(platform.posts().some((post) => post.title === "Is anyone there?"))
	})
	clock.reset()
})
