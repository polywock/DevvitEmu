// `devvit-emu probe`: asks Reddit itself what a few calls come to, for when the question is whether something works
// there at all. A project writes a throwaway file of cases, and this makes a small app of them, runs it in the
// emulator, and when it's told to, uploads it in a playtest and reads what Reddit answered out of the log.
//
// The app is one of its own and never the project's, so nothing of the project's is replaced and none of its data is
// touched. Whose app and which subreddit is always for whoever runs it to say. There's no default for either.

import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { createInterface } from "node:readline/promises"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseEnv } from "node:util"
import type { Plugin } from "vite"
import { startEmulator } from "./emulator.ts"
import { readAppConfig } from "./installation.ts"
import { complain, counted, paint, say, type Json } from "./io.ts"
import { CASE_SECONDS, type ProbeRun } from "./probe-app.ts"
import { plainText, probeLines, wholeAnswers } from "./probe-log.ts"

/** What a case is handed: everything `@devvit/web/server` has, and two things of the probe's. */
export type ProbeGiven = typeof import("@devvit/web/server") & {
	/** A Redis key that's this case's own in this run, to put its keys under. */
	key: string
	/** Waits some seconds. A case has 25 in all, since Reddit gives a request 30. */
	wait(seconds: number): Promise<void>
}

/** A probe file's default export. */
export type Probe = {
	/** What `devvit.json` asks for, as an app's own would: `{ media: true }`. Redis and the Reddit API are asked for already. */
	permissions?: Record<string, unknown>
	/** Anything else for the probe's `devvit.json`: `{ settings: { … } }`, say. */
	devvitJson?: Record<string, unknown>
	/** The questions, by name. They run in order, one at a time, and what each gives back, or throws, is its answer. */
	cases: Record<string, (given: ProbeGiven) => unknown>
}

export type ProbeOptions = {
	/** The probe file. */
	file: string
	/** The project, when it isn't the current directory. */
	root?: string
	/** Asks Reddit as well as the emulator. */
	reddit?: boolean
	/** Uploads without asking first, for where there's nobody to ask. */
	yes?: boolean
	/** The app to upload it as, over `DEVVIT_EMU_PROBE_APP`. */
	app?: string
	/** The subreddit to run it on, over `DEVVIT_EMU_PROBE_SUBREDDIT`. */
	subreddit?: string
	/** How long to wait for Reddit, in seconds. */
	timeout?: number
}

/** What the probe is called, and where it is, while it's only the emulator that's asked. */
const HERE = { app: "emu-probe", subreddit: "emu_probe" }

const MEDIA: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav" }

/** A picture or a video that's imported is the whole of it, as a `data:` address, since that's all the server has with it on Reddit. */
const asData: Plugin = {
	name: "devvit-emu-probe-files",
	enforce: "pre",
	load(id) {
		const type = MEDIA[path.extname(id).slice(1).toLowerCase()]
		if (type) return `export default ${JSON.stringify(`data:${type};base64,${fs.readFileSync(id).toString("base64")}`)}`
	},
}

/** Bundles one file with everything it imports, as Reddit runs a server: one CommonJS file. */
async function bundle(entry: string, root: string, outDir: string, name: string): Promise<string> {
	const { build, version } = await import("vite")
	// All of it in one file, which Vite has said another way since 8.
	const inOne = Number(version.split(".")[0]) >= 8 ? { codeSplitting: false } : { inlineDynamicImports: true }
	await build({
		configFile: false,
		envFile: false,
		root,
		// What goes wrong is thrown, and this Vite's and that one's advice about the options isn't the project's to act on.
		logLevel: "silent",
		plugins: [asData],
		ssr: { noExternal: true },
		build: { ssr: entry, outDir, emptyOutDir: false, minify: false, rollupOptions: { output: { format: "cjs", entryFileNames: name, exports: "named", ...inOne } } },
	})
	return path.join(outDir, name)
}

