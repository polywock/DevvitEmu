// What can be done from the page: going somewhere, choosing who's viewing, asking a form, and keeping up with the
// emulator. Everything that changes how things stand goes through here.

import { Bot, Check, Diamond, Gavel, List, Lock, LockOpen, OctagonAlert, Pencil, Pin, PinOff, Plus, Tag, TriangleAlert, Volume2, VolumeX, X } from "lucide-react"
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { toast as show } from "sonner"
import { act, fetchLog, fetchState } from "./emu"
import { pickPostFlair } from "./overlay/flair"
import { giveRemovalReason } from "./overlay/removal"
import { closeExpanded, frames, reply, tellClock, tellDevOptions, tellTheme } from "./frames"
import { saved } from "./saved"
import { about, columnKey, feedOf, get, loaded, modOf, pageOf, parseRoute, PHONE_WINDOW, sameRoute, savedDev, seeding, set, shownSubreddit, viewerUser, type PurchaseAnswer, type Shell, type View } from "./store"
import type { Changed, Comment, Form, Found, MenuEntry, MenuItem, ModerationKind, Post, Product, Route, ShellEvent, State, Ui, Way } from "./types"

export function toast(text: string, detail?: string, appearance?: string, action?: { label: string; onClick: () => void }) {
	if (appearance === "success") show.success(text, { description: detail, ...(action ? { action } : {}) })
	else show(text, { description: detail, ...(action ? { action } : {}) })
}

/**
 * Changes how things stand. Where the posts showing are to be drawn again from nothing, for another world, viewer
 * or place, the expanded view is closed first, while the page it may have to give back is still there.
 */
function change(patch: Partial<Shell>) {
	const before = get()
	const after = { ...before, ...patch }
	if (before.expanded && columnKey(before.views.at(-1)!, before) !== columnKey(after.views.at(-1)!, after)) closeExpanded()
	set(patch)
}

// Keeping up with the emulator

let clockTold = 0
function take(data: State) {
	const { views } = get()
	// While Reddit is being filled there's one place, with nothing in it.
	change({ data, views: data.phase === "seeding" || data.phase === "starting" ? [{ key: views[0]!.key, route: views.at(-1)!.route }] : views })
	if (data.clock !== clockTold) {
		clockTold = data.clock
		tellClock(data.clock)
	}
	settle()
}

/**
 * A post asked for by its id, with /?post=id, is gone to once there's a Reddit to look in: on the subreddit being
 * shown if it's there, and otherwise on whichever subreddit it is.
 */
let finding: string | undefined
function settle() {
	const s = get()
	const route = s.views.at(-1)!.route
	if (!s.data || !loaded(s) || seeding(s) || route.name !== "find") return
	const wanted = route.ref.toLowerCase()
	// What else the address asked for, `?expanded=` and `?user=`, goes on to the post's own.
	const asked = new URLSearchParams(location.search)
	asked.delete("post")
	const carried = asked.size ? `?${asked}` : ""
	const found = s.data.posts.find((post) => post.id === wanted || post.id === `t3_${wanted}`)
	if (found) return go(`${found.permalink}${carried}`, true)
	if (finding === route.ref) return
	finding = route.ref
	void fetch(about("/__emu/find", { post: route.ref }))
		.then((response) => response.json() as Promise<Found>)
		.catch((): Found => ({ permalink: undefined }))
		.then(({ permalink }) => {
			finding = undefined
			if (permalink) return go(`${permalink}${carried}`, true)
			showRoute({ name: "feed", ...(route.subreddit ? { subreddit: route.subreddit } : {}) })
			toast(`There's no post ${wanted}`)
		})
}

/** Fetches the emulator's state now, for when the page can't wait for the next change to arrive. */
export async function loadState(): Promise<void> {
	const asked = shownSubreddit()
	const data = await fetchState()
	// Another subreddit has been gone to since this was asked: it's that one's that's wanted now.
	if (shownSubreddit() !== asked) return loadState()
	// When there's none the emulator is restarting, and what's on the page stays as it is.
	if (data) take(data)
}

