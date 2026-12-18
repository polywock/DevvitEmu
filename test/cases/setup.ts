import { asked, kinds } from "./api.ts"
import { called, plain, setting, type Case, type Known, type Suite } from "./run.ts"

/**
 * What changes how a subreddit is set up: its settings, the widgets in its sidebar, and its modmail. Every other
 * suite leaves the subreddit as it found it in these, so they're apart, and are only ever run on a subreddit that
 * was given to be changed: `PROBE_THROWAWAY_SUBREDDIT` in probe/.env, and `node tools/record.ts --setup`.
 *
 * Each case puts back what it changed. What can't be taken away again stays: a conversation in modmail, and a wiki
 * page.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Waits for Reddit, for as long as whoever runs the cases has patience for: all of it there, none in the emulator. */
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms * (given()?.patience ?? 1)))

/**
 * The subreddit that was given to be changed, as whoever runs the cases says it. Nowhere else is touched. `mend` is
 * for a recording that left a setting wrong: what to make of it before anything is read. `patience` is how much of
 * each wait for Reddit is waited.
 */
export type Given = { subreddit: string; mend?: Record<string, unknown> | undefined; patience?: number | undefined }
let given: () => Given | undefined = () => undefined
export const setupOn = (name: () => Given | undefined): void => void (given = name)
const only = (run: Case): Case => (sdk, key) =>
	given() && given()!.subreddit.toLowerCase() === String(sdk.context.subredditName).toLowerCase() ? run(sdk, key) : "(not asked: this isn't a subreddit that was given to be changed)"
const guarded = (cases: Record<string, Case>): Record<string, Case> => Object.fromEntries(Object.entries(cases).map(([name, run]) => [name, only(run)]))

const here = (sdk: any): Promise<any> => sdk.reddit.getCurrentSubreddit()

// ---------------------------------------------------------------------------------------------------------------
// Settings
//
// Reddit takes some settings at once and others a while after it's told, and reads back the old ones meanwhile.
// Devvit's client sends every setting each time, as it last read them. So a case that changed one thing and then
// another would send the first back as it was read, which may be as it was before. These are three suites for that
// reason: the settings are kept as they were found, changed one more at a time with everything else said outright,
// looked at a minute on, put back from what was kept, and looked at once more.

/** Where the settings as they were found are kept, from one suite to the next. */
const FOUND = "probe:setup:found"
/**
 * Whether the settings are being changed, or have been put back. Reddit ran one of these suites a second time
 * once, after everything had been put back, and changed it all again. A case that changes something asks first.
 */
const CHANGING = "probe:setup:changing"
type Kept = { type: string; title: string; description: string; settings: Record<string, any> }
const keep = (subreddit: any): Kept => ({ type: subreddit.type, title: subreddit.title, description: subreddit.description, settings: subreddit.settings })
const kept = async (sdk: any): Promise<Kept | undefined> => {
	const stored = await sdk.redis.get(FOUND)
	return stored ? (JSON.parse(stored) as Kept) : undefined
}
/**
 * The settings as they were found, to be sent. The client after 0.15.8 sends only what it's given, and Reddit then
 * refuses `allowChatPostCreation` on a subreddit without chat posts, even as it already is, and changes nothing. So
 * it's left out: the client before sends every setting whatever it's given, and the one after has nothing to refuse.
 */
const sendable = (found: Kept): Record<string, any> => {
	const { allowChatPostCreation: _left, ...rest } = found.settings
	return rest
}
/** Everything as it was found, said outright, so nothing rides on what the client last read. */
const putBack = async (sdk: any, found: Kept): Promise<void> => (await here(sdk)).updateSettings({ ...sendable(found), type: found.type, title: found.title, description: found.description })
/** What the client after 0.15.8 sends of what `updateSettings` is given, which is all a subreddit's settings it may change. */
const UPDATABLE = ["acceptFollowers", "allOriginalContent", "allowChatPostCreation", "allowDiscovery", "allowGalleries", "allowImages", "allowPolls", "allowPredictionContributors", "allowPredictions", "allowPredictionsTournament", "allowTalks", "allowVideos", "allowedMediaInComments", "allowedPostType", "crosspostable", "headerTitle", "keyColor", "originalContentTagEnabled", "restrictCommenting", "restrictPosting", "shouldArchivePosts", "spoilersEnabled"]

