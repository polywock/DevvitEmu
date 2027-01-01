import type { When } from "./clock.ts"
import type { DevOption, DevOptions } from "./dev.ts"
import type { Limits } from "./limits.ts"
import type { RunFilter } from "./runs.ts"
import type { Sites } from "./runtime.ts"
import type { ModerationKind, ModmailConversation, Run, RunFetch } from "./shell-api.ts"
import type { Comment, FlairTemplate, JsonObject, NewFlairTemplate, Post, SubredditType, User, UserProfile } from "./world.ts"
import type { Latency } from "./latency.ts"

export type { When }

/** What's said of someone's account: what their profile says, and when it was made. */
export type UserChanges = UserProfile & { createdAt?: When }

/**
 * Someone on the emulated Reddit. The first listed user is who the shell views as by default. Besides who they are,
 * what their profile says: karma, a bio, links, and whether Reddit has suspended them, for an app that weighs up who
 * it's dealing with.
 */
export type EmuUserConfig = {
	name: string
	/** Their `t2_…` id. Made from the name when left out. Set it when the app compares ids, like a creator check. */
	id?: string
	moderator?: boolean
	/**
	 * Whether this is the app's owner, its developer, which a prerelease app's notifications reach and nobody else.
	 * Defaults to the first user.
	 */
	owner?: boolean
	snoovatar?: string
	/** When the account was made: milliseconds, a `Date`, or `"2 days ago"`. Defaults to 400 days ago. */
	createdAt?: When
} & UserProfile

/**
 * What Reddit has to let an app have, apart from passing its review, each asked of Reddit and given to few apps.
 * Without it, Reddit refuses what needs it, and the emulator does the same, in Reddit's words.
 */
export type Granted = {
	/** Notifications to anybody but the app's owner, once the app is approved. */
	notifications?: boolean
	/** Blob storage. Reddit won't install an app that asks for it without it. */
	blob?: boolean
	/** External endpoints, `server.externalEndpoints` in devvit.json. Reddit installs an app that names one, and refuses it each call. */
	externalEndpoints?: boolean
	/** `redis.global`, Redis shared by every installation. */
	globalRedis?: boolean
}

/**
 * Who a seed acts as: a user's name or id, `{ name, id }` for someone not in `users` (a made-up player, say), or
 * `null` for a logged-out visitor. An id in `{ name, id }` may come with or without its `t2_`.
 */
export type UserRef = string | { name: string; id?: string } | null

/** A post: its id (with or without `t3_`), its Reddit URL or permalink, or the post itself. */
export type PostRef = string | { id: string } | { url: string }

export type PostInfo = Readonly<Post> & { readonly url: string; readonly permalink: string }

/**
 * A post that's already there, as a seed says how things stand: it was made before, so no trigger is sent for it and
 * none of Reddit's rules for posting stop it. Something somebody posts now is `emu.as(them).submit(...)`.
 */
export type NewPostInput = {
	title: string
	/** Its `t3_…` id, for a post an app knows by one. Made up when left out. */
	id?: string
	/** Makes a text post, with this as its text. With `link`, the text under the link. */
	text?: string
	/** Makes a link post, to this address. `text` can go under it too. */
	link?: string
	/** The post's `postData`, as `reddit.submitCustomPost` takes it. A post that's neither text nor a link is the app's own kind. */
	postData?: JsonObject
	/** Which `devvit.json` entrypoint the post opens. Defaults to `default`. */
	entry?: string
	/** The inline height in pixels, as `styles.heightPixels`. Defaults to the entrypoint's height. */
	heightPixels?: number
	/** Defaults to the app's own account, as with `runAs: "APP"`, and where the app isn't, the first user. `null` is the app's account. */
	author?: UserRef
	/**
	 * The subreddit it's in, which needn't be one the app is on: one nobody has named before is made, as one the app
	 * can read and isn't installed on. Defaults to the one being acted in.
	 */
	in?: string
	/** When it was posted: milliseconds, a `Date`, or `"3 days ago"`. Defaults to now. */
	createdAt?: When
	/** Its score, as votes have left it. Defaults to 1, its author's own upvote. */
	score?: number
	/** Whether it's been edited since it was posted. */
	edited?: boolean
	nsfw?: boolean
	spoiler?: boolean
	/** Marked by its author as a moderator's, or as Reddit's own, an admin's: what `distinguish` leaves on a post. */
	distinguished?: "moderator" | "admin"
	/**
	 * Makes it a promoted post, an ad, whose page reads this with `getAdPayload()`, as `{ data }`: what Reddit's ads
	 * hand it to render by, like `{ clickUrl }`. 2 KB at most. Only an app whose devvit.json says `"ad": true` is shown
	 * as an ad.
	 */
	adPayload?: JsonObject
}

