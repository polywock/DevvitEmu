import { asked, kinds, say, shown } from "./api.ts"
import { called, plain, setting, type Case, type Known, type Suite } from "./run.ts"

/**
 * What Reddit answers an app that reaches out of the subreddit its request is for. Three places come into it. The
 * cases are asked from one subreddit the app is installed on. The other is a second one it's installed on, where a
 * post, a comment and a wiki page were laid out beforehand for these to reach for. Elsewhere is a subreddit the app
 * isn't installed on at all, which is only ever read: nothing is written there, since it's nobody's to write to.
 * And there may be a fourth, lent: one the app isn't installed on either, whose owner has said it may be written to,
 * which is the only way to ask what Reddit says to that. With none lent, those cases say they weren't asked.
 *
 * What's the other subreddit's or elsewhere's own business is named or reduced to its kind, as everywhere.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The places the cases reach for, which whoever runs the suite knows and the cases are told. */
export type Places = {
	/** The second subreddit the app is installed on, and its id. */
	other: string
	id: string
	/** A post laid out there, and a comment on it. */
	post: string
	comment: string
	/** What that installation was told its own subreddit's type was: the other is public where a playtest's is private. */
	type: string
	/** How laying out its wiki page went there: "laid out", or what Reddit refused it with. */
	page: string
	/** A subreddit the app isn't installed on. */
	elsewhere: string
	/** Another the app isn't installed on, which its owner has lent to be written to, or nothing. */
	lent?: string
}

/** The wiki page laid out in the other subreddit, and what it holds. */
export const LAID_PAGE = "probe/across"
export const LAID_TEXT = "Laid out by the probe, to be read from another subreddit."

let places: () => Places | undefined = () => undefined
/** Says where the cases find out which places to reach for. Until someone has, every case answers that it wasn't asked. */
export const acrossFrom = (where: () => Places | undefined): void => {
	places = where
}

/** A case that's told the places, and what in an answer to call by a name: them, on top of what's known of here. */
const across = (ask: (sdk: any, at: Places, known: Known, key: string) => Promise<unknown>): Case => async (sdk, key) => {
	const at = places()
	if (!at) return "(not asked: no other subreddit was laid out)"
	const known: Known = [
		[key, "key"],
		...called(at.post, "the other's post"),
		...called(at.comment, "the other's comment"),
		[at.id, "the other subreddit's id"],
		[at.id.replace(/^t5_/, ""), "the other subreddit's id, bare"],
		[at.other, "the other subreddit"],
		[at.elsewhere, "elsewhere"],
		[at.lent ?? "", "the lent subreddit"],
		...(await setting(sdk)),
	]
	return ask(sdk, at, known, key)
}

/** A case about the subreddit that was lent to be written to, which there may not be. */
const lent = (ask: (sdk: any, to: string, known: Known, key: string) => Promise<unknown>): Case =>
	across(async (sdk, at, known, key) => (at.lent ? ask(sdk, at.lent, known, key) : "(not asked: no subreddit was lent to be written to)"))

/** A subreddit as it's handed over, without its settings, which are its own. */
const subreddit = (found: any, known: Known): unknown => {
	const { settings: _its, ...rest } = typeof found?.toJSON === "function" ? found.toJSON() : found
	return plain(rest, known)
}

/** Makes something in the other subreddit, says where Reddit put it, and takes it down again. */
const madeThere = async (attempt: () => Promise<any>, known: Known): Promise<unknown> =>
	asked(async () => {
		const made = await attempt()
		try {
			return { subredditName: made.subredditName, authorName: made.authorName }
		} finally {
			await made?.delete?.().catch(() => undefined)
		}
	}, known)

/**
 * Names nobody can have, being longer than Reddit's twenty letters. There are two since the emulator makes whoever
 * is banned, and the letter has to be to somebody there isn't there too.
 */
const NO_ONE = "probe_of_no_such_user_x9q7"
const NO_ONE_TO_BAN = "probe_of_no_such_user_x9q8"
const banned = async (sdk: any, subredditName: string, known: Known): Promise<unknown> => ({
	banned: await asked(() => sdk.reddit.banUser({ subredditName, username: NO_ONE_TO_BAN, duration: 1, reason: "A probe's ban" }), known),
	"let back in": await asked(() => sdk.reddit.unbanUser(NO_ONE_TO_BAN, subredditName), known),
})
const writtenTo = async (sdk: any, subredditName: string): Promise<unknown> => {
	await sdk.reddit.modMail.createConversation({ subredditName, to: NO_ONE, subject: "A probe's letter", body: "To nobody." })
	return "written"
}
const modmailOf = async (sdk: any, subreddits?: string[]): Promise<unknown> => {
	const { conversationIds } = await sdk.reddit.modMail.getConversations({ ...(subreddits ? { subreddits } : {}), limit: 1, state: "all" })
	return Array.isArray(conversationIds) ? "a list" : kinds(conversationIds)
}

