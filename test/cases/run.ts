/**
 * Cases to put to Reddit and to the emulator alike. A case is a few calls through Devvit's SDK and what came back,
 * as text. The probe app (probe/) runs them on Reddit, `npm run record` writes down what Reddit answered
 * (test/fixtures/on-reddit), and the tests have the emulator answer the same cases and compare.
 *
 * These files import nothing but each other, so the probe's build takes them as they are.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Case = (subject: any, key: string) => unknown

/** A list of cases about one part of Devvit. */
export type Suite = {
	/** What of `@devvit/web/server` the cases are handed: `redis` for the Redis ones, all of it for others. */
	subject(sdk: any): any
	cases: Record<string, Case>
	/** How many cases may run at once. One, where a case counts something the others would add to. */
	atOnce: number
	/** Seconds to leave before the suite starts, for one that needs a minute nothing else has touched. */
	waitFirst?: number
	/**
	 * Whether Reddit holding the app back for doing too much is what the suite asks about. Elsewhere that's a run on the
	 * heels of another, and its record isn't written.
	 */
	measuresLimits?: boolean
}

/**
 * Where the probe keeps every trigger it's sent, as a sorted set in Redis scored by when each arrived. The cases
 * about triggers read it back: they do something, and look for what Reddit sent the app about it.
 */
export const SEEN = "probe:seen"

/** An answer as text, with what JSON would lose kept: `undefined` apart from `null`, and bytes. */
export const shown = (value: unknown): string =>
	JSON.stringify(value, (_key, held) => {
		if (held === undefined) return "<undefined>"
		if (typeof held === "bigint") return `${held}n`
		if (held instanceof Uint8Array) return { bytes: [...held] }
		if (held && typeof held === "object" && held.type === "Buffer" && Array.isArray(held.data)) return { bytes: held.data }
		// Keys in order, so two objects that say the same thing read the same.
		if (held && typeof held === "object" && !Array.isArray(held)) return Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
		return held
	}) ?? "<undefined>"

/** The first line of what something threw, which is what a case answers with when it's the refusal that's being asked about. */
export const refusal = (error: unknown): string =>
	String((error as Error)?.message ?? error)
		.trim()
		// What the emulator adds to Reddit's words, to say what to change, isn't Reddit's.
		.replace(/ \(devvit-emu: [^]*\)$/, "")
		// On one line, whatever it came on: Reddit sometimes puts the heart of it on the second.
		.replace(/\s*\n\s*/g, " / ")
		.slice(0, 400)

/** Runs something, and answers "ok" or what it was refused with. */
export const tried = async (run: () => unknown): Promise<string> => {
	try {
		await run()
		return "ok"
	} catch (error) {
		return refusal(error)
	}
}

/** Runs a suite's cases, each on keys of its own, and gives each one's answer as text: `THROWS` and the message when it threw. */
export async function runCases(suite: Suite, sdk: unknown, options: { prefix?: string; report?: (name: string, answer: string) => void } = {}): Promise<Record<string, string>> {
	const prefix = options.prefix ?? "case"
	const subject = suite.subject(sdk)
	const answers: Record<string, string> = {}
	const waiting = Object.entries(suite.cases).map(([name, run], index) => ({ name, run, key: `${prefix}:${index}:` }))
	const worker = async () => {
		for (let next = waiting.shift(); next; next = waiting.shift()) {
			let answer: string
			try {
				answer = shown(await next.run(subject, next.key))
			} catch (error) {
				// Reddit names the app and the installation in some of what it says. Neither belongs in a record.
				const app = (sdk as any)?.context?.appName
				answer = `THROWS ${refusal(error)}`.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<an id>")
				if (app) answer = answer.replaceAll(app, "<app>")
			}
			answers[next.name] = answer
			options.report?.(next.name, answer)
		}
	}
	await Promise.all(Array.from({ length: suite.atOnce }, worker))
	// In the order the cases are written, whatever order they finished in.
	return Object.fromEntries(Object.keys(suite.cases).map((name) => [name, answers[name]!]))
}

/** What differs from one run to the next, and what it's called in an answer instead: an id, a name. */
export type Known = [actual: string, called: string][]

/** The keys whose values are the subreddit's or the account's own business, and say nothing of what Reddit does. */
const ITS_OWN = new Set(["karma", "subscribersCount", "description", "linkKarma", "commentKarma", "numberOfSubscribers", "numberOfActiveUsers"])

/**
 * Something Reddit handed over, with what differs from one run to the next named rather than given: `<post>` for the
 * post's id, `<now>` for a time that's about now, `<a time>` for one that isn't, and only the kind of thing for what's
 * the subreddit's or the account's own business.
 */
export const plain = (value: unknown, known: Known, now = Date.now()): unknown => {
	if (value instanceof Date) return plain(value.toISOString(), known, now)
	if (typeof value === "string") {
		// A time in 1970 is one that was counted in seconds and read as milliseconds, which is worth telling apart.
		if (/^\d{4}-\d\d-\d\dT/.test(value)) return Math.abs(Date.parse(value) - now) < 900_000 ? "<now, as text>" : value.startsWith("1970-") ? "<a time in 1970, as text>" : "<a time, as text>"
		// An id made up afresh each time reads as one.
		return known.reduce((text, [actual, called]) => (actual ? text.replaceAll(actual, `<${called}>`) : text), value).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<an id>")
	}
	if (typeof value === "number") {
		if (Math.abs(value - now) < 900_000) return "<now, in milliseconds>"
		if (Math.abs(value - now / 1000) < 900) return "<now, in seconds>"
		// Some other moment, from the look of it: when an account was made, say.
		if (value > 1e12 && value < 1e13) return "<a time, in milliseconds>"
		if (value > 1e9 && value < 1e10) return "<a time, in seconds>"
		return value
	}
	if (Array.isArray(value)) return value.map((item) => plain(item, known, now))
	// A name can be a key as well as a value: permissions are listed by subreddit.
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, held]) => [String(plain(key, known, now)), ITS_OWN.has(key) ? `<a ${typeof held}>` : plain(held, known, now)]))
	return value
}

/** What's known of the place and of the app, which most of what Reddit hands over mentions. */
export const setting = async (sdk: any): Promise<Known> => {
	const app = await sdk.reddit.getAppUser()
	// Whoever the request is on behalf of, if anyone: a person, whose name is nobody else's business.
	const asking = sdk.context.userId ? await sdk.reddit.getCurrentUsername().catch(() => undefined) : undefined
	return [
		[sdk.context.subredditId, "subreddit id"],
		[sdk.context.subredditName, "subreddit"],
		[app?.id ?? "", "app's user id"],
		[app?.username ?? "", "app"],
		[sdk.context.appName, "app"],
		[sdk.context.userId ?? "", "who's asking, their id"],
		[asking ?? "", "who's asking"],
	]
}

/** An id and what to call it, with and without the `t3_` or `t1_` in front, since Reddit uses both. */
export const called = (id: string, name: string): Known => [
	[id, name],
	[id.replace(/^t\d_/, ""), `${name}, bare`],
]
