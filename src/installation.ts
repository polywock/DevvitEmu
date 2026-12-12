// What the app is on a subreddit, which the emulator and the test platform both make: the plugins the SDK reaches
// the platform through, each the subreddit's own and each given only if devvit.json asks for it; the app's settings
// as Devvit's runtime reads them; and what happens when somebody buys something. Written once so the two can't come
// to answer differently. What only the emulator does with an installation, triggers and the shell, stays there.

import fs from "node:fs"
import path from "node:path"
import { whenOf } from "./clock.ts"
import type { EmuPerson, EmuUserConfig, Granted, NewCommentInput, NewPostInput, PostInfo, SubredditDress } from "./config.ts"
import type { Json } from "./io.ts"
import type { Limits } from "./limits.ts"
import { createBlob, type Blob } from "./plugins/blob.ts"
import { createPayments, fulfilled, orderSent, withProductsRead } from "./plugins/payments.ts"
import { createMedia, createExperiments, createNotifications, createRealtime, createScheduler, createSettings, type Job, type Scheduler } from "./plugins/platform.ts"
import { createReddit } from "./plugins/reddit.ts"
import type { Redis } from "./plugins/redis.ts"
import type { Viewer } from "./runtime.ts"
import { World, type Comment, type Order, type Picture, type Post, type Product, type Reddit, type SubredditLook, type SubredditType, type T1, type T3, type User } from "./world.ts"

// How a subreddit is dressed

const PICTURES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".avif": "image/avif" }
const COLOR = /^#[0-9a-f]{6}$/i

/**
 * What a config says of how a subreddit is dressed, as the world keeps it: a picture in the project read into the
 * emulator, as Reddit keeps an upload, and an address kept as it is. What can't be is said, with what to change.
 */
