import { asked, kinds, make, shown, withComment, withPost } from "./api.ts"
import { called, plain, setting, type Case, type Known, type Suite } from "./run.ts"

/**
 * The rarer calls of the Reddit API, which the emulator either refused as not there or answered on a reading of
 * Devvit's own code: a subreddit's rules, what a moderator does beyond removing, highlights, search, and the few
 * things asked of Reddit's newer API. Each case makes what it needs on the subreddit and takes it away again.
 *
 * Nothing here changes how the subreddit itself is set up, and what's the subreddit's or the account's own
 * business is given only as the kind of thing it is.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The rules a case made, by the key it named them with, in the order the subreddit has them. */
const ours = async (sdk: any, key: string): Promise<any[]> => ((await sdk.reddit.getRules(sdk.context.subredditName)) as any[]).filter((rule) => String(rule.shortName).includes(key))
/** Takes away every rule a case made, however far it got. */
const cleared = async (sdk: any, key: string): Promise<void> => {
	for (const rule of await ours(sdk, key).catch(() => [])) await rule.delete().catch(() => undefined)
}

/**
 * Rules are the subreddit's own, and there's one list of them: two cases changing it at once would each see the
 * other's, and one that puts them in order would put the other's in order too. So these go one at a time.
 */
const turns = (): ((run: Case) => Case) => {
	let last: Promise<unknown> = Promise.resolve()
	return (run) => (sdk, key) => {
		const next = last.then(() => run(sdk, key))
		last = next.catch(() => undefined)
		return next
	}
}
const inTurn = turns()
/**
 * A subreddit's highlights are one list too, and it was while more went on at once that Reddit said of a post it
 * had just highlighted that it wasn't. So these take turns as well, and give Reddit a moment before asking.
 */
const highlightInTurn = turns()

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Where the probe keeps the id and the author of somebody else's post, from one recording to the next. */
export const THEIRS = "probe:somebody-elses-post"

/**
 * How a post or a comment stands with the moderators, asked a part at a time: its own account of itself leaves out
 * when it was approved and when it was taken down, and an app deciding whether something is still up reads those.
 */
const standing = (thing: any, known: Known): unknown =>
	plain(
		{
			authorName: thing.authorName,
			approved: thing.approved,
			approvedAtUtc: thing.approvedAtUtc,
			removed: thing.removed,
			spam: thing.spam,
			bannedAtUtc: thing.bannedAtUtc,
			...("removedByCategory" in thing ? { removedBy: thing.removedBy ?? "<undefined>", removedByCategory: thing.removedByCategory ?? "<undefined>" } : {}),
		},
		known,
	)
/** The same of a post once something's been done to it, a few seconds on, so that it's how things stay. */
const postAfter = (does: (post: any) => Promise<unknown>): Case =>
	withPost("text", async (post, known, sdk) => (await does(post), await wait(3000), asked(async () => standing(await sdk.reddit.getPostById(post.id), known), known)))
const commentAfter = (does: (comment: any) => Promise<unknown>): Case =>
	withComment(async (comment, known, sdk) => (await does(comment), await wait(3000), asked(async () => standing(await sdk.reddit.getCommentById(comment.id), known), known)))

/** Makes a text post of some Markdown, and answers with what Reddit made of it. */
const written = (text: string): Case => async (sdk) => {
	const post = await sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "A probe's post: what's made of Markdown", text })
	try {
		return await asked(async () => (await sdk.reddit.getPostById(post.id)).bodyHtml, await setting(sdk))
	} finally {
		await post.delete().catch(() => undefined)
	}
}

