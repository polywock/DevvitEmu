import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type FrameLocator, type Locator, type Page } from "playwright-core"
import { defineConfig, type EmuConfig } from "../src/config.ts"
import { devOption, onDevAction, onDevOption } from "../src/dev.ts"
import { startEmulator, type Emulator } from "../src/emulator.ts"
import { ask, chromeToLaunch } from "./support.ts"

/**
 * A project's own switches, menus and buttons (`devOptions`): in General, in the app's pages, and not in its build.
 * The fixture's page is React, with the hooks. It has a file to itself as every emulator does.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "fixtures/dev-app")

let browser: Browser | undefined
let skip: string | false = false
try {
	browser = await chromium.launch(chromeToLaunch())
} catch (error) {
	if (process.env.CI) throw error
	skip = `no browser to drive (${(error as Error).message.split("\n")[0]})`
}

let emulator: Emulator
let page: Page
const problems: string[] = []
before(async () => {
	emulator = await startEmulator({ root, open: false, port: 5990 })
	assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
	emulator.emu.createPost({ title: "The first", id: "first" })
	emulator.emu.createPost({ title: "The second", id: "second" })
	if (!browser) return
	page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
	page.on("pageerror", (error) => problems.push(String(error)))
	page.on("console", (message) => message.type() === "error" && problems.push(message.text()))
})
after(async () => {
	await browser?.close()
	await emulator?.close()
})

const sees = (locator: Locator, text: string | RegExp) => locator.filter({ hasText: text }).first().waitFor({ timeout: 8000 })
const gone = (locator: Locator) => locator.first().waitFor({ state: "detached", timeout: 8000 })
const inline = (on: Page = page): FrameLocator => on.frameLocator('.post iframe[title="Post"]')
const open = (on: Page = page) => on.goto(`${emulator.url}/?post=first`)

test("the shell is told a project's options as its config has them, each with what it starts as", async () => {
	const { devOptions } = (await ask(new URL(emulator.url), "/__emu/state")).body
	assert.deepEqual(
		devOptions.map((one: any) => [one.name, one.type, one.label, one.defaultValue]),
		[
			["panel", "boolean", "Debug panel", true],
			["lab", "boolean", "Font lab", false],
			["look", "select", "Look", "own"],
			["greeting", "string", "Greeting", "Hello"],
			["audit", "action", "Audit", undefined],
		],
	)
})

test("an option is read by the page as it loads, and heard as it's changed, without loading it again", { skip }, async () => {
	await open()
	await sees(inline().locator("#panel"), "audited 0")
	await sees(inline().locator("#look"), "own")
	await inline().locator("#press").click()

	// Off, and the panel is gone from a page that still has all it held.
	const panel = page.getByRole("switch", { name: "Debug panel" })
	assert.equal(await panel.getAttribute("aria-checked"), "true")
	await panel.click()
	await gone(inline().locator("#panel"))
	await sees(inline().locator("#press"), "pressed 1")

	// A tool that's loaded when it's turned on isn't until then.
	const asked: string[] = []
	const loaded = () => asked.some((url) => url.includes("tools/lab.ts"))
	page.on("request", (request) => asked.push(request.url()))
	assert.equal(loaded(), false)
	await page.getByRole("switch", { name: "Font lab" }).click()
	await sees(inline().locator("#lab"), "the-guarded-lab")
	assert.equal(loaded(), true)

	// A menu, chosen from, and then gone through with the arrows without opening it, round from the last to the first.
	await page.click("#dev-look")
	await page.click('[role="menuitemradio"][data-value="snow"]')
	await sees(inline().locator("#look"), "snow")
	await page.locator("#dev-look").focus()
	await page.keyboard.press("ArrowDown")
	await sees(inline().locator("#look"), "embers")
	await page.keyboard.press("ArrowDown")
	await sees(inline().locator("#look"), "own")
	await page.keyboard.press("ArrowUp")
	await sees(inline().locator("#look"), "embers")
	// The one chosen from takes a moment to go, and no arrow has opened it again.
	assert.equal(await page.locator("#dev-look").getAttribute("aria-expanded"), "false")
	await gone(page.getByRole("menu"))
	await sees(inline().locator("#press"), "pressed 1")
})

test("text is the page's once the box is left or Enter is pressed, and not before, and Escape puts back what was there", { skip }, async () => {
	const box = page.getByRole("textbox", { name: "Greeting" })
	const greeting = inline().locator("#greeting")
	await open()
	await sees(greeting, "Hello")
	await box.fill("Good mor")
	// Long enough for the page to have been told, had it been.
	await page.waitForTimeout(200)
	assert.equal(await greeting.innerText(), "Hello")
	await box.press("Escape")
	assert.equal(await box.inputValue(), "Hello")
	await box.fill("Good morning")
	await box.press("Enter")
	await sees(greeting, "Good morning")
	// Pressing something in the page is leaving the box, and the page hears of both.
	await box.fill("Good night")
	await inline().locator("#press").click()
	await sees(greeting, "Good night")
	await sees(inline().locator("#press"), "pressed 1")
	// Emptied is a value too, and not what it starts as.
	await box.fill("")
	await box.press("Enter")
	await page.reload()
	await sees(inline().locator("#press"), "pressed 0")
	assert.equal(await greeting.innerText(), "")
})

test("an action is done by whatever is listening, on every page, and its button waits for something to be", { skip }, async () => {
	// The panel is what listens, and it's off.
	const run = page.locator("#dev-audit")
	await open()
	await sees(inline().locator("#look"), /./)
	await page.waitForFunction(() => (globalThis as any).document.querySelector("#dev-audit")?.disabled === true)
	await page.getByRole("switch", { name: "Debug panel" }).click()
	await page.waitForFunction(() => (globalThis as any).document.querySelector("#dev-audit")?.disabled === false)
	await run.click()
	await sees(inline().locator("#panel"), "audited 1")
	await run.click()
	await sees(inline().locator("#panel"), "audited 2")

	// In the feed there are two pages, and both do it.
	await page.goto(emulator.url)
	const pages = page.locator('.post iframe[title="Post"]')
	for (const at of [0, 1]) await sees(pages.nth(at).contentFrame().locator("#panel"), "audited 0")
	await run.click()
	for (const at of [0, 1]) await sees(pages.nth(at).contentFrame().locator("#panel"), "audited 1")

	// Where no page is showing, nothing is listening.
	await page.goto(`${emulator.url}/r/emu_dev_test/about/`)
	await page.waitForFunction(() => (globalThis as any).document.querySelector("#dev-audit")?.disabled === true)
})

test("what's chosen is kept through a reload and Reset, and a page loads with it", { skip }, async () => {
	await open()
	await sees(inline().locator("#look"), "embers")
	await ask(new URL(emulator.url), "/__emu/act", { body: { type: "reset", userId: "t2_dev_mod" } })
	emulator.emu.createPost({ title: "The first", id: "first" })
	await open()
	await sees(inline().locator("#look"), "embers")
	await sees(inline().locator("#lab"), "the-guarded-lab")
	// Loaded again where it is, as the dev server does after a change, it still has it.
	const frame = page.frames().find((one) => one.url().startsWith(emulator.webviewUrl))!
	await frame.evaluate(() => (globalThis as any).location.reload())
	await sees(inline().locator("#press"), "pressed 0")
	await sees(inline().locator("#look"), "embers")
	assert.deepEqual(problems, [])
})

test("a page in a tab of its own has what each option starts as, and a name that isn't one is said", { skip }, async () => {
	const alone = await browser!.newPage()
	const said: string[] = []
	alone.on("console", (message) => message.type() === "error" && said.push(message.text()))
	await alone.goto(emulator.webviewUrl)
	await sees(alone.locator("#look"), "own")
	await sees(alone.locator("#panel"), "audited 0")
	const asked = await alone.evaluate(() => {
		const dev = (globalThis as any)[Symbol.for("devvit-emu.dev")]
		return [dev.option("pannel"), dev.option("pannel"), dev.option("toString"), typeof dev.onAction("look", () => {})]
	})
	assert.deepEqual(asked, [null, null, null, "function"].map((one) => one ?? undefined))
	assert.deepEqual(said.filter((line) => line.startsWith("devvit-emu:")), [
		`devvit-emu: there's no dev option "pannel". The config's devOptions has panel, lab, look, greeting.`,
		`devvit-emu: there's no dev option "toString". The config's devOptions has panel, lab, look, greeting.`,
		`devvit-emu: there's no dev action "look". The config's devOptions has audit.`,
	])
	await alone.close()
})

test("a build has nothing of a tool that's imported behind import.meta.env.DEV, and has one that's behind its switch alone", () => {
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "devvit-emu-dev-"))
	try {
		// In a process of its own, since an emulator has this one down as being for development.
		const { NODE_ENV: _, ...env } = process.env
		execFileSync(process.execPath, [path.join(here, "../node_modules/vite/bin/vite.js"), "build", path.join(root, "src/client"), "--outDir", out, "--emptyOutDir", "--logLevel", "error"], { env })
		const built = fs
			.readdirSync(out, { recursive: true, withFileTypes: true })
			.filter((file) => file.isFile())
			.map((file) => fs.readFileSync(path.join(file.parentPath, file.name), "utf8"))
			.join("\n")
		assert.equal(built.includes("the-guarded-lab"), false)
		assert.equal(built.includes("the-unguarded-tool"), true)
	} finally {
		fs.rmSync(out, { recursive: true, force: true })
	}
})

test("anywhere but in the emulator, an option is nothing and an action never comes", () => {
	// Checked with the playground, whose options are the ones registered here, so these are its.
	assert.equal(devOption("outlines"), undefined)
	assert.doesNotThrow(() => onDevOption("outlines", () => assert.fail())())
	assert.doesNotThrow(() => onDevAction("pretendCatch", () => assert.fail())())
})

test("an option the shell couldn't draw is refused, by name", () => {
	const given = (one: unknown) => () => defineConfig({ devOptions: { it: one } } as EmuConfig)
	assert.throws(given({ type: "text", label: "It" }), /in `devOptions`, `it`: its `type` is "text", and it can be "boolean", "select", "string", "action"/)
	assert.throws(given({ type: "boolean" }), /`it`: it needs a `label`/)
	assert.throws(given({ type: "boolean", label: "It", defaultValue: "on" }), /a boolean's is `true` or `false`/)
	assert.throws(given({ type: "boolean", label: "It", default: true }), /`default` isn't read there/)
	assert.throws(given({ type: "string", label: "It", defaultValue: 3 }), /is 3, and a string's is text/)
	assert.throws(given({ type: "select", label: "It", options: [] }), /a select needs `options`/)
	assert.throws(given({ type: "select", label: "It", options: [{ label: "A", value: "a" }], defaultValue: "b" }), /"b", which isn't one of its options: a/)
	assert.throws(given({ type: "select", label: "It", options: [{ label: "A", value: "a" }, { label: "B", value: "a" }] }), /the same `value`/)
	assert.doesNotThrow(given({ type: "action", label: "It" }))
})
