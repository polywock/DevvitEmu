import { called, plain, refusal, setting, type Case, type Known, type Suite } from "./run.ts"

/**
 * What the Reddit API answers, through Devvit's `reddit`: what a post, a comment, a user and the subreddit look like
 * when they're read back, what's said of things that aren't there or aren't allowed, and the wiki and the tools a
 * moderator has. Each case makes what it needs on the subreddit and takes it down again. What differs from run to
 * run is named rather than given.
 *
 * The app has to moderate the subreddit, as an app does where it's installed.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** A thing as the SDK hands it over, by its own account of itself where it gives one. */
export const shown = (thing: any, known: Known): unknown => plain(typeof thing?.toJSON === "function" ? thing.toJSON() : thing, known)

/** What something answers, or what it was refused with. */
export const asked = async (ask: () => Promise<unknown>, known: Known = []): Promise<unknown> => {
	try {
		return shown(await ask(), known)
	} catch (error) {
		return `REFUSED ${plain(refusal(error), known)}`
	}
}

/**
 * A picture's address by its shape: where it's kept, and its path with what's this picture's own named. The
 * subreddit's id stays named as it is everywhere, and a query keeps its names and not its values.
 */
const addressed = (value: string, known: Known): string => {
	const url = new URL(value)
	const path = String(plain(url.pathname, known)).replace(/([_/])[A-Za-z0-9-]{8,}(?=\.\w+$)/, "$1<id>")
	const query = [...url.searchParams.keys()].map((name) => `${name}=…`).join("&")
	return `${url.protocol}//${url.host}${path}${query ? `?${query}` : ""}`
}
/** A colour by how it's written: `#RRGGBB` in capitals, `#rrggbb` in small letters, or something else. */
const colored = (value: string): string => (/^#[0-9A-F]{6}$/.test(value) ? "#RRGGBB" : /^#[0-9a-f]{6}$/.test(value) ? "#rrggbb" : `something else: ${value.length} characters`)

/** Only what kind of thing each part is, for what's the subreddit's own business part by part. */
export const kinds = (thing: any): unknown => (thing && typeof thing === "object" && !Array.isArray(thing) ? Object.fromEntries(Object.entries(thing).map(([key, held]) => [key, kinds(held)])) : Array.isArray(thing) ? "a list" : `a ${typeof thing}`)

/**
 * Says something on a post or under a comment. Reddit lets an app say only so much in a row, and answers the rest
 * with how long to wait, so these go one at a time and a refusal of that kind is waited out once.
 */
let saying: Promise<unknown> = Promise.resolve()
export const say = (attempt: () => Promise<any>): Promise<any> => {
	const next = saying.then(async () => {
		try {
			return await attempt()
		} catch (error) {
			if (!/RatelimitError/.test(String((error as Error)?.message))) throw error
			await wait(6000)
			return attempt()
		} finally {
			await wait(350)
		}
	})
	saying = next.catch(() => undefined)
	return next
}

export type Kind = "text" | "a link" | "the app's own"
export const make = (sdk: any, kind: Kind = "text"): Promise<any> =>
	kind === "the app's own"
		? sdk.reddit.submitCustomPost({ title: "A probe's post, of the app's own kind", postData: { probe: true, count: 3 } })
		: kind === "a link"
			? sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "A probe's link", url: "https://example.com/probe?of=links" })
			: sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "A probe's post: read back", text: "As it was written." })

/** Makes a post, hands it over to be looked at, and takes it down. */
export const withPost = (kind: Kind, look: (post: any, known: Known, sdk: any) => Promise<unknown>): Case => async (sdk) => {
	const post = await make(sdk, kind)
	try {
		return await look(post, [...called(post.id, "post"), ...(await setting(sdk))], sdk)
	} finally {
		await post.delete().catch(() => undefined)
	}
}

/** The same with a comment on it. */
export const withComment = (look: (comment: any, known: Known, sdk: any, post: any) => Promise<unknown>): Case => async (sdk) => {
	const post = await make(sdk)
	const comment = await say(() => sdk.reddit.submitComment({ id: post.id, text: "As it was written." }))
	try {
		return await look(comment, [...called(comment.id, "comment"), ...called(post.id, "post"), ...(await setting(sdk))], sdk, post)
	} finally {
		await comment.delete().catch(() => undefined)
		await post.delete().catch(() => undefined)
	}
}

/** Tries to make something. If Reddit lets it, it's taken down again. */
const making = async (attempt: () => Promise<any>): Promise<string> => {
	try {
		const made = await attempt()
		await made?.delete?.().catch(() => undefined)
		return "made"
	} catch (error) {
		return `REFUSED ${refusal(error)}`
	}
}