/** Asks for the subreddit that's now being shown, where what's known is still another's. */
const follow = () => void (get().data && !loaded() && loadState())

/**
 * Asks the emulator again for what it says has changed, and for nothing else. How things stand is one asking, and
 * the activity log, which changes far more often, another. What the app keeps in Redis and in blob storage isn't
 * asked for here at all: their counts move, and a panel that's showing one asks.
 */
const waiting = new Set<Changed>()
let refreshing = false
async function refresh() {
	if (refreshing) return
	refreshing = true
	while (waiting.size) {
		const changed = new Set(waiting)
		waiting.clear()
		if (changed.has("redis") || changed.has("blob") || changed.has("wiki") || changed.has("media")) {
			const { kept } = get()
			set({ kept: { redis: kept.redis + Number(changed.has("redis")), blob: kept.blob + Number(changed.has("blob")), wiki: kept.wiki + Number(changed.has("wiki")), media: kept.media + Number(changed.has("media")) } })
		}
		// How things stand comes with the log in it.
		if (changed.has("state")) await loadState()
		else if (changed.has("log")) {
			const lines = await fetchLog()
			const { data } = get()
			if (lines && data) set({ data: { ...data, log: lines.log, runs: lines.runs } })
		}
	}
	refreshing = false
}

// Who's looking, and at what

export function setViewer(viewer: string) {
	saved.set("viewer", viewer)
	change({ viewer })
}

let viewed = 0
const pushView = (route: Route) => change({ views: [...get().views, { key: ++viewed, route }] })
/** Shows another place where the one showing is, which is every move but one onward with pages stacked. */
const showRoute = (route: Route) => {
	const { views } = get()
	change({ views: [...views.slice(0, -1), { ...views.at(-1)!, route }] })
}
const stage = () => document.getElementById("stage")

export function go(path: string, replace = false) {
	const { way, views } = get()
	if (way === "stacked" && !replace) {
		const wanted = parseRoute(new URL(path, location.href))
		// Going to the place just come from is going back to it, where its page still is. And going where one
		// already is puts nothing on top.
		if (views.length > 1 && sameRoute(views.at(-2)!.route, wanted)) return history.back()
		if (sameRoute(views.at(-1)!.route, wanted)) return stage()?.scrollTo(0, 0)
	}
	if (replace) history.replaceState(history.state, "", path)
	else history.pushState({ depth: way === "stacked" ? views.length : 0 }, "", path)
	// A place gone on to has a page of its own, over the one that was showing, which stays as it is beneath.
	if (way === "stacked" && !replace) {
		closeExpanded()
		pushView(parseRoute())
	} else showRoute(parseRoute())
	follow()
	settle()
	stage()?.scrollTo(0, 0)
}

function onPopState(event: PopStateEvent) {
	const route = parseRoute()
	const depth = event.state?.depth ?? 0
	const { views, way } = get()
	if (views.length - 1 > depth) {
		// Back: what was on top is gone, and the page beneath is there as it was left, with no idea what happened
		// over it. It's given focus, which is its one chance to look, and that needs it to be showing first.
		closeExpanded()
		const kept: View[] = views.slice(0, Math.max(depth, 0) + 1)
		flushSync(() => change({ views: [...kept.slice(0, -1), { ...kept.at(-1)!, route }] }))
		for (const frame of document.querySelectorAll<HTMLIFrameElement>("#column > .view:not([hidden]) .frame iframe")) frame.focus()
	} else if (way === "stacked" && depth > views.length - 1) {
		// Forward, to a place whose page went when it was left: it's a new one.
		closeExpanded()
		pushView(route)
	} else showRoute(route)
	follow()
	settle()
}

/** Whether devvit.json lets the app send somebody to `url` without Reddit asking them first: a site it names, or anywhere. */
function mayLeaveFor(url: string): boolean {
	const allowed = get().data?.linksLeave
	if (allowed === true) return true
	let host: string
	try {
		host = new URL(url).hostname.toLowerCase()
	} catch {
		return false
	}
	return (allowed || []).some((site) => host === site.toLowerCase() || host.endsWith(`.${site.toLowerCase()}`))
}

