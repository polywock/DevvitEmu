// Runs: each time the app's server is asked something, by a page, a trigger, a task coming due, a menu item, a form
// or somebody outside. A run is kept with what set it off, what the app said on the console while it ran, and which
// Redis keys it read and wrote, so that what an app did can be followed back to why. Reddit has nothing like it: this
// is the emulator's own, and nothing of it reaches the app.

import { AsyncLocalStorage } from "node:async_hooks"
import { format } from "node:util"

import type { Run, RunCall, RunFetch, RunKey as Key, RunKind } from "./shell-api.ts"

export type { Run, RunKind }

/**
 * Every run that's kept, and for each Redis key the runs that last wrote it: by the field or member written, and
 * under "" the run that last wrote the key whole. A run of 0 is nobody: a seed, or the shell's own editor.
 */
export type Runs = {
	list: Run[]
	byId: Map<number, Run>
	writers: Map<string, Map<string, number>>
	last: { id: number }
	/** Whether what the app writes to the console in a run is kept with the run and not written to the terminal too. */
	quiet: boolean
	/**
	 * For each run of a trigger, the triggers in a row it's the last of, each set off by the app answering the one
	 * before: what `looping` counts. The runs that are forgotten are the oldest, and a loop's are the newest.
	 */
	triggersBehind: Map<number, string[]>
}
export const newRuns = (): Runs => ({ list: [], byId: new Map(), writers: new Map(), last: { id: 0 }, quiet: false, triggersBehind: new Map() })
export const clearRuns = (runs: Runs): void => {
	runs.list.length = 0
	runs.byId.clear()
	runs.writers.clear()
	runs.triggersBehind.clear()
	// The count goes on: a run still going from before would otherwise share its number with a new one.
}

const KEPT = 1000
const KEYS_LISTED = 200
const LINES_KEPT = 200
/** How many of a chatty run's first lines are kept, the rest of what's kept being its last. */
const LINES_BEGUN = 100
const LINE_LENGTH = 4000
const PARTS_KEPT = 2000
const PARTS_LISTED = 4
const WRITERS_LISTED = 6
const CALLS_SAID = 20

/**
 * The run the code that's running now is part of, and whose record it's in. It's the app's own code that runs in
 * one, and whatever of the emulator's that code calls: a plugin, and what a plugin sets off.
 */
const running = new AsyncLocalStorage<{ run: Run; runs: Runs }>()

/** The run that's going on now, if it's one of `runs`. */
export const runNow = (runs: Runs): Run | undefined => {
	const going = running.getStore()
	return going?.runs === runs ? going.run : undefined
}
/** Runs `fn` as part of `run`. */
export const during = <T>(runs: Runs, run: Run, fn: () => T): T => running.run({ run, runs }, fn)
/**
 * Runs `fn` as part of no run. A timer set while a run was going on fires as part of it, long after it's over, and
 * so does what's chained on a promise made then: whatever starts work of the emulator's own from one begins here.
 */
export const outside = <T>(fn: () => T): T => running.exit(fn)

export function beginRun(runs: Runs, about: { subreddit: string; kind: RunKind; name: string; cause?: number | undefined; cron?: string | undefined }): Run {
	const run: Run = { id: ++runs.last.id, at: Date.now(), took: undefined, subreddit: about.subreddit, kind: about.kind, name: about.name, cause: about.cause, cron: about.cron, status: undefined, ok: undefined, said: [], did: [], calls: [], fetched: [], read: [], wrote: [], unlisted: 0, lines: 0, answer: undefined, led: false }
	const cause = about.cause === undefined ? undefined : runs.byId.get(about.cause)
	if (cause) cause.led = true
	if (about.kind === "trigger") runs.triggersBehind.set(run.id, [...((about.cause !== undefined && runs.triggersBehind.get(about.cause)) || []), about.name])
	runs.list.push(run)
	runs.byId.set(run.id, run)
	began.set(run, performance.now())
	return run
}
/** When each run began by a clock nobody moves: how long it took isn't to change because the emulator's clock was moved on meanwhile. */
const began = new WeakMap<Run, number>()

