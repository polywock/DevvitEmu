import type { Comment, FlairTemplate, Post, User, World } from "../world.ts"
import type { Metadata } from "./redis.ts"

/**
 * The parts of the Reddit API that are about people rather than posts: flair, private messages, and what someone has
 * posted. `createReddit` hands this what it shares with the rest.
 */

type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>
type Thing = { kind: string; data: object }

export type RedditKit = {
	world: World
	/** A post as Reddit hands one over, from the subreddit it's on, this one unless it says. */
	postThing: (post: Post, at?: World) => object
	/** The subreddit a call names, this one where it names none, or an error saying there's none by that name. */
	placeNamed: (named: unknown, metadata: Metadata) => World
	/** Refuses a call that names a subreddit other than the request's own, in Reddit's words. */
	holdHere: (named: unknown, metadata: Metadata) => unknown
	/** Refuses a subreddit the app isn't installed on, for what only its moderators may do or see. */
	moderated: (place: World) => World
	/** A comment as Reddit hands one over, from the subreddit it's on, this one unless it says. */
	commentThing: (comment: Comment, at?: World) => object
	userThing: (user: User) => object
	listing: (things: Thing[]) => object
	/** Who a request is made by: the viewer when the app asked to act as the user, else the app's own account. */
	actor: (metadata: Metadata, asUser: boolean) => User
	/** The post or comment with an id, or an error saying there isn't one. */
	target: (id: string) => Post | Comment
}

const templateThing = (template: FlairTemplate) => ({
	id: template.id,
	text: template.text,
	textColor: template.textColor,
	backgroundColor: template.backgroundColor,
	allowableContent: template.allowableContent,
	modOnly: template.modOnly,
	maxEmojis: template.maxEmojis,
	textEditable: template.textEditable,
	cssClass: "",
	overrideCss: false,
	type: "text",
	flairType: template.type,
	richtext: [],
})