/** A comment that's already there, as `NewPostInput` is a post: no trigger is sent, and nothing stops it. */
export type NewCommentInput = {
	/** The post, or the comment it replies to (`t1_…`). Leave it out and name a subreddit with `in`, for a comment somewhere in it. */
	on?: PostRef
	/** For a comment with no `on`: the subreddit it's in, on a post there by somebody else, made for it if there's none. */
	in?: string
	text: string
	/** Defaults to the first user. `null` is the app's own account. */
	author?: UserRef
	/** When it was written: milliseconds, a `Date`, or `"2 hours ago"`. Defaults to now. */
	createdAt?: When
	/** Its score, as votes have left it. Defaults to 1. */
	score?: number
	edited?: boolean
	/** Marked by its author as a moderator's, or as Reddit's own, an admin's. */
	distinguished?: "moderator" | "admin"
}

/** What someone can put in a post they make, as Reddit's form for one has it: a title, a link if there is one, and text. */
export type SubmitInput = {
	title: string
	text?: string
	link?: string
	/** One of the subreddit's post flair templates, by id. */
	flair?: string
	nsfw?: boolean
	spoiler?: boolean
}

/** A post or a comment: a post as `PostRef` names one, or a comment's `t1_…` id, or the comment itself. */
export type ThingRef = PostRef | { id: string }

/** What one of the app's menu items or forms answered whoever chose it with. */
export type EmuAnswer = {
	/** What it had Reddit say, where it did: `showToast`. */
	readonly toast: string | undefined
	/** Where it sent them, where it did: `navigateTo`. */
	readonly navigateTo: string | undefined
	/**
	 * The form it opened, where it opened one: `showForm`. `submit` sends it filled in, as the same person, about the
	 * same post or comment, and answers with what the form's endpoint answered, which may be another form.
	 */
	readonly form: { readonly name: string; submit(values?: Record<string, unknown>): Promise<EmuAnswer> } | undefined
}

/** A user, optionally looking at a post, that requests and code can run as. */
export type EmuActor = {
	readonly user: Readonly<User> | undefined
	/** The post they're looking at, which is what `context.postId` and `context.postData` are for them. */
	readonly viewedPost: PostInfo | undefined
	/** The same actor, looking at another post (or none). */
	viewing(post: PostRef | undefined): EmuActor
	/** Someone else, looking at what this actor is looking at: `owner.viewing(post).as(player)`. */
	as(user: UserRef | undefined): EmuActor
	/** Calls the app's server as this actor, as a page they have open would. */
	fetch(path: string, init?: RequestInit): Promise<Response>
	/** `fetch` for a JSON GET. Throws unless the answer is 2xx. */
	get<T = unknown>(path: string): Promise<T>
	/** `fetch` for a JSON POST. Throws unless the answer is 2xx. */
	post<T = unknown>(path: string, body?: unknown): Promise<T>
	/**
	 * `get` or `post` that answers either way, for a seed that would sooner count what failed than stop at it: a POST
	 * of `body` when there is one, and a GET otherwise. `data` is the answer's JSON when it's 2xx and has any.
	 */
	ask<T = unknown>(path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T | undefined }>
	/**
	 * Buys one of the app's products as this actor, as agreeing to buy it in the shell does: the app's `fulfillOrder`
	 * is asked, and the order is delivered or turned back by what it answers. Nothing is paid.
	 */
	purchase(sku: string, metadata?: Record<string, string>): Promise<{ delivered: boolean; orderId: string | undefined; reason: string | undefined }>
	/**
	 * Runs code with this actor as Devvit's `context`, so the app's own imports work in it: `redis`, `reddit`,
	 * `context` from `@devvit/web/server`, or one of the app's route handlers called directly.
	 */
	run<T>(fn: () => T | Promise<T>): Promise<T>

	// What they do on Reddit, now: Reddit's rules hold, as in the shell, and the triggers for it are sent. Each
	// resolves once the app has answered them.

	/** Posts in the subreddit, as Reddit's form does: a title, a link if there is one, and text. */
	submit(input: SubmitInput): Promise<PostInfo>
	/** Comments on a post, or replies to a comment (`t1_…`). */
	comment(on: ThingRef, text: string): Promise<Readonly<Comment>>
	/** Changes the text of their own text post or comment. */
	edit(target: ThingRef, text: string): Promise<void>
	/** Votes: 1 up, -1 down, 0 takes it back. */
	vote(target: ThingRef, direction: 1 | 0 | -1): Promise<void>
	report(target: ThingRef, reason?: string): Promise<void>
	/** Deletes their own post or comment. */
	delete(target: ThingRef): Promise<void>
	/** What a moderator does to a post or comment: `"remove"`, `"spam"`, `"approve"`, `"lock"`, `"sticky"` and the rest. */
	moderate(kind: ModerationKind, target: ThingRef): Promise<void>
	/**
	 * Says why something they removed was removed, as a moderator's "Add removal reason" does: one of the subreddit's
	 * removal reasons, by its title or id, and a message to whoever wrote it, the reason's own unless `message` says.
	 * It's sent as a comment under it, locked, unless `notify` says `"modmail"` or `"none"`, and as the subreddit's Mod
	 * Team unless `as` says `"moderator"`. `note` is kept about whoever wrote it.
	 */
	removalReason(target: ThingRef, options: { reason: string; message?: string; notify?: "comment" | "modmail" | "none"; as?: "team" | "moderator"; note?: string; lock?: boolean }): Promise<void>
	/**
	 * Chooses one of the app's menu items, by its label in devvit.json: on a post or a comment, or with nothing named
	 * on the subreddit. Answers with what the app answered: a toast, somewhere to go, or a form, which `form.submit`
	 * fills in and sends. Throws where Reddit wouldn't have taken the app's answer.
	 *
	 *     const { form } = await mod.menu("Report author", comment)
	 *     await form?.submit({ why: "spam" })
	 */
	menu(label: string, on?: ThingRef): Promise<EmuAnswer>
	/**
	 * Gives a post one of the subreddit's post flairs, by its text or its id, as Reddit's picker does: a moderator
	 * to any post, and its author to their own. `null` takes the flair away. `onPostFlairUpdate` is sent.
	 */
	flair(post: PostRef, flair: string | null): Promise<void>
	/**
	 * Bans someone from the subreddit, as a moderator does, for good or for `days`, and takes a ban away. Mutes
	 * someone, which keeps them out of modmail, and takes that away. Each is in the moderation log, so `onModAction`
	 * is sent: an app that acts on a moderator's own ban or unban hears of it this way.
	 */
	ban(user: UserRef, options?: { reason?: string; days?: number }): Promise<void>
	unban(user: UserRef): Promise<void>
	mute(user: UserRef, note?: string): Promise<void>
	unmute(user: UserRef): Promise<void>
}