/** Whether a run is over and nothing came of it that shows: it answered well, did nothing the activity log has, and led to nothing. */
const uneventful = (run: Run): boolean => run.took !== undefined && run.ok !== false && !run.lines && !run.led
/** Whether it left nothing behind at all: it said nothing and wrote nothing either, and nothing it asked of the platform was refused. */
const idle = (run: Run): boolean => uneventful(run) && !run.said.length && !run.wrote.length && !run.fetched.length && !run.calls.some((call) => call.failed)
const forget = (runs: Runs, at: number): void => {
	// One that isn't there, forgotten already or gone with a reset, is not the newest, which -1 would take.
	if (at < 0) return
	for (const run of runs.list.splice(at, 1)) {
		runs.byId.delete(run.id)
		runs.triggersBehind.delete(run.id)
	}
}

/**
 * Ends a run with what the app answered. Says whether it's kept: a page's request that left nothing behind isn't,
 * since a page may ask how things stand every second.
 */
export function endRun(runs: Runs, run: Run, status: number): boolean {
	if (run.took !== undefined) return true
	run.took = Math.round(performance.now() - (began.get(run) ?? performance.now()))
	run.status = status
	// No status is no answer at all: one the emulator dropped, or a call that never arrived.
	run.ok ??= status > 0 && status < 400
	if (run.kind === "request" && idle(run)) {
		forget(runs, runs.list.indexOf(run))
		return false
	}
	if (runs.list.length > KEPT) {
		// The ones nothing came of go first, the oldest of them first, and then whatever's oldest.
		let over = runs.list.length - KEPT * 0.75
		for (let i = 0; i < runs.list.length && over > 0; i++) {
			if (!uneventful(runs.list[i]!)) continue
			forget(runs, i--)
			over--
		}
		while (runs.list.length > KEPT) forget(runs, 0)
	}
	return true
}

const named = (scope: string, key: string) => `${scope}\n${key}`
/** The keys each run has listed already, by name, so that a run using one key a thousand times lists it once. */
const listed = new WeakMap<Run, Map<string, Key>>()

/**
 * Notes the Redis keys a command read and the ones it wrote, to the run that's going on, and who wrote what, for
 * whichever run reads it next. `parts` is the fields or members the command named, where it was about some and not
 * the whole key. What's written by no run, a seed or the shell's own editor, has no run to be traced back to.
 */
export function keysUsed(runs: Runs, scope: string, read: string[], wrote: string[], parts?: string[]): void {
	const run = runNow(runs)
	const seen = run && (listed.get(run) ?? listed.set(run, new Map()).get(run)!)
	const list = <T extends Key>(into: T[], as: string, key: string): T | undefined => {
		let one = seen!.get(as) as T | undefined
		if (!one) {
			if (into.length >= KEYS_LISTED) return void run!.unlisted++
			one = { scope, key, parts: [] as string[], ...(into === (run!.read as Key[]) ? { by: [] } : {}) } as unknown as T
			seen!.set(as, one)
			into.push(one)
		}
		for (const part of parts ?? []) if (one.parts.length < PARTS_LISTED && !one.parts.includes(part)) one.parts.push(part)
		return one
	}
	for (const key of read) {
		if (!run) break
		const writers = runs.writers.get(named(scope, key))
		// What it named, by who wrote each. The whole key, by whoever wrote any of it lately.
		const by = !writers ? [] : parts ? parts.map((part) => writers.get(part) ?? writers.get("")) : [...writers.values()].reverse()
		const one = list(run.read, `r${named(scope, key)}`, key)
		for (const writer of by) {
			if (!one || !writer || writer === run.id || one.by.includes(writer) || one.by.length >= WRITERS_LISTED) continue
			one.by.push(writer)
			// Something came of what that run wrote, so it's worth keeping.
			const wrote = runs.byId.get(writer)
			if (wrote) wrote.led = true
		}
	}
	for (const key of wrote) {
		const name = named(scope, key)
		if (run) list(run.wrote, `w${name}`, key)
		if (!parts) {
			if (run) runs.writers.set(name, new Map([["", run.id]]))
			else runs.writers.delete(name)
			continue
		}
		const writers = runs.writers.get(name) ?? runs.writers.set(name, new Map()).get(name)!
		for (const part of parts) {
			// Put in again, so that the last written is the last there.
			writers.delete(part)
			writers.set(part, run?.id ?? 0)
		}
		for (const oldest of writers.keys()) {
			if (writers.size <= PARTS_KEPT) break
			if (oldest !== "") writers.delete(oldest)
		}
	}
}

