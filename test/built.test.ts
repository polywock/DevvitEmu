import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import { startEmulator, type Emulator } from "../src/emulator.ts"
import { ask } from "./support.ts"

/**
 * The bundle a project's build makes of its server, which is what Reddit runs: one CommonJS file, with the SDK and
 * everything else the server imports inside it. The emulator runs a project's source unless it's told to run that,
 * and the two can differ, as a bundle's build has its own ways with what it bundles. This bundles the first fixture's
 * server as Devvit's build does, and runs the emulator on the bundle: `built` in the config, which takes the bundle
 * to be where devvit.json says the build puts it. It's run quietly too, as a test would run it.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "fixtures/app")
const out = fs.mkdtempSync(path.join(os.tmpdir(), "devvit-emu-built-"))
const bundle = path.join(out, "index.cjs")
const configFile = path.join(out, "devvit-emu.config.mjs")
// The fixture's devvit.json, with the bundle where this test builds it.
const devvitJson = path.join(out, "devvit.json")

let emulator: Emulator
let shell: URL
let pages: URL

before(async () => {
	await build({
		configFile: false,
		root,
		logLevel: "silent",
		ssr: { noExternal: true },
		build: { ssr: "src/server/index.ts", outDir: out, emptyOutDir: false, minify: false, rollupOptions: { output: { format: "cjs", entryFileNames: "index.cjs", inlineDynamicImports: true } } },
	})
	fs.writeFileSync(devvitJson, JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(root, "devvit.json"), "utf8")), server: { dir: out, entry: "index.cjs" } }))
	fs.writeFileSync(configFile, `export default ${JSON.stringify({ built: true, subreddit: "emu_test", users: [{ name: "mod_one", moderator: true }, { name: "player_two" }], installTrigger: false, cron: false, latency: 0, granted: { blob: true } })}\n`)
	// Two env files, the second winning over the first, and neither over what the environment already has.
	fs.writeFileSync(path.join(out, "one.env"), "EMU_TEST_LATER=from the first\nEMU_TEST_ALREADY=from a file\n")
	fs.writeFileSync(path.join(out, "two.env"), "EMU_TEST_LATER=from the second\n")
	process.env.EMU_TEST_ALREADY = "from the environment"
	emulator = await startEmulator({ root, open: false, port: 5950, configFile, devvitJson, quiet: true, envFiles: [path.join(out, "one.env"), path.join(out, "two.env")] })
	shell = new URL(emulator.url)
	pages = new URL(emulator.webviewUrl)
})
after(async () => {
	await emulator?.close()
	fs.rmSync(out, { recursive: true, force: true })
})

test("a built bundle is run as it is, with a copy of the SDK of its own", async () => {
	assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
	assert.deepEqual([process.env.EMU_TEST_LATER, process.env.EMU_TEST_ALREADY], ["from the second", "from the environment"])
	// The SDK is inside the bundle, and nothing of it is the project's own copy.
	assert.match(fs.readFileSync(bundle, "utf8"), /requestContextStorage|AsyncLocalStorage/)
	assert.equal((await ask(shell, "/__emu/state")).body.serverError, undefined)

	// A request is somebody's, in a subreddit, read from the bundle's own `context`.
	const who = await emulator.emu.as("player_two").get<{ username: string; subredditName: string }>("/api/whoami")
	assert.deepEqual([who.username, who.subredditName], ["player_two", "emu_test"])
	// A constant read through modules that import each other in a circle, as the source has it too (http.test.ts).
	assert.deepEqual(await emulator.emu.as("mod_one").get("/api/greeting"), { greeting: "Welcome to r/HomeSub" })

	// What it does through the SDK reaches the platform: a post made from a menu item, and a trigger sent for it.
	const made = (await ask(shell, "/__emu/act", { body: { type: "menu", index: 0, location: "subreddit", targetId: emulator.emu.subreddit.id, userId: "t2_mod_one" } })).body
	assert.equal(made.ok, true, JSON.stringify(made))
	assert.deepEqual(emulator.emu.posts().map((post) => post.title), ["A counter from the menu"])
	for (let waited = 0; waited < 3000 && !((await ask(pages, "/api/triggered")).body.triggered as unknown[]).length; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25))
	const triggered: { type: string }[] = (await ask(pages, "/api/triggered")).body.triggered
	assert.ok(triggered.some((event) => event.type === "PostSubmit"), JSON.stringify(triggered.map((event) => event.type)))

	// Its keys are its subreddit's, the ones Devvit's client sends with nothing to say whose request it is included:
	// the emulator knows what it sent the bundle, whatever copy of the SDK is asked.
	const keys: { scope: string; key: string }[] = (await ask(shell, "/__emu/redis")).body.keys
	assert.ok(keys.length > 0)
	assert.deepEqual([...new Set(keys.map((key) => key.scope))], [emulator.emu.subreddit.id])

	// A run of it is kept as any other is: the job it queued came of the request that queued it. Kept quiet, what
	// the app writes to the console is with the run and not in the terminal, until a run fails.
	const written: string[] = []
	const real = { out: process.stdout.write, err: process.stderr.write }
	const keep = ((chunk: unknown) => (written.push(String(chunk)), true)) as typeof process.stdout.write
	const doomed = await emulator.emu.as("player_two").submit({ title: "Doomed", text: "Not for long." })
	try {
		process.stdout.write = process.stderr.write = keep
		await emulator.emu.as("mod_one").post("/api/flag", { id: doomed.id })
		await emulator.emu.until(() => emulator.emu.post(doomed.id)?.removed)
		assert.deepEqual(written, [])
		assert.equal((await emulator.emu.as("mod_one").ask("/api/nobody-home")).status, 404)
		for (let waited = 0; waited < 2000 && !written.length; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25))
	} finally {
		process.stdout.write = real.out
		process.stderr.write = real.err
	}
	assert.match(written.join(""), /#\d+ request GET \/api\/nobody-home on r\/emu_test → 404/)
	const sweep = emulator.emu.runs({ kind: "task", name: "sweep" }).at(-1)!
	assert.deepEqual([sweep.said.map((line) => line.text), sweep.calls.map((call) => call.call), emulator.emu.runs({ name: "POST /api/flag" }).at(-1)?.id], [[`Sweeping ${doomed.id}`], ["Moderation.Remove"], sweep.cause])
})

test("a bundle that's built again is loaded again", async () => {
	const before = (await emulator.emu.as("mod_one").get<{ served: number }>("/api/memory")).served
	assert.ok(before >= 1)
	// Written again, as a build that's kept running writes it: with something to tell the two apart by.
	fs.writeFileSync(bundle, fs.readFileSync(bundle, "utf8").replace('"A counter from the menu"', '"A counter from the menu, rebuilt"'))
	for (let waited = 0; waited < 5000; waited += 100) {
		await new Promise((resolve) => setTimeout(resolve, 100))
		await ask(shell, "/__emu/act", { body: { type: "menu", index: 0, location: "subreddit", targetId: emulator.emu.subreddit.id, userId: "t2_mod_one" } })
		if (emulator.emu.posts().some((post) => post.title === "A counter from the menu, rebuilt")) return
	}
	assert.fail(`the rebuilt bundle was never loaded: ${emulator.emu.posts().map((post) => post.title).join(", ")}`)
})