/** Who someone on the emulated Reddit is, to change and to give a history to. They're the same person on every subreddit. */
export type EmuPerson = {
	readonly id: string
	readonly name: string
	/** When their account was made, in milliseconds. */
	readonly createdAt: number
	/** What their profile says that isn't as an account nobody dressed up has it. */
	readonly profile: Readonly<UserProfile>
	/**
	 * Changes what their profile says, everywhere, as Reddit answers from then on: `{ about, linkKarma, suspended }`
	 * and the rest of what `users` in the config takes, and `createdAt`. A field given as `undefined` goes back to
	 * what an account nobody dressed up has. Fields not given stay as they are.
	 */
	update(changes: UserChanges): void
	/** A post of theirs that's already there, anywhere: `in` names the subreddit. Nothing is sent for it. */
	posted(input: Omit<NewPostInput, "author" | "postData" | "entry" | "heightPixels">): PostInfo
	/** A comment of theirs that's already there: `on` a post, or `in` a subreddit. Nothing is sent for it. */
	commented(input: Omit<NewCommentInput, "author">): Readonly<Comment>
}

/**
 * Someone, to keep and use for the whole seed: who they are and what they'd already done (`posted`, `commented`,
 * past tense, which sends nothing), and what they do now (`submit`, `comment`, `vote`..., which sends what Reddit
 * sends), in the subreddit being acted in when they were asked for. `emu.in(name).user(...)` acts in another.
 */
export type EmuUser = EmuPerson &
	Omit<EmuActor, "user" | "viewing" | "as"> & {
		/** The same person, looking at a post, which is what `context.postId` and `context.postData` are for them. */
		viewing(post: PostRef | undefined): EmuUser
	}

/** What `writeModmail` writes: a new conversation, with a `subject`, or more of one, named as `conversation`. */
export type ModmailInput = { from: UserRef; body: string; subject?: string; conversation?: string; internal?: boolean }