const readPost = (post: any, sdk: any) => sdk.reddit.getPostById(post.id)
/** A link with Markdown under it, handed over to be looked at, and taken down. */
const linkWithBody = (look: (post: any, known: Known, sdk: any) => Promise<unknown>): Case => async (sdk) => {
	const post = await sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "A probe's link, with words", url: "https://example.com/probe?of=bodies", text: "Worth **reading**." })
	try {
		return await look(post, [...called(post.id, "post"), ...(await setting(sdk))], sdk)
	} finally {
		await post.delete().catch(() => undefined)
	}
}
const readComment = (comment: any, sdk: any) => sdk.reddit.getCommentById(comment.id)

const cases: Record<string, Case> = {
	// Posts
	"what making a text post answers with": withPost("text", async (post, known) => shown(post, known)),
	"a text post, read back": withPost("text", async (post, known, sdk) => shown(await readPost(post, sdk), known)),
	"a link, read back": withPost("a link", async (post, known, sdk) => shown(await readPost(post, sdk), known)),
	// Devvit documents a body on a link from 0.15.8, and its SDK sent one along before that.
	"a link with a body, read back": linkWithBody(async (post, known, sdk) => ({ made: shown(post, known), read: shown(await readPost(post, sdk), known) })),
	"a link with a body, its body edited": linkWithBody(async (post, known, sdk) => {
		const edited = await asked(() => post.edit({ text: "Read it _twice_." }), known)
		return { edited, read: shown(await readPost(post, sdk), known) }
	}),
	"a post of the app's own kind, read back": withPost("the app's own", async (post, known, sdk) => {
		const read = await readPost(post, sdk)
		return { post: shown(read, known), data: await read.getPostData() }
	}),
	"a post that has been edited": withPost("text", async (post, known, sdk) => (await post.edit({ text: "As it was written second." }), shown(await readPost(post, sdk), known))),
	"a post that has been locked, stickied, marked and approved": withPost("text", async (post, known, sdk) => {
		await post.lock()
		await post.sticky()
		await post.markAsNsfw()
		await post.markAsSpoiler()
		await post.approve()
		await post.distinguish()
		return shown(await readPost(post, sdk), known)
	}),
	"a post that has been given flair": withPost("text", async (post, known, sdk) => {
		await sdk.reddit.setPostFlair({ subredditName: sdk.context.subredditName, postId: post.id, text: "Coloured", cssClass: "probe", backgroundColor: "#ff4500", textColor: "light" })
		return shown((await readPost(post, sdk)).flair, known)
	}),
	// A few seconds go by before these are read back, so that what's read is how things stay and not how they are
	// for a moment.
	"a post that has been removed": withPost("text", async (post, known, sdk) => (await post.remove(), await wait(3000), shown(await readPost(post, sdk), known))),
	"a post that has been removed as spam": withPost("text", async (post, known, sdk) => (await post.remove(true), await wait(3000), shown(await readPost(post, sdk), known))),
	"a post that has been deleted": withPost("text", async (post, known, sdk) => (await post.delete(), await wait(3000), asked(() => readPost(post, sdk), known))),
	"a post that isn't there": (sdk) => asked(() => sdk.reddit.getPostById("t3_zzzzzzzzz")),

	// Comments
	"what making a comment answers with": withComment(async (comment, known) => shown(comment, known)),
	"a comment, read back": withComment(async (comment, known, sdk) => shown(await readComment(comment, sdk), known)),
	"a reply, read back": withComment(async (comment, known, sdk) => {
		const reply = await say(() => comment.reply({ text: "A reply." }))
		try {
			return shown(await readComment(reply, sdk), [...called(reply.id, "reply"), ...known])
		} finally {
			await reply.delete().catch(() => undefined)
		}
	}),
	"a comment that has been edited": withComment(async (comment, known, sdk) => (await comment.edit({ text: "As it was written second." }), shown(await readComment(comment, sdk), known))),
	"a comment that has been locked, distinguished and approved": withComment(async (comment, known, sdk) => {
		await comment.lock()
		await comment.distinguish()
		await comment.approve()
		return shown(await readComment(comment, sdk), known)
	}),
	"a comment that has been removed": withComment(async (comment, known, sdk) => (await comment.remove(), await wait(3000), shown(await readComment(comment, sdk), known))),
	"a comment that has been removed as spam": withComment(async (comment, known, sdk) => (await comment.remove(true), await wait(3000), shown(await readComment(comment, sdk), known))),
	"a comment that has been deleted": withComment(async (comment, known, sdk) => (await comment.delete(), await wait(3000), asked(() => readComment(comment, sdk), known))),
	"a comment that isn't there": (sdk) => asked(() => sdk.reddit.getCommentById("t1_zzzzzzzzz")),
	"a post's comments, as they're listed": withPost("text", async (post, known, sdk) => {
		const first = await say(() => sdk.reddit.submitComment({ id: post.id, text: "The first." }))
		const second = await say(() => sdk.reddit.submitComment({ id: post.id, text: "The second." }))
		const reply = await say(() => first.reply({ text: "A reply to the first." }))
		try {
			// Reddit takes a moment to list what's just been said.
			await wait(2500)
			const listed = await sdk.reddit.getComments({ postId: post.id, limit: 100, pageSize: 100, sort: "old" }).all()
			const names: Known = [...called(first.id, "first"), ...called(second.id, "second"), ...called(reply.id, "reply"), ...known]
			return Promise.all(listed.map(async (comment: any) => ({ id: plain(comment.id, names), under: plain(comment.parentId, names), says: comment.body, replies: (await comment.replies.all()).map((under: any) => plain(under.id, names)) })))
		} finally {
			for (const comment of [reply, second, first]) await comment.delete().catch(() => undefined)
		}
	}),

	// People and the place
	"the app's own user": async (sdk) => shown(await sdk.reddit.getAppUser(), await setting(sdk)),
	"a user, by name and by id": async (sdk) => {
		const app = await sdk.reddit.getAppUser()
		const known = await setting(sdk)
		return { "by name": shown(await sdk.reddit.getUserByUsername(app.username), known), "by id": shown(await sdk.reddit.getUserById(app.id), known) }
	},
	// Apps name it: a task with nobody behind it acting as AutoModerator, a rule passing over its comments.
	"AutoModerator": async (sdk) => {
		const known = await setting(sdk)
		return asked(async () => {
			const user = await sdk.reddit.getUserByUsername("AutoModerator")
			const { linkKarma, commentKarma, ...rest } = user.toJSON()
			const mods = await sdk.reddit.getModerators({ subredditName: sdk.context.subredditName, username: "AutoModerator" }).all()
			return {
				"by name": { ...(plain(rest, known) as object), linkKarma: kinds(linkKarma), commentKarma: kinds(commentKarma), "has karma": linkKarma + commentKarma > 0 },
				"by its id": (await sdk.reddit.getUserById(user.id))?.username,
				"a moderator here": mods.length > 0,
			}
		}, known)
	},
	"a user who isn't there": async (sdk) => ({ "by name": await asked(() => sdk.reddit.getUserByUsername("probe_of_no_such_user_x9q7")), "by id": await asked(() => sdk.reddit.getUserById("t2_zzzzzzzzzzz")) }),
	"the subreddit": async (sdk) => {
		const { settings, ...rest } = (await sdk.reddit.getCurrentSubreddit()).toJSON()
		return { ...(plain(rest, await setting(sdk)) as object), settings: kinds(settings) }
	},
	// How its moderators have dressed it: an icon, a banner, colours. Said by their shapes, the subreddit's own
	// pictures and colours being its own business: which fields are filled, with what kind of address or colour.
	"the subreddit, as it's dressed": async (sdk) => {
		const known = await setting(sdk)
		const subreddit = await sdk.reddit.getCurrentSubreddit()
		const look = subreddit.settings
		const styles = (await sdk.reddit.getSubredditStyles(subreddit.id)) as Record<string, unknown>
		const said = (value: unknown): unknown => (typeof value !== "string" ? (value === undefined ? "<undefined>" : value) : /^https?:/.test(value) ? addressed(value, known) : /^#/.test(value) ? colored(value) : value)
		return {
			title: subreddit.title === subreddit.name ? "its name" : subreddit.title ? "written" : (subreddit.title ?? "<undefined>"),
			description: subreddit.description ? "written" : (subreddit.description ?? "<undefined>"),
			settings: Object.fromEntries(["communityIcon", "bannerImage", "bannerBackgroundImage", "mobileBannerImage", "headerTitle", "keyColor", "primaryColor", "bannerBackgroundColor"].map((name) => [name, said(look[name])])),
			// Only the styles that are set, out of the many there are.
			styles: Object.fromEntries(Object.entries(styles).filter(([, value]) => value !== null && value !== undefined && value !== "").map(([name, value]) => [name, said(value)])),
		}
	},
	"the subreddit, by name": async (sdk) => {
		const { settings: _its, ...rest } = (await sdk.reddit.getSubredditByName(sdk.context.subredditName)).toJSON()
		return plain(rest, await setting(sdk))
	},
	"a subreddit that isn't there": (sdk) => asked(() => sdk.reddit.getSubredditByName("probe_of_no_such_place_x9q7")),
	"the subreddit's moderators": async (sdk) => {
		const app = await sdk.reddit.getAppUser()
		const found = (await sdk.reddit.getModerators({ subredditName: sdk.context.subredditName }).all()).find((user: any) => user.username === app.username)
		return shown(found, await setting(sdk))
	},

	// What Reddit won't take
	"a title that's too long": (sdk) => making(() => sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "x".repeat(301), text: "Under a long title." })),
	"a title of exactly 300": (sdk) => making(() => sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "x".repeat(300), text: "Under a long title." })),
	"a post with no title": (sdk) => making(() => sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "", text: "Under no title." })),
	"a comment that's too long": withPost("text", async (post, _known, sdk) => making(() => say(() => sdk.reddit.submitComment({ id: post.id, text: "x".repeat(10_001) })))),
	"a comment of exactly 10,000": withPost("text", async (post, _known, sdk) => making(() => say(() => sdk.reddit.submitComment({ id: post.id, text: "x".repeat(10_000) })))),
	"a comment with nothing in it": withPost("text", async (post, _known, sdk) => making(() => say(() => sdk.reddit.submitComment({ id: post.id, text: "" })))),
	"a comment on a locked post, by the app": withPost("text", async (post, _known, sdk) => (await post.lock(), making(() => say(() => sdk.reddit.submitComment({ id: post.id, text: "On a locked post." }))))),
	"a comment on a post that isn't there": (sdk) => making(() => say(() => sdk.reddit.submitComment({ id: "t3_zzzzzzzzz", text: "On nothing." }))),

	// The wiki
	"a wiki page that isn't there": (sdk) => asked(() => sdk.reddit.getWikiPage(sdk.context.subredditName, "probe/nothing-here")),
	"a wiki page, written and read back": async (sdk, k) => {
		const known: Known = [[k, "key"], ...(await setting(sdk))]
		const page = { subredditName: sdk.context.subredditName, page: "probe/page" }
		const written = await asked(() => sdk.reddit.updateWikiPage({ ...page, content: `Written by the probe.\n\n${k}`, reason: "A probe's edit" }), known)
		const read = await asked(() => sdk.reddit.getWikiPage(page.subredditName, page.page), known)
		const revised = await asked(async () => (await sdk.reddit.getWikiPageRevisions({ ...page, limit: 1 }).all())[0], known)
		return { written, read, "its newest revision": revised }
	},

	// What moderators have
	"the moderation log, after a post is locked": withPost("text", async (post, known, sdk) => {
		await post.lock()
		// The log is a moment behind what's done.
		await wait(2500)
		const log = await sdk.reddit.getModerationLog({ subredditName: sdk.context.subredditName, type: "lock", limit: 25, pageSize: 25 }).all()
		return shown(log.find((entry: any) => entry.target?.id === post.id), known)
	}),
	"a note on a user, written and read back": withPost("text", async (post, known, sdk) => {
		const app = await sdk.reddit.getAppUser()
		const about = { subreddit: sdk.context.subredditName, user: app.username }
		const written = await sdk.reddit.addModNote({ ...about, note: "A probe's note.", label: "HELPFUL_USER", redditId: post.id })
		try {
			const read = (await sdk.reddit.getModNotes({ ...about, limit: 25 }).all()).find((note: any) => note.id === written.id)
			return { written: shown(written, known), read: shown(read, known) }
		} finally {
			await sdk.reddit.deleteModNote({ ...about, noteId: written.id }).catch(() => undefined)
		}
	}),
	"a flair for posts, set up and listed": async (sdk) => {
		const subredditName = sdk.context.subredditName
		const made = await sdk.reddit.createPostFlairTemplate({ subredditName, text: "A probe's flair", backgroundColor: "#ff4500", textColor: "light" })
		try {
			const listed = (await sdk.reddit.getPostFlairTemplates(subredditName)).find((template: any) => template.id === made.id)
			return { made: shown(made, await setting(sdk)), listed: shown(listed, await setting(sdk)) }
		} finally {
			await sdk.reddit.deleteFlairTemplate(subredditName, made.id).catch(() => undefined)
		}
	},
	"a reason for removing things, set up and listed": async (sdk) => {
		const subredditName = sdk.context.subredditName
		const id = await sdk.reddit.addSubredditRemovalReason(subredditName, { title: "A probe's reason", message: "Removed by a probe." })
		try {
			return shown((await sdk.reddit.getSubredditRemovalReasons(subredditName)).find((reason: any) => reason.id === id), [[id, "reason"], ...(await setting(sdk))])
		} finally {
			await sdk.reddit.deleteSubredditRemovalReason(subredditName, id).catch(() => undefined)
		}
	},
}

/** All at once: each case is about things of its own. */
export const api: Suite = { subject: (sdk) => sdk, cases, atOnce: Object.keys(cases).length }