// What the app asked of the platform

const CALLS_LISTED = 200
const VALUE_LENGTH = 60

/** The first few plain values of a request, as `id=t3_abc spam=false`: enough to say what a call was about. */
function brief(request: unknown): string {
	const parts: string[] = []
	const add = (name: string, value: unknown, deeper: boolean): void => {
		if (parts.length >= 4 || value === undefined || value === null || value === "") return
		if (value instanceof Date) value = value.toISOString()
		// A list of ids or names is said by its first few.
		if (Array.isArray(value) && value.length && value.every((one) => typeof one === "string" || typeof one === "number")) value = `${value.slice(0, 3).join(",")}${value.length > 3 ? `, and ${value.length - 3} more` : ""}`
		if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
			const text = String(value).replace(/\s+/g, " ")
			parts.push(`${name}=${text.length > VALUE_LENGTH ? `${text.slice(0, VALUE_LENGTH)}…` : text}`)
		} else if (deeper && typeof value === "object" && !Array.isArray(value)) for (const [key, inner] of Object.entries(value as object)) add(`${name}.${key}`, inner, false)
	}
	if (request && typeof request === "object") for (const [key, value] of Object.entries(request)) add(key, value, true)
	return parts.join(" ")
}

/**
 * Makes a call the app's code asked of the platform through the SDK, and notes it to the run that's going on: which
 * call, what it was about, and what it threw if it threw. Redis's are left out unless they fail, since what Redis
 * was asked is the keys a run read and wrote.
 */
export function called<T>(service: string, method: string, request: unknown, make: () => T): T {
	const run = running.getStore()?.run
	if (!run) return make()
	const after = run.said.length
	let noted: RunCall | undefined
	const note = (): RunCall | undefined => {
		const call = `${service}.${method}`
		const about = brief(request)
		const last = run.calls.at(-1)
		// The same call made again and again, of one thing after another in a loop say, is one line and a count.
		if (last && last.call === call && last.with === about && last.after === after) return (last.times++, last)
		if (run.calls.length >= CALLS_LISTED) return void run.unlisted++
		const one: RunCall = { call, with: about, times: 1, failed: undefined, after }
		run.calls.push(one)
		return one
	}
	const quietly = service === "RedisAPI"
	if (!quietly) noted = note()
	const failed = (error: unknown): void => {
		const why = (error instanceof Error ? error.message : String(error)).slice(0, LINE_LENGTH)
		// A key that isn't there is an answer, which Devvit's client asks to have thrown at it.
		if (quietly && why === "redis: nil") return
		noted ??= note()
		if (noted) noted.failed = why
	}
	try {
		const answer = make()
		// Looked at beside whoever asked, who's still told of it as ever.
		if (answer instanceof Promise) answer.then(undefined, failed)
		return answer
	} catch (error) {
		failed(error)
		throw error
	}
}

const LEVELS = ["log", "info", "warn", "error", "debug"] as const
let hearing = false
/**
 * Keeps what's written to the console during a run with the run, and writes it to the terminal as ever, unless
 * the run's record is a quiet one. Once for the process: there's one console.
 */
export function hearConsole(): void {
	if (hearing) return
	hearing = true
	for (const level of LEVELS) {
		const write = console[level]
		console[level] = (...args: unknown[]) => {
			const going = running.getStore()
			const run = going?.run
			if (run) {
				const text = format(...args)
				run.said.push({ level, text: text.length > LINE_LENGTH ? `${text.slice(0, LINE_LENGTH)}…` : text })
				// A run that says a great deal keeps how it began and how it ended, which is where what went wrong is.
				if (run.said.length > LINES_KEPT) {
					const left = Number(/^… (\d+) lines? left out …$/.exec(run.said[LINES_BEGUN]!.text)?.[1] ?? 0)
					run.said.splice(LINES_BEGUN, left ? 2 : 1, { level: "info", text: `… ${left + 1} line${left ? "s" : ""} left out …` })
				}
			}
			if (!going?.runs.quiet) write.apply(console, args)
		}
	}
}