/** What a seed gets: ways to fill the emulated subreddit before the shell shows it. */
export type Emu = {
	readonly appName: string
	readonly subreddit: { readonly id: string; readonly name: string }
	/** The listed users, in order. */
	readonly users: readonly Readonly<User>[]
	/** Acts as a user (the first listed one by default), optionally looking at a post. */
	as(user?: UserRef, post?: PostRef): EmuActor
	/**
	 * Someone by name or id, to keep: who they are, what they'd done, and what they do. One nobody has met is made, and
	 * is in the shell's list of people, to look at and to view as.
	 * `account` says what's so of them, as `update` takes it: `emu.user("new_bot", { createdAt: "1 day ago", linkKarma: 2 })`.
	 */
	user(user: string, account?: UserChanges): EmuUser
	/** A post that's already there. No trigger is sent for it: for that, have somebody `submit` one. */
	createPost(input: NewPostInput): PostInfo
	/** A comment that's already there. No trigger is sent for it: for that, have somebody `comment`. */
	addComment(input: NewCommentInput): Readonly<Comment>
	/** Finds a post by id, URL or permalink. */
	post(ref: PostRef): PostInfo | undefined
	/** Every post that hasn't been deleted, newest first. */
	posts(): PostInfo[]
	/** Every comment in the subreddit, or on one post, oldest first, the removed ones among them: `removed` says. */
	comments(on?: PostRef): Readonly<Comment>[]
	/** Who's banned from the subreddit. */
	banned(): Readonly<User>[]
	/** The subreddit's modmail, the newest conversation first, each with its messages, oldest first, and who wrote them. */
	modmail(): ModmailConversation[]
	/**
	 * Writes a page of a wiki, making it if it isn't there: this subreddit's, or with `subreddit` another's. The
	 * app can read another subreddit's wiki and not change it, so this is how one comes to hold anything. An app
	 * installed on many subreddits keeps what they share in one of them this way, and each reads it from there.
	 */
	writeWiki(page: string, content: string, options?: { subreddit?: string; reason?: string }): void
	/** What a page of a wiki holds, or nothing if there's no such page. This subreddit's, or with `subreddit` another's. */
	wikiPage(page: string, options?: { subreddit?: string }): string | undefined
	/**
	 * Makes one of the subreddit's flair templates, for posts unless it says it's for users. Give `id` for one the
	 * subreddit has on Reddit, which an app may name in its code: then `flairId` and `flairTemplateId` find it here
	 * as they do there. A template the subreddit doesn't have is refused.
	 */
	createFlairTemplate(input: NewFlairTemplate): Readonly<FlairTemplate>
	/**
	 * Calls one of the app's external endpoints (`server.externalEndpoints` in devvit.json) as a caller outside Reddit
	 * would, and gives back what the app answered. `path` is the endpoint's, like `/external/weather/update`. It comes
	 * with a managed token, as from the developer's own server, unless `path` is a callback URL the app made, which
	 * brings its own. A `body` that isn't a string is sent as JSON.
	 */
	external(path: string, init?: Omit<RequestInit, "body"> & { body?: unknown }): Promise<Response>
	/**
	 * Gives someone flair in this subreddit, as a moderator does: one of its user flair templates, by its text or its
	 * id, with the template's colours, or `{ text, cssClass }` of its own, which `reddit.getUserFlair` reads back.
	 * `{ template: "Regular", cssClass: "trusted" }` is both. `null`, or nothing, takes it away.
	 */
	setUserFlair(user: UserRef, flair: { template?: string; text?: string; cssClass?: string } | null): void
	/**
	 * Has AutoModerator hold a post or a comment back, as the shell's button does: it's in the mod queue, reads as
	 * removed, and `onAutomoderatorFilterPost` or `onAutomoderatorFilterComment` is sent. `target` is a post, or a
	 * comment's `t1_…` id. Resolves once the app has answered.
	 */
	automodFilter(target: PostRef, reason?: string): Promise<void>
	/**
	 * Writes in the subreddit's modmail as `from`: to the moderators with a `subject`, which starts a conversation, or
	 * in a `conversation` that's there, as whoever it's with or as a moderator, `internal` being a note only moderators
	 * see. `onModMail` is sent, and it resolves once the app has answered, with the conversation's id.
	 */
	writeModmail(input: ModmailInput): Promise<string>
	/**
	 * Sends one of `devvit.json`'s triggers by hand, like `onAppInstall`, with what Reddit would send about the post,
	 * comment and person given, or the newest there is. Answers with what the app answered, and throws where Reddit
	 * wouldn't have taken that. What somebody does sends its triggers by itself: this is for one nothing here sets off.
	 */
	trigger(name: string, about?: { post?: PostRef; comment?: string; by?: UserRef }): Promise<unknown>
	/** Runs one of `devvit.json`'s scheduler tasks now. Answers with what the app answered, and throws where Reddit wouldn't have taken that. */
	runTask(name: string, data?: unknown): Promise<unknown>
	/**
	 * Moves the emulator's clock forward by this many milliseconds, stopping at each time something comes due on the
	 * way, on any subreddit, and running it then: one-off jobs, and cron tasks each time their schedule comes round. So
	 * a job that one run starts for later runs later in the same move, as it would have had the time passed. `Date`
	 * follows it, in the app's server and its pages, so keys expire and bans run out. Timers in the app don't jump.
	 */
	advance(ms: number): Promise<void>
	/**
	 * Moves the clock on a minute at a time, as `advance` does, until `condition` answers with something true: for
	 * an app whose work is done by jobs minutes apart, where how many minutes is the app's business.
	 * `await emu.until(() => emu.banned().some((user) => user.name === "spammer"))`. It gives up after `within`
	 * milliseconds of the emulator's clock, an hour unless given, and throws, with why `about` is as it is if that's
	 * named: `{ about: "spammer" }`.
	 */
	until(condition: () => unknown, options?: { within?: number; about?: string }): Promise<void>
	/** Prints a line in the terminal and the shell's activity log. */
	log(text: string): void
	/**
	 * The runs of the app's server that are kept, oldest first: each time it was asked something, by a page, a
	 * trigger, a task coming due, a menu item, a form or somebody outside. Each has what set it off (`cause`, another
	 * run's `id`), what the app wrote to the console in it (`said`), the Redis keys it read and wrote, and what it
	 * answered. `about` keeps the ones that have to do with a name, an id or a Redis key: `emu.runs({ about: "alice" })`.
	 * A page's request that changed nothing and said nothing isn't kept. On every subreddit, unless `subreddit` says.
	 */
	runs(filter?: RunFilter): Run[]
	/**
	 * What the app's server sent to sites outside Reddit with `fetch`, oldest first, on every subreddit: each with
	 * where, how and what it sent, what came back, and the `run` it was part of. `site` keeps the ones to a site or a
	 * name under it: `emu.fetched("discord.com")`. Answered by the config's `sites` or by the site itself, or refused.
	 */
	fetched(site?: string): (RunFetch & { run: number })[]
	/**
	 * Why something is as it is, as text to print: `emu.why("alice")` is the last run that did something to alice,
	 * what the app said and did in it, and behind it the runs it came of, by what set it off and by which Redis
	 * keys it read that another had written. `emu.why(12)` is run 12.
	 */
	why(of: number | string): string
	/** Every subreddit the app is installed on, the first being this `emu`'s own unless it came from `in`. */
	readonly subreddits: readonly { readonly id: string; readonly name: string }[]
	/** The same, for another of the subreddits the app is installed on: everything it does, it does there. */
	in(subreddit: string): Emu
	/** One of the config's `elsewhere`: a subreddit the app isn't installed on, to put posts, comments and wiki pages in. */
	elsewhere(subreddit: string): EmuElsewhere
}

