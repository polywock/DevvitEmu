import type { IncomingMessage, ServerResponse } from "node:http"
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3"
import { newS3Client } from "@devvit/blob"
import * as devvit from "@devvit/web/server"
import { UsersDefinition } from "@devvit/protos/types/devvit/plugin/redditapi/users/users_svc.js"
import { getDevvitConfig } from "@devvit/shared-types/server/get-devvit-config.js"
// The same cases the emulator's tests run, so what Reddit is asked here is exactly what the emulator is asked there.
import { acrossFrom, ARRIVED, arriving, BANNED, every, GONE, LAID_PAGE, LAID_TEXT, runCases, SEEN, setup, setupOn, SHADOWBANNED, suites, TICKS, type Given, type Gone, type Places, type Shadowbanned } from "../../../test/cases/index.ts"
import { asked } from "../../../test/cases/api.ts"
import { called, plain, setting, tried, type Known } from "../../../test/cases/run.ts"
import { THEIRS } from "../../../test/cases/tail.ts"

/**
 * devvit-emu's probe: an app whose only job is to run lists of cases on Reddit and say what came back. It runs them
 * by itself whenever a new version of it arrives, which is what every upload in a playtest is, and writes each answer
 * to the log, where `npm run record` in the repository reads them. The post's button runs them by hand.
 *
 * Each suite runs in a request of its own, one after another, since Reddit gives a request 30 seconds and the suites
 * count things, like open transactions, that two running at once would both add to.
 *
 * To ask what crosses from one subreddit to another, the probe is put on two. On the second it runs nothing: it lays
 * out a post, a comment and a wiki page, and says in the log what they are. On the first it's then built knowing
 * them, and runs the one suite that reaches for them. See "Across subreddits" in AGENTS.md.
 */

const { context, createServer, getServerPort, reddit, redis, scheduler } = devvit
/** There from Devvit 0.14 on, and asked about only when the app is uploaded with something to sell. */
const payments = (devvit as { payments?: any }).payments

/** Set when the app is built with `PROBE_QUIET=1`, and not there at all when the emulator runs this file as it is. */
declare const QUIET: boolean | undefined
/**
 * Set when the app is built with `PROBE_ACROSS`: the second subreddit, and once it's been laid out, what's there. In
 * the emulator, which runs this file as it is, the test says the same in `globalThis.probeAcross`.
 */
declare const ACROSS: (Partial<Places> & { run?: string }) | undefined
/**
 * Set when the app is built with `PROBE_DELETED_POST` in probe/.env: the id of a post somebody made on the subreddit
 * and then deleted, which only they can do. The tail suite reads how it stands.
 */
declare const DELETED: string | undefined
/**
 * Set when the app is built with `PROBE_DELETED_ACCOUNT` in probe/.env: an account somebody made to post and comment
 * once on the subreddit, and then deleted, with the ids of the two. The traces suite reads what's said of them.
 */
declare const DELETED_ACCOUNT: Gone | undefined
/** Set when the app is built with `PROBE_BANNED_ACCOUNT` in probe/.env: the name of an account Reddit has banned. */
declare const BANNED_ACCOUNT: string | undefined
/** Set when the app is built with `PROBE_SHADOWBANNED_ACCOUNT`: an account said to be shadowbanned, and a post of theirs. */
declare const SHADOWBANNED_ACCOUNT: Shadowbanned | undefined
/**
 * What the cases are handed: Devvit's server SDK, and Reddit's own answer about a user, which the SDK reads and then
 * keeps to itself. Code that weighs people up, Bot Bouncer's helpers say, asks Reddit that way.
 */
type Users = { UserAbout(request: { username: string }, metadata: unknown): Promise<unknown> }
const subject = {
	...devvit,
	userAbout: (username: string) => (getDevvitConfig().use(UsersDefinition) as Users).UserAbout({ username }, devvit.context.metadata),
	// Blob storage, for the suite that asks about it, which imports nothing from outside test/cases.
	blob: { newS3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, DeleteObjectCommand },
}
/**
 * Set when the app is built with `PROBE_SETUP`: a subreddit that was given to be changed, where the
 * suites about settings, widgets and modmail run and no others. In the emulator the test says it in
 * `globalThis.probeSetup`.
 */
declare const SETUP: Given | undefined
/**
 * Set when the app is built with `PROBE_GRANTED`, which `node tools/record.ts --blob`, `--external` and `--unasked`
 * upload asking for something other than the usual: the suite about it runs and no other. In the emulator the test says
 * it in `globalThis.probeGranted`.
 */