/** What the project's Devvit has against a `devvit.json`, which is what it would refuse to upload it for. */
async function refusedFor(devvitJson: Json, root: string): Promise<string | undefined> {
	const load = async (specifier: string) => import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve(specifier)).href)
	let missing = false
	const { problem } = await readAppConfig(devvitJson, root, (specifier) => load(specifier).catch((error) => { missing = true; throw error }))
	// A Devvit whose reader isn't where it's looked for has nothing against it: the emulator says so, and carries on.
	return missing ? undefined : problem
}

/**
 * Makes the app, in `.devvit-emu/probe` in the project, where its imports find the project's packages. It's made again
 * each time, and the folder keeps itself out of git.
 */
async function makeApp(root: string, file: string, app: string): Promise<{ dir: string; names: string[]; run: string }> {
	const home = path.join(root, ".devvit-emu")
	const dir = path.join(home, "probe")
	fs.rmSync(dir, { recursive: true, force: true })
	fs.mkdirSync(path.join(dir, "dist/client"), { recursive: true })
	fs.writeFileSync(path.join(home, ".gitignore"), "*\n")
	const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text)

	// What it asks for has to be known before there's an app, so the file is bundled and read by itself first.
	const alone = await bundle(file, root, dir, "probe.cjs")
	const probe = createRequire(alone)(alone).default as Probe | undefined
	const names = Object.keys(probe?.cases ?? {})
	const notCases = names.filter((name) => typeof probe!.cases[name] !== "function")
	if (!names.length || notCases.length) throw new Error(`${path.relative(root, file)} ${notCases.length ? `has cases that aren't functions: ${notCases.join(", ")}` : "has no cases"}. Its default export is { cases: { "what's asked": async ({ reddit }) => … } }.`)

	const run: ProbeRun = { run: Date.now().toString(36), names }
	// In a checkout this is TypeScript, and in the package it's what was built from it. Vite takes either.
	const runner = fileURLToPath(new URL(`./probe-app${path.extname(fileURLToPath(import.meta.url))}`, import.meta.url))
	write("entry.js", `import * as devvit from "@devvit/web/server"\nimport probe from ${JSON.stringify(file)}\nimport { serveProbe } from ${JSON.stringify(runner)}\nserveProbe(devvit, probe, ${JSON.stringify(run)})\n`)
	write("dist/client/index.html", "<!doctype html><title>Probe</title><p>A post made by devvit-emu probe.</p>\n")
	write("package.json", `${JSON.stringify({ private: true, name: app, version: "0.0.0" }, null, "\t")}\n`)
	const extra = (probe!.devvitJson ?? {}) as Json
	const devvitJson = {
		post: { dir: "dist/client", entrypoints: { default: { inline: true, entry: "index.html" } } },
		...extra,
		name: app,
		server: { ...extra.server, dir: "dist/server", entry: "index.cjs" },
		// Asking for anything by name stops Devvit working out the rest, so what every probe needs is asked for too.
		permissions: { redis: true, reddit: true, ...extra.permissions, ...probe!.permissions },
		triggers: { ...extra.triggers, onAppInstall: "/internal/probe/arrived", onAppUpgrade: "/internal/probe/arrived" },
		scheduler: { ...extra.scheduler, tasks: { ...extra.scheduler?.tasks, case: { endpoint: "/internal/probe/case" }, cron: { endpoint: "/internal/probe/cron", cron: "* * * * *" } } },
	}
	const refused = await refusedFor(devvitJson, root)
	if (refused) throw new Error(`Devvit won't take what ${path.relative(root, file)} asks for: ${refused}`)
	write("devvit.json", `${JSON.stringify(devvitJson, null, "\t")}\n`)
	await bundle(path.join(dir, "entry.js"), dir, path.join(dir, "dist/server"), "index.cjs")
	return { dir, ...run }
}

