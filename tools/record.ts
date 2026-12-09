import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { arriving, every, setup, suites, type Places } from "../test/cases/index.ts"

/**
 * Records what Reddit answers. It uploads the probe app (probe/) in a playtest, waits for Reddit to run every suite of
 * cases in test/cases, and writes what came back to test/fixtures/on-reddit, a file to a suite, which the tests hold
 * the emulator to.
 *
 *   node tools/record.ts                  upload, wait, and write the records
 *   node tools/record.ts --from <log>     only turn a playtest's log, kept from before, into the records
 *   node tools/record.ts --page           only upload the probe, with its suites left alone, for someone to press
 *                                         RUN TEST on its post
 *   node tools/record.ts --pasted <file>  write the records from what the probe's post showed and someone copied:
 *                                         the `page` suite is only ever recorded this way, since it runs in a browser
 *   node tools/record.ts --across         record the `across` suite alone, which asks what crosses from one subreddit
 *                                         to another. The probe is put on a second subreddit first
 *                                         (DEVVIT_OTHER_SUBREDDIT in probe/.env), where it lays out a post and a wiki
 *                                         page, and then on the first, built knowing what was laid out
 *   node tools/record.ts --setup          record the suites that change how a subreddit is set up: its settings,
 *                                         its widgets and its modmail. The probe is put on a subreddit that was
 *                                         given to be changed (PROBE_THROWAWAY_SUBREDDIT in probe/.env), and runs
 *                                         only those, only there. --mend '{"allowedPostType":"any"}' first makes
 *                                         right what a recording that went wrong left
 *   node tools/record.ts --blob           record the `blob` suite alone: the probe is uploaded asking for blob
 *                                         storage (`"blob": true`), which Reddit has to let an app have, and asks
 *                                         what it's answered
 *   node tools/record.ts --external       the same for the `external` suite: the probe is uploaded naming an
 *                                         external endpoint under `server.externalEndpoints`
 *   node tools/record.ts --unasked        the same for the `unasked` suite: the probe is uploaded with no post, no
 *                                         menu and only `"reddit": true`, so asking for no Redis, and uses it
 *   node tools/record.ts --only <suite>   record one of the usual suites alone, which the probe runs as it arrives,
 *                                         leaving the others' records as they are
 *   node tools/record.ts --payments       only upload the probe with something to sell (probe/payments.json), to the
 *                                         subreddit given to be changed, with its suites left alone, for someone to
 *                                         buy from its post. What they copy is recorded with --pasted
 *
 * Options: --timeout <seconds> (600). With --pasted: --client <words> says which of Reddit's clients the page was
 * in ("Chrome on Reddit's site"), and --as <name> writes the record under another name (page-android), for a client
 * that gets a record of its own.
 */
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const probe = path.join(repo, "probe")
const args = process.argv.slice(2)
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const fixture = (suite: string) => path.join(repo, "test/fixtures/on-reddit", `${suite}.json`)
const fail = (text: string): never => {
	console.error(`\n${text}`)
	process.exit(1)
}

type Run = { run: string; appVersion: string | undefined; answers: Record<string, string> }

/**
 * The newest run of each suite in a playtest's output that got to its end. The probe writes `@@PROBE-BEGIN`, then a
 * `@@PROBE` line for each case, or several for a long answer, then `@@PROBE-END`, each followed by JSON. `since` leaves out anything Reddit ran
 * before then.
 */
