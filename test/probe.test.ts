import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { startEmulator } from "../src/emulator.ts"
import { readSnapshot } from "../src/snapshot.ts"
import { arriving, suites } from "./cases/index.ts"
import { THEIRS } from "./cases/tail.ts"
import { BANNED, GONE, SHADOWBANNED } from "./cases/traces.ts"
import { heldToReddit } from "./on-reddit.ts"
import { ask } from "./support.ts"

/**
 * The probe app (probe/), which is what asks Reddit, run in the emulator. Two things come of it. The probe is only
 * ever uploaded when someone records, so this keeps it working in between. And the suites that need a whole app
 * around them, with a devvit.json and a scheduler, are answered here by the emulator and held to what Reddit said.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
type Report = { suite: string; why: string; answers: Record<string, string> }

const emulator = await startEmulator({ root: path.join(here, "../probe"), open: false, configFile: path.join(here, "fixtures/probe.config.ts") })
after(() => emulator.close())
// The probe writes a line to the log for every case, which is what a recording reads. Here they're kept to check.
const print = console.log
const logged: string[] = []
console.log = (...parts: unknown[]) => (String(parts[0]).startsWith("@@PROBE") ? void logged.push(String(parts[0])) : print(...parts))
after(() => void (console.log = print))

const until = async (what: string, met: () => boolean, seconds = 60): Promise<void> => {
	const deadline = Date.now() + seconds * 1000
	while (!met()) {
		if (Date.now() > deadline) throw new Error(`Waited ${seconds} seconds for ${what}. The log has:\n${logged.filter((line) => !line.startsWith("@@PROBE {")).join("\n")}`)
		await new Promise((resolve) => setTimeout(resolve, 50))
	}
}
const ended = (suite: string) => logged.some((line) => line.startsWith("@@PROBE-END") && line.includes(`"suite":"${suite}"`))

assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
const base = new URL(emulator.url)
const viewer = emulator.emu.as()

// Two posts of somebody else's, which a recording needs a person for: one for the app to remove and put back, and
// one its author has deleted, which the probe is told of as a recording's probe is.
emulator.emu.createPost({ title: "DELETE ME", text: "Somebody's own.", author: { name: "a_person" } })
const gone = emulator.emu.createPost({ title: "Gone", text: "Somebody's own.", author: { name: "a_person" } })
await ask(base, "/__emu/act", { body: { type: "deletePost", postId: gone.id } })
const sdk = await import(pathToFileURL(createRequire(path.join(here, "../probe/package.json")).resolve("@devvit/web/server")).href)
await viewer.run(() => sdk.redis.set(THEIRS, gone.id))
// An account that posted and commented once and was then deleted, which a recording needs a person for too.
const theirs = emulator.emu.createPost({ title: "Found my post", text: "Somebody's own.", author: { name: "a_gone_person" } })
const left = emulator.emu.addComment({ on: theirs, text: "A little more", author: { name: "a_gone_person" } })
emulator.emu.user("a_gone_person").update({ deleted: true })
await viewer.run(() => sdk.redis.set(GONE, JSON.stringify({ name: "a_gone_person", post: theirs.id, comment: left.id })))
// An account Reddit has banned, and one said to be shadowbanned, which a recording needs somebody to find.
emulator.emu.user("a_banned_person").update({ suspended: true })
await viewer.run(() => sdk.redis.set(BANNED, "a_banned_person"))
const asked = emulator.emu.createPost({ title: "Am i shadowbanned?", text: "Pls help", author: { name: "a_shadowbanned_person" } })
emulator.emu.user("a_shadowbanned_person").update({ shadowbanned: true })
await viewer.run(() => sdk.redis.set(SHADOWBANNED, JSON.stringify({ name: "a_shadowbanned_person", post: asked.id })))
// The app's account has been about a while on Reddit, which its history by timeframe shows: something from two days ago.
emulator.emu.addComment({ on: theirs, text: "From a while back.", author: null, createdAt: Date.now() - 2 * 86_400_000 })

// A new version arrives, which on Reddit is every upload in a playtest. The suites run by themselves, one after
// another, each in a request of its own.
await emulator.emu.trigger("onAppUpgrade")
// It gives the new version a few seconds to take over before starting, since Reddit runs a job that starts at once
// on the version being replaced.
await emulator.emu.advance(6_000)
await until("the scenes to be played, and the API asked", () => ended("api"), 120)
// The emulator sends triggers one at a time, each after what set it off, so the last of them are still on their way
// when the scenes are done. On Reddit a minute goes by here. This waits until nothing more is arriving.
for (let last = -1, quiet = 0; quiet < 3; ) {
	await new Promise((resolve) => setTimeout(resolve, 200))
	const newest = (await ask(base, "/__emu/state")).body.log.at(-1)?.id ?? 0
	quiet = newest === last ? quiet + 1 : 0
	last = newest
}
// What Reddit sent about them is read a minute later, since Reddit takes its time. Here it has all come.
await emulator.emu.advance(61_000)
await until("the triggers suite, and the rarer calls and what things leave after it", () => ended("traces"), 60)
// Three recurring jobs are started, and two and a half minutes on it's asked how far apart each one's runs were.
// Here the minutes are the clock's, which stops for each run on the way.
await until("the recurring jobs to be started", () => ended("ticking"), 60)
await emulator.emu.advance(151_000)
await until("the recurring jobs to be asked after", () => ended("ticked"), 60)
// The last suite waits for a minute nothing else has started a job in. Here the minute is skipped.
await emulator.emu.advance(66_000)
await until("the whole run", () => logged.some((line) => line.startsWith("@@PROBE-DONE")))
const { reports } = await viewer.get<{ reports: Record<string, Report> }>("/api/probe/last")

// The next version, which finds what this one left. Everything is saved, and taken up by the emulator's command line
// as Reddit installs a new version: the probe's upgrade trigger runs `upgraded`, which keeps its report in Redis,
// and what that left is saved in turn, where the report is read from.
const saves = fs.mkdtempSync(path.join(os.tmpdir(), "devvit-emu-probe-"))
after(() => fs.rmSync(saves, { recursive: true, force: true }))
await emulator.save(path.join(saves, "before.json"))
await promisify(execFile)(process.execPath, [path.join(here, "../bin/devvit-emu.js"), "--root", path.join(here, "../probe"), "--config", path.join(here, "fixtures/probe.config.ts"), "--port", "5938", "--from", path.join(saves, "before.json"), "--save", path.join(saves, "after.json")])
const upgradedTo = readSnapshot(fs.readFileSync(path.join(saves, "after.json"), "utf8"), "after.json")
const scope = (upgradedTo.installed[0]!.world.subreddit as { id: string }).id
const keptThere = upgradedTo.redis.get(scope)!.data.get("probe:last:upgraded") as { v: string }
const arrived: Report = JSON.parse(keptThere.v)

heldToReddit("limits", reports.limits!.answers)
heldToReddit("scenes", reports.scenes!.answers)
heldToReddit("api", reports.api!.answers)
// The rarer calls, which are held to Reddit once someone has recorded them: until then they're only run.
if (fs.existsSync(path.join(here, "fixtures/on-reddit/tail.json"))) heldToReddit("tail", reports.tail!.answers)
else test("tail: held to what Reddit answered", { skip: "not recorded on Reddit yet: npm run record" }, () => {})
if (fs.existsSync(path.join(here, "fixtures/on-reddit/traces.json"))) heldToReddit("traces", reports.traces!.answers)
else test("traces: held to what Reddit answered", { skip: "not recorded on Reddit yet: npm run record" }, () => {})
// Reddit sends a ModAction for a removal most times, and not every time: of four recordings, it came in two. The
// emulator always sends it, and it's left out of the comparison, which is of everything else that was sent.
// And a new post's score in a trigger is 1 most times, its author's own upvote, and 0 now and then, when the trigger
// was sent before the upvote counted. Either is taken.
// A stickied post was once sent an `unsticky` as well, of six recordings, with the post still saying it was stickied:
// most likely pushed out by the posts the other suites sticky while the scene waits. The emulator sends none, and
// it's left out too.
heldToReddit("triggers", reports.triggers!.answers, {}, (name, outright) => {
	const answer = outright.replace(/"score":[01],/g, '"score":"0 or 1",').replace(/"upvotes":[01],/g, '"upvotes":"0 or 1",')
	if (name === "a post is stickied" && answer.startsWith("{")) {
		const sent = JSON.parse(answer)
		return JSON.stringify({ ...sent, ModAction: sent.ModAction?.filter((one: any) => one.action !== "unsticky") })
	}
	if (!name.includes("removed") || !answer.startsWith("{")) return answer
	const { ModAction: _mayCome, ...rest } = JSON.parse(answer)
	return JSON.stringify(rest)
})
if (fs.existsSync(path.join(here, "fixtures/on-reddit/notifications.json"))) heldToReddit("notifications", reports.notifications!.answers)
else test("notifications: held to what Reddit answered", { skip: "not recorded on Reddit yet: npm run record" }, () => {})
// How fast an app may comment, which the emulator doesn't hold an app to until Reddit's been asked.
if (fs.existsSync(path.join(here, "fixtures/on-reddit/commenting.json"))) heldToReddit("commenting", reports.commenting!.answers)
else test("commenting: held to what Reddit answered", { skip: "not recorded on Reddit yet: npm run record" }, () => {})
heldToReddit("ticking", reports.ticking!.answers)
heldToReddit("ticked", reports.ticked!.answers, {
	"how far apart each one's runs were": {
		answer: JSON.stringify({
			"the one every minute": { "how far apart": "about 60 seconds", "in the first minute after it was started": "it ran", "when in its minute": "as the minute began" },
			"the one every minute, started a little later": { "how far apart": "about 60 seconds", "in the first minute after it was started": "it ran", "when in its minute": "as the minute began" },
			"the one every ten seconds": "about 10 seconds",
		}),
		why: "Reddit ran the probe's every-minute jobs about 37 seconds into each minute, in two recordings, and the emulator runs them as the minute begins. Whether it's that second for every app, or the probe's own, isn't known.",
	},
})
// What a version leaves for the next, and what the next finds of it, which takes two recordings on Reddit.
for (const [suite, answers] of [["upgrading", reports.upgrading!.answers], ["upgraded", arrived.answers]] as const) {
	if (fs.existsSync(path.join(here, `fixtures/on-reddit/${suite}.json`))) heldToReddit(suite, answers)
	else test(`${suite}: held to what Reddit answered`, { skip: "not recorded on Reddit yet: npm run record, twice" }, () => {})
}
heldToReddit("rate", reports.rate!.answers)

test("the probe makes its post once, and its menu item goes to it", async () => {
	const state = (await ask(base, "/__emu/state")).body
	// Whatever posts the cases made to measure with, they took down again. Somebody else's is still there, put back.
	assert.deepEqual(state.posts.map((post: any) => post.title), ["Am i shadowbanned?", "Found my post", "DELETE ME", "devvit-emu probe: what does Reddit answer?"])
	const mod = state.users.find((user: any) => user.moderator).id
	const went = (await ask(base, "/__emu/act", { body: { type: "menu", index: 0, location: "subreddit", userId: mod } })).body
	assert.match(went.ui.navigateTo, new RegExp(`/comments/${state.posts[3].id}$`))
	assert.equal((await ask(base, "/__emu/state")).body.posts.length, 4)
})

test("a new version runs every suite once, and logs what a recording reads", async () => {
	for (const [name, suite] of Object.entries(suites)) {
		assert.equal(reports[name]!.why, "upgrade")
		assert.deepEqual(Object.keys(reports[name]!.answers), Object.keys(suite.cases))
	}
	// A BEGIN, a line a case or a few for a long answer, and an END for each suite, then a DONE. First is what a new
	// version runs as it arrives, in its upgrade trigger.
	assert.match(logged[0]!, /^@@PROBE-BEGIN \{"run":"[a-z0-9]+","suite":"upgraded","why":"upgrade","appVersion":"/)
	assert.equal(logged.filter((line) => line.startsWith("@@PROBE {") && line.includes('"piece":1,')).length, Object.values({ ...arriving, ...suites }).reduce((sum, suite) => sum + Object.keys(suite.cases).length, 0))
	assert.ok(logged.every((line) => line.length < 600), "a line of the log is too long to trust Reddit's logs with")
	assert.match(logged.at(-1)!, /^@@PROBE-DONE \{"appVersion":"[^"]+","suites":\["redis","timing","limits","scenes","api","triggers","tail","traces","notifications","commenting","ticking","ticked","upgrading","rate"\]\}$/)

	// The cron task asks every minute, in case the trigger never came. For a version that has run, it's told so.
	logged.length = 0
	await emulator.emu.runTask("probe")
	await new Promise((resolve) => setTimeout(resolve, 200))
	assert.deepEqual(logged, [])
	// And nothing the cases scheduled to measure with is left standing, but what's left for the next version.
	assert.deepEqual((await ask(base, "/__emu/state")).body.jobs.map((job: any) => job.name).sort(), ["a-task-no-version-has", "tick", "tick"])
})

test("the post's button runs a suite by hand", async () => {
	assert.deepEqual((await viewer.get<{ suites: { name: string; waitFirst: number }[] }>("/api/probe/suites")).suites.map((suite) => [suite.name, suite.waitFirst]), [["redis", 0], ["timing", 0], ["limits", 0], ["scenes", 0], ["api", 0], ["triggers", 60], ["tail", 0], ["traces", 0], ["notifications", 0], ["commenting", 0], ["ticking", 0], ["ticked", 150], ["upgrading", 0], ["rate", 65]])
	await emulator.emu.advance(66_000)
	const { report } = await viewer.post<{ report: Report }>("/api/probe/run?suite=rate")
	assert.equal(report.why, "button")
	assert.deepEqual(report.answers, reports.rate!.answers)
	assert.equal((await viewer.get<{ reports: Record<string, Report> }>("/api/probe/last")).reports.rate!.why, "button")
})