/** Follows a link the app or the platform asked for. One of this Reddit's own posts opens here; anything else, in a tab. */
export async function navigate(url: string) {
	const id = /\/comments\/([a-z0-9]+)/i.exec(url)?.[1]
	const find = () => (id ? get().data?.posts.find((candidate) => candidate.id === `t3_${id}`) : undefined)
	// A post made a moment ago, which is what an app usually sends you to, may not have reached this page yet.
	if (id && !find()) await loadState()
	const known = find()
	// What a link into an app carries goes with it, to the page that opens.
	const share = [...new URL(url).searchParams].find(([name]) => name.toLowerCase() === "devvitshare")?.[1]
	const carried = share ? `?${new URLSearchParams({ devvitshare: share })}` : ""
	if (known) {
		closeExpanded()
		return go(`${known.permalink}${carried}`)
	}
	// A post on another subreddit the app is installed on is that subreddit's to show.
	const elsewhere = /reddit\.com\/r\/([^/]+)\/comments\/[a-z0-9]+/i.exec(url)?.[1]
	if (elsewhere && get().data?.subreddits.some((one) => one.name.toLowerCase() === elsewhere.toLowerCase() && one.id !== get().data?.subreddit.id)) {
		closeExpanded()
		return go(`${new URL(url).pathname}${carried}`)
	}
	const here = new RegExp(`^https?://(www\\.)?reddit\\.com/r/${get().data?.subreddit.name}(/|$)`, "i").test(url)
	// Something of this subreddit's that isn't here was deleted, or belongs to an earlier run. The real Reddit doesn't have it.
	if (here && id) return toast("That post isn't on this Reddit any more", url)
	if (here) return go(feedOf(shownSubreddit()))
	// Off Reddit, Reddit asks first, unless devvit.json lets the app send people to that site without asking.
	if (!mayLeaveFor(url)) {
		const going = await askForm({ title: "You're leaving Reddit", description: `The app is sending you to ${url}. Add the site to permissions.canBypassLinkInterstitial in devvit.json to send people there without asking.`, fields: [], acceptLabel: "Continue" })
		if (!going) return
	}
	window.open(url, "_blank", "noopener")
	toast("Opened a link in a new tab", url)
}

/** Shows another of the subreddits the app is installed on, from its feed. */
export const showSubreddit = (name: string) => go(feedOf(name))

// How the shell is set

export function toggleTheme() {
	const theme = get().theme === "dark" ? "light" : "dark"
	document.documentElement.dataset.theme = theme
	saved.set("theme", theme)
	tellTheme(theme)
	set({ theme })
}

export function setSort(sort: Shell["sort"]) {
	saved.set("sort", sort)
	set({ sort })
}

export function setFeed(feed: Shell["feed"]) {
	// The expanded view is a phone's screen at one width and a window at the other: it's closed, and opened again
	// as the other.
	closeExpanded()
	saved.set("feed", feed)
	set({ feed })
}

export function setKeyboard(keyboard: boolean) {
	saved.set("keyboard", keyboard ? "on" : "")
	set({ keyboard })
}

/** Sets one of the app's own options, which its pages are told of where they are. */
export function setDevOption(name: string, value: boolean | string) {
	const app = get().data!.app.name
	// Read again first, for what another tab has chosen since.
	const kept = savedDev()
	const dev = { ...kept, [app]: { ...kept[app], ...get().dev[app], [name]: value } }
	saved.set("dev", JSON.stringify(dev))
	set({ dev })
	tellDevOptions()
}

export function setPages(way: Way) {
	// Whatever was stacked or expanded was so under the old way. What's showing stays where it is, and nothing
	// beneath it.
	closeExpanded()
	const { views } = get()
	if (views.length > 1) history.replaceState({ depth: 0 }, "")
	saved.set("pages", way)
	set({ way, views: [views.at(-1)!] })
}

// Dialogs and forms

let asked = 0
export const closeDialog = () => set({ dialog: undefined })

/** Shows something to read, over the page. */
export function showContent(title: string, content: ReactNode, { description, wide }: { description?: string; wide?: boolean } = {}) {
	set({ dialog: { key: ++asked, kind: "content", title, description, wide, content } })
}