/**
 * A subreddit the app isn't installed on, for a seed to put things in. The app reads what's there, as it reads
 * anything on Reddit, and changes none of it. A post made here is a text post unless it says otherwise, and is
 * the first listed user's.
 */
export type EmuElsewhere = Pick<Emu, "subreddit" | "createPost" | "addComment" | "post" | "posts" | "writeWiki" | "wikiPage">

/** A subreddit the app is installed on. */
export type EmuSubredditConfig = {
	name: string
	/** Which of `users` moderate this one, by name. Left out, it's whoever `users` says is a moderator. */
	moderators?: string[]
	/** This subreddit's own settings, by name, over `settings`. */
	settings?: Record<string, unknown>
	/** Who this one lets in, over `subredditType`. */
	type?: SubredditType
} & SubredditDress

/**
 * How a subreddit is dressed, as its moderators set it on Reddit. An app reads it with `getCurrentSubreddit` and
 * `getSubredditStyles`, and the shell draws it. Left out, a subreddit is undressed, as Reddit gives one nobody has
 * set up: everything empty.
 */
export type SubredditDress = {
	/** Its title, which its sidebar is headed with. */
	title?: string
	/** What its sidebar says of it. The app can change this one, with `subreddit.updateSettings`. */
	description?: string
	/** Its round icon: a picture in the project, by its path from the project's root, or an address. */
	icon?: string
	/** The picture across the top of it, as `icon` is given. */
	banner?: string
	/** The banner Reddit's apps show, which moderators upload apart from `banner`. */
	mobileBanner?: string
	/**
	 * Its colours, each 6-digit hex, as Reddit's Community appearance names them: `base`, which tones its whole page,
	 * light or dark; `key`, for its Mod Tools and Join buttons; `pinned`, for its pinned posts; and the colour behind
	 * the banner.
	 */
	colors?: { base?: string; key?: string; pinned?: string; bannerBackground?: string }
}