export function lookOf(dress: SubredditDress, root: string, subreddit: string): SubredditLook {
	const picture = (given: string | undefined, what: string): Picture | undefined => {
		if (!given) return undefined
		if (/^https?:\/\//.test(given)) return given
		const file = path.resolve(root, given)
		const type = PICTURES[path.extname(file).toLowerCase()]
		if (!type) throw new Error(`r/${subreddit}'s ${what}, ${given}, isn't a picture Reddit takes. Give a .png, .jpg, .gif, .webp or .svg, or an address.`)
		if (!fs.existsSync(file)) throw new Error(`r/${subreddit}'s ${what}, ${given}, isn't there: it's read from ${file}.`)
		return { bytes: fs.readFileSync(file), contentType: type }
	}
	const color = (given: string | undefined, what: string): string | undefined => {
		if (given !== undefined && !COLOR.test(given)) throw new Error(`r/${subreddit}'s ${what} color, ${given}, isn't one Reddit keeps: write it as 6-digit hex, like #4F46E5.`)
		return given
	}
	return {
		title: dress.title,
		description: dress.description,
		icon: picture(dress.icon, "icon"),
		banner: picture(dress.banner, "banner"),
		mobileBanner: picture(dress.mobileBanner, "mobile banner"),
		baseColor: color(dress.colors?.base, "base"),
		keyColor: color(dress.colors?.key, "key"),
		pinnedColor: color(dress.colors?.pinned, "pinned"),
		bannerBackgroundColor: color(dress.colors?.bannerBackground, "banner background"),
	}
}

// devvit.json

/**
 * devvit.json as Devvit reads it, with defaults filled in and permissions worked out, by the project's own Devvit,
 * which `load` imports from. Where that can't read it, it's taken as written, and `problem` says why.
 */
export async function readAppConfig(devvitJson: Json, root: string, load: (specifier: string) => Promise<any>): Promise<{ appConfig: Json; problem?: string }> {
	const withProducts = withProductsRead(devvitJson, root)
	try {
		return { appConfig: (await load("@devvit/shared-types/schemas/config-file.v1.js")).parseAppConfigJson(withProducts) }
	} catch (error) {
		return { appConfig: { ...withProducts, schema: "v1", name: devvitJson.name, json: devvitJson }, problem: (error as Error).message }
	}
}

/**
 * devvit.json's settings in one scope as lists, a group's fields included, which is how Devvit's runtime reads them.
 * Every field has its name, whether it was read by Devvit, which gives it one, or is as written, where it's the key.
 */
export function settingFields(appConfig: Json | undefined, scope: "global" | "subreddit"): Json[] {
	const list = (fields: Json | undefined): Json[] =>
		Object.entries(fields ?? {}).map(([name, field]: [string, Json]) => (field.type === "group" ? { name, ...field, fields: list(field.fields) } : { name, ...field }))
	return list(appConfig?.settings?.[scope])
}

/** The names of the settings devvit.json says are secret, in either scope, which a snapshot doesn't keep. */
export function secretSettings(appConfig: Json | undefined): Set<string> {
	const names = (fields: Json[]): string[] => fields.flatMap((field) => (field.type === "group" ? names(field.fields ?? []) : field.isSecret ? [String(field.name)] : []))
	return new Set([...names(settingFields(appConfig, "global")), ...names(settingFields(appConfig, "subreddit"))])
}

/**
 * devvit.json's settings in one scope as Devvit's runtime holds them on Reddit, which is what `settings.getAll` fills
 * in an unsaved setting's default from. Reddit's bridge hands them to `Devvit.addSettings` the older way
 * (`coerceSettingForClassic` in @devvit/build-pack): a select's one default becomes a list of one, and a multiSelect
 * is a select that takes several. So an unsaved select reads back as `["ban"]`, as a saved one does, and not `"ban"`.
 */
export function settingsAsHeld(appConfig: Json | undefined, scope: "global" | "subreddit"): Json[] {
	const held = (field: Json): Json => {
		if (field.type === "group") return { ...field, fields: field.fields.map(held) }
		if (field.type === "multiSelect") return { ...field, type: "select", multiSelect: true }
		if (field.type !== "select") return field
		const { defaultValue, ...rest } = field
		return defaultValue ? { ...rest, defaultValue: [defaultValue] } : rest
	}
	return settingFields(appConfig, scope).map(held)
}

/** Every setting that holds a value: the fields inside groups, and not the groups themselves. */
export const settingValuesIn = (fields: Json[]): Json[] => fields.flatMap((field) => (field.type === "group" ? settingValuesIn(field.fields) : [field]))

/** The names of the settings in a scope that hold a value. */
export const settingNames = (appConfig: Json | undefined, scope: "global" | "subreddit"): string[] => settingValuesIn(settingFields(appConfig, scope)).map((field) => String(field.name))

/**
 * How someone is seen by the app. With `hideUserFromContext` in devvit.json's permissions, nobody is anybody to it:
 * whoever's looking, a request's context is a logged-out visitor's. That's read from what Devvit's schema says of it,
 * and wasn't asked of Reddit.
 */
export function seenBy(appConfig: Json | undefined): (viewer: Viewer) => Viewer {
	const hides = hidesUser(appConfig)
	return (viewer) => (hides && viewer.user ? { ...viewer, user: undefined } : viewer)
}
export const hidesUser = (appConfig: Json | undefined): boolean => appConfig?.permissions?.hideUserFromContext === true

// The plugins

/** What devvit.json asks for, as Devvit works it out. */
type Asked = { redis?: boolean; media?: boolean; realtime?: boolean; blob?: boolean; reddit?: { enable?: boolean } }

/** What a user of the app who isn't granted something hears when they use it, after Reddit's words. */
const grantIt = (what: string, name: keyof Granted) => `Reddit lets an app have ${what} only once it has granted it. If it has granted this one, say so in the config with "granted: { ${name}: true }".`

/** What Reddit refuses to install for asking for something it hasn't been granted, in its words, or nothing. */
export function refusedInstall(appConfig: Json | undefined, granted: Granted): string | undefined {
	// As Reddit refused the probe's upload asking for blob storage.
	if (appConfig?.permissions?.blob === true && !granted.blob) return `Your app bundle failed to link: No plugin typed "devvit.plugin.blob.v1alpha.BlobService". (devvit-emu: devvit.json asks for blob storage. ${grantIt("blob storage", "blob")})`
	return undefined
}

/** As Reddit refused the probe's external endpoints, which it installed. */
export const externalEndpointsRefused = (): Error => new Error(`7 PERMISSION_DENIED: external endpoints are not enabled for this app (devvit-emu: ${grantIt("external endpoints", "externalEndpoints")})`)

/** The id of the app's owner, who a prerelease's notifications reach: the user the config says, or else the first. */
export function ownerIn(world: World, users: readonly EmuUserConfig[]): string | undefined {
	const owner = users.find((user) => user.owner) ?? users[0]
	return owner && world.userByName(owner.name)?.id
}

/**
 * A plugin as the app gets it: itself if devvit.json asks for it, and otherwise something that refuses every call and
 * says what to add. Only a plain `false` refuses, which is what Devvit gives a permission that wasn't asked for. A
 * devvit.json taken as written says nothing of what wasn't asked for, so there everything is allowed.
 */
function permitted<T extends Record<string, unknown>>(world: World, service: T, allowed: boolean | undefined, permission: string, name: string): T {
	if (allowed !== false) return service
	let told = false
	return new Proxy(service, {
		get: (target, method) => {
			if (typeof method !== "string" || typeof target[method] !== "function") return target[method as keyof T]
			return async () => {
				const text = `This app uses ${name} without asking for it. Add "${permission}": true under "permissions" in devvit.json, or Reddit won't provide it.`
				if (!told) world.record("error", text)
				told = true
				throw new Error(`devvit-emu: ${text}`)
			}
		},
	})
}

export type Installed = {
	scheduler: Scheduler
	blob: Blob
	/** The plugins the SDK reaches the platform through, each the subreddit's own. */
	services: Record<string, Record<string, unknown>>
}

/**
 * Installs the app on the subreddit `world` is: its scheduler, its blob storage, and the plugins. Redis is the app's,
 * one for every subreddit, and keys itself by the request's. `settings` is what `settings.get` answers from, read on
 * every call. `runTask` is what a job coming due does.
 */
export function installApp(
	world: World,
	app: {
		appConfig: Json | undefined
		limits: Limits
		redis: Redis
		products: Product[]
		/** `env`: a setting that isn't configured is read from the environment. */
		settings: { global: string[]; subreddit: string[]; configured: () => Record<string, unknown>; env: boolean }
		runTask: (name: string, data: unknown, job: Job) => Promise<unknown>
		/** Whether a job runs by itself when its time comes. Not in tests, where nothing comes due. */
		timers?: boolean
		/** Which variant of each experiment the app is given, by name, before what devvit.json doesn't name is left out. */
		experiments: () => Record<string, string>
		/** Whether Reddit has approved this version of the app. */
		approved: () => boolean
		/** What Reddit has let the app have, apart from approving it. */
		granted: () => Granted
		/** The id of the app's owner. */
		owner: () => string | undefined
	},
): Installed {
	const scheduler = createScheduler(world, app.runTask, app.limits, { timers: app.timers !== false })
	const blob = createBlob(world, app.limits)
	const asked = (app.appConfig?.permissions ?? {}) as Asked
	const services = {
		...Object.fromEntries(Object.entries(createReddit(world, app.limits)).map(([name, service]) => [name, permitted(world, service, asked.reddit?.enable, "reddit", "the Reddit API")])),
		// Not held to devvit.json: Reddit gave the probe Redis with no post, no menu and \`redis\` not asked for, which
		// Devvit's own reading of devvit.json calls \`false\` (the \`unasked\` suite). Automod Neo is published so.
		RedisAPI: app.redis.plugin,
		MediaService: permitted(world, createMedia(world, app.limits), asked.media, "media", "media uploads"),
		Settings: createSettings(
			{
				global: app.settings.global,
				subreddit: app.settings.subreddit,
				selects: settingValuesIn([...settingFields(app.appConfig, "global"), ...settingFields(app.appConfig, "subreddit")])
					.filter((field) => field.type === "select" || field.type === "multiSelect")
					.map((field) => String(field.name)),
			},
			app.settings.configured,
			app.settings.env,
		),
		Scheduler: scheduler.plugin,
		Notifications: createNotifications(world, { approved: app.approved, granted: () => app.granted().notifications === true, owner: app.owner }),
		Realtime: permitted(world, createRealtime(world), asked.realtime, "realtime", "realtime"),
		BlobService: permitted(world, blob.service, asked.blob, "blob", "blob storage"),
		PaymentsService: createPayments(world, app.products).PaymentsService,
		Experiments: createExperiments(world, () => declaredExperiments(app.appConfig, app.experiments())),
	}
	return { scheduler, blob, services }
}

// People

/**
 * Someone by name or `t2_…` id, to look at and change: what `emu.user` and `platform.user` give. Everybody is on
 * every subreddit, each of which keeps its own copy of them, so a change is made on each. One nobody has met is made,
 * unlisted.
 */
export function personOn(worlds: World[], ref: string, facts: Facts): EmuPerson {
	const byId = ref.startsWith("t2_")
	const on = (world: World) => (byId ? world.userById(ref) : world.userByName(ref)) ?? world.addUser(byId ? { name: ref.slice(3), id: ref } : { name: ref })
	const first = () => on(worlds[0]!)
	return {
		get id() {
			return first().id
		},
		get name() {
			return first().name
		},
		get createdAt() {
			return first().createdAt
		},
		get profile() {
			return { ...first().profile }
		},
		update(changes) {
			const { createdAt, ...rest } = changes
			const made = createdAt === undefined ? {} : { createdAt: whenOf(createdAt, "An account's createdAt") }
			for (const world of worlds) world.updateUser(on(world), { ...rest, ...made })
		},
		posted: (input) => facts.createPost({ ...input, author: first().id }),
		commented: (input) => facts.addComment({ ...input, author: first().id }),
	}
}


// What's already so

/** Makes posts and comments that were already there, as `createFacts` does. */
export type Facts = { createPost(input: NewPostInput): PostInfo; addComment(input: NewCommentInput): Comment }

/** A post, with where it is on Reddit. */
export const postInfoOf = (world: World, post: Post): PostInfo => {
	const where = { url: `https://www.reddit.com${world.permalink(post)}`, permalink: world.permalink(post) }
	// It's the post itself, as it is now and as it will be, with where it is beside it. Written out or copied, which
	// only looks at what's its own, it's the post with those two: `toJSON` isn't listed, so it isn't one of them.
	return Object.defineProperty(Object.assign(Object.create(post) as Post, where), "toJSON", { value: () => ({ ...post, ...where }) }) as PostInfo
}

/**
 * Posts and comments that were already there when a seed or a test says so, on any subreddit: made quietly, so no
 * trigger is sent, and held to nothing Reddit asks of somebody posting now, save that what's said makes sense. The
 * emulator and the test platform each say where things are.
 */
export function createFacts(where: {
	/** The subreddit by name, made as one the app can read and isn't on if there's none. Left out, the one being acted in. */
	world(name: string | undefined): World
	/** The post or comment `on` names, wherever it is. */
	thing(ref: unknown): Post | Comment | undefined
	/** Who a user ref is, anywhere, or `undefined` for whoever's the default. */
	user(ref: unknown): User | undefined
	/** Who writes a comment that doesn't say. */
	commenter(): User | undefined
}): Facts {
	/** The same person on another subreddit, as they are everywhere. */
	const personIn = (world: World, user: User): User =>
		world.userById(user.id) ?? world.addUser({ name: user.name, id: user.id, createdAt: user.createdAt, snoovatar: user.snoovatar, listed: user.listed, app: user.app, ...user.profile })
	const score = (value: unknown, what: string): number | undefined => {
		if (value === undefined) return undefined
		if (!Number.isInteger(value)) throw new Error(`${what}'s score is a whole number: not ${JSON.stringify(value)}`)
		return value as number
	}
	const when = (value: NewPostInput["createdAt"], what: string): number | undefined => {
		if (value === undefined) return undefined
		const at = whenOf(value, `${what}'s createdAt`)
		if (at > Date.now() + 60_000) throw new Error(`${what}'s createdAt is in the future. Something already there was made before now.`)
		return at
	}
	return {
		createPost(input) {
			const world = where.world(input.in)
			const title = String(input.title ?? "")
			if (!title.trim()) throw new Error("createPost: a post needs a title")
			if (input.link !== undefined && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(input.link)) throw new Error(`createPost: "${input.link}" isn't a link Reddit would take: it starts with https:// and has a site in it`)
			const custom = input.postData !== undefined || input.entry !== undefined || input.heightPixels !== undefined || input.adPayload !== undefined
			// Devvit's own limit for what a promoted post's page is handed, `maxAdPayloadBytes`.
			if (input.adPayload !== undefined && Buffer.byteLength(JSON.stringify({ data: input.adPayload })) > 2048) throw new Error("createPost: an ad's payload is 2 KB at most, as JSON, as Devvit holds it. Put larger things where the app's page can fetch them.")
			if (custom && !world.app) throw new Error(`createPost: the app's own kind of post is only on a subreddit it's installed on, and it isn't on r/${world.subreddit.name}. Give it text or a link.`)
			const author = where.user(input.author) ?? (world.app ? world.appUser : where.commenter())
			if (!author) throw new Error("createPost: there's nobody to have written it. Name an `author`.")
			const createdAt = when(input.createdAt, "A post")
			if (input.id !== undefined && world.anywhere(input.id.startsWith("t3_") ? input.id : `t3_${input.id}`)) throw new Error(`createPost: there's already a post with the id ${input.id}`)
			const post = world.createPost(
				{
					...(input.id !== undefined ? { id: (input.id.startsWith("t3_") ? input.id : `t3_${input.id}`) as T3 } : {}),
					title,
					author: personIn(world, author),
					...(input.link !== undefined ? { kind: "link" as const, link: input.link, body: input.text ?? "" } : input.text !== undefined || !world.app ? { kind: "self" as const, body: input.text ?? "" } : {}),
					...(input.postData !== undefined ? { postData: input.postData } : {}),
					...(input.entry !== undefined ? { entry: input.entry } : {}),
					...(input.heightPixels ? { styles: { heightPixels: input.heightPixels } } : {}),
					...(createdAt !== undefined ? { createdAt } : {}),
					...(input.score !== undefined ? { score: score(input.score, "A post") } : {}),
					...(input.edited !== undefined ? { edited: Boolean(input.edited) } : {}),
					...(input.nsfw !== undefined ? { nsfw: Boolean(input.nsfw) } : {}),
					...(input.spoiler !== undefined ? { spoiler: Boolean(input.spoiler) } : {}),
				},
				{ quietly: true },
			)
			if (input.adPayload !== undefined) post.adPayload = input.adPayload
			if (input.distinguished) post.distinguished = input.distinguished
			return postInfoOf(world, post)
		},
		addComment(input) {
			const author = where.user(input.author) ?? where.commenter()
			if (!author) throw new Error("addComment: there's nobody to have written it. Name an `author`.")
			const createdAt = when(input.createdAt, "A comment")
			let parent: Post | Comment | undefined
			if (input.on !== undefined) {
				parent = where.thing(input.on)
				if (!parent) throw new Error(`addComment: no post or comment matches ${JSON.stringify(input.on)}`)
			} else {
				if (!input.in) throw new Error("addComment: say what it's on, a post or a comment, or `in` which subreddit")
				const world = where.world(input.in)
				// Somewhere in the subreddit: on its newest post by somebody else, or on one made for it.
				parent = world.feed().find((post) => post.authorId !== author.id)
				if (!parent) {
					const poster = [...world.users.values()].find((user) => user.id !== author.id && !user.app) ?? world.userNamed("someone_else")
					parent = world.createPost({ title: `A post in r/${world.subreddit.name}`, author: poster, kind: "self", body: "", createdAt: (createdAt ?? Date.now()) - 3_600_000 }, { quietly: true })
				}
			}
			const postId = ("postId" in parent ? parent.postId : parent.id) as T3
			const world = where.world(undefined).anywhere(postId)?.place
			if (!world) throw new Error(`addComment: the post ${postId} isn't anywhere`)
			const comment = world.createComment(
				{
					postId,
					parentId: parent.id as T1 | T3,
					author: personIn(world, author),
					body: String(input.text ?? ""),
					...(createdAt !== undefined ? { createdAt } : {}),
					...(input.score !== undefined ? { score: score(input.score, "A comment") } : {}),
					...(input.edited !== undefined ? { edited: Boolean(input.edited) } : {}),
				},
				{ quietly: true },
			)
			if (input.distinguished) comment.distinguished = input.distinguished
			return comment
		},
	}
}

/** The variants given for the experiments devvit.json names under `featureConfig.experiments`. Reddit resolves no others. */
export function declaredExperiments(appConfig: Json | undefined, given: Record<string, string>): Record<string, string> {
	const declared = new Set((appConfig?.featureConfig?.experiments ?? []) as string[])
	return Object.fromEntries(Object.entries(given).filter(([name]) => declared.has(name)))
}

/**
 * The subreddits there are that the app isn't installed on, by name in small letters. Each is only a world: the app
 * reads it, and nothing of the app's runs there. Public unless it's said, since it's somebody else's, and most are.
 */
export function worldsElsewhere(listed: (string | { name: string; type?: SubredditType | undefined })[] | undefined, installed: (name: string) => boolean, appName: string, reddit: Reddit): Map<string, World> {
	return new Map(
		(listed ?? []).map((one) => {
			const { name, type } = typeof one === "string" ? { name: one, type: undefined } : one
			if (installed(name)) throw new Error(`devvit-emu: r/${name} is in both \`subreddits\` and \`elsewhere\`. The app is installed on a subreddit or it isn't.`)
			return [name.toLowerCase(), new World({ appName, subreddit: name, type: type ?? "public", reddit, app: false })]
		}),
	)
}

// Buying

/** What the app answered when it was told of an order: whether it answered at all as Reddit takes an answer, and what it said. */
export type Told = { ok: boolean; data: unknown; text: string }

/**
 * Sells one product to `buyer`, as Reddit did when somebody bought from the probe in a playtest (the `payments`
 * record): the order is paid when the app hears of it, and `tell` is the app hearing, at its `fulfillOrder`. What's
 * made of its answer is `newPaymentsProcessor` in @devvit/build-pack: no answer at all is a yes, and so is
 * `success: true`. Anything else is a no, an empty `{}` included, and the order is put back. `failed` is the bridge's
 * refusal, when the app's answer couldn't be taken at all.
 */
export async function sell(world: World, product: Product, buyer: User, metadata: Record<string, string>, tell: (order: ReturnType<typeof orderSent>) => Promise<Told>): Promise<{ order: Order; delivered: boolean; reason: string | undefined; failed: string | undefined }> {
	const now = Date.now()
	const order: Order = { id: `order_${world.nextId("order")}`, status: "PAID", createdAt: now, updatedAt: now, products: [product], metadata, buyerId: buyer.id }
	world.orders.push(order)
	world.changed()
	const answered = await tell(orderSent(order))
	const verdict = answered.ok ? fulfilled(answered.data) : { delivered: false as const, reason: undefined }
	// The app may have done something with the order meanwhile, which stands.
	if (order.status === "PAID") {
		order.status = verdict.delivered ? "DELIVERED" : "REVERTED"
		order.updatedAt = Date.now()
		world.changed()
	}
	return { order, delivered: verdict.delivered, reason: verdict.delivered ? undefined : verdict.reason, failed: answered.ok ? undefined : answered.text }
}

/** Gives the money back for an order, and tells the app with `tell`, if it has somewhere to be told. */
export async function refund(world: World, orderId: string, tell?: (order: ReturnType<typeof orderSent>, buyer: User | undefined) => Promise<Told | undefined>): Promise<Told | undefined> {
	const order = world.orders.find((one) => one.id === orderId)
	if (!order) throw new Error(`There's no order ${orderId}`)
	if (order.status !== "DELIVERED" && order.status !== "PAID") throw new Error(`Order ${orderId} is ${order.status.toLowerCase()}, and only one that was paid for can be refunded`)
	order.status = "REVERTED"
	order.updatedAt = Date.now()
	world.changed()
	return tell?.(orderSent(order), world.userById(order.buyerId))
}