function finishedRuns(output: string, since = 0, version?: string): { found: Record<string, Run>; short: string[] } {
	// A terminal's colours and spinners are in there too.
	const text = output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
	const lines = [...text.matchAll(/@@PROBE(-BEGIN|-END|-FAILED|-DONE)? (\{.*\})/g)].map((match) => ({ kind: match[1] ?? "", data: JSON.parse(match[2]!) as Record<string, any> }))
	const failed = lines.find((line) => line.kind === "-FAILED")
	if (failed) throw new Error(`The ${failed.data.suite} suite failed on Reddit: ${failed.data.error}`)
	const found: Record<string, Run> = {}
	// Lines don't always arrive in the order they were written, so an END can come before the last of its answers.
	const short: string[] = []
	// A run is named for the moment it began. Reddit's log still has the last few minutes of whatever version was
	// there before, and that one may still be running, so with a version it's only that version's runs.
	const began = (run: string) => lines.find((line) => line.kind === "-BEGIN" && line.data.run === run)?.data.appVersion as string | undefined
	const ours = (line: (typeof lines)[number]) => line.kind === "-END" && parseInt(line.data.run, 36) >= since && (!version || began(line.data.run) === version)
	for (const ended of lines.filter(ours)) {
		const { run, cases, suite } = ended.data
		// A long answer comes in pieces, a line each, and is whole only when every piece is there.
		const pieces: Record<string, string[]> = {}
		for (const line of lines) if (line.kind === "" && line.data.run === run) ((pieces[line.data.name] ??= [])[(line.data.piece ?? 1) - 1] = line.data.answer)
		const whole = (name: string) => lines.some((line) => line.kind === "" && line.data.run === run && line.data.name === name && pieces[name]!.filter((piece) => piece !== undefined).length === (line.data.of ?? 1))
		const answers = Object.fromEntries(Object.keys(pieces).filter(whole).map((name) => [name, pieces[name]!.join("")]))
		if (Object.keys(answers).length !== cases) {
			short.push(`The log has ${Object.keys(answers).length} of the ${suite} run's ${cases} answers whole.`)
			continue
		}
		found[suite] = { run, appVersion: began(run), answers }
	}
	return { found, short: short.filter((_said, index) => !found[lines.filter(ours)[index]?.data.suite]) }
}