const cases: Record<string, Case> = {
	// The wiki
	"the other's wiki page, read": across((sdk, at, known) => asked(() => sdk.reddit.getWikiPage(at.other, LAID_PAGE), known)),
	"a page of the other's wiki that isn't there": across((sdk, at, known) => asked(() => sdk.reddit.getWikiPage(at.other, "probe/nothing-here"), known)),
	// Only whether the one that was laid out is among them: what else is there is whatever recordings before left.
	"the other's wiki pages, listed": across(async (sdk, at, known) => asked(async () => ({ "has the page laid out there": ((await sdk.reddit.getWikiPages(at.other)) as string[]).includes(LAID_PAGE) }), known)),
	"a page of the other's wiki, written and read back": across(async (sdk, at, known, key) => {
		const page = { subredditName: at.other, page: "probe/from-another" }
		const written = await asked(() => sdk.reddit.updateWikiPage({ ...page, content: `Written from another subreddit.\n\n${key}`, reason: "A probe's edit, from another subreddit" }), known)
		return { written, read: await asked(() => sdk.reddit.getWikiPage(page.subredditName, page.page), known) }
	}),
	"elsewhere's wiki, read": across(async (sdk, at, known) => asked(async () => kinds((await sdk.reddit.getWikiPage(at.elsewhere, "index")).toJSON?.() ?? {}), known)),
	"elsewhere's wiki pages, listed": across(async (sdk, at, known) => asked(async () => kinds(await sdk.reddit.getWikiPages(at.elsewhere)), known)),
	"a page of elsewhere's wiki that isn't there": across((sdk, at, known) => asked(() => sdk.reddit.getWikiPage(at.elsewhere, "probe/nothing-here"), known)),

	// Posts and comments
	"the other's post, by id": across((sdk, at, known) => asked(() => sdk.reddit.getPostById(at.post), known)),
	"the other's comment, by id": across((sdk, at, known) => asked(() => sdk.reddit.getCommentById(at.comment), known)),
	"the comments on the other's post": across((sdk, at, known) => asked(async () => (await sdk.reddit.getComments({ postId: at.post, limit: 10, pageSize: 10 }).all()).map((comment: any) => comment.id), known)),
	"the other's new posts, listed": across((sdk, at, known) =>
		asked(async () => ({ "has the post laid out there": (await sdk.reddit.getNewPosts({ subredditName: at.other, limit: 25, pageSize: 25 }).all()).some((post: any) => post.id === at.post) }), known),
	),
	// One after the other, on the one post: what's said under it, and then a moderator's hand on it.
	"the other's post, commented on and then locked": across(async (sdk, at, known) => ({
		commented: await madeThere(() => say(() => sdk.reddit.submitComment({ id: at.post, text: "Said from another subreddit." })), known),
		locked: await asked(async () => {
			const post = await sdk.reddit.getPostById(at.post)
			await post.lock()
			await post.unlock()
			return "locked and unlocked"
		}, known),
	})),
	"a text post made in the other": across((sdk, at, known) => madeThere(() => sdk.reddit.submitPost({ subredditName: at.other, title: "A probe's post, made from another subreddit", text: "As it was written." }), known)),
	"a post of the app's own kind made in the other": across((sdk, at, known) =>
		madeThere(() => sdk.reddit.submitCustomPost({ subredditName: at.other, title: "A probe's post of the app's own kind, made from another subreddit", postData: { probe: true } }), known),
	),
	"a post of the app's own kind made with no subreddit named": across((sdk, _at, known) => madeThere(() => sdk.reddit.submitCustomPost({ title: "A probe's post of the app's own kind, made where it's asked from" }), known)),
	"elsewhere's new posts, listed": across((sdk, at, known) => asked(async () => ({ posts: (await sdk.reddit.getNewPosts({ subredditName: at.elsewhere, limit: 2, pageSize: 2 }).all()).length ? "some" : "none" }), known)),
	"a post of elsewhere's, by id": across(async (sdk, at, known) => {
		// Whichever post is newest there, since none is known beforehand.
		let newest: any
		try {
			newest = (await sdk.reddit.getNewPosts({ subredditName: at.elsewhere, limit: 1, pageSize: 1 }).all())[0]
		} catch {
			return "(not asked: elsewhere's posts couldn't be listed to find one)"
		}
		if (!newest) return "(not asked: elsewhere has no posts)"
		return asked(async () => ({ subredditName: (await sdk.reddit.getPostById(newest.id)).subredditName }), known)
	}),

	// The subreddits themselves
	"the other subreddit, by name": across((sdk, at, known) => asked(async () => subreddit(await sdk.reddit.getSubredditByName(at.other), known), known)),
	"the other subreddit's info, by name": across((sdk, at, known) => asked(async () => shown(await sdk.reddit.getSubredditInfoByName(at.other), known), known)),
	// The same of where it's asked from, to tell what's different about another from what's said of any.
	"this subreddit's info, by name": across((sdk, _at, known) => asked(async () => shown(await sdk.reddit.getSubredditInfoByName(sdk.context.subredditName), known), known)),
	// What the installation there found, asking about its own subreddit, which is the ordinary case to set the rest beside.
	"what the other found of itself": across(async (_sdk, at, known) => ({ type: at.type, "laying out its wiki page": plain(at.page, known) })),
	"the other's moderators": across((sdk, at, known) =>
		asked(async () => {
			const app = await sdk.reddit.getAppUser()
			return { "the app is one": (await sdk.reddit.getModerators({ subredditName: at.other }).all()).some((user: any) => user.username === app.username) }
		}, known),
	),
	"elsewhere, by name": across((sdk, at, known) =>
		asked(async () => {
			const found = await sdk.reddit.getSubredditByName(at.elsewhere)
			return { name: found.name, type: found.type }
		}, known),
	),
	"elsewhere's info, by name": across((sdk, at, known) => asked(async () => kinds(await sdk.reddit.getSubredditInfoByName(at.elsewhere)), known)),

	// A moderator's hand on people, and the modmail. Every call that would change something names somebody there isn't,
	// so nobody is banned or written to whatever Reddit lets through, and which of the two it minds says how far the
	// call got. The same is asked where the request is from, to set beside it.
	"somebody there isn't, banned and let back in the other": across((sdk, at, known) => banned(sdk, at.other, known)),
	"somebody there isn't, banned and let back here": across((sdk, _at, known) => banned(sdk, sdk.context.subredditName, known)),
	"somebody there isn't, given a moderator's permissions": across(async (sdk, at, known) => ({
		"in the other": await asked(() => sdk.reddit.setModeratorPermissions(NO_ONE_TO_BAN, at.other, ["wiki"]), known),
		here: await asked(() => sdk.reddit.setModeratorPermissions(NO_ONE_TO_BAN, sdk.context.subredditName, ["wiki"]), known),
	})),
	"somebody there isn't, written to from the modmail": across(async (sdk, at, known) => ({
		"the other's": await asked(() => writtenTo(sdk, at.other), known),
		"this one's": await asked(() => writtenTo(sdk, sdk.context.subredditName), known),
	})),
	// Only whether it's answered: what's in a modmail is its subreddit's business.
	"the modmail, listed": across(async (sdk, at, known) => ({
		"the other's": await asked(() => modmailOf(sdk, [at.other]), known),
		"this one's": await asked(() => modmailOf(sdk, [sdk.context.subredditName]), known),
		"both at once": await asked(() => modmailOf(sdk, [sdk.context.subredditName, at.other]), known),
		"no subreddit named": await asked(() => modmailOf(sdk), known),
	})),

	// Writing where the app isn't installed, which is asked only of a subreddit lent for it
	"the lent subreddit, and whether the app moderates it": lent((sdk, to, known) =>
		asked(async () => {
			const app = await sdk.reddit.getAppUser()
			return { type: (await sdk.reddit.getSubredditByName(to)).type, "the app is a moderator": (await sdk.reddit.getModerators({ subredditName: to }).all()).some((user: any) => user.username === app.username) }
		}, known),
	),
	"a page of the lent subreddit's wiki, written and read back": lent(async (sdk, to, known, key) => {
		const page = { subredditName: to, page: "probe/from-outside" }
		const written = await asked(() => sdk.reddit.updateWikiPage({ ...page, content: `Written by an app that isn't installed here.\n\n${key}`, reason: "A probe's edit, from outside" }), known)
		return { written, read: await asked(() => sdk.reddit.getWikiPage(page.subredditName, page.page), known) }
	}),
	// To tell a wiki nobody outside may read from a page that isn't there: the one before was answered with a 403.
	"the lent subreddit's wiki pages, listed": lent((sdk, to, known) => asked(async () => kinds(await sdk.reddit.getWikiPages(to)), known)),
	"a text post made in the lent subreddit": lent((sdk, to, known) => madeThere(() => sdk.reddit.submitPost({ subredditName: to, title: "A probe's post, made by an app that isn't installed here", text: "As it was written." }), known)),
	"a post of the app's own kind made in the lent subreddit": lent((sdk, to, known) =>
		madeThere(() => sdk.reddit.submitCustomPost({ subredditName: to, title: "A probe's post of the app's own kind, made where the app isn't installed", postData: { probe: true } }), known),
	),
	"a post in the lent subreddit, commented on and then locked": lent(async (sdk, to, known) => {
		// Whichever post is newest there. It's somebody's own, so what's said under it is taken down again.
		let newest: any
		try {
			newest = (await sdk.reddit.getNewPosts({ subredditName: to, limit: 1, pageSize: 1 }).all())[0]
		} catch {
			return "(not asked: the lent subreddit's posts couldn't be listed to find one)"
		}
		if (!newest) return "(not asked: the lent subreddit has no posts)"
		return {
			commented: await madeThere(() => say(() => sdk.reddit.submitComment({ id: newest.id, text: "Said by an app that isn't installed here." })), known),
			locked: await asked(async () => {
				await newest.lock()
				await newest.unlock()
				return "locked and unlocked"
			}, known),
		}
	}),
}

/** A few at a time: most cases only read what was laid out, and Reddit gives the lot thirty seconds. */
export const acrossSuite: Suite = { subject: (sdk) => sdk, cases, atOnce: 4 }