/**
 * What the cases change, each to something it isn't, in the order they're changed. One more is changed each time,
 * with those before it left changed, a few seconds apart: everything changed in one go, Reddit took the
 * description and nothing else.
 */
const TITLE = "A probe's title"
const DESCRIPTION = "A probe's description, with **marks**."
const ORDER = ["description", "allowPolls", "allowGalleries", "spoilersEnabled", "restrictCommenting", "crosspostable", "allowedPostType", "allowImages", "allowVideos", "wikiEnabled", "restrictPosting", "title", "type"]
const change = (found: Kept, name: string): unknown =>
	name === "title" ? TITLE : name === "description" ? DESCRIPTION : name === "type" ? (found.type === "restricted" ? "private" : "restricted") : name === "allowedPostType" ? (found.settings.allowedPostType === "link" ? "self" : "link") : !found.settings[name]
const changes = (found: Kept, upTo = ORDER.length): Record<string, unknown> => Object.fromEntries(ORDER.slice(0, upTo).map((name) => [name, change(found, name)]))
/** Which of the changes a subreddit shows by now. */
const taken = (subreddit: any, found: Kept): string[] => {
	const now: Record<string, unknown> = { ...subreddit.settings, type: subreddit.type, title: subreddit.title, description: subreddit.description }
	return ORDER.filter((name) => now[name] === change(found, name))
}
/** Changes one more setting, with the ones before it. */
const oneMore = (name: string): Case => async (sdk) => {
	const found = await kept(sdk)
	if (!found) return "(not asked: nothing was kept at the start)"
	if ((await sdk.redis.get(CHANGING)) !== "yes") return "(not asked: the settings have been put back)"
	const known = await setting(sdk)
	const changed = await asked(async () => (await here(sdk)).updateSettings({ ...sendable(found), type: found.type, title: found.title, description: found.description, ...changes(found, ORDER.indexOf(name) + 1) }), known)
	// Reddit is a few seconds in reading a change back, and not the same few each time, so what took is read later.
	await wait(4500)
	return changed
}
const steps = (from: number, to: number): Record<string, Case> => Object.fromEntries(ORDER.slice(from, to).map((name) => [`one more setting changed: ${name}`, oneMore(name)]))
/** What isn't as it was found: each setting that differs, as it was and as it is. */
const moved = (found: Kept, subreddit: any, known: Known): unknown => {
	const before: Record<string, unknown> = { ...found.settings, type: found.type, "the title": found.title, "the description": found.description }
	const after: Record<string, unknown> = { ...subreddit.settings, type: subreddit.type, "the title": subreddit.title, "the description": subreddit.description }
	const differs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]))
	// A title and a description are the subreddit's own business, so only that they differ is said.
	return plain(Object.fromEntries(differs.map((name) => [name, name.startsWith("the ") ? "differs" : { was: before[name], is: after[name] }])), known)
}

const settings: Record<string, Case> = {
	"a subreddit's settings, as they're found": async (sdk) => {
		const mend = given()?.mend
		if (mend) {
			await (await here(sdk)).updateSettings(mend)
			await wait(3000)
		}
		const subreddit = await here(sdk)
		// What was mended is kept as it was mended to, since it may not read back so yet.
		const found = keep(subreddit)
		Object.assign(found.settings, mend)
		await sdk.redis.set(FOUND, JSON.stringify(found))
		await sdk.redis.set(CHANGING, "yes")
		return plain({ type: found.type, title: `<a ${typeof found.title}>`, settings: found.settings }, await setting(sdk))
	},
	"a kind of subreddit there isn't": async (sdk) => {
		const found = await kept(sdk)
		if (!found) return "(not asked: nothing was kept at the start)"
		const changed = await asked(async () => (await here(sdk)).updateSettings({ ...sendable(found), title: found.title, description: found.description, type: "a_kind_there_isnt" }), await setting(sdk))
		await wait(1000)
		return { changed, "read back, the same as before": (await here(sdk)).type === found.type }
	},
	"settings changed to what they already are": async (sdk) => {
		const found = await kept(sdk)
		if (!found) return "(not asked: nothing was kept at the start)"
		const known = await setting(sdk)
		const changed = await asked(() => putBack(sdk, found), known)
		await wait(1500)
		return { changed, "what moved": moved(found, await here(sdk), known) }
	},
	"each setting sent alone, as it already is": async (sdk) => {
		const found = await kept(sdk)
		if (!found) return "(not asked: nothing was kept at the start)"
		const known = await setting(sdk)
		const answers: Record<string, unknown> = {}
		for (const name of UPDATABLE) answers[name] = await asked(async () => (await here(sdk)).updateSettings({ [name]: found.settings[name] }), known)
		await wait(1500)
		return { answers, "what moved": moved(found, await here(sdk), known) }
	},
	...steps(0, 2),
}