/** Writes a suite's record, and says what's different from the one that was there. `as` names the record when it isn't the suite's own. */
function write(suite: string, found: Run, devvit: string, as = suite, client?: string): void {
	const out = fixture(as)
	// Reddit lets an app do only so much in a while, and a run on the heels of another meets that instead of an
	// answer. What it says then is nothing to hold the emulator to, so the record is left as it was.
	const limited = every[suite]?.measuresLimits ? [] : Object.entries(found.answers).filter(([, answer]) => /RESOURCE_EXHAUSTED: Rate limit exceeded|RatelimitError/.test(answer))
	if (limited.length) {
		console.log(`\n${suite}: NOT written. Reddit was holding the app back for doing too much, in ${limited.length} of its cases (${limited[0]![0]}, …).`)
		console.log("  Leave it a few minutes with nothing running, on Reddit or here, and record again.")
		process.exitCode = 1
		return
	}
	// The triggers suite reads what Reddit sent about the scenes. Where a scene wasn't played, Reddit held the scenes
	// back too, and there was nothing to read: what it says then is the run's, not Reddit's.
	const unplayed = Object.entries(found.answers).filter(([, answer]) => answer === JSON.stringify("the scene wasn't played"))
	if (unplayed.length) {
		console.log(`\n${suite}: NOT written. ${unplayed.length} of its scenes weren't played (${unplayed[0]![0]}, …), so there was nothing to read.`)
		console.log("  The scenes suite didn't get through: leave it a few minutes with nothing running, and record again.")
		process.exitCode = 1
		return
	}
	const cases = every[suite]?.cases ?? {}
	const before: Record<string, string> | undefined = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")).answers : undefined
	// A case that says it wasn't asked, for want of somewhere to ask it, keeps the answer the record had from someone who could.
	const kept = (name: string) => (found.answers[name]!.startsWith('"(not asked') && before?.[name] && !before[name]!.startsWith('"(not asked') ? before[name]! : found.answers[name]!)
	const passedOver = Object.keys(found.answers).filter((name) => kept(name) !== found.answers[name])
	// In the order the cases are written, so the file reads beside them. Anything the list no longer has goes last.
	const answers = Object.fromEntries([...Object.keys(cases), ...Object.keys(found.answers)].filter((name) => name in found.answers).map((name) => [name, kept(name)]))
	const record = {
		about:
			suite === "page"
				? "What the probe's page found on Reddit: each check in probe/src/client/page-cases.js, run by someone pressing a button on the probe's post and copying what it showed. `node tools/record.ts --pasted` writes this file."
				: suite === "payments"
					? "What Reddit answered when somebody bought from the probe: each button of the row on its post that starts “Buy:” (probe/src/client/payments.js), pressed by hand with the sheet a playtest shows answered Test success, Test failure or closed, and what the page and the server knew afterwards. `node tools/record.ts --payments` uploads the probe with something to sell, and `--pasted` writes this file."
				: `What Reddit answered for each case in test/cases, in the ${suite} suite, run from the probe app in a playtest. \`${suite === "across" ? "node tools/record.ts --across" : suite === "blob" || suite === "external" ? `node tools/record.ts --${suite}` : "npm run record"}\` writes this file.`,
		// Which of Reddit's clients a page was in, since they don't all answer alike.
		...(client ? { client } : {}),
		recorded: new Date().toISOString().slice(0, 10),
		devvit,
		appVersion: found.appVersion,
		answers,
	}
	fs.mkdirSync(path.dirname(out), { recursive: true })
	fs.writeFileSync(out, `${JSON.stringify(record, null, "\t")}\n`)
	console.log(`\n${suite}: ${Object.keys(answers).length} answers from Reddit (app ${found.appVersion}, Devvit ${devvit}) written to ${path.relative(repo, out)}`)
	if (passedOver.length) console.log(`  not asked this time, and left as they were: ${passedOver.join(", ")}`)
	if (!before) return void Object.entries(answers).forEach(([name, answer]) => console.log(`  ${name}\n      ${answer}`))
	const changed = Object.keys(answers).filter((name) => name in before && before[name] !== answers[name])
	const added = Object.keys(answers).filter((name) => !(name in before))
	const gone = Object.keys(before).filter((name) => !(name in answers))
	if (!changed.length && !added.length && !gone.length) return console.log("  Reddit answers every case as it did in the last record.")
	for (const name of changed) console.log(`  changed  ${name}\n      was ${before[name]}\n      now ${answers[name]}`)
	for (const name of added) console.log(`  new      ${name}: ${answers[name]}`)
	for (const name of gone) console.log(`  gone     ${name}`)
	const missing = Object.keys(cases).filter((name) => !(name in answers))
	if (missing.length) console.log(`  not answered: ${missing.join(", ")}`)
}

const pasted = flag("--pasted")
if (pasted) {
	const { reports } = JSON.parse(fs.readFileSync(pasted, "utf8")) as { reports: Record<string, { appVersion?: string; answers: Record<string, string> } | null> }
	const version = fs.existsSync(path.join(probe, "node_modules/@devvit/web/package.json")) ? (JSON.parse(fs.readFileSync(path.join(probe, "node_modules/@devvit/web/package.json"), "utf8")).version as string) : "unknown"
	for (const [suite, report] of Object.entries(reports)) {
		if (!report) continue
		const as = flag("--as") ?? suite
		// A quick run of the page's checks passes over the slow ones, and those keep the answer the record had.
		const before: { answers?: Record<string, string>; client?: string } = fs.existsSync(fixture(as)) ? JSON.parse(fs.readFileSync(fixture(as), "utf8")) : {}
		const had = before.answers ?? {}
		const passedOver = Object.keys(report.answers).filter((name) => report.answers[name] === "(not asked)")
		const answers = Object.fromEntries(Object.entries(report.answers).flatMap(([name, answer]) => (answer !== "(not asked)" ? [[name, answer]] : name in had ? [[name, had[name]!]] : [])))
		write(suite, { run: "pasted", appVersion: report.appVersion, answers }, flag("--devvit") ?? version, as, flag("--client") ?? before.client)
		if (passedOver.length) console.log(`  not asked this time, and left as ${passedOver.every((name) => name in had) ? "they were" : "they were where there was an answer"}: ${passedOver.join(", ")}`)
	}
	process.exit(0)
}

