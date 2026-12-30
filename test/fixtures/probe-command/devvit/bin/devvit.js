// Stands in for Devvit's CLI in probe-command.test.ts. It says what the real one says, and where that would upload the
// app and hand on Reddit's log, this runs the app in the emulator, whose console is the log. STAND_IN says how it goes.
import fs from "node:fs"
import { pathToFileURL } from "node:url"

const [command, subreddit] = process.argv.slice(2)
const how = process.env.STAND_IN ?? ""
fs.appendFileSync(process.env.STAND_IN_CALLS, `${JSON.stringify({ command, subreddit, app: process.env.DEVVIT_APP_NAME, on: process.env.DEVVIT_SUBREDDIT })}\n`)
if (command === "whoami") {
	if (how === "logged out") {
		console.error(" ›   Error: Not currently logged in. Try `devvit login` first")
		process.exit(2)
	}
	console.log("Logged in as u/probe_owner")
} else if (how === "no app") {
	console.error(" ›   Error: Your app doesn't exist yet - you'll need to run 'npx devvit init'\n ›   before you can playtest your app.")
	process.exit(2)
} else {
	const { startEmulator } = await import(pathToFileURL(process.env.STAND_IN_EMULATOR).href)
	// Reddit's log loses a line now and then: here, the first time the last case's answer is said.
	const print = console.log
	let lost = how !== "a line lost"
	console.log = (...parts) => {
		if (!lost && String(parts[0]).includes('"what it gave back"')) return void (lost = true)
		print(...parts)
	}
	const emulator = await startEmulator({ root: process.cwd(), open: false })
	await emulator.ready
	console.log("\x1b[32m✓\x1b[39m Playtest ready")
	await emulator.emu.trigger("onAppInstall")
	await emulator.emu.advance(6_000)
	// The cron task, which on Reddit comes round each minute.
	setInterval(() => void emulator.emu.runTask("cron"), 500)
}