export type EmuConfig = {
	/** The subreddit's name. Defaults to `devvit.json`'s `dev.subreddit`. */
	subreddit?: string
	/**
	 * The subreddits the app is installed on, where it's more than one: each a name, or a name with what's its own.
	 * The first is where the shell opens and where the seed's `emu` acts, and `emu.in(name)` acts in another. Each
	 * has its own posts, moderators, settings, Redis keys and scheduled jobs, and is told `onAppInstall`. The app
	 * has one server for all of them, and is told with every request which subreddit it's for.
	 */
	subreddits?: (string | EmuSubredditConfig)[]
	/**
	 * Who the subreddit lets in, which is what `subreddit.type` tells the app: "public", "restricted" and so on.
	 * Defaults to "private", as the subreddit a playtest makes is. Say "public" when the app treats a subreddit
	 * anyone can read differently, since that's what most of the ones it's installed on will be.
	 */
	subredditType?: SubredditType
	/**
	 * Other subreddits there are on this Reddit, which the app isn't installed on: each a name, or a name and who it
	 * lets in ("public" unless it says). The app can read them from wherever it is, as Reddit lets it: their posts
	 * and comments by id, their listings, their wiki, and what they are. It can't post, comment or moderate there.
	 * The seed fills one with `emu.elsewhere(name)`. A subreddit that's in neither list isn't there at all.
	 */
	elsewhere?: (string | { name: string; type?: SubredditType })[]
	/** Who's on this Reddit. The first is the default viewer. Defaults to one moderator and one other user. */
	users?: EmuUserConfig[]
	/**
	 * App settings, by name. A setting left out is read from the environment under its name in capitals
	 * (`openaiApiKey` is `OPENAI_API_KEY`); `.env` and `.env.local` are loaded before this file runs, and what the environment already has wins over both.
	 */
	settings?: Record<string, unknown>
	/**
	 * The server's entry file. Defaults to Devvit's own lookup (`src/api/index.ts`, `src/server/index.ts`,
	 * `src/index.ts`), then the same three places as `index.js` and `index.mjs`. A `.cjs` file is taken for the bundle
	 * the project's build made, `dist/server/index.cjs` say, which is what Reddit runs: Node runs it as it is, and
	 * it's loaded again whenever the build writes it. Keep the build going with `alongside`.
	 */
	server?: string
	/** The port for the shell. The post's pages are served from the next one. Defaults to 5300, or the next free ones. */
	port?: number
	/** Whether `devvit.json`'s cron tasks fire on schedule. They can always be run by hand from the shell. Defaults to true. */
	cron?: boolean
	/** Whether starting up sends `onAppInstall`, as installing the app on a subreddit does. Defaults to true. */
	installTrigger?: boolean
	/**
	 * Whether each run starts the pages with empty `localStorage`. The emulated Reddit starts empty every run, so by
	 * default the pages' saved state does too.
	 */
	freshStorage?: boolean
	/**
	 * Other commands to keep running beside the emulator, like a watcher that regenerates a file. Each runs in the
	 * project's folder once the emulator is up, and is stopped when it stops.
	 */
	alongside?: string[]
	/**
	 * Runs the bundle the project's build makes of its server, in place of its source: the file devvit.json's
	 * `server` names, `dist/server/index.cjs` unless it says otherwise, kept built by devvit.json's `dev` script,
	 * which runs beside the emulator. It's what's uploaded to Reddit, and it isn't quite the source: a build has its
	 * own ways with modules that import each other in a circle. The source is quicker to change.
	 */
	built?: boolean
	/**
	 * Keeps what the app writes to the console out of the terminal. It's still kept, with the run of the app's
	 * server it was written in, and printed for a run that fails. For tests, where a busy app's lines bury the results.
	 */
	quiet?: boolean
	/**
	 * Reddit runs an app's server only for as long as each request takes, so whatever the server keeps in memory, a
	 * variable at the top of a file or a cache in a `Map`, may be gone by the next request. The emulator forgets it
	 * whenever the server has been idle for a couple of seconds, so code that leans on it shows up as broken here
	 * too. `true` keeps the server's memory for the whole run.
	 */
	keepServerMemory?: boolean
	/**
	 * Reddit sends a post's page with a policy on what it may load and run: nothing from other sites but Reddit's
	 * media and Google's fonts, no script written into the page, and no text made into code. The emulator sends the
	 * same and the browser holds the page to it. `false` has the browser only say what it would have blocked.
	 */
	pagePolicy?: boolean
	/**
	 * What a post's page may use that Reddit's frame doesn't give one, by the names in an iframe's `allow`:
	 * `["microphone"]`. For a tool of the app's own that's only there while it's being worked on, such as one that
	 * records notes. On Reddit the page still won't have it.
	 */
	frameAllow?: readonly string[]
	/**
	 * The project's own switches, menus, text boxes and buttons, for its debug panels and the like, by name. They're in the shell's
	 * General tab, and the app's pages read them with `devvit-emu/dev`. What's chosen is kept by the browser, through
	 * restarts and Reset. Nothing on Reddit has them.
	 */
	devOptions?: DevOptions
	/**
	 * How long the app waits for what it asks, as a share of how long Reddit takes: `1` has each of a page's requests
	 * to its server, and each call the server makes of Redis, the Reddit API and the rest, wait as long as it does on
	 * Reddit, as recorded there, `0.5` half that, and `2` twice. `1` when left out. `0` has everything answered as
	 * quickly as this machine can. The shell's General tab changes it while the emulator runs. The seed never waits.
	 */
	latency?: Latency
	/**
	 * Which variant of each experiment a page is given, by the experiment's name: `{ new_onboarding: "enabled" }`.
	 * It's what `experimentVariant(name)` answers in the page. Only an experiment `devvit.json` names under
	 * `featureConfig.experiments` is given, as on Reddit, where Reddit decides the variant and here this does. One
	 * left out is in no variant, and `experimentVariant` answers nothing for it.
	 */
	experiments?: Record<string, string>
	/**
	 * Whether this version of the app has passed Reddit's review. Until it has, it's a prerelease, as in a playtest:
	 * its notifications reach only its owner, and it can't badge a post in the games drawer. Defaults to `false`.
	 */
	approved?: boolean
	/** What Reddit has let the app have, which asking for in devvit.json isn't enough for. Each defaults to `false`. */
	granted?: Granted
	/**
	 * What answers the app's server in place of a site it fetches from, by the site's name, so that a webhook or an
	 * API is answered here and not by the real one: `{ "discord.com": () => new Response(null, { status: 204 }) }`.
	 * Reddit's rules on `fetch` still hold first, devvit.json's `permissions.http.domains` among them. A name covers
	 * the names under it. What was sent, answered here or by the site, is in `emu.fetched()`.
	 */
	sites?: Sites
	/**
	 * Reddit's limits, which the emulator holds the app to: the size of post data, of a request and its answer, of a
	 * Redis command and of everything in Redis, and how many jobs an app may schedule. Give the ones to change, such
	 * as `{ redisStorage: 5e9 }` for a published app's Redis, or `false` to drop them all.
	 */
	limits?: false | Partial<Limits>
	/**
	 * Sets up what was there before the app was installed, which its `onAppInstall` may read: a subreddit's flair
	 * templates, wiki pages, or something one subreddit keeps for the others in `redis.global`. Runs once the app's
	 * server is up, before any subreddit is sent `onAppInstall`, and again on "Reset". It gets the same `emu` as
	 * `seed`.
	 */
	beforeInstall?: (emu: Emu) => void | Promise<void>
	/** Fills the subreddit. Runs once the app's server is up, after `onAppInstall`, and again on "Reset". */
	seed?: (emu: Emu) => void | Promise<void>
	/**
	 * The `t2_…` id of the app's own account. On Reddit it's made when the app is, and an app that checks it's
	 * running as itself compares it. Defaults to one made from the app's name.
	 */
	appUserId?: string
}