const from = flag("--from")
if (from) {
	const { found, short } = finishedRuns(fs.readFileSync(from, "utf8"))
	for (const said of short) console.error(`${said} Those lines were lost.`)
	if (!Object.keys(found).length) fail("No run in that log got to its end with all of its answers.")
	for (const [suite, run] of Object.entries(found)) write(suite, run, flag("--devvit") ?? "unknown")
	process.exit(0)
}

// The probe is uploaded as an app of the recorder's own, to a subreddit of theirs, and both are named in probe/.env.
const envFile = path.join(probe, ".env")
const named = Object.fromEntries(
	(fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "")
		.split("\n")
		.map((line) => /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line))
		.filter((match) => match?.[2])
		.map((match) => [match![1]!, match![2]!]),
)
if (!named.DEVVIT_APP_NAME || !named.DEVVIT_SUBREDDIT) fail("probe/.env has to name an app and a subreddit of yours. Copy probe/.env.example to probe/.env and fill both in.")

const pageOnly = args.includes("--page")
const acrossOnly = args.includes("--across")
const setupOnly = args.includes("--setup")
const paymentsOnly = args.includes("--payments")
/** What the probe is uploaded asking for that Reddit has to let an app have, where that's what's asked: its suite's name. */
const granted = args.includes("--blob") ? "blob" : args.includes("--external") ? "external" : args.includes("--unasked") ? "unasked" : undefined
const only = flag("--only")
if (only && !(only in suites)) fail(`--only takes one of the usual suites: ${Object.keys(suites).join(", ")}. The others have flags of their own.`)
if (paymentsOnly && !named.PROBE_THROWAWAY_SUBREDDIT) fail("To ask about payments, probe/.env has to name a subreddit nobody uses as PROBE_THROWAWAY_SUBREDDIT. probe/.env.example says what it's for.")
if (setupOnly && !named.PROBE_THROWAWAY_SUBREDDIT) fail("To record what changes a subreddit, probe/.env has to name one that may be changed as PROBE_THROWAWAY_SUBREDDIT. probe/.env.example says what it's for.")
// Where the probe is uploaded: the usual subreddit, or the one that was given to be changed.
const target = setupOnly || paymentsOnly ? named.PROBE_THROWAWAY_SUBREDDIT! : named.DEVVIT_SUBREDDIT!
// Either way of having someone press buttons on the probe's post, with nothing running by itself.
const byHand = pageOnly || paymentsOnly
if (acrossOnly && !named.DEVVIT_OTHER_SUBREDDIT) fail("To record across subreddits, probe/.env has to name a second subreddit of yours as DEVVIT_OTHER_SUBREDDIT. probe/.env.example says what it's for.")

// The last suite of a run uses up the minute's allowance of jobs, on purpose. A run begun inside that minute can't
// start its first suite, and Reddit can't set up the probe's cron task either, so it's waited out.
const stamp = path.join(probe, ".recorded")
const sinceLast = fs.existsSync(stamp) ? Date.now() - fs.statSync(stamp).mtimeMs : Infinity
if (sinceLast < 90_000 && !byHand) {
	const seconds = Math.ceil((90_000 - sinceLast) / 1000)
	console.log(`The last recording used up the minute's allowance of jobs. Waiting ${seconds} seconds for it to come back.`)
	await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
}