/** Runs the app's cases in the emulator, each as the job it is on Reddit, and gives each one's answer. */
async function askEmulator(dir: string, names: string[], subreddit: string): Promise<Record<string, string>> {
	write(path.join(dir, "devvit-emu.config.mjs"), { server: "dist/server/index.cjs", subreddit, port: 5390, cron: false, latency: 0, installTrigger: false, keepServerMemory: true, users: [{ name: "probe_owner", moderator: true, owner: true }] })
	const emulator = await startEmulator({ root: dir, open: false })
	try {
		const { phase, error } = await emulator.ready
		if (phase === "error") throw new Error(`The probe didn't start in the emulator:\n${error}`)
		const answers: Record<string, string> = {}
		for (const [index, name] of names.entries()) answers[name] = ((await emulator.emu.runTask("case", { index, alone: true })) as { answer: string }).answer
		return answers
	} finally {
		await emulator.close()
	}
}
const write = (file: string, config: unknown) => fs.writeFileSync(file, `export default ${JSON.stringify(config)}\n`)

/** The project's own Devvit CLI, which is what uploads. */
function devvitCli(root: string): string {
	try {
		const found = createRequire(path.join(root, "package.json")).resolve("devvit/package.json")
		const { bin } = JSON.parse(fs.readFileSync(found, "utf8")) as { bin: string | Record<string, string> }
		return path.join(path.dirname(found), typeof bin === "string" ? bin : bin.devvit!)
	} catch {
		throw new Error(`Couldn't find Devvit's CLI in ${root}, which is what uploads the probe. Install it: npm install --save-dev devvit`)
	}
}

type Upload = { cli: string; env: NodeJS.ProcessEnv; app: string; subreddit: string }

