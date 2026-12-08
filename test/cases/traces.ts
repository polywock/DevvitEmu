import { asked, make, withComment, withPost } from "./api.ts"
import { called, plain, setting, type Case, type Known, type Suite } from "./run.ts"

/**
 * What things leave behind, which a mod tool reads: an account that's been deleted and what it had posted, what a
 * report leaves on a post or a comment and in the mod queue, what's said to editing a link, and how a user's history
 * is narrowed by when. Each case makes what it needs and takes it down again, but for the deleted account's, which
 * somebody made and can't take back.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Where the probe keeps a deleted account's name and the ids of a post and a comment it made, which only a person can
 * set up: an account made to post once and comment once on the subreddit, and then deleted. probe/.env names them as
 * PROBE_DELETED_ACCOUNT, PROBE_DELETED_ACCOUNT_POST and PROBE_DELETED_ACCOUNT_COMMENT.
 */
export const GONE = "probe:deleted-account"
export type Gone = { name: string; post: string; comment: string }
/** Where the probe keeps the name of an account Reddit has banned, named in probe/.env as PROBE_BANNED_ACCOUNT. */
export const BANNED = "probe:banned-account"
/**
 * Where the probe keeps the name of an account said to be shadowbanned, and the id of a post of theirs if there's one:
 * PROBE_SHADOWBANNED_ACCOUNT and PROBE_SHADOWBANNED_POST in probe/.env.
 */
export const SHADOWBANNED = "probe:shadowbanned-account"
export type Shadowbanned = { name: string; post?: string }

/** What the SDK and Reddit itself say of an account by its name, and of its posts and comments. */
const ofAccount = async (sdk: any, name: string, known: Known) => {
	const user = await sdk.reddit.getUserByUsername(name).catch((error: unknown) => error)
	return {
		"by name": user instanceof Error ? await asked(() => Promise.reject(user), known) : plain(user === undefined ? "<undefined>" : user.toJSON(), known),
		"asked of Reddit itself": await asked(() => sdk.userAbout(name), known),
		"their posts": await asked(async () => (await sdk.reddit.getPostsByUser({ username: name, limit: 5, pageSize: 5 }).all()).map((post: any) => post.id), known),
		"their comments": await asked(async () => (await sdk.reddit.getCommentsByUser({ username: name, limit: 5, pageSize: 5 }).all()).map((comment: any) => comment.id), known),
	}
}

/** Who wrote something, as an app sees it, and whether it's still up. */
const byWhom = (thing: any, known: Known): unknown =>
	plain(
		{
			authorName: thing.authorName,
			authorId: thing.authorId ?? "<undefined>",
			removed: thing.removed,
			spam: thing.spam,
			body: thing.body ?? "<undefined>",
		},
		known,
	)

/** What reporting something leaves on it, read back a few seconds on. */
const reports = (thing: any): unknown => ({ number: thing.numberOfReports, "users' reasons": thing.userReportReasons, "moderators' reasons": thing.modReportReasons })

/** Whether something is among the first hundred of the mod queue. */
const queued = async (sdk: any, id: string, type: "post" | "comment"): Promise<boolean> =>
	((await sdk.reddit.getModQueue({ subreddit: sdk.context.subredditName, type, limit: 100, pageSize: 100 }).all()) as any[]).some((thing) => thing.id === id)

/** Reports something twice, as the app, and says what each left. */
const reported = (read: (sdk: any, id: string) => Promise<any>, type: "post" | "comment") => async (thing: any, known: Known, sdk: any) => {
	const before = await asked(async () => reports(await read(sdk, thing.id)), known)
	const first = await asked(() => sdk.reddit.report(thing, { reason: "A probe's report" }), known)
	await wait(3000)
	const once = { reports: await asked(async () => reports(await read(sdk, thing.id)), known), "in the mod queue": await queued(sdk, thing.id, type) }
	const second = await asked(() => sdk.reddit.report(thing, { reason: "A probe's second report" }), known)
	await wait(3000)
	return { before, "reported": first, once, "reported again": second, twice: await asked(async () => reports(await read(sdk, thing.id)), known) }
}

const SPANS: Record<string, number> = { hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000 }

/**
 * The app's own history for a timeframe: whether it has a post made just now, and whether it has anything older than
 * the timeframe, which says whether Reddit narrows the list by it or leaves that to the app.
 */
const history = async (sdk: any, post: string, timeframe: string, sort = "new"): Promise<unknown> => {
	const app = await sdk.reddit.getAppUser()
	const items = (await sdk.reddit.getCommentsAndPostsByUser({ username: app.username, sort, timeframe, limit: 100, pageSize: 100 }).all()) as any[]
	const since = Date.now() - (SPANS[timeframe] ?? Infinity)
	return { "has the new post": items.some((item) => item.id === post), "has older than the timeframe": items.some((item) => new Date(item.createdAt).getTime() < since) }
}