// Saying why

export type RunFilter = {
	/** Runs that have to do with this: a name, an id, a Redis key, in what they're called, did, said, read or wrote. */
	about?: string | undefined
	/** Runs that did something the activity log's line for has this in: `"banuser"`, `"posted"`. */
	did?: string | undefined
	/** Only the runs Reddit wouldn't have taken the answer of, or only the ones it would. */
	failed?: boolean | undefined
	/** Only runs begun at this time or after, in milliseconds. */
	since?: number | undefined
	kind?: RunKind | undefined
	name?: string | undefined
	subreddit?: string | undefined
}

const DID_KEPT = 50
/** Notes a line of the activity log to the run it's the doing of. */
export function didThis(run: Run, text: string): void {
	run.lines++
	if (run.did.length < DID_KEPT) run.did.push(text)
}
/** A key as it's said of a run: by name where it's the run's own subreddit's, and with what was named in it. */
const keyNamed = (run: Run, key: Key) => `${key.scope.toLowerCase() === run.subreddit.toLowerCase() ? "" : key.scope === "global" ? "global " : `r/${key.scope} `}${key.key}${key.parts.length ? ` (${key.parts.join(", ")})` : ""}`

/** How a run has to do with something named, the most telling way first: it did something to it, said it, asked the platform about it, sent it to a site, wrote it, read it, or is called it. */
const mentions = (run: Run, about: string): "did" | "said" | "called" | "fetched" | "wrote" | "read" | "named" | undefined => {
	const has = (text: string) => text.toLowerCase().includes(about)
	const key = (one: Key) => has(one.key) || one.parts.some(has)
	if (run.did.some(has)) return "did"
	if (run.said.some((line) => has(line.text))) return "said"
	if (run.calls.some((call) => has(call.with))) return "called"
	if (run.fetched.some((sent) => has(sent.url) || (sent.body !== undefined && has(sent.body)))) return "fetched"
	return run.wrote.some(key) ? "wrote" : run.read.some(key) ? "read" : has(run.name) ? "named" : undefined
}

/** The runs there are, oldest first, that `filter` lets through. */
export function runsThat(runs: Runs, filter: RunFilter = {}): Run[] {
	const about = filter.about?.toLowerCase()
	const did = filter.did?.toLowerCase()
	return runs.list.filter(
		(run) =>
			(filter.failed === undefined || (run.ok === false) === filter.failed) &&
			(filter.since === undefined || run.at >= filter.since) &&
			(filter.kind === undefined || run.kind === filter.kind) &&
			(filter.name === undefined || run.name === filter.name) &&
			(filter.subreddit === undefined || run.subreddit.toLowerCase() === filter.subreddit.toLowerCase()) &&
			(did === undefined || run.did.some((line) => line.toLowerCase().includes(did))) &&
			(about === undefined || mentions(run, about) !== undefined),
	)
}

/** A request the app sent with `fetch`, in a line: `POST https://discord.com/api/webhooks/1/x → 204, answered by sites`. */
export const fetchLine = (sent: RunFetch): string => `${sent.method} ${sent.url} → ${sent.failed ? `failed: ${sent.failed}` : sent.status}${sent.bySites ? ", answered by sites" : ""}`

/** The most of what a request sent that's kept with it. */
const BODY_KEPT = LINE_LENGTH

/**
 * Notes a request the app sent with `fetch` on the run it's part of, if it's part of one, and says how it came out
 * once it has. `body` is what it sent, where that was text.
 */
