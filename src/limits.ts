/**
 * Reddit's limits. The emulator holds an app to them, so that what passes here isn't refused there. Most were
 * measured on Reddit, to the byte and the job where there's an edge to find, and are refused here in Reddit's own
 * words (test/cases/limits.ts, and the probe's page for what passes between a page and its server). The rest are as
 * its documentation gives them, with "KB" and "MB" read as thousands and millions, which is what the measured ones
 * turned out to be.
 *
 * Each can be changed in the emulator config (`limits: { redisStorage: 5e9 }` for a published app's Redis, say), and
 * `limits: false` turns them all off.
 */
export type Limits = {
	/** A post's `postData`, as Reddit counts it: its JSON, and 47 bytes that Reddit adds. So 1,953 bytes of an app's own. */
	postData: number
	/**
	 * The body of a page's request to the app's server. Reddit's documentation says 4 MB, and that's what's held to
	 * here, though it isn't what Reddit does: it gives a body only so long to arrive, so how much gets through
	 * depends on the connection. On a fast one that was a little under 12.8 million bytes, and not the same twice. A
	 * few thousand bytes sent slowly were refused in the same words after some ten seconds.
	 */
	requestBody: number
	/**
	 * The body of what the app's server answers a page. Reddit's documentation says 10 MB, and Reddit was found to
	 * have no limit of its own: 64 million bytes came back, and it was holding more than its 512 MB that ended the
	 * app, not answering. So there's none here either, and going over the documentation's is only said.
	 */
	responseBody: number
	/** How long the app's server may take over a request, in seconds. Whoever asked gets a 500 then, unless a debugger is attached. */
	requestSeconds: number
	/** One Redis command with its arguments, as it's sent. */
	redisRequest: number
	/** Everything an installation keeps in Redis. Reddit allows 100 MB until an app is published, and 5 GB after. */
	redisStorage: number
	/** Recurring jobs an installation may have at once, counting `devvit.json`'s cron tasks. */
	recurringJobs: number
	/** Calls to `scheduler.runJob` in any one minute. */
	runJobsPerMinute: number
	/**
	 * How long the app waits after commenting on a post or a comment before it may again on the same one, in seconds.
	 * Measured: one is taken, and the rest are refused until five seconds after it, without moving that on. A comment
	 * on another post, or a reply to the app's own reply, is on something new, and is taken at once.
	 */
	commentSeconds: number
	/** One setting's value. */
	settingValue: number
	/** A file given to `media.upload`. */
	mediaUpload: number
	/** How long a `fetch` from the app's server may take, in seconds. */
	fetchSeconds: number
	/** One request to blob storage: an object, or one part of one sent in parts. */
	blobRequest: number
	/** The length of an object's path in blob storage. */
	blobPath: number
	/** Everything an installation keeps in blob storage. */
	blobStorage: number
}

export const REDDIT_LIMITS: Limits = {
	postData: 2_000,
	requestBody: 4_000_000,
	responseBody: Infinity,
	requestSeconds: 30,
	redisRequest: 5_000_000,
	redisStorage: 100_000_000,
	recurringJobs: 10,
	runJobsPerMinute: 60,
	commentSeconds: 5,
	settingValue: 2_000,
	mediaUpload: 20_000_000,
	fetchSeconds: 30,
	blobRequest: 30_000_000,
	blobPath: 900,
	blobStorage: 50_000_000_000,
}

/** What Reddit's documentation says an answer may be, which Reddit was found not to hold to. Going over it is said, once, and let through. */
export const DOCUMENTED = { responseBody: 10_000_000 }

// Each is a ceiling, and none is no ceiling, but for the one that's a wait, where none is no wait.
const NONE = { ...(Object.fromEntries(Object.keys(REDDIT_LIMITS).map((key) => [key, Infinity])) as Limits), commentSeconds: 0 }

/** The limits in force: Reddit's, with a config's changes over them, or none at all. */
export const resolveLimits = (configured: false | Partial<Limits> | undefined): Limits => (configured === false ? NONE : { ...REDDIT_LIMITS, ...configured })

/** How big something is once it's on the wire. */
export const byteSize = (value: unknown): number => (value === undefined ? 0 : Buffer.byteLength(typeof value === "string" ? value : (JSON.stringify(value) ?? "")))

/** A size the way the documentation writes it: 2 KB, 4.2 MB. */
export const readable = (bytes: number): string => {
	const [amount, unit] = bytes >= 1e9 ? [bytes / 1e9, "GB"] : bytes >= 1e6 ? [bytes / 1e6, "MB"] : bytes >= 1e3 ? [bytes / 1e3, "KB"] : [bytes, "bytes"]
	return `${Number(amount.toFixed(amount < 10 && unit !== "bytes" ? 1 : 0))} ${unit}`
}

/** The error for something over one of Reddit's limits. `limit` names the config entry that would change it. */
export class LimitError extends Error {
	readonly limit: keyof Limits
	constructor(limit: keyof Limits, text: string) {
		// Reddit's own words where they're known, then a note of the emulator's, which the tests take off again.
		super(`${text} (devvit-emu: "limits.${limit}" in the emulator config changes this limit.)`)
		this.name = "LimitError"
		this.limit = limit
	}
}

/** What Reddit adds to a post's data before it counts it. Measured: the same 47 bytes whatever the data. */
export const POST_DATA_OVERHEAD = 47

/** Throws if `size` bytes of `what` is over `limit`. */
export function checkSize(limits: Limits, limit: keyof Limits, size: number, what: string): void {
	if (size > limits[limit]) throw new LimitError(limit, `${what} is ${readable(size)}. Reddit's limit is ${readable(limits[limit])}.`)
}
