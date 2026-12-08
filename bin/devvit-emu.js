#!/usr/bin/env node
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

if (Number(process.versions.node.split(".")[0]) < 22) {
	console.error(`devvit-emu needs Node 22 or newer (this is ${process.versions.node}).`)
	process.exit(1)
}

// A checkout runs its TypeScript as it is, so an edit takes effect without building. An installed copy can't: Node
// won't strip the types from anything under node_modules, so it runs the build that installing made.
const here = path.dirname(fileURLToPath(import.meta.url))
const source = path.join(here, "../src/cli.ts")
const built = path.join(here, "../dist/cli.js")
const installed = here.split(path.sep).includes("node_modules")
const entry = !installed && process.features.typescript && existsSync(source) ? source : built
if (!existsSync(entry)) {
	console.error("devvit-emu has no build to run. Run `npm run build` in its folder.")
	process.exit(1)
}
const { main } = await import(pathToFileURL(entry).href)
await main(process.argv.slice(2))
