// The seed's API, `emu`: what a seed is given to fill the emulated Reddit, and what a test platform is, so that the
// emulator's config can be seeded in tests too. Each of those is a `Stage`, which says how to reach the app's server
// and what time it is. Everything else is done here, once, for both.

import type { Acting, Done, MenuItem } from "./acting.ts"
import type { Emu, EmuActor, EmuAnswer, EmuElsewhere, EmuUser, PostInfo, PostRef, SubmitInput, ThingRef, UserRef } from "./config.ts"
import { createFacts, personOn, postInfoOf, type Facts } from "./installation.ts"
import type { Viewer } from "./runtime.ts"
import { runsThat, why } from "./runs.ts"
import type { Actions, Called, ModmailConversation } from "./shell-api.ts"
import { PLATFORM_RULES, type Comment, type Post, type Reddit, type User, type World } from "./world.ts"

/** A subreddit something is done in: one the app is installed on, or one it isn't. */
export type Where = { world: World }

/** The emulator, or a test platform: what the seed's API needs of whichever it's acting on. */
export type Stage<At extends Where> = {
	appName: string
	reddit: Reddit
	menuItems: MenuItem[]
	/** The subreddits the app is installed on, the first first. */
	installations(): At[]
	installed(name: string): At | undefined
	/** One of the subreddits the app isn't on, made as one it can read if nobody had named it. */
	elsewhere(name: string): At
	/** Every subreddit there is, installed on or not. Everybody is on all of them. */
	everyWorld(): World[]
	/** Runs `fn` in `at`, so that what it starts happens there. */
	within<T>(at: At, fn: () => T): T
	/** What anybody can do in `at`. */
	acting(at: At): Acting
	/** Waits for what's been sent to the app, by whatever was done, to be answered. */
	settled(): Promise<void>
	/** Calls the app's server as `viewer`, as a page of theirs would. */
	fetch(at: At, viewer: Viewer, path: string, init: RequestInit): Promise<Response>
	/** Runs code with `viewer` as Devvit's context. */
	runAs<T>(at: At, viewer: Viewer, fn: () => T | Promise<T>): Promise<T>
	buy(at: At, viewer: Viewer, sku: string, metadata: Record<string, string> | undefined): Promise<{ delivered: boolean; orderId: string | undefined; reason: string | undefined }>
	/** Sends one of devvit.json's triggers by hand, about what's given, and answers with what the app answered. Throws where Reddit wouldn't take that. */
	trigger(at: At, name: string, about: { by: User | undefined; post: Post | undefined; comment: Comment | undefined }): Promise<unknown>
	/** Runs one of devvit.json's tasks now, and answers with what the app answered. Throws where Reddit wouldn't take that. */
	runTask(at: At, name: string, data: unknown): Promise<unknown>
	advance(ms: number): Promise<void>
	/** A request from outside Reddit to one of the app's external endpoints. */
	external(at: At, path: string, init: { method: string; headers: Headers; body: string | undefined }): Promise<Response>
	/** Says something in the terminal. */
	say(text: string): void
}

/** What a person posting can say of the post, as Reddit's form for one asks. */
const SUBMITTED = new Set<keyof SubmitInput>(["title", "text", "link", "flair", "nsfw", "spoiler"])

/** The subreddit's modmail, the newest first, every message in it oldest first, and who wrote each. */
export function modmailOf(world: World): ModmailConversation[] {
	return [...world.modmail]
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.map((conversation) => {
			const participant = world.userById(conversation.participantId)
			return {
				id: conversation.id,
				subject: conversation.subject,
				type: conversation.type,
				auto: conversation.auto,
				participant: participant && { id: participant.id, name: participant.name },
				state: (["new", "inprogress", "archived"] as const)[conversation.state] ?? "new",
				highlighted: conversation.highlighted,
				updatedAt: conversation.updatedAt,
				messages: conversation.messages.map((message) => {
					const author = world.userById(message.authorId)
					return { id: message.id, author: author?.name ?? message.authorId, authorId: message.authorId, body: message.body, at: message.at, byModerator: message.as === "moderator", internal: message.internal }
				}),
			}
		})
}