// ---------------------------------------------------------------------------------------------------------------
// A minute on, with everything still changed: what's read back by then, and what the app is told with the settings
// in its way. Then it's all put back.

const WIKI_PAGE = "probe/switched-off"
const settled: Record<string, Case> = {
	"everything changed, a minute on: what reads as changed": async (sdk) => {
		const found = await kept(sdk)
		return found ? taken(await here(sdk), found) : "(not asked: nothing was kept at the start)"
	},
	"the wiki, switched over: what the app reads and writes": async (sdk) => {
		const known = await setting(sdk)
		const name = sdk.context.subredditName
		return {
			"it's on": (await here(sdk)).settings.wikiEnabled,
			"its pages listed": await asked(async () => kinds(await sdk.reddit.getWikiPages(name)), known),
			"a page written": await asked(async () => void (await sdk.reddit.updateWikiPage({ subredditName: name, page: WIKI_PAGE, content: "Written by a probe." }).catch(() => sdk.reddit.createWikiPage({ subredditName: name, page: WIKI_PAGE, content: "Written by a probe." }))), known),
			"a page read": await asked(async () => (await sdk.reddit.getWikiPage(name, WIKI_PAGE)).content, known),
		}
	},
	"one kind of post allowed: the app's own posts and comments": async (sdk) => {
		const known = await setting(sdk)
		const made: any[] = []
		const post = async (make: () => Promise<any>) => asked(async () => (made.push(await make()), "posted"), known)
		try {
			const subreddit = await here(sdk)
			const answer = {
				"the kind allowed": subreddit.settings.allowedPostType,
				"the kind of subreddit": subreddit.type,
				"a text post": await post(() => sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "A probe's text, with settings in the way", text: "Text." })),
				"a link": await post(() => sdk.reddit.submitPost({ subredditName: sdk.context.subredditName, title: "A probe's link, with settings in the way", url: "https://example.com/probe?of=settings" })),
				"a post of the app's own kind": await post(() => sdk.reddit.submitCustomPost({ title: "A probe's own, with settings in the way" })),
			}
			const comment = made[0] ? await asked(async () => (made.push(await sdk.reddit.submitComment({ id: made[0].id, text: "A probe's comment." })), "commented"), known) : "(no post to comment on)"
			return { ...answer, "a comment": comment }
		} finally {
			for (const one of made.reverse()) await one.delete().catch(() => undefined)
		}
	},
	"everything put back": async (sdk) => {
		const found = await kept(sdk)
		if (!found) return "(not asked: nothing was kept at the start)"
		const known = await setting(sdk)
		await sdk.redis.set(CHANGING, "no")
		return asked(() => putBack(sdk, found), known)
	},
}

// ---------------------------------------------------------------------------------------------------------------
// A minute after that: whether it's all as it was found. If it isn't, it's put back once more.

const restored: Record<string, Case> = {
	"the settings, a minute after they were put back": async (sdk) => {
		const found = await kept(sdk)
		if (!found) return "(not asked: nothing was kept at the start)"
		const known = await setting(sdk)
		await sdk.redis.set(CHANGING, "no")
		const left = moved(found, await here(sdk), known)
		if (Object.keys(left as object).length === 0) return { "what isn't as it was found": left }
		// What's read a few seconds after isn't to be trusted, so this is only said and not looked at again.
		return { "what isn't as it was found": left, "put back once more": await asked(() => putBack(sdk, found), known) }
	},
}

// ---------------------------------------------------------------------------------------------------------------
// Widgets