export function createPeople({ world, postThing, commentThing, listing, holdHere, moderated }: RedditKit) {
	// Any name is somebody on this Reddit, as everywhere in the emulator: one nobody has met becomes a user.
	const userNamed = (name: unknown): User => world.userNamed(String(name ?? ""))

	// Flair is read and changed only in the request's own subreddit, and a call naming another is refused.
	const Flair: Service = {
		/** Makes a flair template, or changes the one named. */
		async FlairTemplate(req, metadata) {
			holdHere(req.subreddit, metadata)
			const existing = req.flairTemplateId ? world.flairTemplates.get(req.flairTemplateId) : undefined
			if (req.flairTemplateId && !existing) throw new Error(`devvit-emu: r/${world.subreddit.name} has no flair template ${req.flairTemplateId} to change`)
			const template = world.addFlairTemplate({
				...(existing ? { id: existing.id } : {}),
				type: (existing?.type ?? req.flairType) === "USER_FLAIR" ? "user" : "post",
				text: String(req.text ?? ""),
				textColor: req.textColor || "dark",
				backgroundColor: req.backgroundColor || "transparent",
				allowableContent: req.allowableContent || "all",
				modOnly: !!req.modOnly,
				maxEmojis: Number(req.maxEmojis ?? 10),
				textEditable: !!req.textEditable,
			})
			return templateThing(template)
		},
		async LinkFlair(req, metadata) {
			holdHere(req.subreddit, metadata)
			return { flair: [...world.flairTemplates.values()].filter((template) => template.type === "LINK_FLAIR").map(templateThing) }
		},
		async UserFlair(req, metadata) {
			holdHere(req.subreddit, metadata)
			return { flair: [...world.flairTemplates.values()].filter((template) => template.type === "USER_FLAIR").map(templateThing) }
		},
		async DeleteFlairTemplate(req, metadata) {
			holdHere(req.subreddit, metadata)
			if (!world.flairTemplates.delete(req.flairTemplateId)) throw new Error(`devvit-emu: no flair template ${req.flairTemplateId} in r/${req.subreddit}`)
			world.changed()
			return {}
		},
		/**
		 * Gives a post or a user a flair, from a template or spelled out, or with nothing to give, takes it away. Only the
		 * subreddit that's named has to be the request's own: a post on another the app moderates is given its flair.
		 */
		async SelectFlair(req, metadata) {
			holdHere(req.subreddit, metadata)
			const flair = world.flairFrom(req.flairTemplateId || undefined, { text: req.text, cssClass: req.cssClass, backgroundColor: req.backgroundColor, textColor: req.textColor })
			if (req.link) {
				const there = world.anywhere(req.link)
				if (!there || "postId" in there.found || there.found.deleted) throw new Error(`devvit-emu: no post ${req.link}`)
				moderated(there.place).setPostFlair(there.found, flair, there.place.appUser)
			} else world.setUserFlair(userNamed(req.name), flair, world.appUser)
			return {}
		},
		/** Flair for many users at once, a line each: name, text, CSS class. */
		async FlairCsv(req, metadata) {
			holdHere(req.subreddit, metadata)
			const result = String(req.flairCsv ?? "")
				.split("\n")
				.filter((line) => line.trim())
				.map((line) => {
					const [name = "", text = "", cssClass = ""] = line.split(",")
					if (!name.trim()) return { status: "skipped", ok: false, errors: { user: "a row needs a username" }, warnings: {} }
					const user = userNamed(name.trim())
					world.setUserFlair(user, text || cssClass ? { text, cssClass, templateId: "", backgroundColor: "", textColor: "dark" } : undefined, world.appUser)
					return { status: text || cssClass ? `added flair for user ${user.name}` : `removed flair for user ${user.name}`, ok: true, errors: {}, warnings: {} }
				})
			return { result }
		},
		/** Who has flair in the subreddit, or one user's. Everyone comes in one page. */
		async FlairList(req, metadata) {
			holdHere(req.subreddit, metadata)
			if (req.after || req.before) return { users: [] }
			const wanted = req.name ? String(req.name).toLowerCase() : undefined
			const users = [...world.userFlair]
				.map(([id, flair]) => ({ user: world.userById(id)?.name ?? "", flairText: flair.text, flairCssClass: flair.cssClass }))
				.filter((entry) => entry.user && (!wanted || entry.user.toLowerCase() === wanted))
			return { users }
		},
	}

	const messageThing = (message: World["messages"][number]) => ({
		kind: "t4",
		data: {
			id: message.id.slice(3),
			name: message.id,
			author: message.from.startsWith("r/") ? undefined : message.from,
			authorFullname: message.fromId,
			subreddit: message.from.startsWith("r/") ? message.from.slice(2) : undefined,
			dest: message.to,
			subject: message.subject,
			body: message.body,
			bodyHtml: "",
			created: Math.floor(message.at / 1000),
			createdUtc: Math.floor(message.at / 1000),
			new: !message.read,
			wasComment: false,
		},
	})
	const PrivateMessages: Service = {
		/** A message from the app's account, or from the subreddit itself when the app sends as it. */
		async Compose(req) {
			const to = userNamed(String(req.to ?? "").replace(/^\/?u\//, "")).name
			world.sendMessage({ from: req.fromSr ? `r/${req.fromSr}` : world.appUser.name, fromId: req.fromSr ? undefined : world.appUser.id, to, subject: String(req.subject ?? ""), body: String(req.text ?? "") })
			return {}
		},
		/** The app account's own messages: what it's been sent, or what it sent. Everything comes in one page. */
		async MessageWhere(req) {
			if (req.after || req.before) return listing([])
			const mine = world.appUser.name.toLowerCase()
			const found = world.messages.filter((message) =>
				req.where === "sent" ? message.from.toLowerCase() === mine : message.to.toLowerCase() === mine && (req.where !== "unread" || !message.read),
			)
			return listing(found.reverse().map(messageThing))
		},
		async ReadAllMessages() {
			for (const message of world.messages) if (message.to.toLowerCase() === world.appUser.name.toLowerCase()) message.read = true
			return {}
		},
		async ReadMessage(req) {
			for (const message of world.messages) if (String(req.id).split(",").includes(message.id)) message.read = true
			return {}
		},
	}

	const Users: Service = {
		/**
		 * What someone has posted, as their profile lists it: their posts, their comments, or both, newest first, in one
		 * page. On every subreddit they've posted in, as a profile has it, save a private one other than this, which
		 * isn't shown to whoever isn't in it. That it's every subreddit hasn't been asked of Reddit yet: it's the
		 * `across` suite's to ask.
		 */
		async UserWhere(req) {
			if (req.after || req.before) return listing([])
			const user = userNamed(req.username)
			// What a deleted, banned or shadowbanned account posted isn't theirs to list: Reddit answered asking for it with
			// a 404. A shadowbanned one's post is still theirs when it's read by its id.
			if (user.profile?.deleted || user.profile?.suspended || user.profile?.shadowbanned) throw new Error("5 NOT_FOUND: 404 Not Found")
			const places = world.places().filter((place) => place.subreddit.id === world.subreddit.id || place.subreddit.type !== "private")
			const posts = req.where === "comments" ? [] : places.flatMap((place) => place.feed().filter((post) => post.authorId === user.id).map((post) => ({ post, place })))
			const comments = req.where === "submitted" ? [] : places.flatMap((place) => [...place.comments.values()].filter((comment) => comment.authorId === user.id && !comment.deleted && !comment.removed).map((comment) => ({ comment, place })))
			const things = [...posts.map(({ post, place }) => ({ at: post.createdAt, kind: "t3", data: postThing(post, place) })), ...comments.map(({ comment, place }) => ({ at: comment.createdAt, kind: "t1", data: commentThing(comment, place) }))]
			return listing(things.sort((a, b) => b.at - a.at).map(({ kind, data }) => ({ kind, data })))
		},
		/** A user's karma in the subreddit: the score of what they've posted and of what they've commented. */
		async GetUserKarmaForSubreddit(req) {
			const user = userNamed(req.username)
			const total = (things: { authorId: string; score: number; deleted: boolean }[]) => things.filter((thing) => thing.authorId === user.id && !thing.deleted).reduce((sum, thing) => sum + thing.score, 0)
			return { fromPosts: total([...world.posts.values()]), fromComments: total([...world.comments.values()]) }
		},
	}

	return { Flair, PrivateMessages, Users }
}