const cases: Record<string, Case> = {
	// How something stands once it's been approved, taken down or deleted
	"how a post stands, as it's made": postAfter(async () => undefined),
	"how a post stands, approved": postAfter((post) => post.approve()),
	"how a post stands, removed": postAfter((post) => post.remove()),
	"how a post stands, removed as spam": postAfter((post) => post.remove(true)),
	"how a post stands, removed and approved again": postAfter(async (post) => (await post.remove(), await wait(2000), await post.approve())),
	"how a post stands, deleted": postAfter((post) => post.delete()),
	"how a comment stands, removed": commentAfter((comment) => comment.remove()),
	"how a comment stands, removed as spam": commentAfter((comment) => comment.remove(true)),
	"how a comment stands, deleted": commentAfter((comment) => comment.delete()),
	// Everything else here is the app's own, and Reddit calls whoever removes their own post its author. These two
	// ask about somebody else's, which takes somebody: a person makes a text post with DELETE in its title, a recording
	// removes it and puts it back and keeps its id, the person deletes it, and the next recording reads it again.
	// A post that was deleted before any recording saw it is named in probe/.env as PROBE_DELETED_POST instead.
	// A case that had nothing to look at says it wasn't asked, and the record keeps what it had.
	"somebody else's post, removed by the app and put back": async (sdk) => {
		const app = await sdk.reddit.getAppUser()
		const listed = (await sdk.reddit.getNewPosts({ subredditName: sdk.context.subredditName, limit: 100, pageSize: 100 }).all()) as any[]
		const theirs = listed.find((post) => /DELETE/i.test(post.title) && post.authorName !== app?.username && post.authorName !== "[deleted]" && !post.removed && !post.spam)
		if (!theirs) return "(not asked: nobody but the app has a post here with DELETE in its title)"
		const known: Known = [[theirs.authorName, "somebody"], ...called(theirs.id, "post"), ...(await setting(sdk))]
		try {
			await theirs.remove()
			await wait(3000)
			const removed = await asked(async () => standing(await sdk.reddit.getPostById(theirs.id), known), known)
			await theirs.approve()
			await wait(3000)
			const back = await asked(async () => standing(await sdk.reddit.getPostById(theirs.id), known), known)
			// Only its author can delete a post. What an app that tries is told, and whether anything came of it.
			const deleting = await asked(() => theirs.delete(), known)
			await wait(3000)
			// How it stood before isn't said: a post a recording has been at already was approved by it.
			return { removed, "put back": back, "deleted by the app": deleting, "and then": await asked(async () => standing(await sdk.reddit.getPostById(theirs.id), known), known) }
		} finally {
			await theirs.approve().catch(() => undefined)
			// Kept last, so that the case below, which runs beside this one, reads what the recording before left.
			await sdk.redis.set(THEIRS, `${theirs.id} ${theirs.authorName}`)
		}
	},
	"somebody else's post, once they've deleted it": async (sdk) => {
		const [id, author] = String((await sdk.redis.get(THEIRS)) ?? "").split(" ")
		if (!id) return "(not asked: no post of somebody else's was kept from a recording before)"
		const known: Known = [[author ?? "", "somebody"], ...called(id, "post"), ...(await setting(sdk))]
		const read = await sdk.reddit.getPostById(id).catch((error: unknown) => error)
		if (read instanceof Error) return asked(() => Promise.reject(read), known)
		if (read.authorName !== "[deleted]") return "(not asked: the post that was kept hasn't been deleted)"
		return standing(read, known)
	},

	// A subreddit's rules
	"a rule, made and listed": inTurn(async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		try {
			const made = await asked(() => sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key}`, description: "Made by a **probe**.", kind: "all", violationReason: "It broke a probe's rule" }), known)
			const listed = await asked(async () => (await ours(sdk, key))[0], known)
			return { made, listed }
		} finally {
			await cleared(sdk, key)
		}
	}),
	"a rule, changed": inTurn(async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		try {
			await sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key}`, description: "As it was made.", kind: "link" })
			const rule = (await ours(sdk, key))[0]
			const changed = await asked(() => rule.update({ shortName: `Probe ${key} again`, description: "As it was changed.", kind: "comment", violationReason: "A new reason" }), known)
			return { changed, "read back": await asked(async () => (await ours(sdk, key))[0], known) }
		} finally {
			await cleared(sdk, key)
		}
	}),
	"two rules, put the other way round": inTurn(async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		try {
			await sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key} one`, kind: "all" })
			await sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key} two`, kind: "all" })
			const before = (await ours(sdk, key)).map((rule) => rule.shortName)
			// Every rule the subreddit has, ours turned round among them, since the order asked for is of all of them.
			const all = (await sdk.reddit.getRules(sdk.context.subredditName)) as any[]
			const [one, two] = await ours(sdk, key)
			const reordered = await asked(() => sdk.reddit.reorderRules(sdk.context.subredditName, all.map((rule) => (rule.shortName === one.shortName ? two : rule.shortName === two.shortName ? one : rule))), known)
			return shown({ before, reordered, after: (await ours(sdk, key)).map((rule) => rule.shortName) }, known)
		} finally {
			await cleared(sdk, key)
		}
	}),
	"a rule by a name that's taken": inTurn(async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		try {
			await sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key}`, kind: "all" })
			const again = await asked(() => sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key}`, kind: "all" }), known)
			// Nothing is said either way, so this is how many there are by that name afterwards.
			return { again, "by that name afterwards": (await ours(sdk, key)).length }
		} finally {
			await cleared(sdk, key)
		}
	}),
	"a rule with no name, and one of no kind there is": inTurn(async (sdk, key) => {
		try {
			return {
				"no name": await asked(() => sdk.reddit.createRule(sdk.context.subredditName, { shortName: "", kind: "all" })),
				"no such kind": await asked(() => sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key}`, kind: "everything" }), [[key, "key"]]),
				"the kinds of those listed afterwards": (await ours(sdk, key)).map((rule) => rule.kind),
			}
		} finally {
			await cleared(sdk, key)
		}
	}),
	"a rule taken away": inTurn(async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		try {
			await sdk.reddit.createRule(sdk.context.subredditName, { shortName: `Probe ${key}`, kind: "all" })
			const rule = (await ours(sdk, key))[0]
			return { "taken away": await asked(() => rule.delete(), known), "still listed": (await ours(sdk, key)).length > 0, "taken away again": await asked(() => rule.delete(), known) }
		} finally {
			await cleared(sdk, key)
		}
	}),

	// What a moderator does, beyond removing
	"a post, held for moderators to look at": withPost("text", async (post, known, sdk) => {
		const held = await asked(() => post.filter({ reason: "A probe's reason" }), known)
		const read = await sdk.reddit.getPostById(post.id)
		const queued = await asked(async () => (await sdk.reddit.getModQueue({ subreddit: sdk.context.subredditName, type: "post", limit: 25 }).all()).some((one: any) => one.id === post.id), known)
		return { held, "read back": { removed: read.removed, spam: read.spam, approved: read.approved, removedByCategory: read.removedByCategory ?? "<undefined>" }, "in the queue": queued }
	}),
	"a comment, held for moderators to look at": withComment(async (comment, known, sdk) => {
		const held = await asked(() => comment.filter({ reason: "A probe's reason" }), known)
		const read = await sdk.reddit.getCommentById(comment.id)
		return { held, "read back": { removed: read.removed, spam: read.spam, approved: read.approved } }
	}),
	"reports of a post, snoozed": withPost("text", async (post, known) => ({ snoozed: await asked(() => post.snoozeReports("A probe's reason"), known), "let through again": await asked(() => post.unsnoozeReports("A probe's reason"), known) })),
	"how much of a post's comments are folded away": withPost("text", async (post, known) => ({
		strict: await asked(() => post.updateCrowdControlLevel("STRICT"), known),
		off: await asked(() => post.updateCrowdControlLevel("OFF"), known),
		"no such level": await asked(() => post.updateCrowdControlLevel("EVERYTHING"), known),
	})),
	"a comment that was folded away, shown": withComment(async (comment, known) => asked(() => comment.showComment(), known)),
	"a post, hidden and read back": withPost("text", async (post, known, sdk) => {
		const hidden = await asked(() => post.hide(), known)
		const read = (await sdk.reddit.getPostById(post.id)).hidden
		const shownAgain = await asked(() => post.unhide(), known)
		return { hidden, "read back": read, "shown again": shownAgain, "read back again": (await sdk.reddit.getPostById(post.id)).hidden }
	}),
	"reports of a post passed over, and read back": withPost("text", async (post, known, sdk) => {
		const passed = await asked(() => post.ignoreReports(), known)
		const read = (await sdk.reddit.getPostById(post.id)).ignoringReports
		const heeded = await asked(() => post.unignoreReports(), known)
		return { "passed over": passed, "read back": read, heeded, "read back again": (await sdk.reddit.getPostById(post.id)).ignoringReports }
	}),

	// Highlights, and whether one is the same thing as a post that's stickied
	"a post, highlighted": highlightInTurn(withPost("text", async (post, known, sdk) => {
		const subreddit = await sdk.reddit.getCurrentSubreddit()
		const highlighted = await asked(() => post.highlight(), known)
		await wait(2000)
		const answer = {
			highlighted,
			"is highlighted": await asked(() => post.isHighlighted(), known),
			"among the subreddit's": await asked(async () => (await subreddit.getHighlightedPosts()).filter((one: any) => one.postId === post.id), known),
			"stickied, read back": (await sdk.reddit.getPostById(post.id)).stickied,
		}
		const taken = await asked(() => post.unhighlight(), known)
		await wait(2000)
		return { ...answer, "taken out": taken, "is highlighted, after": await asked(() => post.isHighlighted(), known) }
	})),
	"a post, stickied: whether that's a highlight": highlightInTurn(withPost("text", async (post, known) => {
		const stickied = await asked(() => post.sticky(), known)
		await wait(2000)
		const answer = { stickied, "is highlighted": await asked(() => post.isHighlighted(), known) }
		await post.unsticky().catch(() => undefined)
		return answer
	})),
	"a highlight until a time, with a label": highlightInTurn(withPost("text", async (post, known, sdk) => {
		const subreddit = await sdk.reddit.getCurrentSubreddit()
		const highlighted = await asked(() => post.highlight({ highlightUntil: new Date(Date.now() + 3_600_000), highlightLabelType: "announcement" }), known)
		await wait(2000)
		const listed = await asked(async () => {
			const found = (await subreddit.getHighlightedPosts()).find((one: any) => one.postId === post.id)
			return found && { ...found, highlightedUntil: found.highlightedUntil ? "<in an hour>" : "<undefined>" }
		}, known)
		await post.unhighlight().catch(() => undefined)
		return { highlighted, listed }
	})),

	// What Reddit makes of Markdown, which a post hands back beside what was written
	"what a post's text becomes: marks in a line": written("*Leaning*, **bold**, ***both***, ~~struck~~, `as typed`, 2^nd and x^(to the y), [a link](https://example.com/a?b=1&c=2 \"Its title\"), https://example.com/bare, u/reddit, r/redditdev and >!kept back!<."),
	"what a post's text becomes: lines and what's escaped": written("One\ntwo\n\nThree  \nfour\\\nfive\n\n\\*Not leaning\\*, 2 < 3 & 4 > 1, <b>not a tag</b> and \"quoted\"."),
	"what a post's text becomes: headings, a rule and a quote": written("# First\n\n## Second\n\n###### Sixth\n\n---\n\n> Quoted\n> twice\n>\n> And again, with **marks**."),
	"what a post's text becomes: lists": written("* one\n* two\n  * under two\n  * and again\n* three\n\n1. first\n2. second\n\n- a dash\n\n7. starting at seven"),
	"what a post's text becomes: code": written("Before\n\n    let a = 1\n    **as typed** <here>\n\n```\nfenced *too*\n  kept in\n```\n\nAfter"),
	"what a post's text becomes: a table": written("| Player | Score | Note |\n|:--|--:|:-:|\n| alice | **12** | first |\n| bob | 9 | |"),

	// Looking for posts
	"posts searched for in the subreddit": async (sdk) => asked(async () => kinds(await sdk.reddit.searchPosts({ query: "probe", subredditName: sdk.context.subredditName, limit: 5, pageSize: 5 }).all())),
	"a search with nothing to look for": async (sdk) => asked(async () => kinds(await sdk.reddit.searchPosts({ query: "", subredditName: sdk.context.subredditName, limit: 5, pageSize: 5 }).all())),
	"the other posts of the same link": async (sdk) => {
		const post = await make(sdk, "a link")
		try {
			return await asked(async () => kinds(await post.getDuplicates({ limit: 5, pageSize: 5 }).all()))
		} finally {
			await post.delete().catch(() => undefined)
		}
	},
	"a post's thumbnail": withPost("text", async (post, known) => asked(async () => kinds(await post.getEnrichedThumbnail()), known)),

	// People and the place, by Reddit's newer API
	"the app's trophies": async (sdk) => asked(async () => kinds(await (await sdk.reddit.getAppUser()).getTrophies())),
	"the app's social links": async (sdk) => asked(async () => kinds(await (await sdk.reddit.getAppUser()).getSocialLinks())),
	"the subreddit's leaderboard": async (sdk) => asked(async () => kinds(await sdk.reddit.getSubredditLeaderboard(sdk.context.subredditId))),
	"the subreddit's styles": async (sdk) => asked(async () => kinds(await sdk.reddit.getSubredditStyles(sdk.context.subredditId))),
	"the subreddits the app has joined": async (sdk) => asked(async () => kinds(await sdk.reddit.getSubscribedSubredditsForCurrentUser({ limit: 5, pageSize: 5 }).all())),
	"a short address to share the subreddit by": async (sdk) =>
		asked(async () => String(await sdk.reddit.createShareUrl(`https://www.reddit.com/r/${sdk.context.subredditName}/`)).replace(/\/s\/[A-Za-z0-9]+/, "/s/<a code>"), await setting(sdk)),
	"a short address for somewhere that isn't Reddit": async (sdk) => asked(() => sdk.reddit.createShareUrl("https://example.com/somewhere")),
}

/**
 * Several at a time, since Reddit gives a request half a minute and four at a time came to 29 seconds. The ones about
 * rules take turns among themselves, and the ones about highlights, whatever else is going on.
 */
export const tail: Suite = { subject: (sdk) => sdk, cases, atOnce: 8 }