// What the probe is built knowing: to leave the suites alone, when it's only the page that's wanted, or where its
// second subreddit is and what's laid out there, when it's what crosses between them that's asked.
const built: Record<string, string> = byHand ? { PROBE_QUIET: "true" } : {}
// The probe's devvit.json with what it sells written in, which is what's uploaded when payments are asked about.
// It's only then that it sells anything: an app with products is another kind of app to Reddit.
const selling = path.join(probe, "devvit.payments.json")
if (paymentsOnly) {
	// payments.json also says where the pictures of what's sold are, which is devvit.json's to say, beside `payments`.
	const { media, ...payments } = JSON.parse(fs.readFileSync(path.join(probe, "payments.json"), "utf8"))
	fs.writeFileSync(selling, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(probe, "devvit.json"), "utf8")), media, payments }, null, "\t")}\n`)
}
// The probe's devvit.json asking for what Reddit has to let an app have, which is what's uploaded when that's asked
// about: blob storage, or an external endpoint. Asking for a permission by name means asking for Redis and the
// Reddit API by name too, which Devvit otherwise works out.
const asking = path.join(probe, `devvit.${granted}.json`)
if (granted) {
	const usual = JSON.parse(fs.readFileSync(path.join(probe, "devvit.json"), "utf8"))
	// Asking for less: no post and no menu, which have Devvit ask for Redis by itself, and only the Reddit API by name.
	const { post: _post, menu: _menu, ...unposted } = usual
	const changed =
		granted === "blob"
			? { ...usual, permissions: { blob: true, redis: true, reddit: true } }
			: granted === "unasked"
				? { ...unposted, permissions: { reddit: true } }
				: { ...usual, server: { ...usual.server, externalEndpoints: { probe: { endpoint: "/external/probe" } } } }
	fs.writeFileSync(asking, `${JSON.stringify(changed, null, "\t")}\n`)
	built.PROBE_GRANTED = JSON.stringify(granted)
}
if (only) built.PROBE_ONLY = JSON.stringify(only)
// Somebody else's post that they've since deleted, if the recorder has one to ask about.
if (named.PROBE_DELETED_POST) built.PROBE_DELETED = JSON.stringify(named.PROBE_DELETED_POST)
// An account somebody made, posted and commented with once, and deleted, if the recorder has one to ask about.
if (named.PROBE_DELETED_ACCOUNT)
	built.PROBE_DELETED_ACCOUNT = JSON.stringify({ name: named.PROBE_DELETED_ACCOUNT, post: named.PROBE_DELETED_ACCOUNT_POST ?? "", comment: named.PROBE_DELETED_ACCOUNT_COMMENT ?? "" })
// An account Reddit has banned, if the recorder has the name of one.
if (named.PROBE_BANNED_ACCOUNT) built.PROBE_BANNED_ACCOUNT = JSON.stringify(named.PROBE_BANNED_ACCOUNT)
// An account said to be shadowbanned, and a post of theirs if the recorder has one.
if (named.PROBE_SHADOWBANNED_ACCOUNT)
	built.PROBE_SHADOWBANNED_ACCOUNT = JSON.stringify({ name: named.PROBE_SHADOWBANNED_ACCOUNT, ...(named.PROBE_SHADOWBANNED_POST ? { post: named.PROBE_SHADOWBANNED_POST } : {}) })
// With --mend, a setting or two to make right before anything is read: what a recording that went wrong left.
if (setupOnly) built.PROBE_SETUP = JSON.stringify({ subreddit: target, ...(flag("--mend") ? { mend: JSON.parse(flag("--mend")!) } : {}) })
const inProbe = (command: string, commandArgs: string[]) => {
	if (spawnSync(command, commandArgs, { cwd: probe, stdio: "inherit", env: { ...process.env, ...built } }).status !== 0) fail(`"${command} ${commandArgs.join(" ")}" failed in probe/.`)
}
if (!fs.existsSync(path.join(probe, "node_modules/.bin/devvit"))) inProbe("npm", ["install", "--no-audit", "--no-fund"])
const devvit = JSON.parse(fs.readFileSync(path.join(probe, "node_modules/@devvit/web/package.json"), "utf8")).version as string

/**
 * Puts the probe on the second subreddit, in a playtest of its own, and waits for it to say what it laid out there.
 * It stays installed when the playtest stops, which is all that's wanted of it: the asking is done from the first.
 */
async function layOutTheOther(other: string, elsewhere: string, lent: string | undefined): Promise<Places> {
	// The build is told which recording it's for and says so with what it lays out, so that a line from a version
	// that was there before, about a post that may since have gone, isn't taken for this one's.
	const run = Date.now().toString(36)
	built.PROBE_ACROSS = JSON.stringify({ other, elsewhere, run })
	inProbe("npm", ["run", "build"])
	console.log(`Putting the probe on r/${other} as ${named.DEVVIT_APP_NAME}, to lay out a post and a wiki page there.`)
	const log = fs.createWriteStream(path.join(probe, "playtest-other.log"))
	const playtest = spawn("npx", ["devvit", "playtest", other], { cwd: probe, env: { ...process.env, ...named, DEVVIT_SUBREDDIT: other, ...built }, detached: true, stdio: ["ignore", "pipe", "pipe"] })
	const stop = () => {
		try {
			process.kill(-playtest.pid!, "SIGTERM")
		} catch {
			// It had already stopped.
		}
	}
	const interrupted = () => (stop(), process.exit(130))
	process.on("SIGINT", interrupted)
	const seconds = Number(flag("--timeout")) || 420
	try {
		return await new Promise<Places>((resolve, reject) => {
			let output = ""
			const deadline = setTimeout(() => reject(new Error(`r/${other} said nothing of what it laid out in ${seconds} seconds. What the playtest said is in probe/playtest-other.log.`)), seconds * 1000)
			const heard = (chunk: Buffer) => {
				log.write(chunk)
				output += chunk.toString()
				const laid = [...output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").matchAll(/@@PROBE-LAID (\{.*\})/g)].flatMap((match) => {
					try {
						return [JSON.parse(match[1]!) as Places & { run?: string }]
					} catch {
						// A line that came in two halves. The probe says it again every minute.
						return []
					}
				})
				const { run: _whose, ...places } = laid.findLast((said) => said.run === run) ?? {}
				if (!("post" in places)) return
				clearTimeout(deadline)
				resolve({ ...(places as Places), elsewhere, ...(lent ? { lent } : {}) })
			}
			playtest.stdout.on("data", heard)
			playtest.stderr.on("data", heard)
			playtest.on("exit", (code) => reject(new Error(`The playtest on r/${other} stopped by itself (${code}). What it said is in probe/playtest-other.log. If it asked to log in, run "npx devvit login" in probe/.`)))
		})
	} catch (error) {
		stop()
		return fail((error as Error).message)
	} finally {
		playtest.removeAllListeners("exit")
		stop()
		log.end()
		process.off("SIGINT", interrupted)
		// A moment for it to let go of the app before the next playtest takes it up.
		await new Promise((resolve) => setTimeout(resolve, 3000))
	}
}

if (acrossOnly) {
	const laid = await layOutTheOther(named.DEVVIT_OTHER_SUBREDDIT!, named.PROBE_ELSEWHERE ?? "Devvit", named.PROBE_LENT_SUBREDDIT)
	console.log(`r/${laid.other} is laid out: its post is ${laid.post}, its wiki page ${laid.page === "laid out" ? "is there" : `was refused (${laid.page})`}, and it's ${laid.type}.`)
	console.log(laid.lent ? `r/${laid.lent} is lent to be written to: the probe will try a wiki page, a post and a comment there, and take down what it's let make.` : "No subreddit is lent to be written to (PROBE_LENT_SUBREDDIT), so writing where the app isn't installed isn't asked.")
	built.PROBE_ACROSS = JSON.stringify(laid)
}
// So there's a server to upload from the start. The playtest keeps it built from then on.
inProbe("npm", ["run", "build"])