/** The first listed user, who's anybody not named. */
export const defaultUserIn = (world: World): User | undefined => [...world.users.values()].find((user) => user.listed)

/** Who a ref names, in `world`. One named with an id nobody has is made. */
export function userIn(world: World, ref: UserRef | undefined): User | undefined {
	if (ref === null) return undefined
	if (ref === undefined) return defaultUserIn(world)
	if (typeof ref === "string") return world.userById(ref.startsWith("t2_") ? ref : undefined) ?? world.userNamed(ref)
	// An id may come without its `t2_`, which is how an app's own data tends to keep one.
	const id = ref.id ? world.userId(ref.id) : undefined
	return (id ? world.userById(id) : world.userByName(ref.name)) ?? world.addUser({ name: ref.name, ...(id ? { id } : {}) })
}

/** A post by id, label, URL or permalink: in `world` first, and then on whichever subreddit it is. */
export function postIn(world: World, ref: PostRef | undefined): Post | undefined {
	if (!ref) return undefined
	const text = typeof ref === "string" ? ref : "id" in ref ? ref.id : ref.url
	const id = /\/comments\/([a-z0-9]+)/i.exec(text)?.[1] ?? text
	const found = world.findPost(id) ?? world.anywhere(id.startsWith("t3_") ? id : `t3_${id}`)?.found
	return found && !("postId" in found) ? found : undefined
}

/** A post as `postIn` finds one, or a comment by its `t1_…` id, or the comment itself, wherever it is. */
export function thingIn(world: World, ref: ThingRef | undefined): Post | Comment | undefined {
	const id = typeof ref === "string" ? ref : ref && "id" in ref ? ref.id : undefined
	if (id?.startsWith("t1_")) return world.anywhere(id)?.found
	return postIn(world, ref)
}

/**
 * The seed's API over a stage. `emuAt` gives the `emu` of a subreddit: `here` says which, each time it's asked, so
 * one can follow wherever its caller is acting.
 */
