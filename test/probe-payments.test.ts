import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser } from "playwright-core"
import { startEmulator } from "../src/emulator.ts"
import { chromeToLaunch } from "./support.ts"

/**
 * The probe app with something to sell, bought from in the emulator's shell as someone buys from it on Reddit: a
 * button to each way a purchase can go, pressed in Chrome, with the shell's sheet agreed to or not. On Reddit that's
 * `node tools/record.ts --payments` and somebody pressing the same buttons on the probe's post.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const record = path.join(here, "fixtures/on-reddit/payments.json")

let browser: Browser | undefined
let skip: string | false = false
try {
	browser = await chromium.launch(chromeToLaunch())
	after(() => browser?.close())
} catch (error) {
	if (process.env.CI) throw error
	skip = `no browser to drive (${(error as Error).message.split("\n")[0]})`
}

// The probe's devvit.json with what it sells written in, as a recording uploads it.
const probe = path.join(here, "../probe")
const selling = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emu-probe-payments-")), "devvit.json")
const { media, ...payments } = JSON.parse(fs.readFileSync(path.join(probe, "payments.json"), "utf8"))
fs.writeFileSync(selling, JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(probe, "devvit.json"), "utf8")), media, payments }))

/** Presses every button of the probe's shop, answers the shell's sheet as each says to, and reads what the page kept. */
async function bought(): Promise<Record<string, string>> {
	// Nothing sets its suites off: no new version arrives, and its cron task is off.
	const emulator = await startEmulator({ root: probe, open: false, configFile: path.join(here, "fixtures/probe-payments.config.ts"), devvitJson: selling })
	try {
		assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
		const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
		// The page waits a while on Reddit for an order to settle. Here it's settled by the time it's asked.
		await context.addInitScript(() => void ((globalThis as { probePatience?: number }).probePatience = 0))
		const page = await context.newPage()
		await page.goto(emulator.url)
		const inline = page.frameLocator('.post iframe[title="Post"]').first()
		await inline.locator('#shop button[data-purchase="server"]').waitFor({ timeout: 15_000 })
		for (const button of await inline.locator("#shop button[data-purchase]").all()) {
			const [name, then] = [await button.getAttribute("data-purchase"), await button.getAttribute("data-then")]
			await button.click()
			const sheet = page.getByRole("dialog")
			// The shell's sheet has the three ways out of Reddit's, by the same names, and only a way to close it for
			// what isn't sold.
			if (then === "agree") await sheet.getByRole("button", { name: "Test success" }).click()
			else if (then === "fail") await sheet.getByRole("button", { name: "Test failure" }).click()
			else if (then === "cancel") await sheet.getByRole("button", { name: "Close" }).click()
			await inline.locator(`#shop button[data-purchase="${name}"][data-done]`).waitFor({ timeout: 20_000 })
		}
		const shown = JSON.parse(await inline.locator("#output").inputValue()) as { reports: { payments: { answers: Record<string, string> } } }
		await context.close()
		return shown.reports.payments.answers
	} finally {
		await emulator.close()
	}
}

const answers = skip ? {} : await bought()

if (!fs.existsSync(record)) test("payments: held to what Reddit answered", { skip: "not recorded on Reddit yet: node tools/record.ts --payments" }, () => {})
else {
	const recorded = (JSON.parse(fs.readFileSync(record, "utf8")) as { answers: Record<string, string> }).answers
	test("payments: every check has a record of what Reddit answered", { skip }, () => assert.deepEqual(Object.keys(answers).sort(), Object.keys(recorded).sort()))
	// Reddit handed the products back in an order of its own, neither the file's nor by name, and in another after
	// the next upload. Nothing in the record says what decides it. The emulator keeps the file's, so these are held to each other in any order.
	const ANY_ORDER = "the products, as the server is given them"
	const inOrder = (answer: string | undefined) => JSON.stringify((JSON.parse(answer ?? "[]") as { sku: string }[]).sort((a, b) => (a.sku < b.sku ? -1 : 1)))
	for (const name of Object.keys(recorded)) test(`payments: ${name}`, { skip }, () => (name === ANY_ORDER ? assert.equal(inOrder(answers[name]), inOrder(recorded[name])) : assert.equal(answers[name], recorded[name])))
}

test("the probe has something to sell only when it's started with what it sells", { skip }, () => {
	assert.ok(Object.keys(answers).length > 8, JSON.stringify(Object.keys(answers)))
	if (process.env.EMU_SHOW) for (const [name, answer] of Object.entries(answers)) console.log(`${name}\n    ${answer}`)
})