// A new version runs the arriving ones in its upgrade trigger, and then the rest.
const wanted = acrossOnly ? ["across"] : setupOnly ? Object.keys(setup) : granted ? [granted] : only ? [only] : [...Object.keys(arriving), ...Object.keys(suites)]
const waits = wanted.reduce((sum, name) => sum + (every[name]!.waitFirst ?? 0), 0)
console.log(`Uploading the probe as ${named.DEVVIT_APP_NAME} to r/${target}, with Devvit ${devvit}.`)
if (acrossOnly) console.log("Reddit runs the across suite when it arrives, which takes half a minute or so.")
else if (granted) console.log(`The probe asks for ${granted === "blob" ? "blob storage" : granted === "external" ? "an external endpoint" : "no Redis, with no post or menu"}, and Reddit runs the ${granted} suite when it arrives.`)
else if (only) console.log(`Reddit runs the ${only} suite when it arrives, and no other.`)
else if (setupOnly) console.log(`Reddit runs the suites that change r/${target} when it arrives: ${wanted.join(", ")}. Each puts back what it changed.`)
else if (!byHand) console.log(`Reddit runs the suites when it arrives: ${wanted.join(", ")}. They take a couple of minutes, ${waits} seconds of it waiting.`)
const started = Date.now()
const seconds = Number(flag("--timeout")) || 600
const log = fs.createWriteStream(path.join(probe, "playtest.log"))
// In a group of its own, so stopping it stops the build it started too.
const playtest = spawn("npx", ["devvit", "playtest", ...(setupOnly || paymentsOnly ? [target] : []), ...(paymentsOnly ? ["--config", path.basename(selling)] : []), ...(granted ? ["--config", path.basename(asking)] : [])], { cwd: probe, env: { ...process.env, ...named, DEVVIT_SUBREDDIT: target, ...built }, detached: true, stdio: ["ignore", "pipe", "pipe"] })
const stop = () => {
	try {
		process.kill(-playtest.pid!, "SIGTERM")
	} catch {
		// It had already stopped.
	}
}
process.on("SIGINT", () => (stop(), process.exit(130)))