/** Whose the probe is to be, and where, from what was asked and the environment. It says what's missing or can't be. */
function whereTo(root: string, options: ProbeOptions): Upload {
	const env: Record<string, string | undefined> = {}
	for (const name of [".env", ".env.local"]) {
		const file = path.join(root, name)
		if (fs.existsSync(file)) Object.assign(env, parseEnv(fs.readFileSync(file, "utf8")))
	}
	Object.assign(env, process.env)
	const app = (options.app ?? env.DEVVIT_EMU_PROBE_APP)?.trim().toLowerCase()
	const subreddit = (options.subreddit ?? env.DEVVIT_EMU_PROBE_SUBREDDIT)?.trim().replace(/^\/?r\//i, "")
	if (!app || !subreddit)
		throw new Error(
			[
				"To ask Reddit, the probe needs an app and a subreddit of yours. In .env, or as --app and --subreddit:",
				"  DEVVIT_EMU_PROBE_APP=<an app kept for this, and not this project's>",
				"  DEVVIT_EMU_PROBE_SUBREDDIT=<a test subreddit you moderate, under 200 members>",
				"Make the app once at https://developers.reddit.com/new, with any template: only its name is used.",
			].join("\n"),
		)
	const devvitJson = path.join(root, "devvit.json")
	const theirs = [fs.existsSync(devvitJson) ? (JSON.parse(fs.readFileSync(devvitJson, "utf8")) as Json).name : undefined, env.DEVVIT_APP_NAME]
	if (theirs.some((name) => String(name ?? "").trim().toLowerCase() === app)) throw new Error(`"${app}" is this project's own app, and uploading the probe as it would put the probe in its place. Name another in DEVVIT_EMU_PROBE_APP.`)
	// Devvit's CLI takes these two over its arguments and devvit.json, so the project's own must never reach it.
	return { cli: devvitCli(root), app, subreddit, env: { ...process.env, DEVVIT_APP_NAME: app, DEVVIT_SUBREDDIT: subreddit } }
}

/** Says what's about to happen on Reddit, as whom, and has it agreed to. */
async function agreed(to: Upload, dir: string, names: string[], yes: boolean | undefined): Promise<boolean> {
	const asked = spawnSync(process.execPath, [to.cli, "whoami"], { cwd: dir, env: to.env, encoding: "utf8", timeout: 30_000 })
	const account = /u\/([\w-]+)/.exec(plainText(asked.stdout ?? ""))?.[1]
	if (!account) throw new Error(`Devvit's CLI isn't logged in. Run "npx devvit login", then this again.`)
	console.log(`\nThis uploads the probe to Reddit, and what its cases do there is done for real:\n  as         u/${account}\n  app        ${to.app}, whose playtest it replaces\n  subreddit  r/${to.subreddit}\n  cases      ${names.join("\n             ")}\n`)
	if (yes) return true
	if (!process.stdin.isTTY) throw new Error("Nothing was uploaded. There's nobody here to ask: once whoever's account it is has agreed to the above, run this again with --yes.")
	const ask = createInterface({ input: process.stdin, output: process.stdout })
	try {
		return /^y(es)?$/i.test((await ask.question("Go ahead? [y/N] ")).trim())
	} finally {
		ask.close()
	}
}

/** Uploads the app in a playtest, waits for its cases to be answered, stops the playtest, and gives the answers. */
function askReddit(to: Upload, dir: string, { run, names }: ProbeRun, seconds: number): Promise<Record<string, string>> {
	const logFile = path.join(dir, "playtest.log")
	const log = fs.createWriteStream(logFile)
	const where = `What the playtest said is in ${logFile}.`
	// In a group of its own, so that stopping it stops whatever it started too.
	const group = process.platform !== "win32"
	const playtest = spawn(process.execPath, [to.cli, "playtest", to.subreddit], { cwd: dir, env: to.env, detached: group, stdio: ["ignore", "pipe", "pipe"] })
	const stop = () => {
		try {
			if (group && playtest.pid) process.kill(-playtest.pid, "SIGTERM")
			else playtest.kill()
		} catch {
			// It had already stopped.
		}
	}
	// Interrupted, this stops at once, and the playtest with it, which would otherwise go on by itself.
	const interrupted = () => process.exit(130)
	process.on("exit", stop)
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, interrupted)

	return new Promise<Record<string, string>>((resolve, reject) => {
		let output = ""
		let told = ""
		let refusals = 0
		const tell = (text: string) => void (text !== told && say((told = text)))
		const deadline = setTimeout(() => reject(new Error(`Reddit hadn't answered every case in ${seconds} seconds${answered() ? `, only ${answered()} of ${names.length}` : ""}. ${where}`)), seconds * 1000)
		const answered = () => Object.keys(wholeAnswers(probeLines(output), run)).length
		const heard = (chunk: Buffer) => {
			log.write(chunk)
			output += chunk.toString()
			const lines = probeLines(output).filter((line) => line.data.run === run)
			const answers = wholeAnswers(lines, run)
			const count = Object.keys(answers).length
			if (count === names.length) {
				clearTimeout(deadline)
				return resolve(answers)
			}
			const plain = plainText(output)
			if (count) tell(`Reddit has answered ${count} of ${names.length}.`)
			else if (lines.length) tell("Reddit is running the cases.")
			else if (/Playtest ready|✓ v\d/.test(plain)) tell("Uploaded. Waiting for Reddit to run the cases.")
			// Reddit refuses an upload now and then. The server written again has the playtest send it again.
			const refused = plain.match(/Something went wrong/g)?.length ?? 0
			if (refused <= refusals) return
			refusals = refused
			if (refused > 3) return reject(new Error(`Reddit refused the upload four times: ${/Something went wrong[^\n]*/.exec(plain)?.[0]}\n${where}`))
			tell(`Reddit refused the upload (${refused}). Sending it again.`)
			const now = new Date()
			fs.utimesSync(path.join(dir, "dist/server/index.cjs"), now, now)
		}
		playtest.stdout.on("data", heard)
		playtest.stderr.on("data", heard)
		playtest.on("error", reject)
		playtest.on("close", (code) => {
			const why = /(?:Error: |›\s+)([^\n]+)/.exec(plainText(output))?.[1]
			const noApp = /app doesn't exist yet/.test(plainText(output)) ? `\nThere's no app called "${to.app}". Make it once at https://developers.reddit.com/new, with any template.` : ""
			reject(new Error(`The playtest stopped by itself (${code})${why ? `: ${why}` : "."}${noApp}\n${where}`))
		})
	}).finally(() => {
		playtest.removeAllListeners("close")
		process.off("exit", stop)
		for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.off(signal, interrupted)
		stop()
		log.end()
	})
}

/** An answer as it's read in a terminal: JSON spread over lines where it's long. */
function readable(answer: string, indent: string): string {
	if (answer.length < 90 || answer.startsWith("THROWS")) return answer
	try {
		return JSON.stringify(JSON.parse(answer), null, 2).replaceAll("\n", `\n${indent}`)
	} catch {
		return answer
	}
}