/** A widget as it says it is, and the kind of thing it is. */
const kindOf = (one: any): string => String(one?.constructor?.name).replace(/^_/, "")
const widget = (one: any, known: Known): unknown => ({ kind: kindOf(one), ...(plain(typeof one?.toJSON === "function" ? one.toJSON() : one, known) as object) })
/** Adds a widget, has it looked at, and takes it away. */
const withWidget = (data: (sdk: any, key: string) => any, look: (made: any, known: Known, sdk: any) => Promise<unknown> = async (made, known) => widget(made, known)): Case => async (sdk, key) => {
	const base: Known = [[key, "key"], ...(await setting(sdk))]
	let made: any
	try {
		made = await sdk.reddit.addWidget({ subreddit: sdk.context.subredditName, ...data(sdk, key) })
	} catch (error) {
		return asked(() => Promise.reject(error), base)
	}
	try {
		return await look(made, [...called(made.id, "widget"), ...base], sdk)
	} finally {
		await sdk.reddit.deleteWidget(sdk.context.subredditName, made.id).catch(() => undefined)
	}
}
const listed = async (sdk: any): Promise<any[]> => (await sdk.reddit.getWidgets(sdk.context.subredditName)) as any[]
const text = (key: string, more: object = {}) => ({ type: "textarea", shortName: `Probe ${key}`.slice(0, 30), text: "A **probe's** text.", ...more })

const widgets: Record<string, Case> = {
	"the widgets, as they're found": async (sdk) => asked(async () => (await listed(sdk)).map(kindOf)),
	"a widget of text, added and listed": withWidget((_sdk, key) => text(key), async (made, known, sdk) => ({ made: widget(made, known), listed: widget((await listed(sdk)).find((one) => one.id === made.id), known) })),
	"a widget of buttons": withWidget((_sdk, key) => ({ type: "button", shortName: `Probe ${key}`.slice(0, 30), description: "A probe's buttons.", buttons: [{ kind: "text", text: "Go", url: "https://example.com/probe", color: "#ff4500" }] })),
	"a widget listing communities": withWidget((sdk, key) => ({ type: "community-list", shortName: `Probe ${key}`.slice(0, 30), data: [sdk.context.subredditName] })),
	"a widget of a calendar": withWidget((_sdk, key) => ({
		type: "calendar",
		shortName: `Probe ${key}`.slice(0, 30),
		googleCalendarId: "probe@example.com",
		requiresSync: false,
		configuration: { numEvents: 3, showDate: true, showDescription: false, showLocation: false, showTime: true, showTitle: true },
	})),
	"a widget of the app's own making": withWidget((_sdk, key) => ({ type: "custom", shortName: `Probe ${key}`.slice(0, 30), text: "A probe's own.", height: 200, css: "", imageData: [] })),
	"a widget of post flairs": async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		let template: any
		try {
			template = await sdk.reddit.createPostFlairTemplate({ subredditName: sdk.context.subredditName, text: `Probe ${key}`.slice(0, 30) })
		} catch (error) {
			return { "the flair it lists": await asked(() => Promise.reject(error), known) }
		}
		try {
			return await withWidget(() => ({ type: "post-flair", shortName: "Probe flairs", display: "list", order: [template.id] }), async (made, more) => widget(made, [...called(template.id, "flair template"), ...more]))(sdk, key)
		} finally {
			await template.delete().catch(() => undefined)
		}
	},
	"a widget changed": withWidget((_sdk, key) => text(key), async (made, known, sdk) => {
		const changed = await asked(async () => widget(await sdk.reddit.updateWidget({ type: "textarea", id: made.id, subreddit: sdk.context.subredditName, shortName: "Probe, changed", text: "Changed." }), known), known)
		return { changed, listed: widget((await listed(sdk)).find((one) => one.id === made.id), known) }
	}),
	"two widgets, put the other way round": withWidget((_sdk, key) => text(key, { text: "The first." }), async (first, known, sdk) => {
		const second = await sdk.reddit.addWidget({ subreddit: sdk.context.subredditName, ...text("second", { text: "The second." }) })
		try {
			const order = async () => (await listed(sdk)).map((one) => one.id)
			const ours = async () => (await order()).filter((id) => id === first.id || id === second.id).map((id) => (id === first.id ? "the first" : "the second"))
			const before = await ours()
			const whole = await order()
			// Where the new ones are among what was there: each of the others by its kind.
			const among = (await listed(sdk)).map((one) => (one.id === first.id ? "the first" : one.id === second.id ? "the second" : kindOf(one)))
			const swapped = whole.map((id) => (id === first.id ? second.id : id === second.id ? first.id : id))
			const reordered = await asked(() => sdk.reddit.reorderWidgets(sdk.context.subredditName, swapped), known)
			const after = await ours()
			// And with only some of them named, which says whether the rest keep their places.
			const some = await asked(() => sdk.reddit.reorderWidgets(sdk.context.subredditName, [first.id]), known)
			return { "among the rest": among, before, reordered, after, "with only one named": some, "and then": await ours() }
		} finally {
			await sdk.reddit.deleteWidget(sdk.context.subredditName, second.id).catch(() => undefined)
		}
	}),
	"a widget taken away, and one that was never there": async (sdk, key) => {
		const known = await setting(sdk)
		const made = await sdk.reddit.addWidget({ subreddit: sdk.context.subredditName, ...text(key) })
		const taken = await asked(() => sdk.reddit.deleteWidget(sdk.context.subredditName, made.id), [...called(made.id, "widget"), ...known])
		return {
			taken,
			"still listed": (await listed(sdk)).some((one) => one.id === made.id),
			"taken away again": await asked(() => sdk.reddit.deleteWidget(sdk.context.subredditName, made.id), [...called(made.id, "widget"), ...known]),
			"one that was never there": await asked(() => sdk.reddit.deleteWidget(sdk.context.subredditName, "widget_zzzzzzzzzzzz"), known),
		}
	},
	"a widget with no name, and one with too long a name": async (sdk) => {
		const known = await setting(sdk)
		const tryOne = (shortName: string) =>
			asked(async () => {
				const made = await sdk.reddit.addWidget({ subreddit: sdk.context.subredditName, type: "textarea", shortName, text: "Text." })
				await sdk.reddit.deleteWidget(sdk.context.subredditName, made.id).catch(() => undefined)
				return "added"
			}, known)
		return { "no name": await tryOne(""), "thirty-one letters": await tryOne("p".repeat(31)), "no text": await asked(async () => {
			const made = await sdk.reddit.addWidget({ subreddit: sdk.context.subredditName, type: "textarea", shortName: "Probe, empty", text: "" })
			await sdk.reddit.deleteWidget(sdk.context.subredditName, made.id).catch(() => undefined)
			return "added"
		}, known) }
	},
}

