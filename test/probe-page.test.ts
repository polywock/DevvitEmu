import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser } from "playwright-core"
import { startEmulator } from "../src/emulator.ts"
import { withoutNotes } from "./on-reddit.ts"
import { pagesAre } from "./support.ts"

/**
 * The probe's page in a real browser, in the emulator's shell, held to what the same page found on Reddit. Its
 * checks run in the browser, so what Reddit answered came from someone pressing the button on Reddit and copying
 * what it showed. Reddit's site and Reddit's app don't answer alike, so each has a record: one from Chrome on the
 * site, which the shell is held to with pages kept, and one from the app on Android, with pages fresh. A third
 * is from the app on an iPhone, whose browser isn't the one the tests run. It's held to Android's instead, in
 * everything the phone has no say in. What the three do with a page as it's moved about is browser.test.ts's.
 * The checks in a browser are skipped where there's no Chrome, except in CI.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const record = (name: string) => (JSON.parse(fs.readFileSync(path.join(here, `fixtures/on-reddit/${name}.json`), "utf8")) as { answers: Record<string, string> }).answers
const onTheSite = record("page")
const inTheApp = record("page-android")
/** The site's record made by somebody who isn't the app's owner, for the one check whose answer that changes. */
const byAnotherAccount = record("page-not-owner")
/** The same, from an app Reddit has granted notifications and hasn't approved: connectle, with only this check uploaded. */
const grantedNotApproved = record("page-granted-not-owner")
const SIGNING_UP = "what somebody signed in can be signed up for"
const onAnIphone = record("page-ios")

let browser: Browser | undefined
let skip: string | false = false
try {
	browser = await chromium.launch({ channel: process.env.EMU_BROWSER_CHANNEL ?? "chrome" })
} catch (error) {
	if (process.env.CI) throw error
	skip = `no browser to drive (${(error as Error).message.split("\n")[0]})`
}

/**
 * The checks the emulator isn't asked, each with why. They take minutes or hundreds of megabytes to say what's
 * said here in a line.
 */
const NOT_ASKED: Record<string, string> = {
	"how long the server remembers": "Reddit kept the same server through half a minute of nothing. The emulator forgets what the app's server holds two seconds after it goes quiet, on purpose, so that an app counting on its memory is found out. http.test.ts holds it to that.",
	"a request, how much may be sent": "Reddit gives a body only so long to arrive, so what gets through is a matter of the connection, which one machine can't stand in for. The emulator holds to the 4 MB of Reddit's documentation, in Reddit's words. http.test.ts holds it to that.",
	"an answer, how much may come back": "Reddit ended the app over what it held, not over how much it answered. http.test.ts sends a long answer through.",
	"how much the server may hold": "The app's server runs in the emulator's own process, with whatever memory the machine has, where Reddit gives it 512 MB.",
	"how long a request to its server takes": "It's a time, which no two recordings agree on, and the emulator answers in a millisecond unless its Latency is Reddit's. latency.test.ts holds what that waits to the middle of what was recorded.",
}

/**
 * Where the emulator's page answers differently from Reddit's on purpose, or can't but answer differently. `leaving`
 * names the parts of an answer that differ, and the rest is held to Reddit. `answer` is what it's held to instead.
 * With neither, the whole answer is the emulator's own.
 */
type Apart = Record<string, { why: string; leaving?: string[]; answer?: string }>

const ITS_OWN_PLUMBING = {
	leaving: ["headers[devvit-actor]", "headers[devvit-actor-id]", "headers[devvit-compute-context]", "headers[devvit-remote-hostname]"],
	why: "Four headers that are Reddit's own plumbing, saying which of its machines took the request. Nothing in Devvit reads them, and what they hold isn't known.",
}
const THE_POLICY_AS_SENT = {
	leaving: ["content-security-policy", "cache-control", "strict-transport-security"],
	why: "The policy is Reddit's with the app's own hosts taken out and a nonce for Vite's scripts put in: 'what the page may load' holds it to what Reddit's lets through. A page being worked on isn't kept by the browser, and there's no https to insist on.",
}

/**
 * On Reddit the script that builds `devvit` in a page is Reddit's own, whatever the app was built with. Here it's the
 * installed Devvit's, found as the emulator finds it, from the probe. The record was made with one Devvit, and a
 * script from another differs from it in what follows: an older one doesn't put these in, and any other says
 * another version. With the record's own Devvit installed, nothing is left out for this.
 */
const installedDevvit: string = JSON.parse(fs.readFileSync(createRequire(path.join(here, "../probe/package.json")).resolve("@devvit/web/package.json"), "utf8")).version
const recordedDevvit: string = JSON.parse(onTheSite["what Reddit puts in the page"]!).settings.client
const ITS_SCRIPTS_OWN = installedDevvit === recordedDevvit ? [] : ["devvit.analytics", "devvit.context.clientData", "devvit.dependencies.client", "settings.client"]
const ANOTHER_SCRIPT = ITS_SCRIPTS_OWN.length ? ` The page's script here is Devvit ${installedDevvit}'s and the record's was ${recordedDevvit}'s, which differ in ${ITS_SCRIPTS_OWN.join(", ")}.` : ""

