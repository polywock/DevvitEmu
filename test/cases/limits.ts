import { refusal, tried, type Case, type Suite } from "./run.ts"

/**
 * What Reddit refuses, and how it says so: how much a post can hold, how big a Redis command can be, how many
 * transactions and recurring jobs an app can have going, and where its server may fetch from. The cases only read
 * edges, by trying just under and just over, so each leaves things as it found them.
 *
 * They need a scheduler task called `noop` in devvit.json, and no `http` among its permissions.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Post data that is exactly this many bytes as JSON, made of a character that takes `width` bytes. */
const postDataOf = (bytes: number, character = "x") => {
	const width = new TextEncoder().encode(character).length
	const data = { pad: character.repeat(Math.floor((bytes - '{"pad":""}'.length) / width)) }
	return { ...data, pad: data.pad + "x".repeat(bytes - new TextEncoder().encode(JSON.stringify(data)).length) }
}

/** What was said, with the app's own name taken out of it, since that's the one word that differs from app to app. */
const unnamed = (sdk: any, said: string): string => said.replaceAll(sdk.context.appName, "<app>")

/** Tries each size, and answers what the largest that passed and the smallest that didn't were, and what was said. */
const edge = async (sizes: number[], attempt: (size: number) => Promise<unknown>) => {
	let passed = 0
	for (const size of sizes) {
		const answer = await tried(() => attempt(size))
		if (answer !== "ok") return { passed, refused: size, saying: answer }
		passed = size
	}
	return { passed, refused: "nothing" }
}