/** Types an emulator config. Put it in `devvit-emu.config.ts` at the project's root, as the default export. */
export function defineConfig(config: EmuConfig): EmuConfig {
	refuseUnknownKeys(config, CONFIG_KEYS, "The config")
	return config
}

/**
 * What Reddit is like for the app, which the emulator's config and the tests' platform both start from: who there is,
 * the subreddits it's on and the ones it isn't, its settings and experiments, Reddit's limits, what Reddit has let
 * it have, and what stands in for the sites it fetches from. Nothing that's the emulator's alone, like its port or its seed, so that tests take none of it.
 */
export type EmuBase = Pick<EmuConfig, "subreddit" | "subreddits" | "subredditType" | "elsewhere" | "users" | "settings" | "experiments" | "limits" | "approved" | "granted" | "sites" | "appUserId">

/**
 * Types a base. Put it in `devvit-emu.base.ts` beside the config, as the default export, and spread it into both:
 * `defineConfig({ ...base, seed })` and `setupTestPlatform(vitest, { ...base })`. It's kept in git and read by tests, so
 * keep secrets out of it: the config reads them from the environment.
 */
export function defineBase(base: EmuBase): EmuBase {
	const theEmulators = Object.keys(base ?? {}).filter((key) => CONFIG_KEYS.includes(key) && !BASE_KEYS.includes(key))
	if (theEmulators.length) throw new Error(`The base: ${theEmulators.map((key) => `\`${key}\``).join(", ")} ${theEmulators.length > 1 ? "are" : "is"} the emulator's alone, and the tests take the base too. Put ${theEmulators.length > 1 ? "them" : "it"} in the config, after \`...base\`.`)
	refuseUnknownKeys(base, BASE_KEYS, "The base")
	return base
}

/**
 * Every key of `T`, written out, for checking at run time what TypeScript checks only in a typed file. A list that
 * leaves a key out doesn't compile, and says which.
 */
export const everyKey =
	<T>() =>
	<const K extends readonly (keyof T & string)[]>(keys: K & ([Exclude<keyof T, K[number]>] extends [never] ? unknown : { missing: Exclude<keyof T, K[number]> })): readonly string[] =>
		keys

export const CONFIG_KEYS = everyKey<EmuConfig>()(["subreddit", "subreddits", "subredditType", "elsewhere", "users", "settings", "server", "port", "cron", "installTrigger", "freshStorage", "alongside", "built", "quiet", "keepServerMemory", "pagePolicy", "frameAllow", "devOptions", "latency", "experiments", "approved", "granted", "sites", "limits", "beforeInstall", "seed", "appUserId"])
export const BASE_KEYS = everyKey<EmuBase>()(["subreddit", "subreddits", "subredditType", "elsewhere", "users", "settings", "experiments", "limits", "approved", "granted", "sites", "appUserId"])
export const GRANTED_KEYS = everyKey<Granted>()(["notifications", "blob", "externalEndpoints", "globalRedis"])
export const USER_KEYS = everyKey<EmuUserConfig>()(["name", "id", "moderator", "owner", "snoovatar", "createdAt", "linkKarma", "commentKarma", "displayName", "about", "nsfw", "socialLinks", "verifiedEmail", "premium", "admin", "suspended", "shadowbanned", "deleted"])
export const LIMIT_KEYS = everyKey<Limits>()(["postData", "requestBody", "responseBody", "requestSeconds", "redisRequest", "redisStorage", "recurringJobs", "runJobsPerMinute", "commentSeconds", "settingValue", "mediaUpload", "fetchSeconds", "blobRequest", "blobPath", "blobStorage"])

