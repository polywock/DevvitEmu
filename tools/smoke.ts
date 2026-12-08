import fs from "node:fs"
import path from "node:path"
import { chromium } from "playwright-core"
import { startEmulator } from "../src/emulator.ts"

/**
 * Tries a Devvit project in the emulator and says what happened: whether it started, what's on the subreddit, what
 * each post's page shows, and anything that went wrong on the way. For checking the emulator against a project it
 * hasn't met, like one of Reddit's templates.
 *
 *   node tools/smoke.ts <project> [--shots <folder>] [--port <number>]
 */
const args = process.argv.slice(2)
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const root = path.resolve(args.find((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--")) ?? ".")
const shots = flag("--shots")
const problems: string[] = []

const emulator = await startEmulator({ root, open: false, port: Number(flag("--port")) || 5950 })
const { phase, error } = await emulator.ready
console.log(`\n== ${path.basename(root)}: ${phase}${error ? ` (${error})` : ""}`)
const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as any
console.log(`posts: ${state.posts.map((post: any) => `"${post.title}" (${post.kind}${post.entry ? `, ${post.entry}` : ""})`).join(", ") || "none"}`)
console.log(`menu items: ${state.menu.map((item: any) => `${item.label} [${item.location}]`).join(", ") || "none"}`)

const browser = await chromium.launch({ channel: process.env.EMU_BROWSER_CHANNEL ?? "chrome" })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on("pageerror", (issue) => problems.push(`page: ${issue}`))
page.on("console", (message) => message.type() === "error" && problems.push(`console: ${message.text()}`))
// A request the page gave up on itself, as a re-render does, isn't a failure of anything.
page.on("requestfailed", (request) => request.failure()?.errorText !== "net::ERR_ABORTED" && problems.push(`request failed: ${request.url()} ${request.failure()?.errorText ?? ""}`))
page.on("response", (response) => response.status() >= 400 && problems.push(`${response.status()}: ${response.url()}`))
await page.goto(emulator.url)
await page.waitForTimeout(Number(flag("--wait")) || 3000)
const frames = page.frames().filter((frame) => frame !== page.mainFrame())
for (const frame of frames) {
	const text = (await frame.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").trim()
	console.log(`page ${new URL(frame.url()).pathname}: ${text.slice(0, 160) || "(nothing to read)"}`)
}
// The activity log, read after the pages have had their say: limits, permissions and what a page asked of other sites.
const after = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as any
for (const entry of after.log.filter((entry: any) => entry.kind === "error")) problems.push(`log: ${entry.text}`)
if (shots) {
	fs.mkdirSync(shots, { recursive: true })
	const file = path.join(shots, `${path.basename(root)}.png`)
	await page.screenshot({ path: file })
	console.log(`screenshot: ${file}`)
}
console.log(problems.length ? `problems:\n  ${[...new Set(problems)].join("\n  ")}` : "no problems")
await browser.close()
await emulator.close()
process.exit(problems.length ? 1 : 0)
