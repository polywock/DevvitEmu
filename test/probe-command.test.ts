import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { serveProbe } from "../src/probe-app.ts"
import { answerLines, probeLines, wholeAnswers } from "../src/probe-log.ts"

/**
 * `devvit-emu probe`, run as a project runs it, on a throwaway file of cases. Nothing here reaches Reddit: Devvit's CLI
 * is a stand-in (fixtures/probe-command/devvit), which runs the app it's given to upload in an emulator of its own, by
 * the install trigger and the jobs that follow, as Reddit would, and prints what the app writes to its log.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.join(here, "..")
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "devvit-emu-probe-command-")))
after(() => fs.rmSync(root, { recursive: true, force: true }))

// A project with Devvit installed, whose own app and subreddit are named in its .env as Devvit's CLI reads them.
fs.mkdirSync(path.join(root, "node_modules"))
fs.symlinkSync(path.join(repo, "node_modules/@devvit"), path.join(root, "node_modules/@devvit"))
fs.cpSync(path.join(here, "fixtures/probe-command/devvit"), path.join(root, "node_modules/devvit"), { recursive: true })
fs.copyFileSync(path.join(here, "fixtures/probe-command/dot.gif"), path.join(root, "dot.gif"))
fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ private: true, name: "my-game" }))
fs.writeFileSync(path.join(root, "devvit.json"), JSON.stringify({ name: "my-game" }))
fs.writeFileSync(path.join(root, ".env"), "DEVVIT_APP_NAME=my-game-dev\nDEVVIT_SUBREDDIT=my_game_dev\n")
fs.writeFileSync(
	path.join(root, "try.ts"),
	`import gif from "./dot.gif"
export default {
	permissions: { media: true },
	cases: {
		"a gif": async ({ media }: any) => (await media.upload({ url: gif, type: "gif" })).mediaUrl.replace(/emu\\w+/, "<id>"),
		"something refused": ({ reddit }: any) => reddit.getPostById("t3_nothere"),
		"a long answer": () => "x".repeat(1000),
		"a long refusal": () => { throw new Error("y".repeat(3000) + ": the reason") },
		"where it is": ({ context, redis, key }: any) => redis.set(key, "kept").then(async () => [context.subredditName, context.appName, await redis.get(key)]),
		"what it gave back": () => ({ nothing: undefined }),
	},
}
`,
)
fs.writeFileSync(path.join(root, "unasked.js"), `export default { cases: { "a picture": ({ media }) => media.upload({ url: "data:image/gif;base64,AA==", type: "gif" }) } }\n`)
fs.writeFileSync(path.join(root, "empty.js"), "export default {}\n")
fs.writeFileSync(path.join(root, "misread.js"), "export default { permissions: { http: true }, cases: { one: () => 1 } }\n")

const calls = path.join(root, "calls.jsonl")
const ours = ["--app", "my-probe", "--subreddit", "r/my_probes"]
/** Runs the command in the project, with nobody at the terminal. */
const probe = (args: string[], how = ""): Promise<{ code: number; said: string; called: Record<string, string>[] }> => {
	fs.rmSync(calls, { force: true })
	const env = { ...process.env, STAND_IN: how, STAND_IN_CALLS: calls, STAND_IN_EMULATOR: path.join(repo, "src/emulator.ts") }
	return new Promise((resolve) => {
		const child = execFile(process.execPath, [path.join(repo, "bin/devvit-emu.js"), "probe", ...args], { cwd: root, env, timeout: 60_000 }, (error, out, err) =>
			resolve({ code: error ? Number(error.code ?? 1) : 0, said: out + err, called: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [] }),
		)
		child.stdin!.end()
	})
}

test("a file of cases is answered by the emulator, and nothing is uploaded", async () => {
	const { code, said, called } = await probe(["try.ts"])
	assert.equal(code, 0, said)
	assert.match(said, /a gif\n {2}emulator {2}"https:\/\/i\.redd\.it\/<id>\.gif"/)
	assert.match(said, /something refused\n {2}emulator {2}THROWS /)
	assert.match(said, /what it gave back\n {2}emulator {2}\{"nothing":"<undefined>"\}/)
	assert.doesNotMatch(said, / {2}Reddit {2}/)
	assert.deepEqual(called, [])
	// What it makes keeps itself out of git.
	assert.equal(fs.readFileSync(path.join(root, ".devvit-emu/.gitignore"), "utf8"), "*\n")
})

test("what a file doesn't ask for is refused, as Reddit refuses it", async () => {
	const { said } = await probe(["unasked.js"])
	assert.match(said, /a picture\n {2}emulator {2}THROWS .*media/i)
})

test("with --reddit it's uploaded as the probe's own app, to its own subreddit, and both answers are shown", async () => {
	const { code, said, called } = await probe(["try.ts", "--reddit", "--yes", ...ours])
	assert.equal(code, 0, said)
	assert.match(said, /as +u\/probe_owner\n +app +my-probe, whose playtest it replaces\n +subreddit +r\/my_probes/)
	// The project's own app and subreddit, in its .env, never reach Devvit's CLI.
	assert.deepEqual(called.map(({ command, app, on }) => [command, app, on]), [["whoami", "my-probe", "my_probes"], ["playtest", "my-probe", "my_probes"]])
	assert.match(said, /a gif\n {2}emulator {2}"(.*)"\n {2}Reddit {4}"\1"/)
	assert.match(said, new RegExp(`a long answer\\n {2}emulator {2}"x{1000}"\\n {2}Reddit {4}"x{1000}"`))
	assert.match(said, /a long refusal\n.*\n {2}Reddit {4}THROWS y{3000}: the reason/)
	assert.match(said, /where it is\n.*\n {2}Reddit {4}\["my_probes","my-probe","kept"\]/)
	assert.match(said, /something refused\n {2}emulator {2}(THROWS .*)\n {2}Reddit {4}THROWS /)
})

