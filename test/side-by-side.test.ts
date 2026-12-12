import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { ownViteCache } from "../src/emulator.ts"
import { ask } from "./support.ts"

/**
 * Emulators started at the same moment on one project, as a project's test files start theirs, each in a process of
 * its own. Each has to get ports of its own, though they all found the same ones free, and a Vite cache of its own,
 * or each makes the other's prepared dependencies out of date.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "fixtures/app")
const caches = path.join(root, "node_modules/.vite")

/** An emulator in a process of its own, on the port every one of them is given, until its input ends. */
const startApart = (at: number) => {
	const child = spawn(
		process.execPath,
		[
			"--input-type=module",
			"-e",
			`
			import { startEmulator } from ${JSON.stringify(pathToFileURL(path.join(here, "../src/emulator.ts")).href)}
			const emulator = await startEmulator(${JSON.stringify({ root, open: false, quiet: true, configFile: path.join(here, "fixtures/side-by-side.config.ts") })})
			await emulator.ready
			console.log(JSON.stringify({ url: emulator.url, pages: emulator.webviewUrl }))
			process.stdin.on("end", async () => {
				await emulator.close()
				process.exit(0)
			})
			process.stdin.resume()
			`,
		],
		{ stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, EMU_START_AT: String(at) } },
	)
	const started = new Promise<{ url: string; pages: string }>((resolve, reject) => {
		child.once("exit", (code) => reject(new Error(`An emulator stopped as it started, with ${code}.`)))
		const lines = createInterface({ input: child.stdout! })
		lines.on("line", (line) => {
			try {
				resolve(JSON.parse(line))
			} catch {
				// What it said that isn't where it is.
			}
		})
	})
	const stopped = new Promise<void>((resolve) => child.once("exit", () => resolve()))
	return { child, started, stop: () => (child.stdin!.end(), stopped) }
}

const held = () => new Map(fs.readdirSync(caches).filter((name) => /^devvit-emu(-\d+)?\.lock$/.test(name)).map((name) => [fs.readFileSync(path.join(caches, name), "utf8"), name]))

test("emulators started at once on one project each have ports and a Vite cache of their own", { timeout: 60_000 }, async () => {
	// Long enough for each to load and come to its config.
	const at = Date.now() + 3000
	const emulators = [startApart(at), startApart(at), startApart(at)]
	try {
		const started = await Promise.all(emulators.map(({ started }) => started))
		const ports = started.map(({ url }) => Number(new URL(url).port))
		assert.equal(new Set(ports).size, 3, `ports: ${ports}`)
		for (const port of ports) assert.ok(port >= 5980 && port % 2 === 0, `ports: ${ports}`)

		// Each holds a cache, a different one.
		const holders = held()
		const theirs = emulators.map(({ child }) => holders.get(String(child.pid)))
		assert.ok(theirs.every(Boolean), `held: ${[...holders]}`)
		assert.equal(new Set(theirs).size, 3)

		// And each one's page has the SDK it imports, from the dependencies it prepared in its own.
		const preparedIn = new Set<string>()
		for (const { pages } of started) {
			const base = new URL(pages)
			const main = await ask(base, "/main.ts")
			assert.equal(main.status, 200)
			const prepared = [...String(main.body).matchAll(/from "([^"]*\/node_modules\/\.vite\/([^/"]+)\/deps\/[^"]+)"/g)]
			assert.ok(prepared.length, "The page imports nothing Vite prepared.")
			for (const [, url, cache] of prepared) {
				preparedIn.add(cache!)
				assert.equal((await ask(base, url!)).status, 200, `${pages}${url}`)
			}
		}
		assert.equal(preparedIn.size, 3, `prepared in ${[...preparedIn]}`)
	} finally {
		await Promise.all(emulators.map(({ stop }) => stop()))
	}
	// Closing lets go of each.
	const after = held()
	for (const { child } of emulators) assert.equal(after.get(String(child.pid)), undefined)
})

test("a Vite cache left held by an emulator that was killed is taken up by the next", () => {
	const project = fs.mkdtempSync(path.join(os.tmpdir(), "emu-cache-"))
	try {
		const gone = spawnSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }).stdout.trim()
		fs.mkdirSync(path.join(project, "node_modules/.vite"), { recursive: true })
		fs.writeFileSync(path.join(project, "node_modules/.vite/devvit-emu.lock"), gone)

		const first = ownViteCache(project)
		assert.equal(first.dir, path.join(project, "node_modules/.vite/devvit-emu"))
		assert.equal(fs.readFileSync(`${first.dir}.lock`, "utf8"), String(process.pid))
		// One held by a process that's running is left to it.
		const second = ownViteCache(project)
		assert.equal(second.dir, path.join(project, "node_modules/.vite/devvit-emu-2"))

		first.release()
		second.release()
		assert.deepEqual(fs.readdirSync(path.join(project, "node_modules/.vite")), [])
		assert.equal(ownViteCache(project).dir, first.dir)
	} finally {
		fs.rmSync(project, { recursive: true, force: true })
	}
})