export function seedApi<At extends Where>(stage: Stage<At>) {
	const { reddit, menuItems } = stage

	/** What's already so, said of the subreddit `at` is in where nothing else is said. */
	const factsAt = (at: At): Facts =>
		createFacts({
			world: (name) => (name ? (stage.installed(name) ?? stage.elsewhere(name)).world : at.world),
			thing: (ref) => thingIn(at.world, ref as ThingRef),
			// `null` isn't anybody, so it's the app's own account, as with `runAs: "APP"`.
			user: (ref) => (ref === undefined ? undefined : ref === null ? at.world.appUser : userIn(at.world, ref as UserRef)),
			commenter: () => defaultUserIn(at.world),
		})

	/** Whoever's named, for something that's done to them. */
	const someone = (at: At, ref: UserRef, doing: string): User => {
		const user = userIn(at.world, ref)
		if (!user) throw new Error(`${doing}: there's nobody to ${doing}. Name a user.`)
		return user
	}
	/** The id of what's named, a post or a comment, for something that's done to it. */
	const thingId = (at: At, ref: ThingRef, doing: string): string => {
		const thing = thingIn(at.world, ref)
		if (!thing) throw new Error(`${doing}: no post or comment matches ${JSON.stringify(ref)}`)
		return thing.id
	}

	/** Has someone do something on Reddit now, held to its rules, and waits for the app to have answered what it sent. */
	const doAs = <Name extends Done>(at: At, user: User | undefined, name: Name, sent: Actions[Name]["takes"]): Promise<Actions[Name]["gives"]> =>
		stage.within(at, async () => {
			const done = await (stage.acting(at)[name] as (sent: Actions[Name]["takes"], user: User | undefined) => Actions[Name]["gives"] | Promise<Actions[Name]["gives"]>)(sent, user)
			await stage.settled()
			return done
		})

	/**
	 * What a menu item's or a form's endpoint answered: what it had Reddit do, and its form to send in turn, as
	 * whoever chose it, about the same thing, and as having come of the run that showed it.
	 */
	const answered = (at: At, viewer: Viewer, what: string, about: { postId?: string; commentId?: string }, called: Called): EmuAnswer => {
		if (!called.ok) throw new Error(`${what} answered ${called.status}, which Reddit doesn't take from the app.\n${why(reddit.runs, called.run)}`)
		const { showToast, navigateTo, showForm } = called.ui
		return {
			toast: typeof showToast === "string" ? showToast : showToast?.text,
			navigateTo: typeof navigateTo === "string" ? navigateTo : navigateTo?.url,
			form: showForm && {
				name: showForm.name,
				submit: async (values = {}) => answered(at, viewer, `The form "${showForm.name}"`, about, await doAs(at, viewer.user, "form", { name: showForm.name, values, ...about, from: called.run })),
			},
		}
	}

	/** Someone to act as in `at`, looking at what `viewer` says. */
	const actor = (at: At, viewer: Viewer): EmuActor => {
		const json = async <T>(urlPath: string, init: RequestInit): Promise<T> => {
			const response = await stage.fetch(at, viewer, urlPath, init)
			const text = await response.text()
			if (!response.ok) throw new Error(`${init.method} ${urlPath} as ${viewer.user?.name ?? "nobody"} answered ${response.status}: ${text.slice(0, 500)}`)
			return (text ? JSON.parse(text) : undefined) as T
		}
		const by = viewer.user
		return inside(() => at, {
			user: by,
			viewedPost: viewer.post && postInfoOf(at.world, viewer.post),
			viewing: (post) => actor(at, { user: by, post: postIn(at.world, post) }),
			as: (user) => actor(at, { user: userIn(at.world, user), post: viewer.post }),
			fetch: (urlPath, init = {}) => stage.fetch(at, viewer, urlPath, init),
			get: (urlPath) => json(urlPath, { method: "GET" }),
			post: (urlPath, body) => json(urlPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }),
			async ask(urlPath, body) {
				const response = await stage.fetch(at, viewer, urlPath, body === undefined ? { method: "GET" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
				const text = await response.text()
				let data
				try {
					data = response.ok && text ? JSON.parse(text) : undefined
				} catch {
					// An answer that isn't JSON has no data to give.
				}
				return { ok: response.ok, status: response.status, data }
			},
			purchase: (sku, metadata) => stage.buy(at, viewer, sku, metadata),
			run: (fn) => stage.runAs(at, viewer, fn),
			async submit(input) {
				const extra = Object.keys(input ?? {}).filter((key) => !SUBMITTED.has(key as keyof SubmitInput))
				if (extra.length) throw new Error(`submit: somebody posting says only what Reddit's form asks, ${[...SUBMITTED].join(", ")}: not ${extra.join(", ")}. A post that's already there, with ${extra.join(" and ")}, is \`emu.createPost\`, or \`emu.user(name).posted\`.`)
				const { id } = await doAs(at, by, "post", { title: input.title, text: input.text, link: input.link, flairTemplateId: input.flair, nsfw: input.nsfw, spoiler: input.spoiler })
				return postInfoOf(at.world, at.world.post(id)!)
			},
			async comment(on, text) {
				const { id } = await doAs(at, by, "comment", { parentId: thingId(at, on, "comment"), text })
				return at.world.comment(id)!
			},
			async menu(label, on) {
				// An app may have an item of the same label for a post and for a comment, each with an endpoint of its own.
				const labelled = menuItems.filter((item) => item.label.toLowerCase() === label.toLowerCase())
				if (!labelled.length) throw new Error(`menu: devvit.json has no menu item "${label}". It has ${[...new Set(menuItems.map((one) => `"${one.label}"`))].join(", ") || "none"}.`)
				const thing = on === undefined ? undefined : thingIn(at.world, on)
				if (on !== undefined && !thing) throw new Error(`menu: no post or comment matches ${JSON.stringify(on)}`)
				const location = !thing ? "subreddit" : "postId" in thing ? "comment" : "post"
				const item = labelled.find((one) => [one.location].flat().includes(location))
				if (!item) throw new Error(`menu: "${labelled[0]!.label}" is a menu item for a ${labelled.flatMap((one) => one.location).join(" or a ")}, and this chose it on a ${location}.`)
				const about = !thing ? {} : "postId" in thing ? { commentId: thing.id } : { postId: thing.id }
				return answered(at, viewer, `The menu item "${item.label}"`, about, await doAs(at, by, "menu", { index: menuItems.indexOf(item), location, targetId: thing?.id ?? at.world.subreddit.id }))
			},
			async flair(post, flair) {
				const found = postIn(at.world, post)
				if (!found) throw new Error(`flair: no post matches ${JSON.stringify(post)}`)
				const templates = [...at.world.flairTemplates.values()].filter((one) => one.type === "LINK_FLAIR")
				const template = flair === null ? undefined : (templates.find((one) => one.id === flair) ?? templates.find((one) => one.text.toLowerCase() === flair.toLowerCase()))
				if (flair !== null && !template) throw new Error(`flair: r/${at.world.subreddit.name} has no post flair "${flair}". It has ${templates.map((one) => `"${one.text}"`).join(", ") || "none"}: \`emu.createFlairTemplate\` makes one.`)
				await doAs(at, by, "postFlair", { postId: found.id, ...(template ? { flairTemplateId: template.id } : {}) })
			},
			ban: async (user, options = {}) => void (await doAs(at, by, "ban", { targetUserId: someone(at, user, "ban").id, reason: options.reason, days: options.days })),
			unban: async (user) => void (await doAs(at, by, "unban", { targetUserId: someone(at, user, "unban").id })),
			mute: async (user, note) => void (await doAs(at, by, "mute", { targetUserId: someone(at, user, "mute").id, note })),
			unmute: async (user) => void (await doAs(at, by, "unmute", { targetUserId: someone(at, user, "unmute").id })),
			edit: async (target, text) => void (await doAs(at, by, "edit", { targetId: thingId(at, target, "edit"), text })),
			vote: async (target, direction) => void (await doAs(at, by, "vote", { targetId: thingId(at, target, "vote"), direction })),
			report: async (target, reason) => void (await doAs(at, by, "report", { targetId: thingId(at, target, "report"), reason })),
			moderate: async (kind, target) => void (await doAs(at, by, "moderate", { kind, targetId: thingId(at, target, "moderate") })),
			async removalReason(target, options) {
				// The subreddit's own, and Reddit's, which every subreddit has.
				const reasons = [...at.world.removalReasons.values(), PLATFORM_RULES]
				const wanted = options.reason.toLowerCase()
				const reason = reasons.find((one) => one.id === options.reason) ?? reasons.find((one) => one.title.toLowerCase() === wanted)
				if (!reason) throw new Error(`removalReason: r/${at.world.subreddit.name} has no removal reason "${options.reason}". It has ${reasons.map((one) => `"${one.title}"`).join(", ") || "none"}: the app adds them with addSubredditRemovalReason.`)
				await doAs(at, by, "removalReason", { targetId: thingId(at, target, "removalReason"), reasonId: reason.id, message: options.message ?? reason.message, notify: options.notify ?? "comment", as: options.as ?? "team", note: options.note, lock: options.lock ?? true })
			},
			async delete(target) {
				const thing = thingIn(at.world, target)
				if (!thing) throw new Error(`delete: no post or comment matches ${JSON.stringify(target)}`)
				// Only whoever wrote it, as on Reddit. The shell lets a moderator delete as its author, to show the app
				// what that sends; code says what it means, and a moderator removes.
				if (thing.authorId !== by?.id) throw new Error(`delete: only whoever wrote it can delete it, and that's u/${thing.authorName}. A moderator removes it: \`moderate("remove", ...)\`.`)
				await ("postId" in thing ? doAs(at, by, "deleteComment", { commentId: thing.id }) : doAs(at, by, "deletePost", { postId: thing.id }))
			},
		} satisfies EmuActor)
	}

	/** Someone, who they are and what they do, in one: the person everywhere, and them acting in `at`, looking at `post` if there's one. */
	const userAs = (at: At, person: ReturnType<typeof personOn>, post?: Post): EmuUser => {
		const { user: _user, viewing: _viewing, as: _as, ...doing } = actor(at, { user: userIn(at.world, { name: person.name, id: person.id }), post })
		return Object.defineProperties({ ...doing, viewing: (other: PostRef | undefined) => userAs(at, person, postIn(at.world, other)) }, Object.getOwnPropertyDescriptors(person)) as EmuUser
	}

	/** Who says something in a subreddit when nobody is named: the app's account where it's installed, and the first user where it isn't. */
	const itsOwnVoice = (world: World): User => (world.app ? world.appUser : (defaultUserIn(world) ?? world.userNamed("someone")))

	/** Has every function of `made` run in `at`, so that what each starts, however much later, happens there. */
	const inside = <T extends object>(here: () => At, made: T): T => {
		for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(made))) {
			const value = descriptor.value as unknown
			if (typeof value === "function") Object.defineProperty(made, key, { ...descriptor, value: (...args: unknown[]) => stage.within(here(), () => (value as (...args: unknown[]) => unknown)(...args)) })
		}
		return made
	}

	const emuAt = (here: () => At): Emu => {
		const at = here
		const emu: Emu = {
			appName: stage.appName,
			get subreddit() {
				return at().world.subreddit
			},
			get users() {
				return [...at().world.users.values()].filter((user) => user.listed)
			},
			as: (user, post) => actor(at(), { user: userIn(at().world, user), post: postIn(at().world, post) }),
			createPost: (input) => factsAt(at()).createPost(input),
			addComment: (input) => factsAt(at()).addComment(input),
			post(ref) {
				const post = postIn(at().world, ref)
				return post && postInfoOf(at().world, post)
			},
			posts: () => at().world.feed().map((post): PostInfo => postInfoOf(at().world, post)),
			comments(on) {
				const post = on === undefined ? undefined : postIn(at().world, on)
				if (on !== undefined && !post) throw new Error(`comments: no post matches ${JSON.stringify(on)}`)
				return [...at().world.comments.values()].filter((comment) => !post || comment.postId === post.id).sort((a, b) => a.createdAt - b.createdAt)
			},
			banned: () => [...at().world.users.values()].filter((user) => at().world.standing("banned", user)),
			modmail: () => modmailOf(at().world),
			writeWiki(page, content, options = {}) {
				const { world } = at()
				world.editWiki(`v1:${page.toLowerCase()}`, page, content, options.reason ?? "", itsOwnVoice(world), options.subreddit ?? world.subreddit.name)
			},
			wikiPage: (page, options = {}) => at().world.wikiOf(options.subreddit ?? at().world.subreddit.name).get(`v1:${page.toLowerCase()}`)?.revisions.at(-1)?.content,
			createFlairTemplate: (input) => at().world.addFlairTemplate(input),
			user(ref, account) {
				const person = personOn(stage.everyWorld(), ref, factsAt(at()))
				// Somebody set up by name is somebody to see in the shell, and to view as.
				for (const one of stage.everyWorld()) one.addUser({ name: person.name, id: person.id, listed: true })
				if (account) person.update(account)
				return inside(() => at(), userAs(at(), person))
			},
			setUserFlair(ref, flair) {
				const { world } = at()
				const user = userIn(world, ref)
				if (!user) throw new Error("setUserFlair: there's nobody to give flair to. Name a user.")
				if (flair?.template === undefined) return world.setUserFlair(user, world.flairGiven(user, flair), world.appUser)
				// One of the subreddit's own, as a moderator picks it, its colours and all.
				const templates = [...world.flairTemplates.values()].filter((one) => one.type === "USER_FLAIR")
				const wanted = flair.template.toLowerCase()
				const template = templates.find((one) => one.id === flair.template) ?? templates.find((one) => one.text.toLowerCase() === wanted)
				if (!template) throw new Error(`setUserFlair: r/${world.subreddit.name} has no user flair "${flair.template}". It has ${templates.map((one) => `"${one.text}"`).join(", ") || "none"}: \`emu.createFlairTemplate({ text, type: "user" })\` makes one.`)
				world.setUserFlair(user, world.flairFrom(template.id, { ...(flair.text ? { text: flair.text } : {}), ...(flair.cssClass ? { cssClass: flair.cssClass } : {}) }), world.appUser)
			},
			async automodFilter(target, reason = "Held back by AutoModerator") {
				await doAs(at(), undefined, "automod", { targetId: thingId(at(), target, "automodFilter"), reason })
			},
			async writeModmail(input) {
				const user = userIn(at().world, input.from)
				if (!user) throw new Error("writeModmail: there's nobody to write as. Name a user as `from`.")
				if (!input.conversation) {
					if (!input.subject) throw new Error("writeModmail: a new conversation needs a `subject`. Name a `conversation` to write in one that's there.")
					return (await doAs(at(), user, "modmailSend", { subject: input.subject, body: input.body })).id
				}
				await doAs(at(), user, "modmailReply", { conversationId: input.conversation, body: input.body, internal: input.internal })
				return input.conversation.replace(/^ModmailConversation_/, "")
			},
			external(path, init = {}) {
				const headers = new Headers(init.headers)
				// From a caller outside Reddit holding the app's managed token, unless it brings a callback URL's own.
				if (!headers.has("authorization") && !/[?&]externalToken=/.test(path)) headers.set("authorization", "Bearer emu-managed-token")
				const method = (init.method ?? (init.body === undefined ? "GET" : "POST")).toUpperCase()
				const body = init.body === undefined || init.body === null ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body)
				if (body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json")
				return stage.external(at(), path.replace(/^(https?:\/\/[^/]+)?(\/r\/[^/]+)?/, ""), { method, headers, body })
			},
			trigger(name, about = {}) {
				const { world } = at()
				const post = about.post === undefined ? undefined : postIn(world, about.post)
				if (about.post !== undefined && !post) throw new Error(`trigger: no post matches ${JSON.stringify(about.post)}`)
				const comment = about.comment === undefined ? undefined : world.comment(about.comment)
				if (about.comment !== undefined && !comment) throw new Error(`trigger: there's no comment ${about.comment}`)
				return stage.trigger(at(), name, { by: about.by === undefined ? undefined : userIn(world, about.by), post, comment })
			},
			runTask: (name, data) => stage.runTask(at(), name, data),
			advance: (ms) => stage.advance(ms),
			async until(condition, options = {}) {
				const within = options.within ?? 3_600_000
				for (let waited = 0; ; waited += 60_000) {
					if (await condition()) return
					if (waited >= within) throw new Error(`until: it still wasn't so after ${Math.round(within / 60_000)} minutes of the emulator's clock.${options.about ? `\n${why(reddit.runs, options.about)}` : ""}`)
					await stage.advance(Math.min(60_000, within - waited))
				}
			},
			log(text) {
				stage.say(text)
				at().world.record("info", text)
			},
			// Copies, so that what a seed or a test does to one changes nothing here.
			runs: (filter) => structuredClone(runsThat(reddit.runs, filter)),
			fetched: (site) => {
				// A site as a name, or as an address someone pasted.
				const name = site?.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")
				const isTo = (url: string) => {
					const host = new URL(url).hostname.toLowerCase()
					return !name || host === name || host.endsWith(`.${name}`)
				}
				return reddit.runs.list.flatMap((run) => run.fetched.filter((sent) => isTo(sent.url)).map((sent) => ({ ...structuredClone(sent), run: run.id })))
			},
			why: (of) => why(reddit.runs, of),
			get subreddits() {
				return stage.installations().map(({ world }) => world.subreddit)
			},
			in(name) {
				const there = name ? stage.installed(name) : undefined
				if (!there) throw new Error(`in: the app isn't installed on r/${name}. It's on ${stage.installations().map(({ world }) => `r/${world.subreddit.name}`).join(", ")}: add it to \`subreddits\`.`)
				return emuAt(() => there)
			},
			elsewhere(name) {
				if (stage.installed(name)) throw new Error(`elsewhere: the app is installed on r/${name}. Use \`emu.in("${name}")\`.`)
				const there = stage.elsewhere(name)
				const { createPost, addComment, post, posts, writeWiki, wikiPage } = emuAt(() => there)
				return { subreddit: there.world.subreddit, createPost, addComment, post, posts, writeWiki, wikiPage } satisfies EmuElsewhere
			},
		}
		return inside(at, emu)
	}

	return { emuAt, actor }
}