export function noteFetch(runs: Runs, sent: { method: string; url: string; body: string | undefined; bySites: boolean }): (outcome: { status?: number; failed?: string }) => void {
	const run = runNow(runs)
	if (!run) return () => undefined
	const entry: RunFetch = { ...sent, body: sent.body && sent.body.length > BODY_KEPT ? `${sent.body.slice(0, BODY_KEPT)}…` : sent.body, status: undefined, failed: undefined, after: run.said.length }
	run.fetched.push(entry)
	return (outcome) => {
		entry.status = outcome.status
		entry.failed = outcome.failed
	}
}

/** A run in a line: `#12 task handleQueue on r/pics → 200, 14 ms`. */
export const runLine = (run: Run): string =>
	`#${run.id} ${run.kind} ${run.name} on r/${run.subreddit}${run.took === undefined ? ", still going" : ` → ${run.status || "no answer"}${run.ok === false && run.status! < 400 ? ", which Reddit wouldn't take" : ""}, ${run.took} ms`}${run.cron ? `, on its schedule (${run.cron})` : ""}`

/**
 * Why a run happened, as text: the run, what the app said and did in it, and behind it the runs it came of. One run
 * comes of another in two ways. The other set it off, by doing what a trigger is sent for or by queueing its job.
 * Or the other wrote a Redis key this one read, which is how an app hands work from a trigger to a job, and from
 * one subreddit to another. The second is a likelihood and not a certainty: the key was read, and nothing says what
 * was made of it. A run that only read what an earlier run of the same thing wrote, a lock say, isn't followed.
 */
export const explain = (runs: Runs, id: number, most = 12): string => chain(runs, id, most).text