/** Where a key that's been somewhere else is now, said in place of the list of what's known. */
const MOVED: Record<string, string> = {
	...Object.fromEntries(GRANTED_KEYS.map((key) => [key, `What Reddit has let the app have is under \`granted\`: \`granted: { ${key}: true }\`.`])),
	config: "The tests take what Reddit is like itself: write it in a base and spread it, `{ ...base, beforeInstall, seed }`. See \"A base for the shell and the tests\" in the skill's config.md.",
}

/**
 * Refuses a key nothing reads, which would otherwise do nothing at all: a misspelling, or one that's moved since the
 * config was written. `what` says whose keys they are. Checks `granted`, `users` and `limits` inside it too.
 */
export function refuseUnknownKeys(given: unknown, known: readonly string[], what: string): void {
	if (!given || typeof given !== "object") return
	const held = given as Record<string, unknown>
	const unknown = Object.keys(held).filter((key) => !known.includes(key))
	if (unknown.length) {
		const said = unknown.map((key) => `\`${key}\``).join(", ")
		const configs = known === CONFIG_KEYS ? [] : unknown.filter((key) => CONFIG_KEYS.includes(key) && !MOVED[key])
		const moved = [...unknown.map((key) => MOVED[key]).filter(Boolean), ...(configs.length ? [`${configs.map((key) => `\`${key}\``).join(", ")} ${configs.length > 1 ? "are" : "is"} the emulator config's, and nothing here reads ${configs.length > 1 ? "them" : "it"}.`] : [])]
		const are = unknown.length > 1 ? "aren't" : "isn't"
		throw new Error(`${what}: ${said} ${are} read there, so ${unknown.length > 1 ? "they'd" : "it would"} do nothing. ${moved.length ? moved.join(" ") : `What's read there is ${known.join(", ")}.`}`)
	}
	if (known.includes("devOptions")) refuseBadDevOptions(held.devOptions, `${what}, in \`devOptions\``)
	if (known.includes("granted")) refuseUnknownKeys(held.granted, GRANTED_KEYS, `${what}, in \`granted\``)
	if (known.includes("limits") && held.limits !== false) refuseUnknownKeys(held.limits, LIMIT_KEYS, `${what}, in \`limits\``)
	if (known.includes("users") && Array.isArray(held.users)) for (const user of held.users) refuseUnknownKeys(user, USER_KEYS, `${what}, user ${JSON.stringify((user as { name?: unknown })?.name)}`)
}

const DEV_OPTION_KEYS: Record<DevOption["type"], readonly string[]> = {
	boolean: ["type", "label", "helpText", "defaultValue"],
	select: ["type", "label", "helpText", "options", "defaultValue"],
	string: ["type", "label", "helpText", "defaultValue"],
	action: ["type", "label", "helpText"],
}

/** Refuses an option the shell couldn't draw, or that would start as something it can't be. */
function refuseBadDevOptions(given: unknown, what: string): void {
	for (const [name, one] of Object.entries((given ?? {}) as Record<string, Record<string, unknown> | undefined>)) {
		const named = `${what}, \`${name}\``
		const keys = DEV_OPTION_KEYS[one?.type as DevOption["type"]]
		if (!one || !keys) throw new Error(`${named}: its \`type\` is ${JSON.stringify(one?.type)}, and it can be ${Object.keys(DEV_OPTION_KEYS).map((type) => `"${type}"`).join(", ")}.`)
		refuseUnknownKeys(one, keys, named)
		if (typeof one.label !== "string" || !one.label) throw new Error(`${named}: it needs a \`label\`, which is what the shell calls it.`)
		if (one.type === "boolean" && one.defaultValue !== undefined && typeof one.defaultValue !== "boolean") throw new Error(`${named}: its \`defaultValue\` is ${JSON.stringify(one.defaultValue)}, and a boolean's is \`true\` or \`false\`.`)
		if (one.type === "string" && one.defaultValue !== undefined && typeof one.defaultValue !== "string") throw new Error(`${named}: its \`defaultValue\` is ${JSON.stringify(one.defaultValue)}, and a string's is text.`)
		if (one.type !== "select") continue
		const values = Array.isArray(one.options) ? one.options.map((option: { value?: unknown } | undefined) => option?.value) : []
		if (!values.length || values.some((value) => typeof value !== "string")) throw new Error(`${named}: a select needs \`options\`, each \`{ label, value }\`, with a string for its value.`)
		if (new Set(values).size !== values.length) throw new Error(`${named}: two of its \`options\` have the same \`value\`.`)
		if (one.defaultValue !== undefined && !values.includes(one.defaultValue)) throw new Error(`${named}: its \`defaultValue\` is ${JSON.stringify(one.defaultValue)}, which isn't one of its options: ${values.join(", ")}.`)
	}
}