declare const GRANTED: "blob" | "external" | "unasked" | undefined
/** Set when the app is built with `PROBE_ONLY`, which `node tools/record.ts --only <suite>` does: that suite runs and no other. */
declare const ONLY: string | undefined
const onlyOne = (): string | undefined => (typeof ONLY !== "undefined" && ONLY ? ONLY : undefined)
const askingFor = (): string | undefined => (typeof GRANTED !== "undefined" && GRANTED) || (globalThis as { probeGranted?: string }).probeGranted
const givenToChange =(): Given | undefined => (typeof SETUP !== "undefined" && SETUP ? SETUP : (globalThis as { probeSetup?: Given }).probeSetup)
setupOn(givenToChange)
const built = typeof ACROSS !== "undefined" && ACROSS ? ACROSS : undefined
const across = (): (Partial<Places> & { run?: string }) | undefined => built ?? (globalThis as { probeAcross?: Partial<Places> }).probeAcross
/** Whether this request is for the second subreddit, where things are laid out and nothing is asked. */
const inTheOther = () => across()?.other?.toLowerCase() === context.subredditName.toLowerCase()
acrossFrom(() => {
	const places = across()
	return places?.post ? (places as Places) : undefined
})

type Report = { suite: string; recorded: string; appVersion: string; why: string; seconds: number; answers: Record<string, string> }

const LAUNCH = "probe:launchPost"
/** How much of an answer goes on one line of the log. */
const PIECE = 300
const last = (suite: string) => `probe:last:${suite}`
/** The suites this installation runs: every usual one, or only the ones it was built for. */
const names = () => (onlyOne() ? [onlyOne()!] : across()?.other ? ["across"] : givenToChange() ? Object.keys(setup) : askingFor() ? [askingFor()!] : Object.keys(suites))

/** Runs a suite, keeps the report, and logs it a line to a case between a BEGIN and an END. */
async function runSuite(name: string, why: string): Promise<Report> {
	const suite = every[name]
	if (!suite) throw new Error(`There's no suite called "${name}". There's ${Object.keys(every).join(", ")}.`)
	const run = Date.now().toString(36)
	const started = Date.now()
	console.log(`@@PROBE-BEGIN ${JSON.stringify({ run, suite: name, why, appVersion: context.appVersion })}`)
	const answers = await runCases(suite, subject, {
		prefix: `probe:${run}`,
		report: (caseName, answer) => {
			// A long line doesn't always make it through Reddit's logs, so a long answer goes in pieces.
			const pieces = Math.max(1, Math.ceil(answer.length / PIECE))
			for (let piece = 0; piece < pieces; piece++) console.log(`@@PROBE ${JSON.stringify({ run, name: caseName, piece: piece + 1, of: pieces, answer: answer.slice(piece * PIECE, (piece + 1) * PIECE) })}`)
		},
	})
	const report: Report = { suite: name, recorded: new Date().toISOString(), appVersion: context.appVersion, why, seconds: Math.round((Date.now() - started) / 100) / 10, answers }
	await redis.set(last(name), JSON.stringify(report))
	console.log(`@@PROBE-END ${JSON.stringify({ run, suite: name, cases: Object.keys(answers).length, seconds: report.seconds })}`)
	return report
}

/** Has a suite run in a request of its own, after however long it asks to be left alone first. */
const startSuite = (name: string, why: string, seconds = every[name]!.waitFirst ?? 0) => scheduler.runJob({ name: "suite", data: { suite: name, why }, runAt: new Date(Date.now() + seconds * 1000) })

/**
 * A job started from the upgrade trigger with no delay is run by the version being replaced, which has never heard
 * of it. A few seconds lets the new version take over first.
 */
const SETTLE_SECONDS = 5
/** How long a suite can go without finishing before the cron task takes it that the run has stalled. */
const STALLED_SECONDS = 150

const progress = () => `probe:run:${context.appVersion}`

/**
 * Starts the suites for this version of the app, unless they've been started. The upgrade trigger and the cron task
 * both ask. The cron task also picks a run up where it stopped, if it stopped.
 */
async function startOnce(why: string): Promise<string> {
	// A build made to try the page by hand leaves the suites alone.
	if (typeof QUIET !== "undefined" && QUIET) return "left alone, in a quiet build"
	if (inTheOther()) return `left alone: this is the subreddit things are laid out in (${(await layOut(false)).post})`
	// Built to change a subreddit that was given for it, and this isn't that one.
	if (givenToChange() && givenToChange()!.subreddit.toLowerCase() !== context.subredditName.toLowerCase()) return `left alone: this build is for r/${givenToChange()!.subreddit}`
	// Built to reach across, before there was anything to reach for.
	if (across()?.other && !across()?.post) return "left alone, until the other subreddit is laid out"
	if (typeof DELETED !== "undefined" && DELETED) await redis.set(THEIRS, DELETED)
	if (typeof DELETED_ACCOUNT !== "undefined" && DELETED_ACCOUNT) await redis.set(GONE, JSON.stringify(DELETED_ACCOUNT))
	if (typeof BANNED_ACCOUNT !== "undefined" && BANNED_ACCOUNT) await redis.set(BANNED, BANNED_ACCOUNT)
	if (typeof SHADOWBANNED_ACCOUNT !== "undefined" && SHADOWBANNED_ACCOUNT) await redis.set(SHADOWBANNED, JSON.stringify(SHADOWBANNED_ACCOUNT))
	const first = await redis.set(progress(), JSON.stringify({ done: [], at: Date.now() }), { nx: true })
	if (first) {
		try {
			await startSuite(names()[0]!, why, SETTLE_SECONDS)
		} catch (error) {
			// Reddit won't start a job in a minute that has had its sixty, which the last suite of a run sees to. Whoever
			// asks next should find nothing started, not a run that never will be.
			await redis.del(progress())
			throw error
		}
		return "started"
	}
	const { done, at } = JSON.parse((await redis.get(progress())) ?? "{}") as { done: string[]; at: number }
	const next = names().find((name) => !done.includes(name))
	if (!next) return "already ran"
	if (Date.now() - at < (STALLED_SECONDS + (every[next]!.waitFirst ?? 0)) * 1000) return "already started"
	await redis.set(progress(), JSON.stringify({ done, at: Date.now() }))
	await startSuite(next, why, 0)
	return `picked up at ${next}`
}