/** Shows a form. Settles with its values, or `undefined` if it was cancelled. */
export function askForm(form: Form, initial?: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
	return new Promise((resolve) => {
		// A form asked over another takes its place, and the one beneath counts as cancelled.
		const beneath = get().dialog
		if (beneath?.kind === "form") beneath.answer(undefined)
		const key = ++asked
		const answer = (values?: Record<string, unknown>) => {
			if (get().dialog?.key === key) closeDialog()
			resolve(values)
		}
		set({ dialog: { key, kind: "form", form, initial, answer } })
	})
}

/**
 * Asks whoever's viewing whether to buy something, as Reddit's sheet does in a playtest. Closing it calls it off.
 * For something the app doesn't sell there's no product, and nothing to do but close it.
 */
export function askPurchase(sku: string, product: Product | undefined): Promise<PurchaseAnswer> {
	return new Promise((resolve) => {
		const key = ++asked
		const answer = (how: PurchaseAnswer) => {
			if (get().dialog?.key === key) closeDialog()
			resolve(how)
		}
		set({ dialog: { key, kind: "purchase", sku, product, answer } })
	})
}

/** Where a form is sent from: the post or the comment the menu item that opened it was chosen on. */
type FormPlace = { postId?: string; commentId?: string }

/** Acts on what a menu or form endpoint answered: a toast, a link to follow, another form. `from` is the run that answered. */
async function handleUi(ui: Ui | undefined, place: FormPlace = {}, from?: number): Promise<void> {
	if (!ui) return
	if (ui.showToast) {
		const shown = typeof ui.showToast === "string" ? { text: ui.showToast } : ui.showToast
		toast(shown.text, undefined, shown.appearance)
	}
	if (ui.navigateTo) void navigate(typeof ui.navigateTo === "string" ? ui.navigateTo : ui.navigateTo.url)
	if (ui.showForm) {
		const values = await askForm(ui.showForm.form, ui.showForm.data)
		if (!values) return
		// The form is sent as having come of whatever showed it, so the emulator can say so.
		const sent = await act("form", { name: ui.showForm.name, values, ...place, ...(from === undefined ? {} : { from }) })
		await handleUi(sent.ui, place, sent.run)
	}
}

export const runMenuItem = async (item: MenuItem, location: string, targetId: string) => {
	const chosen = await act("menu", { index: item.index, location, targetId })
	await handleUi(chosen.ui, location === "post" ? { postId: targetId } : location === "comment" ? { commentId: targetId } : {}, chosen.run)
}

/**
 * Asks a form again with what was typed into it until what it's sent for goes through, or it's closed: what the
 * emulator refuses is said in a toast, and nothing typed is lost to it.
 */
async function askUntilDone(form: Form, send: (values: Record<string, unknown>) => Promise<unknown>, initial?: Record<string, unknown>): Promise<boolean> {
	for (let values = await askForm(form, initial); values; values = await askForm(form, values)) {
		try {
			await send(values)
			return true
		} catch {
			// Said in a toast already. The form comes back as it was.
		}
	}
	return false
}

/** Goes to the subreddit's Create Post, as Reddit's button does. */
export const createPost = () => go(pageOf("submit"))

/** Edits the text of a text post or a comment, as its author would. The app hears of it in onPostUpdate or onCommentUpdate. */
export function editText(thing: Post | Comment) {
	const post = "kind" in thing
	const asAuthor = thing.authorId === viewerUser()?.id ? "" : ` as u/${thing.author}`
	void askUntilDone(
		{
			title: `Edit ${post ? "post" : "comment"}${asAuthor}`,
			description: `The app hears of it in ${post ? "onPostUpdate" : "onCommentUpdate"}. Reddit marks it edited only after its first three minutes.`,
			// What's under a link can be left empty, as it could be when it was posted.
			fields: [{ type: "paragraph", name: "text", label: post ? "Body text" : "Comment", required: !(post && thing.kind === "link") }],
			acceptLabel: "Save",
		},
		(values) => act("edit", { targetId: thing.id, text: String(values.text ?? "") }),
		{ text: thing.body },
	)
}

