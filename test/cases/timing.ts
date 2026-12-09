import type { Case, Suite } from "./run.ts"

/**
 * How long Reddit takes to answer the app's server: a Redis command, a call to the Reddit API, and reading a setting,
 * each asked one after another, the way a route asks them. What the emulator delays each by, when the shell's
 * Latency is Reddit's, is held to the middle of what was found (`REDDIT_LATENCY` in src/latency.ts).
 *
 * The answers are times, so no two recordings are the same, and the emulator isn't held to them word for word.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Asks `times` times, one after another, and says how long each took: the quickest, the quarters, and the slowest, in milliseconds. */
async function timed(times: number, ask: (index: number) => Promise<unknown>) {
	// The first ask of a request may set something up that the rest don't pay for.
	await ask(-1)
	const took: number[] = []
	for (let index = 0; index < times; index++) {
		const started = performance.now()
		await ask(index)
		took.push(performance.now() - started)
	}
	took.sort((a, b) => a - b)
	const at = (share: number) => Math.round(took[Math.min(took.length - 1, Math.floor(share * took.length))]! * 10) / 10
	return { asked: times, quickest: at(0), quarter: at(0.25), middle: at(0.5), threeQuarters: at(0.75), slowest: at(1) }
}

const cases: Record<string, Case> = {
	"a Redis command": ({ redis }, k) => timed(30, (index) => redis.get(`${k}nothing:${index}`)),
	"a call to the Reddit API": ({ reddit, context }) => timed(15, () => reddit.getSubredditInfoByName(context.subredditName)),
	"reading a setting": ({ settings }) => timed(15, () => settings.get("unset")),
}

export const timing: Suite = { subject: (sdk: any) => sdk, cases, atOnce: 1 }
