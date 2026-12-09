import type { LatencyFigures } from "./shell-api.ts"

/**
 * How long Reddit takes to answer, which the emulator waits as well, times the shell's Latency: 1 is Reddit's. Everything
 * local answers in well under a millisecond, which no app on Reddit sees: a route that makes forty Redis calls one
 * after another, or a page that asks its server for every little thing, is quick here and slow there.
 *
 * Each figure is the middle of what the probe found on Reddit, held to its record by probe.test.ts and
 * probe-page.test.ts: a page's request there and back (the `page` record, from the recorder's own connection), a
 * Redis command, a call to the Reddit API and reading a setting (the `timing` record).
 */
export const REDDIT_LATENCY: LatencyFigures = {
	/** A page's request to its own server and back, answered at once. */
	request: 50.2,
	/** One Redis command. */
	redis: 2.6,
	/** One call to the Reddit API. */
	reddit: 58.6,
	/** Reading a setting, which stands for every other call of the platform: none of the rest was timed. */
	settings: 10.9,
}

export type { Latency } from "./shell-api.ts"

/** The services that aren't the Reddit API. Every other one the platform answers is. */
const NOT_REDDIT = new Set(["RedisAPI", "MediaService", "Settings", "Scheduler", "Notifications", "Realtime", "BlobService", "PaymentsService", "Experiments"])

/** How long a call of one of the platform's services waits, in milliseconds, with Reddit's latency. */
export function serviceLatency(service: string): number {
	if (service === "RedisAPI") return REDDIT_LATENCY.redis
	if (!NOT_REDDIT.has(service)) return REDDIT_LATENCY.reddit
	return REDDIT_LATENCY.settings
}

export const waitFor = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