const APART_FROM_THE_SITE: Apart = {
	"where the page is": { leaving: ["host", "scheme"], why: "The page is on a port of this machine, over plain http." },
	"what the page is sent with": THE_POLICY_AS_SENT,
	"what the frame may do": { leaving: ["referrer"], why: "The shell is what the page is set in, not reddit.com." },
	"what Reddit puts in the page": {
		leaving: ["devvit.experiments", "frameName", ...ITS_SCRIPTS_OWN],
		why: `Reddit's experiments are Reddit's. The frame's name is how the shell hands Devvit's script what it builds \`devvit\` from, with the emulator's clock and run beside it, and \`devvit\` is what comes of it.${ANOTHER_SCRIPT}`,
	},
	"how big the page is": { leaving: ["width"], why: "As wide as the window lets the feed be." },
	"what the server is told of a page's request": ITS_OWN_PLUMBING,
	"what the server runs on": { why: "The app's server runs on the Node the emulator was started with, on this machine." },
	"a request sent slowly": { why: "A browser sends a request a piece at a time only over HTTP/2, and the emulator's pages are served over HTTP/1.1. Nor is there anything slow about one machine." },
	"a request, how long it may take": {
		answer: JSON.stringify({
			"one that takes 20 seconds": "answered, after about 20 seconds",
			"one that takes 35 seconds": "refused with 500 (text/plain; charset=utf-8): failed to call devvit application: rpc error: code = Code(36) desc = DEADLINE_EXCEEDED\n, after about 30 seconds",
		}),
		why: "Reddit refused the 35-second request in these words on 2026-12-08, and the next day as `code = Internal desc = http request failed: Post \"http://private-ingress…`, naming one of its own hosts. The emulator keeps the first until another recording says which Reddit means: record the page again, and if it says the second, have the emulator say it (src/emulator.ts, http.test.ts, SKILL.md's table, reddit.md) and take this out.",
	},
}

const APART_FROM_THE_APP: Apart = {
	"where the page is": { leaving: ["host", "scheme", "inAFrame"], why: "In Reddit's app the page is the web view's own page and not a frame in another. In the shell it's a frame either way, on a port of this machine." },
	"what the page is sent with": THE_POLICY_AS_SENT,
	"what the frame may do": {
		why: "Being no frame in the app, the page is refused next to nothing by the browser's own rules there, and what the app then lets it have wasn't tried. The shell keeps to what the site allows, which is the less of the two, so a page that works here has asked for nothing either might refuse.",
	},
	"what Reddit puts in the page": {
		leaving: ["devvit.experiments", "frameName", "devvit.entrypoints.other", "settings.entrypoints.other", "devvit.context.client", "devvit.share", ...ITS_SCRIPTS_OWN],
		why: `As for the site, and the app says which client it is, with its version, in \`context.client\`, and gives \`share\` a shape where the site gives none. The shell being the app goes as far as what a page keeps, not as far as saying it's a phone.${ANOTHER_SCRIPT}`,
	},
	"how big the page is": { leaving: ["width"], why: "As wide as the window lets the feed be." },
	"what the server is told of a page's request": ITS_OWN_PLUMBING,
	"what the server runs on": { why: "The app's server runs on the Node the emulator was started with, on this machine." },
}

/**
 * An answer with some of its parts taken out, each named by where it is: `frameName`, `devvit.experiments`, or
 * `headers[devvit-actor]` for one of a list.
 */
function leaving(answer: string, parts: string[]): string {
	let parsed: Record<string, any>
	try {
		parsed = JSON.parse(answer)
	} catch {
		return answer
	}
	for (const part of parts) {
		const [, where, member] = /^(.*?)(?:\[(.+)\])?$/.exec(part)!
		const keys = where!.split(".")
		let at: Record<string, any> | undefined = parsed
		for (const key of keys.slice(0, -1)) at = at?.[key]
		const last = keys.at(-1)!
		if (!at || typeof at !== "object") continue
		if (member === undefined) delete at[last]
		else if (Array.isArray(at[last])) at[last] = at[last].filter((one: unknown) => one !== member)
	}
	return JSON.stringify(parsed)
}