/**
 * What a new version does before anything else, once, as its upgrade trigger arrives: runs the suites that ask what
 * the version before left, and what the trigger carried. Only in a build that runs the usual suites. If the trigger
 * never comes, the cron task starts the rest without them, and a recording leaves their record as it was.
 */
async function arrive(sent: unknown): Promise<string> {
	if ((typeof QUIET !== "undefined" && QUIET) || givenToChange() || across()?.other || askingFor() || onlyOne()) return ""
	// Reddit sends a trigger twice now and then, and the second would find what the first took away.
	if (!(await redis.set(`probe:arrived:${context.appVersion}`, "t", { nx: true }))) return ""
	await redis.set(ARRIVED, JSON.stringify(sent))
	for (const name of Object.keys(arriving)) {
		try {
			await runSuite(name, "upgrade")
		} catch (error) {
			console.log(`@@PROBE-FAILED ${JSON.stringify({ suite: name, error: error instanceof Error ? error.message : String(error) })}`)
		}
	}
	return "Looked at what was left. "
}

/** Notes that a suite has had its turn, whether or not it got through it. */
async function finished(suite: string): Promise<void> {
	const { done = [] } = JSON.parse((await redis.get(progress())) ?? "{}") as { done?: string[] }
	await redis.set(progress(), JSON.stringify({ done: [...new Set([...done, suite])], at: Date.now() }))
}

/** The one post the probe is run from: the one made before if it's still there, else a new one. */
async function launchPost() {
	const known = await redis.get(LAUNCH)
	if (known) {
		try {
			const post = await reddit.getPostById(known as `t3_${string}`)
			if (!post.removed) return post
		} catch {
			// It's gone. Make another.
		}
	}
	const post = await reddit.submitCustomPost({ title: "devvit-emu probe: what does Reddit answer?" })
	await redis.set(LAUNCH, post.id)
	return post
}

const LAID = "probe:across:laid"
/** Which recording what's laid out was laid out for. */
const LAID_FOR = "probe:across:laidFor"
/**
 * Lays out, in the subreddit this request is for, what another installation reaches for: a post, a comment on it and
 * a wiki page. What was laid out before is kept if it's still there. Says what they are in the log, which is where
 * a recording reads them, every time it's asked: a line is cheap, and Reddit's logs lose one now and then. Each
 * version makes sure once that the post is still there, when it arrives or the first time its cron task asks, so
 * what a version says it laid out is there to be reached for.
 */
async function layOut(arrived: boolean): Promise<Places> {
	const kept = JSON.parse((await redis.get(LAID)) ?? "null") as Places | null
	let laid = kept
	const first = await redis.set(`probe:across:looked:${context.appVersion}`, "t", { nx: true })
	if (kept && (arrived || first)) {
		// Each recording has everything laid out afresh. How long ago a post was made shows in what's read back of
		// it, and a record shouldn't depend on how long it's been since the recording before.
		const run = across()?.run
		const another = run !== undefined && run !== (await redis.get(LAID_FOR))
		try {
			const post = await reddit.getPostById(kept.post as `t3_${string}`)
			if (post.removed) laid = null
			else if (another) {
				await reddit.getCommentById(kept.comment as `t1_${string}`).then((comment) => comment.delete()).catch(() => undefined)
				await post.delete()
				laid = null
			}
		} catch {
			laid = null
		}
	}
	if (!laid) {
		const post = await reddit.submitPost({ subredditName: context.subredditName, title: "devvit-emu probe: laid out to be read from another subreddit", text: "Left here by the probe. Another installation of it reads this from a subreddit of its own." })
		const comment = await reddit.submitComment({ id: post.id, text: "A comment laid out with it." })
		// A subreddit may have no wiki to write to. The rest is still worth reaching for, and how this went is part of the answer.
		const page = await tried(() => reddit.updateWikiPage({ subredditName: context.subredditName, page: LAID_PAGE, content: LAID_TEXT, reason: "A probe's page" }))
		laid = { other: context.subredditName, id: context.subredditId, post: post.id, comment: comment.id, type: (await reddit.getCurrentSubreddit()).type, page: page === "ok" ? "laid out" : page, elsewhere: across()?.elsewhere ?? "" }
		await redis.set(LAID, JSON.stringify(laid))
		if (across()?.run !== undefined) await redis.set(LAID_FOR, across()!.run!)
	}
	// Where nothing was built in, as in the emulator, whoever's asking from the first subreddit finds it here.
	if (!built && across()) Object.assign(across()!, { ...laid, elsewhere: across()!.elsewhere ?? laid.elsewhere })
	console.log(`@@PROBE-LAID ${JSON.stringify({ ...laid, run: across()?.run })}`)
	return laid
}