const cases: Record<string, Case> = {
	// An account that's been deleted, and what it left
	"an account that's been deleted": async (sdk) => {
		const kept = await sdk.redis.get(GONE)
		if (!kept) return "(not asked: probe/.env names no deleted account)"
		const gone = JSON.parse(kept) as Gone
		const known: Known = [[gone.name, "somebody"], ...called(gone.post, "their post"), ...called(gone.comment, "their comment"), ...(await setting(sdk))]
		const user = await sdk.reddit.getUserByUsername(gone.name).catch((error: unknown) => error)
		return {
			"by name": user instanceof Error ? await asked(() => Promise.reject(user), known) : plain(user === undefined ? "<undefined>" : user.toJSON(), known),
			"their posts": await asked(async () => (await sdk.reddit.getPostsByUser({ username: gone.name, limit: 5, pageSize: 5 }).all()).map((post: any) => post.id), known),
			"their comments": await asked(async () => (await sdk.reddit.getCommentsByUser({ username: gone.name, limit: 5, pageSize: 5 }).all()).map((comment: any) => comment.id), known),
			"their post": await asked(async () => byWhom(await sdk.reddit.getPostById(gone.post), known), known),
			"their comment": await asked(async () => byWhom(await sdk.reddit.getCommentById(gone.comment), known), known),
		}
	},

	// An account Reddit has banned, as the SDK says and as Reddit itself answers, which is what code asks that wants
	// to know why somebody isn't there.
	"an account Reddit has banned": async (sdk) => {
		const name = await sdk.redis.get(BANNED)
		if (!name) return "(not asked: probe/.env names no banned account)"
		return ofAccount(sdk, name, [[name, "somebody"], ...(await setting(sdk))])
	},
	"an account said to be shadowbanned": async (sdk) => {
		const kept = await sdk.redis.get(SHADOWBANNED)
		if (!kept) return "(not asked: probe/.env names no shadowbanned account)"
		const { name, post } = JSON.parse(kept) as Shadowbanned
		const known: Known = [[name, "somebody"], ...(post ? called(post, "their post") : []), ...(await setting(sdk))]
		return {
			...(await ofAccount(sdk, name, known)),
			// Somewhere else, and read the way an app reads somebody's post wherever it is.
			"their post": post
				? await asked(async () => {
						const read = await sdk.reddit.getPostById(post)
						// Their id is theirs, and named as their name is.
						return byWhom(read, read.authorId ? [[read.authorId, "their id"], ...known] : known)
					}, known)
				: "(not asked: no post of theirs named)",
		}
	},

	// The app's own account, whose profile is the app's: what it's said to be called and to say
	"the app's profile": async (sdk) => {
		const app = await sdk.reddit.getAppUser()
		const raw = (await sdk.userAbout(app.username)) as any
		const profile = raw?.data?.subreddit
		const title = profile?.title
		return plain(
			{
				// Said by what it is rather than as it is, since what an app is titled is its developer's.
				displayName: app.displayName === title ? "its profile's title" : app.displayName === app.username ? "its name" : "something else",
				"its profile's title": title ? "written" : title === "" ? "" : "<undefined>",
				about: app.about,
				nsfw: app.nsfw,
				"its profile's description": profile?.publicDescription ?? "<undefined>",
				"its profile marked NSFW": profile?.over18 ?? "<undefined>",
			},
			await setting(sdk),
		)
	},

	// What a report leaves
	"a post the app reports, twice": withPost("text", reported((sdk, id) => sdk.reddit.getPostById(id), "post")),
	"a comment the app reports, twice": withComment(reported((sdk, id) => sdk.reddit.getCommentById(id), "comment")),

	// Editing what isn't text
	"a link's text, edited": withPost("a link", async (post, known, sdk) => {
		const edited = await asked(() => post.edit({ text: "A link has no text to edit." }), known)
		await wait(2000)
		return { edited, "read back": await asked(async () => byWhom(await sdk.reddit.getPostById(post.id), known), known) }
	}),

	// A user's history, narrowed by when
	"the app's history, by timeframe": async (sdk) => {
		const post = await make(sdk)
		try {
			await wait(3000)
			return {
				"all, newest first": await history(sdk, post.id, "all"),
				"week, newest first": await history(sdk, post.id, "week"),
				"hour, newest first": await history(sdk, post.id, "hour"),
				"hour, top": await history(sdk, post.id, "hour", "top"),
			}
		} finally {
			await post.delete().catch(() => undefined)
		}
	},
}

/** A few at a time: each waits on Reddit a few seconds, and Reddit gives a request half a minute. */
export const traces: Suite = { subject: (sdk) => sdk, cases, atOnce: 4 }