const every = Object.keys(onTheSite)
let answers: { site: Record<string, string>; app: Record<string, string> } = { site: {}, app: {} }
let said: string[] = []
let signedUpAsAnother: string | undefined
if (browser) {
	const emulator = await startEmulator({ root: path.join(here, "../probe"), open: false, port: 5918, configFile: path.join(here, "fixtures/probe.config.ts") })
	after(() => emulator.close())
	after(() => browser?.close())
	await emulator.ready
	const post = emulator.emu.posts()[0]!

	/** Opens the probe's post as one of Reddit's clients, presses RUN TEST, and gives back what the page answered. */
	const pressed = async (way: "kept" | "fresh", passingOver: string[]) => {
		// A window of its own each time, with nothing kept from the other.
		const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
		const page = await context.newPage()
		// Runs in the post's frame before the page's own scripts, which is where the probe looks for what to leave out.
		await page.addInitScript((names) => void ((globalThis as { probeLeavesOut?: string[] }).probeLeavesOut = names), passingOver)
		await page.goto(`${emulator.url}/?post=${post.id}`)
		await pagesAre(page, way)
		// Loaded again that way, then left once, as whoever recorded it left it: one of the checks asks what
		// the page sent on its way out.
		const frame = page.frameLocator('.post iframe[title="Post"]')
		await page.reload()
		await frame.locator("#run").waitFor({ state: "visible" })
		await page.reload()
		await frame.locator("#run").click()
		// One of the checks waits out Reddit's half minute on purpose.
		await frame.locator("#copy").waitFor({ state: "visible", timeout: 120_000 })
		const found = JSON.parse(await frame.locator("#output").inputValue()).reports.page.answers as Record<string, string>
		await context.close()
		return Object.fromEntries(Object.entries(found).filter(([, answer]) => answer !== "(not asked)"))
	}
	answers = {
		site: await pressed("kept", Object.keys(NOT_ASKED)),
		// Whatever the app's record has no answer for wasn't answered there, so it isn't asked here.
		app: await pressed("fresh", [...every.filter((name) => !(name in inTheApp)), ...Object.keys(NOT_ASKED)]),
	}
	// The check's own request, as somebody who isn't the owner, the first user: what the page would have shown them.
	signedUpAsAnother = JSON.stringify(await emulator.emu.as("dev_user").post("/api/probe/signing-up"))
	said = ((await (await fetch(`${emulator.url}/__emu/state`)).json()) as { log: { kind: string; text: string }[] }).log.map((entry) => entry.text)
}

test("the page's checks are the ones Reddit was asked", { skip }, () => {
	const asked = (recorded: Record<string, string>) => Object.keys(recorded).filter((name) => !(name in NOT_ASKED))
	const again = "The probe's page and the record list different checks. Press RUN TEST on Reddit and record what it shows (see AGENTS.md)."
	assert.deepEqual(Object.keys(answers.site), asked(onTheSite), again)
	assert.deepEqual(Object.keys(answers.app), asked(inTheApp), again)
})

for (const [client, recorded, ours, apartFrom] of [
	["Reddit's site", onTheSite, () => answers.site, APART_FROM_THE_SITE],
	["Reddit's app", inTheApp, () => answers.app, APART_FROM_THE_APP],
] as const) {
	for (const name of Object.keys(recorded)) {
		test(`a page as on ${client}: ${name}`, { skip: skip || (name in NOT_ASKED ? NOT_ASKED[name]! : false) }, () => {
			const answer = withoutNotes(ours()[name] ?? "(no answer)")
			assert.ok(!answer.startsWith("THROWS") && answer !== "(no answer)", `The check didn't get to an answer in the emulator: ${answer}`)
			const apart = apartFrom[name]
			if (!apart) return assert.equal(answer, recorded[name])
			if (apart.answer !== undefined) assert.equal(answer, apart.answer, apart.why)
			if (apart.leaving) assert.equal(leaving(answer, apart.leaving), leaving(recorded[name]!, apart.leaving), `Held to Reddit but for ${apart.leaving.join(", ")}: ${apart.why}`)
		})
	}
}

test(`a page as on Reddit's site, by an account that isn't the app's owner: ${SIGNING_UP}`, { skip }, () => {
	assert.equal(withoutNotes(signedUpAsAnother ?? "(no answer)"), byAnotherAccount[SIGNING_UP])
})

test("Reddit holds back an unapproved app's notifications from anybody but its owner, whether or not it's granted them", () => {
	// So the emulator, held to the first above, is held to the second, and `granted.notifications` changes nothing until `approved`.
	assert.equal(grantedNotApproved[SIGNING_UP], byAnotherAccount[SIGNING_UP])
})

/** What a page finds that is Reddit's doing and none of the phone's or its browser's. */
const THE_SAME_ON_ANY_PHONE = [
	"where the page is",
	"what the page may load",
	"what the page may keep",
	"what the server is told of a page's request",
	"what the server runs on",
	"a request that doesn't carry what says whose it is",
	"a request meant to outlive the page, sent while the page is there",
	"what reached the server from the page as it was last left",
	"an answer sent a piece at a time",
]

test("Reddit's app answers alike on Android and on an iPhone, where the phone has no say", () => {
	// The iPhone's browser names the port of whatever it refused. The probe has since stopped passing that on.
	const portless = (answer: string) => answer.replaceAll("example.com:443", "example.com")
	for (const name of THE_SAME_ON_ANY_PHONE) assert.equal(portless(onAnIphone[name] ?? "(no answer)"), inTheApp[name], name)
})

test("what the page did that Reddit wouldn't have is said in the shell", { skip }, () => {
	// A beacon and the older way of asking carry nothing to say who's asking.
	assert.ok(said.some((text) => /came from the page with nothing to say who's asking, and was refused, as Reddit refuses it/.test(text)), said.join("\n"))
	// And an answer written over four seconds reached the page all at once.
	assert.ok(said.some((text) => /GET \/api\/probe\/pieces wrote its answer a piece at a time, over 4\.\d seconds\. Reddit hands the page an answer only when it's whole/.test(text)), said.join("\n"))
})