type Asked = { query: URLSearchParams; body: any; sent: string; headers: IncomingMessage["headers"]; quietFor: number }
/** An answer a route writes for itself, where it's how the answer is sent that's being asked about. */
type Written = { write: (res: ServerResponse) => Promise<void> }
/** Where what a page sent on its way out is kept, for the page to ask about when it's next opened. */
const ARRIVALS = "probe:arrivals"
/**
 * What this copy of the server holds in its own memory, which Reddit may or may not keep: how many times it's been
 * asked how long it remembers, when it started, when it last answered anything at all, and whatever it was told to
 * hold on to.
 */
let answered = 0
const born = Date.now()
let lastAsked = born
let held: Buffer | undefined

/** The parts of a request's context that are safe to give once named: every one of them is a name or an id that `setting` knows. */
const TOLD = new Set(["postId", "subredditId", "subredditName", "appName", "userId", "username"])
const MILLION = 1_000_000
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** What the server's own process says of itself, where it says. Nothing here names anyone. */
const itself = () => {
	const ask = <T>(what: () => T): T | undefined => {
		try {
			return what()
		} catch {
			return undefined
		}
	}
	const megabytes = (bytes: number | undefined) => (typeof bytes === "number" ? Math.round(bytes / MILLION) : undefined)
	const using = ask(() => process.memoryUsage())
	return {
		node: process.versions?.node,
		platform: process.platform,
		arch: process.arch,
		upFor: ask(() => Math.round(process.uptime())),
		megabytes: {
			inUse: megabytes(using?.rss),
			heap: megabytes(using?.heapUsed),
			outsideTheHeap: megabytes(using?.arrayBuffers),
			// What the machine or whatever it's kept in allows the process, where Node can tell.
			allowed: megabytes(ask(() => (process as any).constrainedMemory?.() as number | undefined)),
			free: megabytes(ask(() => (process as any).availableMemory?.() as number | undefined)),
		},
	}
}

/** Keeps a trigger as it was sent, for the cases that ask what Reddit sends. What's older than ten minutes is dropped. */
async function keep(body: unknown): Promise<void> {
	const now = Date.now()
	await redis.zAdd(SEEN, { member: JSON.stringify({ at: now, id: Math.random().toString(36).slice(2), body }), score: now })
	await redis.zRemRangeByScore(SEEN, 0, now - 600_000)
}

// Payments. The probe sells six things when it's uploaded with probe/payments.json in its devvit.json, which
// `node tools/record.ts --payments` does, and each has the app answer Reddit's order another way. Someone presses
// the buttons on its post, since buying takes somebody.

/** Only the kind of thing each part is. */
const kindsOf = (thing: any): unknown => (thing && typeof thing === "object" ? Object.fromEntries(Object.entries(thing).map(([key, held]) => [key, `a ${typeof held}`])) : `a ${typeof thing}`)
/**
 * The order the app was told of for each purchase, by the name the page gave that purchase to go with it, and the
 * last refund it was told of.
 */
const ordered = (purchase: string) => `probe:payments:ordered:${purchase}`
const REFUNDED = "probe:payments:refunded"
/** What a request that's nobody's was answered when it asked for orders. */
const NOBODYS = "probe:payments:nobodys"
/** An order's standing, by Reddit's name for it. */
const STANDING = ["UNSPECIFIED", "NEW", "CREATED", "PAID", "DELIVERED", "CANCELED", "REVERTED"]
/** The picture devvit.json gives the one product that has one, by its path from the assets folder. */
const PICTURE = "probe-pictured.png"
/**
 * What's said of a product's picture, wherever in something it's said. An address Reddit made is its own each
 * time, so it's told as where it is and what it's shaped like.
 */
