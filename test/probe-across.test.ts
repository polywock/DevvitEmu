import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { apart, type Places } from "./cases/index.ts"
import { heldToReddit } from "./on-reddit.ts"

/**
 * The probe app on two subreddits, asked what crosses from one to the other. On Reddit that's two playtests, the
 * second built knowing what the first laid out (`node tools/record.ts --across`). Here it's one emulator with the
 * app installed on both, and the probe is told which is the other the way it's told there, only not at build time.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
type Report = { suite: string; why: string; answers: Record<string, string> }

// Which subreddit things are laid out in, and which one is only read. The probe adds what it laid out.
const places: Partial<Places> = { other: "probe_other", elsewhere: "Devvit", lent: "probe_lent" }
;(globalThis as { probeAcross?: Partial<Places> }).probeAcross = places

const print = console.log
const logged: string[] = []
console.log = (...parts: unknown[]) => (String(parts[0]).startsWith("@@PROBE") ? void logged.push(String(parts[0])) : print(...parts))
after(() => void (console.log = print))

const emulator = await startEmulator({ root: path.join(here, "../probe"), open: false, configFile: path.join(here, "fixtures/probe-across.config.ts") })
after(() => emulator.close())
assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
const other = emulator.emu.in("probe_other")

const until = async (what: string, met: () => boolean, seconds = 60): Promise<void> => {
	const deadline = Date.now() + seconds * 1000
	while (!met()) {
		if (Date.now() > deadline) throw new Error(`Waited ${seconds} seconds for ${what}. The log has:\n${logged.filter((line) => !line.startsWith("@@PROBE {")).join("\n")}`)
		await new Promise((resolve) => setTimeout(resolve, 50))
	}
}

// Installing the app on the second subreddit is what lays things out there, before anything is asked.
const laid = logged.filter((line) => line.startsWith("@@PROBE-LAID"))
const laidOut = structuredClone(places)

// A new version arrives on the first, and the one suite that reaches across runs by itself.
await emulator.emu.trigger("onAppUpgrade")
await emulator.emu.advance(6_000)
await until("the across suite", () => logged.some((line) => line.startsWith("@@PROBE-DONE")))
const { reports } = await emulator.emu.as().get<{ reports: Record<string, Report> }>("/api/probe/last")
const answers = reports.across!.answers

test("the app arriving on the second subreddit lays out a post, a comment and a wiki page, and says so", () => {
	assert.equal(laid.length, 1)
	const said = JSON.parse(laid[0]!.slice("@@PROBE-LAID ".length)) as Places
	assert.deepEqual({ other: said.other, type: said.type, page: said.page }, { other: "probe_other", type: "public", page: "laid out" })
	assert.deepEqual(laidOut, { ...said, elsewhere: "Devvit", lent: "probe_lent" })
	assert.deepEqual(other.posts().map((post) => [post.id, post.title]), [[said.post, "devvit-emu probe: laid out to be read from another subreddit"]])
	assert.match(other.wikiPage("probe/across") ?? "", /^Laid out by the probe/)
	// It's the first that has the probe's own post, and the second that has none.
	assert.deepEqual(emulator.emu.posts().map((post) => post.title), ["devvit-emu probe: what does Reddit answer?"])
})

test("on the second subreddit nothing is asked, and it says again what it laid out", async () => {
	logged.length = 0
	await other.trigger("onAppUpgrade")
	await other.runTask("probe")
	await new Promise((resolve) => setTimeout(resolve, 200))
	assert.deepEqual(logged.map((line) => line.split(" ")[0]), ["@@PROBE-LAID", "@@PROBE-LAID"])
	// The same post both times: what's there is kept.
	assert.equal(other.posts().length, 1)
})

test("the first runs only the suite that reaches across, and every case is asked", () => {
	assert.equal(reports.across!.why, "upgrade")
	assert.deepEqual(Object.keys(answers), Object.keys(apart.across!.cases))
	assert.deepEqual(Object.keys(reports), ["across"])
	for (const [name, answer] of Object.entries(answers)) assert.doesNotMatch(answer, /not asked/, name)
	// What the cases made over there to see where it went, they took down again.
	assert.equal(other.posts().length, 1)
	// Nothing in an answer says which subreddits these were.
	for (const [name, answer] of Object.entries(answers)) assert.doesNotMatch(answer, /probe_other|probe_home|probe_lent|t5_/, name)
})

/** Any name is somebody in the emulator, so that a test needn't make everyone it names, where Reddit says there's nobody. */
const why = "any name is somebody on the emulator's Reddit"
const ANYBODY = {
	"somebody there isn't, banned and let back here": { answer: '{"banned":"<undefined>","let back in":"<undefined>"}', why },
	"the other's notes on somebody there isn't": { answer: '{"added":"a object","deleted":false,"read":"a list"}', why },
	"somebody there isn't, given a moderator's permissions": { answer: '{"here":"<undefined>","in the other":"REFUSED 2 UNKNOWN: this action is only allowed inside the current subreddit: r/<subreddit>"}', why },
}

// What Reddit answers is recorded by someone with a second subreddit of their own. Without a record, the emulator's
// answers here are held to nothing.
if (fs.existsSync(path.join(here, "fixtures/on-reddit/across.json"))) {
	heldToReddit("across", answers, ANYBODY, (name, answer) => {
		// The page laid out is written again by every recording, and Reddit makes no revision of a write that changes
		// nothing. So how long ago it was last revised is how long ago the first recording was.
		if (name === "the other's wiki page, read") return answer.replace(/"revisionDate":"<(now|a time), as text>"/, '"revisionDate":"<whenever it was first laid out>"')
		// How a subreddit's wiki is set to be edited is its own business: the one the record read had set it, and the
		// emulator's subreddits, like the recorder's own two, have it as Reddit leaves it.
		if (name !== "elsewhere's info, by name" || !answer.startsWith("{")) return answer
		const { wikiSettings: _its, ...rest } = JSON.parse(answer)
		return JSON.stringify(rest)
	})
} else test("across: held to what Reddit answered", { skip: "not recorded on Reddit yet: node tools/record.ts --across" }, () => {})