// ---------------------------------------------------------------------------------------------------------------
// Modmail

/**
 * Something modmail handed over, with the ids it makes up named: a conversation's, and each message's and each
 * moderator action's in the order they came.
 */
const mail = (answer: any, known: Known): unknown => {
	const ids: Known = []
	const note = (held: any, name: string) => {
		if (held && typeof held === "object") Object.keys(held).forEach((id, index) => ids.push([id, `${name} ${index + 1}`]))
	}
	const conversation = answer?.conversation ?? answer
	note(answer?.messages ?? conversation?.messages, "message")
	note(answer?.modActions ?? conversation?.modActions, "action")
	// Modmail names an account by its id as a number, where the rest of Reddit has it in letters after `t2_`.
	const numbers = new Map(known.filter(([actual, name]) => /^t2_[0-9a-z]+$/.test(actual) && name.endsWith("id")).map(([actual, name]) => [parseInt(actual.slice(3), 36), `<${name}, as a number>`]))
	const named = (held: unknown): unknown =>
		typeof held === "number" && numbers.has(held) ? numbers.get(held) : Array.isArray(held) ? held.map(named) : held && typeof held === "object" ? Object.fromEntries(Object.entries(held).map(([key, inside]) => [key, named(inside)])) : held
	return plain(named(answer), [...ids, ...known])
}
/** A conversation's id as modmail has it, which is shorter than the one starting it answers with. */
const bare = async (sdk: any, id: string): Promise<string> => ((await sdk.reddit.modMail.getConversation({ conversationId: id })).conversation?.id as string) ?? id
/** Starts a discussion among the moderators and has it looked at. It can't be filed away, as it turned out. */
const withDiscussion = (look: (id: string, known: Known, sdk: any) => Promise<unknown>): Case => async (sdk, key) => {
	const base: Known = [[key, "key"], ...(await setting(sdk))]
	let id: string
	try {
		id = await sdk.reddit.modMail.createModDiscussionConversation({ subject: `A probe's discussion ${key}`, bodyMarkdown: "Started by a **probe**.", subredditId: sdk.context.subredditId })
	} catch (error) {
		return asked(() => Promise.reject(error), base)
	}
	const short = await bare(sdk, id).catch(() => id)
	// The short one first, so the long one that holds it reads as what's in front of it and then the short one.
	return look(short, [[short, "conversation"], ...base], sdk)
}
const read = (sdk: any, id: string, known: Known) => asked(async () => mail(await sdk.reddit.modMail.getConversation({ conversationId: id }), known), known)