const pictureSaid = (icon: string): string => {
	if (icon === PICTURE) return "the path devvit.json gave"
	if (!/^https?:\/\//.test(icon)) return icon
	const { host, pathname, search } = new URL(icon)
	return `a URL on ${host}, like ${pathname.replace(/[A-Za-z0-9_-]{6,}/g, "<an id>")}${search ? "?…" : ""}`
}
const pictures = (thing: any): any =>
	Array.isArray(thing) ? thing.map(pictures) : thing && typeof thing === "object" ? Object.fromEntries(Object.entries(thing).map(([key, held]) => [key, key === "icon" && typeof held === "string" ? pictureSaid(held) : pictures(held)])) : thing
const ordersOf = async (filters: object = {}): Promise<any[]> => ((await payments.getOrders({ limit: 100, ...filters })).orders ?? []) as any[]
const told = async (ask: () => Promise<unknown>, known: Parameters<typeof plain>[1] = []): Promise<unknown> => {
	try {
		return plain(await ask(), known)
	} catch (error) {
		return `REFUSED ${plain(error instanceof Error ? error.message.trim().replace(/\s*\n\s*/g, " / ").slice(0, 400) : String(error), known)}`
	}
}
/** What the app's endpoint was sent, and for whom, with what's this order's own named. */
const heard = async (key: string, known: Parameters<typeof plain>[1]): Promise<unknown> => {
	const kept = JSON.parse((await redis.get(key)) ?? "null") as { order: any; userId: string | null; postId: string | null } | null
	if (!kept) return "nothing"
	const more = [...called(String(kept.order?.id ?? ""), "order"), ...known]
	return {
		order: plain(pictures(kept.order), more),
		"for the buyer": kept.userId === context.userId,
		"looking at": kept.postId ? (kept.postId === context.postId ? "the post the page is on" : "another post") : "no post",
	}
}

const routes: Record<string, (asked: Asked) => Promise<unknown>> = {
	// Reddit posts an order here once its buyer has agreed. What the app answers is the product's to say.
	"POST /internal/payments/fulfill": async ({ body }) => {
		await redis.set(ordered(String(body?.metadata?.probe ?? "")), JSON.stringify({ order: body, userId: context.userId ?? null, postId: context.postId ?? null }), { expiration: new Date(Date.now() + 3_600_000) })
		const says = body?.products?.[0]?.metadata?.says
		if (says === "no") return { success: false, reason: "A probe's no" }
		if (says === "shrug") return {}
		if (says === "quiet") return { write: async (res) => void res.writeHead(200).end() } satisfies Written
		if (says === "broken") throw new Error("A probe's endpoint, failing")
		return { success: true }
	},
	"POST /internal/payments/refund": async ({ body }) => (await redis.set(REFUNDED, JSON.stringify({ order: body, userId: context.userId ?? null, postId: context.postId ?? null })), {}),
	// What the app sells, for the page to know whether there's anything to press.
	// And the pictures of those that have one, as the server is given them, for the page to try as an image.
	"GET /api/probe/payments": async () => {
		const products: any[] = payments ? await payments.getProducts().then((found: any) => found.products, () => []) : []
		return { skus: products.map((product) => product.sku as string), icons: Object.fromEntries(products.filter((product) => product.images?.icon).map((product) => [product.sku, product.images.icon])) }
	},
	// What the server knows once the page has been told how a purchase went: what the app was sent, and how the
	// order stands by then.
	"GET /api/probe/payments/after": async ({ query }) => {
		const purchase = query.get("probe") ?? ""
		const known: Parameters<typeof plain>[1] = [[purchase, "this purchase"], ...(await setting(devvit))]
		const kept = JSON.parse((await redis.get(ordered(purchase))) ?? "null") as { order: any } | null
		// The order the page was told of, or the one the app was, whichever there is.
		const id = query.get("order") || kept?.order?.id
		const order = id ? (await ordersOf().catch(() => [])).find((one) => one.id === id) : undefined
		return {
			"what the app's fulfillOrder was sent": await heard(ordered(purchase), known),
			"the order, as the server reads it afterwards": order ? { status: STANDING[order.status] ?? order.status, environment: order.environment } : id ? "not among the buyer's orders" : "there's no order to look for",
		}
	},
	// What the server is answered about products and orders, asked as whoever pressed the button.
	"POST /api/probe/payments/server": async () => {
		const known = await setting(devvit)
		const mine = await ordersOf()
		const delivered = mine.find((order) => STANDING[order.status] === "DELIVERED")
		const skus = async (filters: object) => told(async () => ((await payments.getProducts(filters)).products as any[]).map((product) => product.sku), known)
		// A request that's nobody's asks too: a job, started here and given a few seconds.
		await redis.del(NOBODYS)
		await scheduler.runJob({ name: "suite", data: { nobodys: true }, runAt: new Date() })
		let nobodys: string | undefined
		for (let tries = 0; tries < 20 && !(nobodys = await redis.get(NOBODYS)); tries++) await new Promise((resolve) => setTimeout(resolve, 500))
		const said = nobodys === undefined ? undefined : (JSON.parse(nobodys) as string)
		return {
			"the products, as the server is given them": await told(async () => pictures((await payments.getProducts()).products), known),
			"products asked for by sku": await skus({ skus: ["probe_no", "probe_yes", "probe_not_sold"] }),
			"products asked for by what's said of them": await skus({ metadata: { says: "shrug" } }),
			"the buyer's orders": await told(async () => {
				const found = await payments.getOrders({ limit: 100 })
				const orders = (found.orders ?? []) as any[]
				const times = orders.map((order) => new Date(order.createdAt).getTime())
				return {
					// Every kind of thing that was bought, with how each ended.
					"what was bought, and how each stands": [...new Set(orders.map((order) => `${order.products[0]?.sku}: ${STANDING[order.status] ?? order.status}`))].sort(),
					"the newest first": times.every((time, index) => index === 0 || time <= times[index - 1]!),
					"one that was delivered": delivered && plain(pictures(delivered), [...called(String(delivered.id), "order"), [String(delivered.metadata?.probe ?? ""), "a purchase"], ...known]),
					// Where a page begins and ends is Reddit's to name, and is named afresh each time.
					pageInfo: found.pageInfo && { ...found.pageInfo, endCursor: found.pageInfo.endCursor && "<a cursor>", startCursor: found.pageInfo.startCursor && "<a cursor>" },
				}
			}, known),
			"orders asked for by what was bought": await told(async () => (await ordersOf({ sku: "probe_no" })).every((order) => order.products[0]?.sku === "probe_no") && (await ordersOf({ sku: "probe_no" })).length > 0, known),
			"orders asked for by how they stand": await told(async () => {
				const found = await ordersOf({ status: STANDING.indexOf("DELIVERED") })
				return { "only those": found.every((order) => STANDING[order.status] === "DELIVERED"), "as many as were delivered": found.length === mine.filter((order) => STANDING[order.status] === "DELIVERED").length }
			}, known),
			"orders asked for of a buyer": {
				"by their name": await told(async () => ((await ordersOf({ buyer: context.username })).length === mine.length ? "the buyer's own" : `${(await ordersOf({ buyer: context.username })).length} of the buyer's ${mine.length}`), known),
				"by their id": await told(async () => ((await ordersOf({ buyer: context.userId })).length === mine.length ? "the buyer's own" : `${(await ordersOf({ buyer: context.userId })).length} of the buyer's ${mine.length}`), known),
				"who has bought nothing": await told(async () => ((await ordersOf({ buyer: (await reddit.getAppUser())?.username })).length === mine.length ? "every order the buyer has" : (await ordersOf({ buyer: (await reddit.getAppUser())?.username })).length), known),
			},
			"orders, a page at a time": await told(async () => {
				const first = await payments.getOrders({ limit: 1 })
				const next = first.pageInfo?.endCursor ? await payments.getOrders({ limit: 1, cursor: first.pageInfo.endCursor }) : undefined
				return { "the first page": { orders: first.orders.length, pageInfo: kindsOf(first.pageInfo) }, "the one after": next ? { orders: next.orders.length, "another order": next.orders[0]?.id !== first.orders[0]?.id } : "none" }
			}, known),
			// None would say an app is only ever given the orders of whoever its request is for.
			"orders, asked for by a request that's nobody's": said === undefined ? "(no answer came in ten seconds)" : said.startsWith("REFUSED") ? said : Number(said) === 0 ? "none" : Number(said) === mine.length ? "as many as the buyer has" : `${said}, where the buyer has ${mine.length}`,
			"an order said to be delivered, that was": delivered ? await told(() => payments.acknowledgeOrderDelivery(delivered.id), known) : "(not asked: nothing was delivered)",
			"an order said to be delivered, that isn't there": await told(() => payments.acknowledgeOrderDelivery("order_that_isnt_there"), known),
			"the last refund the app was told of": await heard(REFUNDED, known),
		}
	},
	"GET /api/probe/suites": async () => ({ suites: names().map((name) => ({ name, waitFirst: every[name]!.waitFirst ?? 0, cases: Object.keys(every[name]!.cases).length })) }),
	// The last run there was of each suite, whoever started it.
	"GET /api/probe/last": async () => {
		const stored = await Promise.all(names().map((name) => redis.get(last(name))))
		return { reports: Object.fromEntries(names().map((name, index) => [name, stored[index] ? (JSON.parse(stored[index]!) as Report) : null])) }
	},
	// The post's button, a suite to a request.
	"POST /api/probe/run": async ({ query }) => ({ report: await runSuite(query.get("suite") ?? names()[0]!, "button") }),
	"POST /internal/menu/launch": async () => ({ navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${(await launchPost()).id}` }),
	// More of the same post, which the suites never look at: a feed of them, for seeing what's done to one among others.
	"POST /internal/menu/another": async () => ({ navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${(await reddit.submitCustomPost({ title: "devvit-emu probe, another" })).id}` }),
	// On the subreddit things are laid out in, that's all that's done, and it's done as soon as the app arrives.
	// Uploaded with no post (`--unasked`), there's no post to make.
	"POST /internal/triggers/install": async ({ body }) => (await keep(body), { status: "success", message: inTheOther() ? `Laid out ${(await layOut(true)).post}` : askingFor() === "unasked" ? "No post to make" : `Launch post is ${(await launchPost()).id}` }),
	// A new version arrived. Every upload in a playtest is one, so this is what makes a recording run by itself.
	"POST /internal/triggers/upgrade": async ({ body }) => (await keep(body), { status: "success", message: inTheOther() ? `Laid out ${(await layOut(true)).post}` : `${await arrive(body)}Suites ${await startOnce("upgrade")}` }),
	// Every other trigger there is. What Reddit sends is kept, for the cases that ask what it sends.
	"POST /internal/triggers/seen": async ({ body }) => (await keep(body), {}),
	// Every minute, in case the trigger never came. It does something only the first time for each version.
	"POST /internal/cron/probe": async () => ({ status: await startOnce("cron") }),
	// One suite, then the next is started. The last says the whole run is done.
	"POST /internal/jobs/suite": async ({ body }) => {
		// Not a suite at all: a request that's nobody's, asking what orders there are, for the payments checks.
		if (body.data?.nobodys) return void (await redis.set(NOBODYS, JSON.stringify(await payments.getOrders({ limit: 100 }).then((found: any) => String(found.orders.length), (error: Error) => `REFUSED ${error.message}`)))), {}
		const { suite, why } = body.data as { suite: string; why: string }
		// Reddit runs a job twice now and then. A suite that has had its turn isn't given another, since some of
		// them change things that the ones after put back.
		if ((JSON.parse((await redis.get(progress())) ?? "{}") as { done?: string[] }).done?.includes(suite)) return void console.log(`@@PROBE-AGAIN ${JSON.stringify({ suite })}`), {}
		try {
			await runSuite(suite, why)
		} catch (error) {
			// The rest still get their turn.
			console.log(`@@PROBE-FAILED ${JSON.stringify({ suite, error: error instanceof Error ? error.message : String(error) })}`)
		}
		await finished(suite)
		const next = names()[names().indexOf(suite) + 1]
		if (next) await startSuite(next, why)
		else console.log(`@@PROBE-DONE ${JSON.stringify({ appVersion: context.appVersion, suites: names() })}`)
		return {}
	},
	// What the cases schedule when it's the scheduling they're asking about.
	"POST /internal/jobs/noop": async () => ({}),
	// What the cases start to find how often a recurring job runs: it keeps when it ran, under the key it's handed.
	"POST /internal/jobs/tick": async ({ body }) => {
		const at = Date.now()
		await redis.zAdd(`${TICKS}:${String(body.data?.key)}`, { member: String(at), score: at })
		return {}
	},

	// The external endpoint a probe uploaded with --external names, for a caller outside Reddit: says what came.
	"POST /external/probe": async ({ sent }) => ({ received: Buffer.byteLength(sent) }),

	// What the page's own checks ask, to find what may pass between a page and its server.

	// How much arrived, for the page to find how much may be sent.
	"POST /api/probe/echo": async ({ sent }) => ({ received: Buffer.byteLength(sent) }),
	// So many bytes back, for the page to find how much may be answered: made whole and sent at once, or sent a
	// million at a time so that the server never holds more than that of it.
	"GET /api/probe/big": async ({ query }) => {
		const bytes = Number(query.get("bytes")) || 0
		return {
			write: async (res) => {
				res.writeHead(200, { "content-type": "application/octet-stream", "content-length": bytes })
				if (query.get("how") !== "pieces") return void res.end(Buffer.alloc(bytes, "x"))
				const piece = Buffer.alloc(MILLION, "x")
				for (let left = bytes; left > 0; left -= MILLION) {
					// Only as fast as it's taken, or the pieces would pile up here and be held after all.
					if (!res.write(left < MILLION ? piece.subarray(0, left) : piece)) await new Promise((resolve) => res.once("drain", resolve))
				}
				res.end()
			},
		} satisfies Written
	},
	// An answer in three pieces two seconds apart that doesn't say how long it'll be, for the page to find whether
	// Reddit hands an answer on as it's written or keeps it until it's whole.
	"GET /api/probe/pieces": async () =>
		({
			write: async (res) => {
				res.writeHead(200, { "content-type": "text/plain; charset=utf-8" })
				res.write("one\n")
				await pause(2000)
				res.write("two\n")
				await pause(2000)
				res.end("three\n")
			},
		}) satisfies Written,
	// An answer after so many seconds, for the page to find how long one may take.
	"GET /api/probe/slow": async ({ query }) => {
		const seconds = Number(query.get("seconds")) || 0
		await pause(seconds * 1000)
		return { waited: seconds }
	},
	// So many bytes kept in memory, every one of them written to, for the page to find how much a server may hold.
	// Each asking lets go of what the last one held.
	"GET /api/probe/hold": async ({ query }) => {
		held = undefined
		held = Buffer.alloc(Number(query.get("bytes")) || 0, 1)
		return { holding: held.length, itself: itself() }
	},
	// What the server is: which Node, on what.
	"GET /api/probe/runtime": async () => ({ itself: itself() }),
	// Something a page sent that may have outlived it: a fetch marked keepalive, or a beacon. Kept with whether it
	// came as someone, since a beacon can't carry what a fetch does to say who's asking.
	"POST /api/probe/arrived": async ({ query, headers }) => {
		const now = Date.now()
		const arrival = { by: String(query.get("by")).slice(0, 80), at: now, asSomeone: Boolean(context.userId), withAuthorization: Boolean(headers.authorization), type: String(headers["content-type"] ?? "").split(";")[0] }
		await redis.zAdd(ARRIVALS, { member: JSON.stringify(arrival), score: now })
		await redis.zRemRangeByScore(ARRIVALS, 0, now - 3_600_000)
		return {}
	},
	// What has arrived that way in the last hour, newest last, with how long ago.
	"GET /api/probe/arrivals": async () => ({
		arrivals: (await redis.zRange(ARRIVALS, 0, 9e15, { by: "score" })).map((entry: { member: string }) => {
			const { at, ...rest } = JSON.parse(entry.member) as { at: number }
			return { ...rest, secondsAgo: Math.round((Date.now() - at) / 1000) }
		}),
	}),
	// How long this copy of the server has been going, how many times it's been asked this, and how long it had gone
	// without being asked anything at all. A copy that's kept answers with a count that goes up. A new one starts
	// again at one.
	// Answers at once, with nothing: what a page times a request there and back by.
	"GET /api/probe/nothing": async () => ({}),
	"GET /api/probe/memory": async ({ quietFor }) => ({ asked: ++answered, age: Math.round((Date.now() - born) / 1000), quietFor: Math.round(quietFor / 1000) }),
	// What the server is told of a page's request: who it's for and what they're looking at, each named and not
	// given, and which of Devvit's headers came with it.
	"GET /api/probe/whoami": async ({ headers }) => {
		const known = [...(context.postId ? called(context.postId, "post") : []), ...(await setting(devvit))]
		const told = Object.fromEntries(
			Object.entries(context as unknown as Record<string, unknown>)
				// What's said about the request, not the tools that come with it. Only the parts that are named above are
				// given, by their names. Of anything else, only what kind of thing it is.
				.filter(([, held]) => typeof held !== "function")
				.map(([key, held]) => [key, TOLD.has(key) && held ? plain(held, known) : `a ${held === null ? "null" : typeof held}`]),
		)
		return { context: told, headers: Object.keys(headers).filter((name) => name.startsWith("devvit-")).sort(), appVersion: context.appVersion }
	},
	// What only somebody signed in can be signed up for: the app's notifications, opted in to and out of again, and
	// the subreddit, joined. The page's check asks, as whoever pressed RUN TEST, and leaves them opted out.
	"POST /api/probe/signing-up": async () => {
		const me = context.userId
		if (!me) return "(not asked: nobody is signed in)"
		const name = (context as { username?: string }).username
		const known: Known = [[me, "the viewer's id"], ...(name ? ([[name, "the viewer"]] as Known) : []), ...(await setting(devvit))]
		const { notifications } = devvit
		const optedIn = () => asked(() => notifications.isOptedIn(me), known)
		const knownHere = [...known, ...(context.postId ? called(context.postId, "post") : [])]
		const toMe = (title: string) => ({ title, body: "Sent by the probe's RUN TEST, to whoever pressed it.", recipients: [{ userId: me, link: context.postId!, data: { probe: "yes" } }] })
		try {
			return {
				"opted in, before": await optedIn(),
				"opting in": await asked(() => notifications.optInCurrentUser(), known),
				"opted in, after": await optedIn(),
				"listed, after": await asked(async () => ((await notifications.listOptedInUsers({})).userIds?.includes(me) ? "listed" : "not listed"), known),
				// The one send Reddit would deliver: to somebody who has opted in. Whether it's sent is where an app Reddit
				// hasn't let send notifications would find out. Reddit sends one a day to somebody, so the second, at once,
				// is what that limit says, and RUN TEST is pressed once a day at most for this to be what it's about.
				"a notification to them, opted in": await asked(() => notifications.enqueue(toMe("A probe's notification")), knownHere),
				"another to them, at once": await asked(() => notifications.enqueue(toMe("A probe's second notification")), knownHere),
				"opting out": await asked(() => notifications.optOutCurrentUser(), known),
				"opted in, at the end": await optedIn(),
				"joining the subreddit": await asked(() => reddit.subscribeToCurrentSubreddit(), known),
			}
		} finally {
			await notifications.optOutCurrentUser().catch(() => undefined)
		}
	},
}

async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
	const quietFor = Date.now() - lastAsked
	lastAsked = Date.now()
	let sent = ""
	for await (const chunk of req) sent += chunk
	const url = new URL(req.url ?? "/", "http://probe")
	// Reddit takes an answer from a trigger, a task or a menu item only if it says how long it is.
	const answer = (status: number, body: unknown, text = JSON.stringify(body)) => res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text)
	const route = routes[`${req.method} ${url.pathname}`]
	if (!route) return void answer(404, { error: "No such route" })
	try {
		// Whatever was sent is handed on as it came. It's read as JSON only where that's what it is.
		const found = await route({ query: url.searchParams, sent, headers: req.headers, quietFor, body: sent.startsWith("{") ? JSON.parse(sent) : {} })
		if (typeof (found as Written | undefined)?.write === "function") await (found as Written).write(res)
		else answer(200, found)
	} catch (error) {
		console.error(`${req.method} ${req.url} failed:`, error)
		if (!res.headersSent) answer(500, { report: null, error: error instanceof Error ? error.message : String(error) })
	}
	lastAsked = Date.now()
}

createServer((req, res) => void onRequest(req, res)).listen(getServerPort())