/** The same, and which runs it told of. */
function chain(runs: Runs, id: number, most: number): { text: string; told: Set<number> } {
	const byId = runs.byId
	const first = byId.get(id)
	const told = new Set<number>()
	if (!first) return { told, text: `There's no run #${id} kept. ${runs.list.length ? `The runs kept are #${runs.list[0]!.id} to #${runs.list.at(-1)!.id}, less the page's requests that left nothing behind.` : "No runs are kept yet."}` }
	const out: string[] = []
	const queue = [first]
	while (queue.length && told.size < most) {
		const run = queue.shift()!
		if (told.has(run.id)) continue
		told.add(run.id)
		const lines = [runLine(run)]
		// What it said and what it asked of the platform, in the order they came: how far it got, where it stopped
		// short. The run that's asked about has every call. The runs behind it have the ones that failed, and a count.
		const whole = run === first
		const calls = run.calls.filter((call) => whole || call.failed).slice(0, CALLS_SAID)
		let next = 0
		const callsBefore = (said: number) => {
			for (; next < calls.length && calls[next]!.after <= said; next++) {
				const call = calls[next]!
				lines.push(`  called ${call.call}${call.with ? ` ${call.with}` : ""}${call.times > 1 ? `, ${call.times} times` : ""}${call.failed ? `, which failed: ${call.failed}` : ""}`)
			}
		}
		for (const [index, line] of run.said.entries()) {
			callsBefore(index)
			lines.push(`  said   ${line.level === "log" ? "" : `${line.level}: `}${line.text.replaceAll("\n", "\n         ")}`)
		}
		callsBefore(Infinity)
		const unsaid = run.calls.length - calls.length
		if (unsaid > 0) lines.push(`  called the platform ${calls.length ? `${unsaid} more times` : unsaid === 1 ? "once" : `${unsaid} times`}`)
		for (const sent of run.fetched) lines.push(`  fetched ${fetchLine(sent)}`)
		for (const line of run.did) lines.push(`  did    ${line}`)
		const follow = (other: number | undefined, how: string) => {
			if (other === undefined) return
			const from = byId.get(other)
			lines.push(`  ${how} #${other}${from ? "" : ", which isn't kept"}`)
			if (from) queue.push(from)
		}
		// A job that runs on a schedule runs because the time came. Who set the schedule up is said, and isn't why.
		if (run.cron && run.cause !== undefined) lines.push(`  on a schedule #${run.cause} set up`)
		else if (!run.cron) follow(run.cause, run.kind === "task" ? "queued by" : "set off by")
		// By who wrote them, so that a run that wrote ten of the keys is said once.
		const writers = new Map<number, string[]>()
		for (const key of run.read) for (const by of key.by) writers.set(by, [...(writers.get(by) ?? []), keyNamed(run, key)])
		for (const [by, keys] of writers) {
			const from = byId.get(by)
			const itself = from && from.kind === run.kind && from.name === run.name && from.subreddit === run.subreddit
			if (itself) continue
			follow(by, `read   ${keys.slice(0, 4).join(", ")}${keys.length > 4 ? ` and ${keys.length - 4} more` : ""}, written by`)
		}
		if (run.wrote.length) lines.push(`  wrote  ${run.wrote.slice(0, 6).map((key) => keyNamed(run, key)).join(", ")}${run.wrote.length > 6 ? ` and ${run.wrote.length - 6 + run.unlisted} more` : ""}`)
		out.push(lines.join("\n"))
	}
	if (queue.some((run) => !told.has(run.id))) out.push(`And further back, from ${[...new Set(queue.filter((run) => !told.has(run.id)).map((run) => `#${run.id}`))].join(", ")}.`)
	return { told, text: out.join("\n\n") }
}

/**
 * How many times in a row an app may set off a trigger by answering it before it's taken to be answering itself for
 * ever. In every app tried, Bot Bouncer, the playground and vibe-mod among them, no more than two triggers came in a
 * row, and never the same one twice.
 */
export const TRIGGER_LOOP = 10

/**
 * Whether `name`, about to be sent as what `cause` did, is the app answering itself once too often: the same trigger
 * `TRIGGER_LOOP` times among those in a row behind it, each set off by the app's answer to the one before. Says why,
 * in words for whoever wrote the app, if it is. Reddit doesn't stop it: the emulator does, since here a trigger is
 * sent at once, and one that never stops coming would hold up everything waiting for the app to be done.
 */
export function looping(runs: Runs, cause: number | undefined, name: string): string | undefined {
	const behind = cause === undefined ? undefined : runs.triggersBehind.get(cause)
	if (!behind || behind.filter((one) => one === name).length < TRIGGER_LOOP) return undefined
	const others = [...new Set(behind)].filter((one) => one !== name)
	return [
		`${name} isn't sent again: the app has set it off by answering it ${TRIGGER_LOOP} times in a row${others.length ? `, by way of ${others.join(", ")}` : ""}, and would go on doing it for ever.`,
		`On Reddit it would go on too, a trigger every few seconds: its limit on commenting is of the thing replied to, so a reply to the app's own reply is always taken. An app hears of what it does itself, its own comments, flair and removals included, so a handler that does what it's answering has to leave alone what the app did: \`author.id === (await reddit.getAppUser()).id\`, or something it has handled already.`,
		"",
		"What the app did, last first:",
		"",
		explain(runs, cause!, 3),
	].join("\n")
}

/**
 * Why, as text, of a run by its number, or of whatever's named: the last run that did something to it, which is
 * the one to ask about when the question is how it came to be as it is.
 */
export function why(runs: Runs, of: number | string): string {
	if (typeof of === "number") return explain(runs, of)
	if (!of) return "Say what: a run's number, or a name, an id or a Redis key that a run had to do with."
	const about = runsThat(runs, { about: of })
	// The last that did something to it, or failing that said or wrote it, or failing that had anything to do with it.
	const how = new Map(about.map((run) => [run, mentions(run, of.toLowerCase())]))
	const last = about.findLast((run) => how.get(run) === "did") ?? about.findLast((run) => ["said", "called", "fetched", "wrote"].includes(how.get(run)!)) ?? about.at(-1)
	if (!last) return `No run that's kept had to do with "${of}": none was called that, said it, did anything the activity log names it in, or read or wrote a Redis key with it in.`
	const { text, told } = chain(runs, last.id, 12)
	const others = about.filter((run) => !told.has(run.id) && how.get(run) !== "read")
	return `${text}${others.length ? `\n\n${others.length} other run${others.length > 1 ? "s" : ""} had to do with "${of}": ${others.slice(-12).map((run) => `#${run.id}`).join(", ")}.` : ""}`
}
