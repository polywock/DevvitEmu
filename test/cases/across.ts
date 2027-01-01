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
/** Ids of the right shape that nothing has. */
const NO_TEMPLATE = "00000000-0000-0000-0000-000000000000"
const NO_WIDGET = "widget_zzzzzzzzzzzzz"
/** As little of a list as can be asked for. */
const ONE = { limit: 1, pageSize: 1 }
/** That something was handed over, and what kind of thing, without what's in it. */
const answered = async (asking: unknown): Promise<unknown> => (Array.isArray(await asking) ? "a list" : `a ${typeof (await asking)}`)
/** Several askings in one case, one after another, each answered or refused by itself. */
const each = async (askings: Record<string, () => Promise<unknown>>, known: Known): Promise<unknown> => {
	const answers: Record<string, unknown> = {}
	for (const [name, asking] of Object.entries(askings)) answers[name] = await asked(asking, known)
	return answers
}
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

	// What a subreddit's moderators keep and how it's set up, read and changed. What's read is only said to be answered,
	// being that subreddit's business. What's changed is something there isn't, so nothing is, whatever is let through.
	"the other's flair, read": across((sdk, at, known) =>
		each({
			"templates for posts": () => answered(sdk.reddit.getPostFlairTemplates(at.other)),
			"templates for people": () => answered(sdk.reddit.getUserFlairTemplates(at.other)),
			"who has some": async () => answered((await sdk.reddit.getSubredditByName(at.other)).getUserFlair({ limit: 1 })),
		}, known),
	),
	"the other's flair, changed": across((sdk, at, known) =>
		each({
			"a template there isn't, edited": () => sdk.reddit.editFlairTemplate({ subredditName: at.other, id: NO_TEMPLATE, text: "A probe's" }),
			"a template there isn't, deleted": () => sdk.reddit.deleteFlairTemplate(at.other, NO_TEMPLATE),
			"somebody there isn't, given some": () => sdk.reddit.setUserFlair({ subredditName: at.other, username: NO_ONE_TO_BAN, text: "A probe's" }),
			"somebody there isn't, given some with others": () => sdk.reddit.setUserFlairBatch(at.other, [{ username: NO_ONE_TO_BAN, text: "A probe's" }]),
		}, known),
	),
	// The post laid out there, which is the probe's own: once naming where it is, and once naming where it's asked from.
	"the other's post, given flair": across((sdk, at, known) => {
		const flaired = (subredditName: string) => async () => {
			await sdk.reddit.setPostFlair({ subredditName, postId: at.post, text: "A probe's" })
			const given = (await sdk.reddit.getPostById(at.post)).flair?.text
			await sdk.reddit.removePostFlair(subredditName, at.post)
			return { given, "taken away": (await sdk.reddit.getPostById(at.post)).flair?.text }
		}
		return each({ "naming the other": flaired(at.other), "naming this one": flaired(sdk.context.subredditName) }, known)
	}),
	"the other's moderation log and queues": across((sdk, at, known) =>
		each({
			log: () => answered(sdk.reddit.getModerationLog({ subredditName: at.other, ...ONE }).all()),
			...Object.fromEntries(["getModQueue", "getReports", "getSpam", "getUnmoderated", "getEdited"].map((name) => [name, () => answered(sdk.reddit[name]({ subreddit: at.other, type: "all", ...ONE }).all())])),
		}, known),
	),
	"the lists of people the other's moderators keep": across((sdk, at, known) =>
		each(Object.fromEntries(["getBannedUsers", "getMutedUsers", "getApprovedUsers", "getWikiContributors", "getBannedWikiContributors"].map((name) => [name, () => answered(sdk.reddit[name]({ subredditName: at.other, ...ONE }).all())])), known),
	),
	"the other's notes on somebody there isn't": across((sdk, at, known) =>
		each({
			read: () => answered(sdk.reddit.getModNotes({ subreddit: at.other, user: NO_ONE_TO_BAN, filter: "ALL", ...ONE }).all()),
			added: () => answered(sdk.reddit.addModNote({ subreddit: at.other, user: NO_ONE_TO_BAN, note: "A probe's note.", label: "HELPFUL_USER" })),
			deleted: () => sdk.reddit.deleteModNote({ subreddit: at.other, user: NO_ONE_TO_BAN, noteId: `ModNote_${NO_TEMPLATE}` }),
		}, known),
	),
	// About the app itself, which is somebody there is and nobody else's business, and taken away again.
	"the other's notes on the app, one made and read back": across(async (sdk, at, known) => {
		const about = { subreddit: at.other, user: (await sdk.reddit.getAppUser()).username }
		return asked(async () => {
			const { id } = await sdk.reddit.addModNote({ ...about, note: "A probe's note.", label: "HELPFUL_USER" })
			let read: unknown
			try {
				const found = (await sdk.reddit.getModNotes({ ...about, filter: "NOTE", limit: 25 }).all()).find((note: any) => note.id === id)
				read = found ? { subreddit: found.subreddit.name, note: found.userNote?.note } : "not there"
			} finally {
				await sdk.reddit.deleteModNote({ ...about, noteId: id })
			}
			return { read, "there afterwards": (await sdk.reddit.getModNotes({ ...about, filter: "NOTE", limit: 25 }).all()).some((note: any) => note.id === id) }
		}, known)
	}),
	"the other's removal reasons": across((sdk, at, known) =>
		each({
			read: () => answered(sdk.reddit.getSubredditRemovalReasons(at.other)),
			"one there isn't, changed": () => sdk.reddit.updateSubredditRemovalReason(at.other, NO_TEMPLATE, { title: "A probe's", message: "Nobody's." }),
			"one there isn't, deleted": () => sdk.reddit.deleteSubredditRemovalReason(at.other, NO_TEMPLATE),
		}, known),
	),
	// A rule of a kind there isn't is answered as if it had been made, and isn't: the `tail` suite asked.
	"the other's rules": across((sdk, at, known) =>
		each({
			read: () => answered(sdk.reddit.getRules(at.other)),
			"one of no kind there is, made": () => sdk.reddit.createRule(at.other, { shortName: "A probe's", kind: "nothing" }),
			"put in no order": () => sdk.reddit.reorderRules(at.other, []),
		}, known),
	),
	"the other's widgets": across((sdk, at, known) =>
		each({
			read: () => answered(sdk.reddit.getWidgets(at.other)),
			"one with no name, added": () => answered(sdk.reddit.addWidget({ subreddit: at.other, type: "textarea", shortName: "", text: "A probe's" })),
			"one there isn't, changed": () => answered(sdk.reddit.updateWidget({ subreddit: at.other, type: "textarea", id: NO_WIDGET, shortName: "A probe's", text: "A probe's" })),
			"one there isn't, deleted": () => sdk.reddit.deleteWidget(at.other, NO_WIDGET),
			"two there aren't, put in order": () => sdk.reddit.reorderWidgets(at.other, [NO_WIDGET, `${NO_WIDGET}z`]),
		}, known),
	),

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