const cases: Record<string, Case> = {
	// Post data. Reddit's documentation says 2 KB, which could be 2,000 bytes or 2,048.
	"post data, the most a post can be given": async ({ reddit }, k) => {
		const post = await reddit.submitCustomPost({ title: `Probe ${k}`, postData: { pad: "x" } })
		try {
			return await edge([1000, 1900, 1950, 1951, 1952, 1953, 1954, 1955, 1960, 2000, 2048], (bytes) => post.setPostData(postDataOf(bytes)))
		} finally {
			await post.delete()
		}
	},
	"post data, how it's counted": async ({ reddit }, k) => {
		// Reddit says how big it found the data to be when it refuses it. Each of these is 2,100 bytes as JSON.
		const shapes: Record<string, object> = {
			"one long string": postDataOf(2100),
			"two-byte characters": postDataOf(2100, "é"),
			"many short strings": Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`k${String(index).padStart(3, "0")}`, "abcde"])),
			"numbers and lists": { list: Array.from({ length: 300 }, (_, index) => 100000 + index), flag: true, none: null },
			"things inside things": { a: { b: { c: { d: postDataOf(2100 - 34) } } } },
		}
		const post = await reddit.submitCustomPost({ title: `Probe ${k}`, postData: { pad: "x" } })
		const counted: Record<string, unknown> = {}
		try {
			for (const [shape, data] of Object.entries(shapes)) {
				const said = await tried(() => post.setPostData(data))
				counted[shape] = { sent: new TextEncoder().encode(JSON.stringify(data)).length, counted: Number(/size (\d+)/.exec(said)?.[1] ?? Number.NaN) || said }
			}
			return counted
		} finally {
			await post.delete()
		}
	},
	"post data, what's said when a post is given too much": async ({ reddit }, k) => {
		const post = await reddit.submitCustomPost({ title: `Probe ${k}`, postData: { pad: "x" } })
		try {
			return await tried(() => post.setPostData(postDataOf(3000)))
		} finally {
			await post.delete()
		}
	},
	"post data, a new post with too much": async ({ reddit }, k) => {
		let post: any
		try {
			post = await reddit.submitCustomPost({ title: `Probe ${k}`, postData: postDataOf(3000) })
			return "ok"
		} catch (error) {
			return refusal(error)
		} finally {
			await post?.delete()
		}
	},
	"post data, what a post keeps after a refusal": async ({ reddit }, k) => {
		const post = await reddit.submitCustomPost({ title: `Probe ${k}`, postData: { kept: "yes" } })
		try {
			await tried(() => post.setPostData(postDataOf(3000)))
			return (await reddit.getPostById(post.id)).getPostData()
		} finally {
			await post.delete()
		}
	},

	// Redis. The documentation gives 5 MB for a request.
	"redis, the biggest value one command can set": async (sdk, k) => {
		const { redis } = sdk
		const attempt = (bytes: number) => tried(() => redis.set(k, "x".repeat(bytes)))
		try {
			// Halving the gap between a size that's known to pass and one that's known not to, down to the byte.
			let passed = 4_900_000
			let refused = 5_100_000
			let saying = await attempt(refused)
			if ((await attempt(passed)) !== "ok" || saying === "ok") return { passed: "not where it was expected", saying }
			while (refused - passed > 1) {
				const middle = Math.floor((passed + refused) / 2)
				const said = await attempt(middle)
				if (said === "ok") passed = middle
				else [refused, saying] = [middle, said]
			}
			// The limit is on the whole command, so the key's length is part of it.
			return { passed, withAKeyOf: k.length, saying: unnamed(sdk, saying) }
		} finally {
			await redis.del(k)
		}
	},
	"redis, a big value read back": async ({ redis }, k) => {
		try {
			await redis.set(k, "x".repeat(3_000_000))
			return (await redis.get(k)).length
		} finally {
			await redis.del(k)
		}
	},

	// Transactions. The documentation allows 20 open at once, each for five seconds.
	"transactions, how many can be open at once": async ({ redis }, k) => {
		const open: any[] = []
		let saying = "nothing"
		try {
			for (let count = 0; count < 200; count++) open.push(await redis.watch(`${k}${count}`))
		} catch (error) {
			saying = refusal(error)
		}
		for (const tx of open) await tx.unwatch().catch(() => undefined)
		return { opened: open.length, saying }
	},
	"transactions, how long one can be left": async ({ redis }, k) => {
		const left = async (seconds: number) => {
			const key = `${k}${seconds}`
			const tx = await redis.watch(key)
			await wait(seconds * 1000)
			const begun = await tried(() => tx.multi())
			const set = await tried(() => tx.set(key, "late"))
			let ran: unknown
			try {
				ran = await tx.exec()
			} catch (error) {
				ran = refusal(error)
			}
			return { begun, set, ran, held: await redis.get(key) }
		}
		const [four, six] = await Promise.all([left(4), left(6)])
		return { "for four seconds": four, "for six seconds": six }
	},

	// The scheduler. The documentation allows 10 recurring jobs, counting devvit.json's own.
	"scheduler, how many jobs can recur": async ({ scheduler }) => {
		// Whatever an earlier run left behind would be counted too.
		for (const job of await scheduler.listJobs()) if (job.name === "noop") await scheduler.cancelJob(job.id)
		const standing = (await scheduler.listJobs()).filter((job: any) => "cron" in job).length
		const made: string[] = []
		let saying = "nothing"
		try {
			for (let count = 0; count < 15; count++) made.push(await scheduler.runJob({ name: "noop", cron: "0 0 1 1 *" }))
		} catch (error) {
			saying = refusal(error)
		}
		for (const id of made) await scheduler.cancelJob(id)
		return { standing, added: made.length, saying }
	},
	"scheduler, a job for a task devvit.json doesn't have": ({ scheduler }) => tried(async () => scheduler.cancelJob(await scheduler.runJob({ name: "no-such-task", runAt: new Date(Date.now() + 3_600_000) }))),

	// The server's fetch, from an app that has asked for no sites at all. Reddit keeps a list of sites any app may
	// fetch from, and these aren't on it.
	"fetch, to a site the app never asked for": () => tried(() => fetch("https://www.rfc-editor.org/robots.txt")),
	"fetch, by POST to a site the app never asked for": () => tried(() => fetch("https://www.w3.org/robots.txt", { method: "POST", body: "{}" })),
	"fetch, over plain http": () => tried(() => fetch("http://www.rfc-editor.org/robots.txt")),
	"fetch, to an address that isn't one": () => tried(() => fetch("not a url")),
	// Which sites are open without asking, told by what's said when they're asked over plain http: Reddit asks whether
	// a site may be fetched from before it refuses the scheme, so the refusal says which it is, and nothing is reached.
	"fetch, plain http to a site open to every app": () => tried(() => fetch("http://example.com/")),
	"fetch, plain http to a name under one that's open": () => tried(() => fetch("http://en.wikipedia.org/")),
	"fetch, plain http to where Reddit keeps media": () => tried(() => fetch("http://i.redd.it/probe.png")),
	"fetch, to Reddit itself": async () => [await tried(() => fetch("https://www.reddit.com/robots.txt")), await tried(() => fetch("https://oauth.reddit.com/api/v1/me")), await tried(() => fetch("https://reddit.com/"))],
	"fetch, to a part of Reddit that isn't the site": () => tried(() => fetch("https://developers.reddit.com/robots.txt")),
}

/** One at a time: the transaction and job counts are of everything the app has going. */
export const limits: Suite = { subject: (sdk) => sdk, cases, atOnce: 1 }

/**
 * How many jobs an app can start in a minute, which the documentation gives as 60. It's a suite of its own because
 * the count is of the whole minute: it waits for one nothing else has started a job in.
 */
export const rate: Suite = {
	subject: (sdk) => sdk,
	atOnce: 1,
	waitFirst: 65,
	cases: {
		"scheduler, how many jobs can be started in a minute": async ({ scheduler }) => {
			const made: string[] = []
			let saying = "nothing"
			try {
				for (let count = 0; count < 70; count++) made.push(await scheduler.runJob({ name: "noop", runAt: new Date(Date.now() + 3_600_000) }))
			} catch (error) {
				saying = refusal(error)
			}
			for (const id of made) await scheduler.cancelJob(id)
			return { started: made.length, saying }
		},
	},
}
