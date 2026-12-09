import assert from "node:assert/strict"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { startEmulator } from "../src/emulator.ts"
import { setup, type Given } from "./cases/index.ts"
import { heldToReddit } from "./on-reddit.ts"

/**
 * The probe app, asked about what changes how a subreddit is set up: its settings, the widgets in its sidebar, and
 * its modmail. On Reddit that's a playtest on a subreddit given to be changed (`node tools/record.ts --setup`), and
 * the suites run a minute apart, since Reddit is a while in reading a setting back. Here each is run as the probe's
 * post runs one by hand, and nothing is waited for: the emulator reads back at once what it took.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
type Report = { suite: string; answers: Record<string, string> }

const emulator = await startEmulator({ root: path.join(here, "../probe"), open: false, configFile: path.join(here, "fixtures/probe-setup.config.ts") })
after(() => emulator.close())
assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
// The probe changes only the subreddit it's told it may, which here is the one it's on.
;(globalThis as { probeSetup?: Given }).probeSetup = { subreddit: emulator.emu.subreddit.name, patience: 0 }

const viewer = emulator.emu.as()
const reports: Record<string, Report> = {}
for (const suite of Object.keys(setup)) reports[suite] = (await viewer.post<{ report: Report }>(`/api/probe/run?suite=${suite}`)).report

/** What's the subreddit's own and not Reddit's doing: how the one that was recorded on had been dressed. */
const DRESSED = ["bannerBackgroundImage", "communityIcon", "mobileBannerImage", "primaryColor"]

/**
 * Reddit's modmail said nothing of when the subreddit's modmail was last updated when first asked, and did, of the
 * same subreddit, at the recording of 9 December 2026, with conversations left there by recordings before both
 * times. What changed isn't known, so the emulator says nothing, as before.
 */
const MODMAIL_APART = {
	"the subreddits whose modmail the app is given": {
		answer: '{"communityIcon":"a string","displayName":"a string","icon":"a string","id":"a string","keyColor":"a string","lastUpdated":"a undefined","name":"a string","primaryColor":"a string","subscribers":"a number"}',
		why: "Reddit began giving lastUpdated between two recordings, for no reason that's known",
	},
}

for (const suite of Object.keys(setup))
	heldToReddit(suite, reports[suite]!.answers, suite === "modmail" ? MODMAIL_APART : {}, (name, answer) => {
		if (name === "a subreddit's settings, as they're found") {
			const found = JSON.parse(answer) as { settings: Record<string, unknown> }
			for (const part of DRESSED) delete found.settings[part]
			return JSON.stringify(found)
		}
		return answer
	})

test("a subreddit the probe wasn't given is left alone", async () => {
	;(globalThis as { probeSetup?: Given }).probeSetup = { subreddit: "somewhere_else" }
	const { report } = await viewer.post<{ report: Report }>("/api/probe/run?suite=widgets")
	for (const [name, answer] of Object.entries(report.answers)) assert.equal(answer, `"(not asked: this isn't a subreddit that was given to be changed)"`, name)
})

test("the settings an app changes are the ones Reddit took, and the log names the rest", async () => {
	const { log } = (await (await fetch(`${emulator.url}/__emu/log`)).json()) as { log: { text: string; detail?: string }[] }
	// The last change of the lot asked for a new title and another type, with everything before them.
	const lines = log.filter((entry) => /changed the subreddit's settings, and Reddit would have left/.test(entry.text))
	assert.ok(lines.some((entry) => /Left as they were.*: title, type, .*\bcrosspostable\b.*\brestrictPosting\b/s.test(entry.detail ?? "")), lines.map((entry) => entry.detail).join("\n"))
})
