import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "vite"

/**
 * The shell, the page the emulator shows, is built from ui/ into shell/, and the build is what's committed and
 * shipped. This holds it to its source.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const shell = path.join(here, "../shell")

test("the shell's build is what its source builds to", async () => {
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "emu-shell-"))
	try {
		await build({ configFile: path.join(here, "../ui/vite.config.ts"), logLevel: "silent", build: { outDir: out } })
		// Every file, in every folder, the font's among them, byte for byte.
		const files = (dir: string) => (fs.readdirSync(dir, { recursive: true }) as string[]).filter((file) => fs.statSync(path.join(dir, file)).isFile()).sort()
		assert.deepEqual(files(shell), files(out), "shell/ doesn't hold what ui/ builds. Run npm run build:ui.")
		for (const file of files(out)) {
			assert.ok(fs.readFileSync(path.join(shell, file)).equals(fs.readFileSync(path.join(out, file))), `shell/${file} is out of date with ui/. Run npm run build:ui.`)
		}
	} finally {
		fs.rmSync(out, { recursive: true, force: true })
	}
})