export type ProbeAnswers = { emulator: Record<string, string>; reddit: Record<string, string> | undefined }

/** Runs a probe file, says what came back, and gives it. Nothing goes to Reddit unless `reddit` says so and it's agreed to. */
export async function runProbe(options: ProbeOptions): Promise<ProbeAnswers> {
	const root = path.resolve(options.root ?? process.cwd())
	const file = path.resolve(root, options.file)
	if (!fs.existsSync(file)) throw new Error(`No probe file at ${file}.`)
	// Asked first, so that what's missing is said before anything is made.
	const to = options.reddit ? whereTo(root, options) : undefined
	const { dir, names, run } = await makeApp(root, file, to?.app ?? HERE.app)
	const emulator = await askEmulator(dir, names, to?.subreddit ?? HERE.subreddit)

	const print = (reddit?: Record<string, string>) => {
		for (const name of names) {
			console.log(`\n${paint(1, name)}\n  emulator  ${readable(emulator[name]!, "            ")}`)
			if (reddit) console.log(`  Reddit    ${readable(reddit[name]!, "            ")}`)
		}
		console.log("")
	}
	if (!to) {
		print()
		say(`That's the emulator's word for it. Add --reddit to ask Reddit too.`)
		return { emulator, reddit: undefined }
	}
	if (!(await agreed(to, dir, names, options.yes))) {
		print()
		say("Nothing was uploaded, so that's only the emulator's word for it.")
		return { emulator, reddit: undefined }
	}
	// The cases can take as long as they're allowed, on top of the upload and the minute Reddit may take to start them.
	const seconds = options.timeout ?? 300 + names.length * (CASE_SECONDS + 5)
	say(`Uploading ${counted(names.length, "case")} to r/${to.subreddit} as ${to.app}, which takes a minute or two.`)
	const reddit = await askReddit(to, dir, { run, names }, seconds)
	print(reddit)
	say(`Whatever the cases made is still on r/${to.subreddit}, and so is the probe. To take it off: npx devvit uninstall ${to.subreddit} ${to.app}`)
	return { emulator, reddit }
}

const HELP = `devvit-emu probe: asks Reddit itself what a few calls come to

  devvit-emu probe <file> [options]

The file's default export is { permissions, cases }. Each case is a function that's handed what
@devvit/web/server has, and what it gives back is its answer.

  --reddit            Ask Reddit too. Without it only the emulator is asked, and nothing is uploaded.
  --app <name>        The app to upload it as (or DEVVIT_EMU_PROBE_APP in .env). Never the project's own.
  --subreddit <name>  The test subreddit to run it on (or DEVVIT_EMU_PROBE_SUBREDDIT).
  --yes               Upload without asking first.
  --timeout <n>       Seconds to wait for Reddit.
  --root <dir>        The project, when it isn't the current directory.
  -h, --help          This.
`

/** `devvit-emu probe …`, from the command line. */
export async function probeMain(args: string[]): Promise<void> {
	const options: ProbeOptions = { file: "" }
	try {
		for (let i = 0; i < args.length; i++) {
			const arg = args[i]!
			const value = () => {
				const next = args[++i]
				if (next === undefined) throw new Error(`${arg} needs a value`)
				return next
			}
			if (arg === "-h" || arg === "--help") return void console.log(HELP)
			else if (arg === "--reddit") options.reddit = true
			else if (arg === "--yes") options.yes = true
			else if (arg === "--app") options.app = value()
			else if (arg === "--subreddit") options.subreddit = value()
			else if (arg === "--timeout") options.timeout = Number(value())
			else if (arg === "--root") options.root = value()
			else if (arg.startsWith("-") || options.file) throw new Error(`Unknown option ${arg}\n\n${HELP}`)
			else options.file = arg
		}
		if (!options.file) throw new Error(`Say which file has the cases.\n\n${HELP}`)
		await runProbe(options)
		process.exit(0)
	} catch (error) {
		complain((error as Error).message)
		process.exit(1)
	}
}