test("an answer whose line the log lost is said again", async () => {
	const { code, said } = await probe(["try.ts", "--reddit", "--yes", ...ours], "a line lost")
	assert.equal(code, 0, said)
	assert.match(said, /what it gave back\n.*\n {2}Reddit {4}\{"nothing":"<undefined>"\}/)
})

test("nothing is uploaded without somebody's say-so, or as the project's own app, or to nowhere in particular", async () => {
	const uploaded = (called: Record<string, string>[]) => called.some(({ command }) => command === "playtest")
	for (const [args, how, why] of [
		[ours, "", /There's nobody here to ask.*--yes/s],
		[[], "", /DEVVIT_EMU_PROBE_APP=/],
		[["--yes", "--app", "my-game", "--subreddit", "my_probes"], "", /is this project's own app/],
		[["--yes", "--app", "My-Game-Dev", "--subreddit", "my_probes"], "", /is this project's own app/],
		[["--yes", ...ours], "logged out", /isn't logged in/],
	] as const) {
		const { code, said, called } = await probe(["try.ts", "--reddit", ...args], how)
		assert.equal(code, 1, said)
		assert.match(said, why)
		assert.ok(!uploaded(called), said)
	}
})

test("what Devvit would refuse to upload is said at once, and isn't uploaded", async () => {
	for (const args of [[], ["--reddit", "--yes", ...ours]]) {
		const { code, said, called } = await probe(["misread.js", ...args])
		assert.equal(code, 1, said)
		assert.match(said, /Devvit won't take what misread\.js asks for: .*permissions\.http/)
		assert.ok(!called.some(({ command }) => command === "playtest"), said)
	}
})

test("what goes wrong says what to do", async () => {
	const noApp = await probe(["try.ts", "--reddit", "--yes", ...ours], "no app")
	assert.equal(noApp.code, 1)
	assert.match(noApp.said, /There's no app called "my-probe"\. Make it once at/)
	assert.match((await probe(["empty.js"])).said, /empty\.js has no cases/)
	assert.match((await probe(["nowhere.ts"])).said, /No probe file at/)
	assert.match((await probe([])).said, /Say which file has the cases/)
})

test("a case that took the server down with it is passed over, and one that answers late changes nothing", async (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 })
	const kept = new Map<string, string>()
	const jobs: { data: { run: string; index: number } }[] = []
	const said: string[] = []
	t.mock.method(console, "log", (line: string) => void said.push(line))
	let listener!: (req: any, res: any) => Promise<void>
	const devvit = {
		redis: {
			get: async (key: string) => kept.get(key),
			set: async (key: string, value: string, options?: { nx?: boolean }) => (options?.nx && kept.has(key) ? "" : (kept.set(key, value), "OK")),
			hSet: async (key: string, fields: Record<string, string>) => void Object.entries(fields).forEach(([name, value]) => kept.set(`${key}/${name}`, value)),
			hGet: async (key: string, name: string) => kept.get(`${key}/${name}`),
		},
		scheduler: { runJob: async (job: any) => void jobs.push(job) },
		createServer: (given: typeof listener) => ((listener = given), { listen: () => undefined }),
		getServerPort: () => 0,
	}
	const ask = (url: string, body: unknown = {}) => listener({ url, async *[Symbol.asyncIterator]() { yield JSON.stringify(body) } }, { writeHead: () => ({ end: () => undefined }) })
	let finish!: (value: string) => void
	serveProbe(devvit, { cases: { hangs: () => new Promise((resolve) => (finish = resolve)), after: () => "asked" } }, { run: "r", names: ["hangs", "after"] })

	await ask("/internal/probe/arrived")
	// Asked again, as by the cron task, there's still one job for the first case.
	await ask("/internal/probe/cron")
	assert.deepEqual(jobs.map((job) => job.data.index), [0])
	// The job is a while in coming, and the case isn't given up on for that.
	t.mock.timers.setTime(1_000_000 + 55_000)
	const hanging = ask("/internal/probe/case", { data: jobs[0]!.data })
	await new Promise((resolve) => setImmediate(resolve))
	t.mock.timers.setTime(1_000_000 + 70_000)
	await ask("/internal/probe/cron")
	assert.equal(jobs.length, 1)
	t.mock.timers.setTime(1_000_000 + 120_000)
	await ask("/internal/probe/cron")
	assert.deepEqual(jobs.map((job) => job.data.index), [0, 1])
	await ask("/internal/probe/case", { data: jobs[1]!.data })
	finish("late")
	await hanging
	const answers = wholeAnswers(probeLines(said.join("\n")), "r")
	assert.deepEqual(answers, { hangs: "THROWS (no answer: the app's server stopped before the case did)", after: '"asked"' })
	assert.equal(jobs.length, 2)
})

test("an answer is whole only when every piece of it has come, in whatever order", () => {
	const lines = answerLines("r", "long", "y".repeat(700))
	assert.equal(lines.length, 3)
	const read = (some: string[]) => wholeAnswers(probeLines(some.join("\n")), "r")
	assert.deepEqual(read([lines[2]!, lines[0]!]), {})
	assert.deepEqual(read([lines[2]!, lines[0]!, lines[0]!, `${lines[1]}`]), { long: "y".repeat(700) })
	// Another run's, and a line that's only half there, are passed over.
	assert.deepEqual(wholeAnswers(probeLines(`${lines.join("\n")}\n${lines[0]!.slice(0, 40)}`), "other"), {})
})