let output = ""
let upAt = 0
let shortSince = 0
let refusals = 0
let told = ""
const tell = (text: string) => {
	if (text !== told) console.log((told = text))
}
const finish = (code: number, text?: string) => {
	clearTimeout(deadline)
	stop()
	log.end()
	// When the run ended, whichever way: the next one counts from here.
	// The suite that reaches across starts no jobs to speak of, and leaves the allowance as it found it.
	if (!byHand && !acrossOnly && !setupOnly && !granted && !only) fs.writeFileSync(stamp, "")
	if (text) fail(text)
	process.exit(code)
}
const deadline = setTimeout(() => finish(1, `Nothing came back in ${seconds} seconds. What the playtest said is in probe/playtest.log.`), seconds * 1000)

const heard = (chunk: Buffer) => {
	log.write(chunk)
	output += chunk.toString()
	if (byHand) {
		// Up, and a moment for Reddit to put it on the subreddit. The rest is someone's to do.
		const version = /Version: (v[\d.]+)|✓ (v[\d.]+) /.exec(output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ""))
		if (!version || upAt) return
		upAt = Date.now()
		if (paymentsOnly)
			return void setTimeout(() => {
				console.log(`\nThe probe is on r/${target} as ${version[1] ?? version[2]}, with six things to sell and its suites left alone.`)
				console.log("Open its post there (the subreddit's menu has Launch post) and reload it. Under the answers there's a row that starts “Buy:”.")
				console.log("Press each button in turn and answer Reddit's sheet as the button's tooltip says: Test success for most, the X for “called off”, Test failure for “test failure”.")
				console.log("Nothing is paid: a playtest's purchases are in Reddit's sandbox. Press “server” last, then Copy all, and save what was copied to a file.")
				console.log("Then: node tools/record.ts --pasted <the file you saved it in>")
				finish(0)
			}, 4000)
		return void setTimeout(() => {
			console.log(`\nThe probe is on r/${named.DEVVIT_SUBREDDIT} as ${version[1] ?? version[2]}, with its suites left alone.`)
			console.log("Open its post there (the subreddit's menu has Launch post), reload it, press RUN TEST, and copy what it shows.")
			console.log("Then: node tools/record.ts --pasted <the file you saved it in>")
			finish(0)
		}, 4000)
	}
	if (refusedTheUpload()) return
	let found: Record<string, Run>
	try {
		// The version this upload was given, once the playtest has said it. Until then there's nothing of this
		// upload's to read, whatever of the last one's is going by.
		const said = /Version: v([\d.]+)|✓ v([\d.]+) /.exec(output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ""))
		const uploaded = said?.[1] ?? said?.[2]
		// A minute's allowance, for a clock on Reddit that isn't quite this one.
		const read = uploaded ? finishedRuns(output, started - 60_000, uploaded) : { found: {}, short: [] }
		found = read.found
		// A suite that has ended with answers still to come is given a while for them, and no longer.
		if (!read.short.length) shortSince = 0
		else if (!shortSince) shortSince = Date.now()
		else if (Date.now() - shortSince > 30_000) return finish(1, `${read.short.join(" ")} Some lines were lost on the way. Run it again, or press RUN TEST on the probe's post and copy what it shows.`)
	} catch (error) {
		return finish(1, (error as Error).message)
	}
	const done = wanted.filter((name) => found[name])
	// The arriving suites run as the upgrade trigger comes, before the rest, or not at all if it never comes: once the
	// rest are done, they're not waited for.
	const needed = wanted.filter((name) => !(name in arriving))
	if (done.length) tell(`Reddit has run ${done.join(", ")}${done.length < wanted.length ? `. Waiting for ${needed.filter((name) => !found[name]).join(", ")}.` : "."}`)
	else if (/@@PROBE-BEGIN/.test(output)) tell("Reddit is running the cases.")
	else if (/Playtest ready|✓ v\d/.test(output)) tell("Uploaded. Waiting for Reddit to run the cases.")
	if (needed.every((name) => found[name])) {
		for (const name of wanted.filter((one) => !found[one])) console.log(`\n${name}: not run, since the upgrade trigger never came, so its record is left as it was.`)
		for (const name of done) write(name, found[name]!, devvit)
		// A record that wasn't written, for Reddit holding the app back, makes the run a failed one.
		return finish(process.exitCode ? 1 : 0)
	}
	// Reddit refuses an upload now and then. Building the server again has the playtest send it again.
	const refused = output.match(/Something went wrong/g)?.length ?? 0
	if (refused > refusals) {
		refusals = refused
		if (refused > 3) return finish(1, "Reddit refused the upload four times. What the playtest said is in probe/playtest.log.")
		tell(`Reddit refused the upload (${refused}). Sending it again.`)
		const entry = path.join(probe, "src/server/index.ts")
		fs.utimesSync(entry, new Date(), new Date())
	}
}
/**
 * With --blob or --external, whether Reddit refused to install the probe for what it asked for, which it does to an
 * app it hasn't let have it: the upload fails to link. That's what's recorded then, as each case's answer, since none ran.
 */
const refusedTheUpload = (): boolean => {
	if (!granted) return false
	const said = output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").replace(/\n\s*›\s*/g, " ")
	const failed = /Error: (Your app bundle failed to link:) +- (No plugin typed "[^"]+")/.exec(said)
	if (!failed) return false
	const refusal = `${failed[1]} ${failed[2]}.`
	console.log(`\nReddit refused to install the probe asking for ${granted === "blob" ? "blob storage" : "an external endpoint"}: ${refusal}`)
	write(granted, { run: "upload", appVersion: undefined, answers: Object.fromEntries(Object.keys(every[granted]!.cases).map((name) => [name, JSON.stringify(`(not asked: Reddit refused the upload: ${refusal})`)])) }, devvit)
	finish(process.exitCode ? 1 : 0)
	return true
}
// A line that's late may be the last thing to arrive, so the count of what's missing is looked at again without it.
setInterval(() => heard(Buffer.alloc(0)), 5000).unref()
playtest.stdout.on("data", heard)
playtest.stderr.on("data", heard)
playtest.on("exit", (code) => refusedTheUpload() || finish(1, `The playtest stopped by itself (${code}). What it said is in probe/playtest.log. If it asked to log in, run "npx devvit login" in probe/.`))