/** Editing something, where whoever's viewing wrote it or is a moderator, who can here as its author would. */
export function editItems(thing: Post | Comment): MenuEntry[] {
	const me = viewerUser()
	if (!me || ("kind" in thing && thing.kind !== "self" && thing.kind !== "link")) return []
	if (me.id === thing.authorId) return [{ label: "Edit", icon: Pencil, run: () => editText(thing) }]
	return me.moderator ? [{ label: `Edit as u/${thing.author}`, icon: Pencil, run: () => editText(thing) }] : []
}

const moderate = (kind: ModerationKind, targetId: string) => void act("moderate", { kind, targetId })
/** Puts back something that was removed, or says it's fine as it is. */
export const approve = (thing: Post | Comment) => moderate("approve", thing.id)
/** Takes something out of the subreddit. Its author and the moderators still see it. */
export const remove = (thing: Post | Comment) => moderate("remove", thing.id)

/**
 * The rest of what a moderator can do to a post or a comment, behind the shield beside approving and removing it.
 * Each goes in the moderation log, and so to onModAction.
 */
export function moderatorItems(thing: Post | Comment, { inQueue = false }: { /** In a queue's row, where spam, highlights, locking and flair are buttons of their own, and aren't said twice. */ inQueue?: boolean } = {}): MenuEntry[] {
	const post = "kind" in thing ? thing : undefined
	const lock = thing.locked ? { label: "Unlock comments", icon: LockOpen, run: () => moderate("unlock", thing.id) } : { label: "Lock comments", icon: Lock, run: () => moderate("lock", thing.id) }
	// Removed by a moderator, as Reddit has it: putting it back, saying why, and locking it.
	if (thing.removedBy && !inQueue)
		return [{ label: "Approve", icon: Check, run: () => approve(thing) }, { label: thing.removalReason ? "Change Removal Reason" : "Add Removal Reason", icon: Plus, run: () => giveRemovalReason(thing) }, lock]
	const besides: MenuEntry[] = inQueue
		? []
		: [
				// Approved, its buttons give way to who approved it, and taking it down is here.
				...(thing.approvedBy && !thing.removed ? [{ label: "Remove", icon: X, run: () => remove(thing) }] : []),
				...(thing.removed ? [] : [{ label: "Mark as Spam", icon: OctagonAlert, run: () => moderate("spam", thing.id) }]),
				// Reddit's word for stickying, which is the same thing: `post.highlight()` and `post.sticky()` each do both.
				...(post ? [post.stickied ? { label: "Remove from highlights", icon: PinOff, run: () => moderate("unsticky", post.id) } : { label: "Add to highlights", icon: Pin, run: () => moderate("sticky", post.id) }] : []),
				lock,
			]
	const above: MenuEntry[] = [...besides, ...(post ? markItems(post) : []), ...(post && !inQueue ? [{ label: "Change post flair", icon: Tag, run: () => pickPostFlair(post) }] : [])]
	return [
		...above,
		...(above.length ? [null] : []),
		{ label: "Hold with AutoModerator", icon: Bot, run: () => void act("automod", { targetId: thing.id }), what: "Removes it and sends the AutoModerator filter trigger" },
	]
}

/** Marking a post as NSFW or a spoiler, which its author can do as well as a moderator. */
export const markItems = (post: Post): MenuEntry[] => [
	{ label: post.nsfw ? "Remove NSFW tag" : "Add NSFW tag", icon: Diamond, run: () => void act("mark", { postId: post.id, what: "nsfw", value: !post.nsfw }) },
	{ label: post.spoiler ? "Remove spoiler tag" : "Add spoiler tag", icon: TriangleAlert, run: () => void act("mark", { postId: post.id, what: "spoiler", value: !post.spoiler }) },
]

/**
 * What can be done about someone, from their name on a post or a comment, by a moderator, as Reddit gives one there: their flair, muting them and banning them. Each is something an app can
 * do too, and reads back. Devvit has no menu items for a user, so there are none of the app's here.
 */