const modmail: Record<string, Case> = {
	"the subreddits whose modmail the app is given": async (sdk) => asked(async () => kinds(Object.values(await sdk.reddit.modMail.getSubreddits())[0])),
	"how much is unread": async (sdk) => asked(async () => kinds(await sdk.reddit.modMail.getUnreadCount())),
	"a discussion among the moderators, started and read back": withDiscussion(async (id, known, sdk) => read(sdk, id, known)),
	"the id that starting a conversation answers with": async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		return asked(async () => {
			const id = (await sdk.reddit.modMail.createModDiscussionConversation({ subject: `A probe's discussion ${key}`, bodyMarkdown: "Started by a **probe**.", subredditId: sdk.context.subredditId })) as string
			const short = await bare(sdk, id)
			const mod = sdk.reddit.modMail
			return {
				"what it looks like": id.replace(short, "<conversation>"),
				// Whether each call takes the id as it was answered, or only the short one.
				"highlighted by it": await asked(async () => (await mod.highlightConversation(id), "done"), known),
				"highlighted by the short one": await asked(async () => (await mod.highlightConversation(short), "done"), known),
				"replied to by it": await asked(async () => (await mod.reply({ conversationId: id, body: "By the long id." }), "done"), known),
			}
		}, known)
	},
	"a reply in it, and one only moderators see": withDiscussion(async (id, known, sdk) => {
		const mod = sdk.reddit.modMail
		// What a reply answers with is sometimes a message or a count behind, so the conversation is read afterwards.
		const reply = await asked(async () => (await mod.reply({ conversationId: id, body: "A probe's reply." }), "done"), known)
		const internal = await asked(async () => (await mod.reply({ conversationId: id, body: "A probe's note.", isInternal: true }), "done"), known)
		const hidden = await asked(async () => (await mod.reply({ conversationId: id, body: "A probe's reply, unsigned.", isAuthorHidden: true }), "done"), known)
		await wait(2000)
		return { reply, "only for moderators": internal, "with its author hidden": hidden, "read back": await read(sdk, id, known) }
	}),
	"a discussion marked, filed, muted and read": withDiscussion(async (id, known, sdk) => {
		const mod = sdk.reddit.modMail
		const state = async () => {
			const { conversation } = await mod.getConversation({ conversationId: id })
			return { state: conversation?.state, isHighlighted: conversation?.isHighlighted, lastUnread: conversation?.lastUnread ? "<a time>" : conversation?.lastUnread }
		}
		const each = async (does: () => Promise<unknown>) => ({ answered: await asked(async () => (await does(), "done"), known), then: await asked(state, known) })
		return {
			highlighted: await each(() => mod.highlightConversation(id)),
			"not highlighted": await each(() => mod.unhighlightConversation(id)),
			"marked unread": await each(() => mod.unreadConversations([id])),
			"marked read": await each(() => mod.readConversations([id])),
			muted: await each(() => mod.muteConversation({ conversationId: id, numHours: 72 })),
			unmuted: await each(() => mod.unmuteConversation(id)),
			archived: await each(() => mod.archiveConversation(id)),
			"taken out again": await each(() => mod.unarchiveConversation(id)),
		}
	}),
	"a message from the app to the moderators": async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		return asked(async () => {
			const id = await bare(sdk, await sdk.reddit.modMail.createModInboxConversation({ subject: `A probe's message ${key}`, bodyMarkdown: "Sent by a **probe**.", subredditId: sdk.context.subredditId }))
			const more: Known = [[id, "conversation"], ...known]
			const answer = { "read back": await read(sdk, id, more), archived: await asked(async () => (await sdk.reddit.modMail.archiveConversation(id), "done"), more) }
			return answer
		}, known)
	},
	"a notification to the moderators": async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		return asked(async () => {
			const id = await bare(sdk, await sdk.reddit.modMail.createModNotification({ subject: `A probe's notice ${key}`, bodyMarkdown: "Noted by a **probe**.", subredditId: sdk.context.subredditId }))
			const more: Known = [[id, "conversation"], ...known]
			return { "read back": await read(sdk, id, more), archived: await asked(async () => (await sdk.reddit.modMail.archiveConversation(id), "done"), more) }
		}, known)
	},
	"a conversation with the app as the one written to": async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		const app = await sdk.reddit.getAppUser()
		return asked(async () => {
			const made = await sdk.reddit.modMail.createConversation({ subredditName: sdk.context.subredditName, subject: `A probe's letter ${key}`, body: "Written to the app itself.", to: app.username })
			const id = made.conversation?.id as string
			const more: Known = [[id, "conversation"], ...known]
			const mod = sdk.reddit.modMail
			return {
				made: mail(made, more),
				approved: await asked(async () => (await mod.approveConversation(id), "done"), more),
				"not approved again": await asked(async () => (await mod.disapproveConversation(id), "done"), more),
				"what else they've written": await asked(async () => kinds(await mod.getUserConversations(id)), more),
				archived: await asked(async () => (await mod.archiveConversation(id), "done"), more),
			}
		}, known)
	},
	// What an app that writes to whoever a task is "by" ends up asking, when it calls that AutoModerator.
	"a conversation with AutoModerator as the one written to": async (sdk, key) => {
		const known: Known = [[key, "key"], ...(await setting(sdk))]
		return asked(async () => {
			const made = await sdk.reddit.modMail.createConversation({ subredditName: sdk.context.subredditName, subject: `A probe's letter ${key}`, body: "Written to AutoModerator.", to: "AutoModerator" })
			const id = made.conversation?.id as string
			// A conversation with somebody outside the moderators has a first message in Reddit's chat, named anew each time.
			const legacy = made.conversation?.legacyFirstMessageId as string | undefined
			// The chat message's id first, since the emulator makes one up out of the conversation's.
			const more: Known = [...(legacy ? ([[legacy, "chat message"]] as Known) : []), [id, "conversation"], ...known]
			return { made: mail(made, more), archived: await asked(async () => (await sdk.reddit.modMail.archiveConversation(id), "done"), more) }
		}, known)
	},
	"conversations, as they're listed": withDiscussion(async (id, known, sdk) => {
		const list = (params: object) =>
			asked(async () => {
				const found = await sdk.reddit.modMail.getConversations({ subreddits: [sdk.context.subredditName], ...params })
				return { "ours is there": found.conversationIds.includes(id), "ids and conversations agree": found.conversationIds.every((one: string) => one in found.conversations), viewerId: found.viewerId }
			}, known)
		return { all: await list({ state: "all", limit: 25 }), "among the moderators": await list({ state: "mod", limit: 25 }), archived: await list({ state: "archived", limit: 25 }), "a state there isn't": await list({ state: "a_state_there_isnt" }) }
	}),
	"a conversation that isn't there": async (sdk) => ({
		read: await asked(() => sdk.reddit.modMail.getConversation({ conversationId: "zzzzzzz" })),
		"replied to": await asked(() => sdk.reddit.modMail.reply({ conversationId: "zzzzzzz", body: "To nobody." })),
		archived: await asked(() => sdk.reddit.modMail.archiveConversation("zzzzzzz")),
	}),
	"everything marked read at once": async (sdk) => asked(async () => kinds(await sdk.reddit.modMail.bulkReadConversations([sdk.context.subredditName], "all")), await setting(sdk)),
}

/** One at a time: a subreddit has one set of settings, one sidebar and one modmail, and each case reads back what it did. */
export const setup: Record<string, Suite> = {
	settings: { subject: (sdk) => sdk, cases: guarded(settings), atOnce: 1 },
	"settings-two": { subject: (sdk) => sdk, cases: guarded(steps(2, 6)), atOnce: 1 },
	"settings-three": { subject: (sdk) => sdk, cases: guarded(steps(6, 10)), atOnce: 1 },
	"settings-four": { subject: (sdk) => sdk, cases: guarded(steps(10, 13)), atOnce: 1 },
	"settings-later": { subject: (sdk) => sdk, cases: guarded(settled), atOnce: 1, waitFirst: 60 },
	"settings-back": { subject: (sdk) => sdk, cases: guarded(restored), atOnce: 1, waitFirst: 60 },
	widgets: { subject: (sdk) => sdk, cases: guarded(widgets), atOnce: 1 },
	modmail: { subject: (sdk) => sdk, cases: guarded(modmail), atOnce: 2 },
}