export function userItems(id: string, name: string): MenuEntry[] {
	const data = get().data
	const me = viewerUser()
	const banned = data?.banned.includes(id)
	const muted = data?.muted.includes(id)
	const editFlair = async () => {
		const had = data?.userFlair[id]
		const answer = await askForm({
			title: `Flair for u/${name}`,
			description: "What's shown beside their name in this subreddit. Leave both empty to take it away.",
			fields: [
				{ type: "string", name: "text", label: "Flair", defaultValue: had?.text ?? "" },
				{ type: "string", name: "cssClass", label: "CSS class", helpText: "Not shown, but an app may read it: a class ending in \"proof\" keeps someone out of Bot Bouncer's way.", defaultValue: had?.cssClass ?? "" },
			],
			acceptLabel: "Save",
		})
		if (answer) await act("flair", { targetUserId: id, text: String(answer.text ?? ""), cssClass: String(answer.cssClass ?? "") })
	}
	return [
		...(me?.moderator ? [{ label: "Edit user flair", icon: Tag, run: () => void editFlair() }] : []),
		...(me?.moderator && id !== me.id ? [muted ? { label: `Unmute u/${name}`, icon: Volume2, run: () => void act("unmute", { targetUserId: id }) } : { label: `Mute u/${name}`, icon: VolumeX, run: () => void act("mute", { targetUserId: id }) }] : []),
		...(me?.moderator && id !== me.id ? [banned ? { label: `Unban u/${name}`, icon: Gavel, run: () => void act("unban", { targetUserId: id }) } : { label: `Ban u/${name}`, icon: Gavel, run: () => void act("ban", { targetUserId: id }) }] : []),
		...(me?.moderator ? [null, { label: "User mod log", icon: List, run: () => go(modOf("log")) }] : []),
	]

}

export const isModerator = () => Boolean(viewerUser()?.moderator)

// Starting

/** Begins keeping up with the emulator and with the browser's own back and forward. Called once, by main.tsx. */
export function start() {
	document.documentElement.dataset.theme = get().theme
	const narrow = matchMedia(PHONE_WINDOW)
	// What's expanded stays so, with its page, and is drawn as a phone's or a window's: resizing a window closes nothing.
	narrow.addEventListener("change", () => set({ phoneWindow: narrow.matches }))

	let refreshTimer: ReturnType<typeof setTimeout>
	const told = (message: ShellEvent) => {
		if ("realtime" in message) {
			// What the app's server sends with realtime.send goes to every page here that's connected to its channel,
			// the sender's own included, as on Reddit.
			const { channel, data: sent } = message.realtime
			for (const [frame, { channels }] of frames) if (channels.has(channel)) reply(frame, { realtimeEvent: { event: { channel, data: sent } } })
			return
		}
		for (const changed of message.changed) waiting.add(changed)
		// Many changes close together are asked about once.
		clearTimeout(refreshTimer)
		refreshTimer = setTimeout(refresh, 120)
	}
	// Kept up with over a WebSocket, which a browser doesn't count among the six connections it allows a host, so
	// any number of shells can be open at once. Where the emulator goes away, as when it's restarted, it's tried again
	// a little later each time, and on coming back it says everything changed.
	const listen = (wait: number) => {
		const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/__emu/events`)
		socket.onopen = () => {
			wait = 250
		}
		socket.onmessage = (event) => told(JSON.parse(String(event.data)) as ShellEvent)
		socket.onclose = () => setTimeout(() => listen(Math.min(wait * 2, 5000)), wait)
	}
	listen(250)

	addEventListener("popstate", onPopState)
	// A link to somewhere in this Reddit is followed here, without loading the shell again.
	document.addEventListener("click", (event) => {
		const link = (event.target as Element | null)?.closest?.("a[data-link]")
		if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return
		event.preventDefault()
		go(link.getAttribute("href")!)
	})
	addEventListener("keydown", (event) => {
		// A dialog over the expanded view takes Escape for itself.
		if (event.key === "Escape" && get().expanded && !get().dialog) closeExpanded()
	})
	// Times like "5 min. ago" keep moving.
	setInterval(() => get().data?.phase === "ready" && set({ tick: get().tick + 1 }), 60_000)
}
