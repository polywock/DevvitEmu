// How things stand, in one place: what the emulator last said, who's looking and at what, and how the shell is set.
// Everything on the page is drawn from this, and changes to it come from actions.ts. The app's frames are the one
// thing that isn't drawn from it: frames.ts keeps those by hand, since a frame that's drawn again is loaded again.

import type { ReactNode } from "react"
import { useSyncExternalStore } from "react"
import { saved } from "./saved"
import type { Form, MenuItem, Message, ModPage, OpenedAs, Post, Product, Route, Shared, State, User, Way } from "./types"

/** A place been to. There's one, except with pages stacked: then one for each place on the way here, the last showing. */
export interface View {
	key: number
	route: Route
}

/** The expanded view that's open. What's about its frame is frames.ts's to fill in and read. */
export interface Expanded {
	key: number
	postId: string
	title: string
	src?: string
	/** Opened with nothing in it, as Reddit's app on Android does when no entry is named. */
	blank?: boolean
	/** The page that asked. */
	from?: HTMLIFrameElement
	/** Where that page was, when it's the page itself that's shown expanded and is to go back there. */
	home?: HTMLElement
	/** Whether that page waits beneath as it was, to be told when the view closes. */
	waits?: boolean
	/** Whether that page stays as it is, untold, and is the one shown again when the view closes. */
	stays?: boolean
	/** The size it was asked for at, by an address's `?expanded=`, over the one this tab chose last. */
	device?: "mobile" | "desktop" | "fullscreen"
	holder?: HTMLElement
	frame?: HTMLIFrameElement
}

/** The ways out of Reddit's sheet in a playtest: Test success, Test failure, and the X that closes it. */
export type PurchaseAnswer = "buy" | "fail" | "cancel"

export type DialogState =
	| { key: number; kind: "form"; form: Form; initial?: Record<string, unknown>; answer(values?: Record<string, unknown>): void }
	| { key: number; kind: "content"; title: string; description?: string; wide?: boolean; content: ReactNode }
	/** Reddit's sheet for buying something. With no product, it's what Reddit shows for something the app doesn't sell. */
	| { key: number; kind: "purchase"; sku: string; product: Product | undefined; answer(how: PurchaseAnswer): void }

export type Sort = "best" | "hot" | "new" | "top"

/**
 * A feed in an order, as Reddit sorts one, with what moderators put at the top first whatever the order. Hot is
 * Reddit's own long-published rule: the score's order of magnitude, and newer by a step every 12.5 hours. Best,
 * which on Reddit leans on who's looking, is taken here as Hot.
 */
export function sorted(posts: Post[], sort: Sort): Post[] {
	const hot = (post: Post) => Math.sign(post.score) * Math.log10(Math.max(Math.abs(post.score), 1)) + post.createdAt / 45_000_000
	const by: Record<Sort, (a: Post, b: Post) => number> = {
		new: () => 0,
		top: (a, b) => b.score - a.score,
		hot: (a, b) => hot(b) - hot(a),
		best: (a, b) => hot(b) - hot(a),
	}
	// The emulator's order is newest first, with the pinned on top, so a stable sort keeps both where it can.
	return [...posts].sort((a, b) => Number(b.stickied) - Number(a.stickied) || (a.stickied && b.stickied ? 0 : by[sort](a, b)))
}

export interface Shell {
	data?: State
	/** Who was chosen to view as: a user's id, "none" for logged out, or "" for whoever's first. */
	viewer: string
	views: View[]
	expanded?: Expanded
	dialog?: DialogState
	theme: "dark" | "light"
	/** The Device chosen in General: Reddit's site, or a phone beside the dock. */
	feed: "desktop" | "mobile"
	/**
	 * Whether the window is as narrow as a phone's screen, as with Chrome's device toolbar on a phone. Then the window
	 * is the phone, whatever Device says: `onPhone`.
	 */
	phoneWindow: boolean
	/** How the feed is ordered, as Reddit's sort row picks. */
	sort: Sort
	way: Way
	/** Whether a phone's keyboard comes up over a page when a field in it that's typed into has focus. */
	keyboard: boolean
	/** The page with a field being typed into, and where the field is in it, while one has focus. */
	typing?: { frame: HTMLIFrameElement; top: number; bottom: number }
	/** What's been chosen of each app's own `devOptions`, by the app's name and the option's. One not chosen is as its config starts it. */
	dev: Record<string, Record<string, boolean | string>>
	/** The actions of `devOptions` that something in each page is listening for. A page with none isn't here. */
	listening: ReadonlyMap<HTMLIFrameElement, readonly string[]>
	/** Moves on every minute, so that times like "5 min. ago" are drawn again. */
	tick: number
	/**
	 * How many times the emulator has said that what the app keeps in Redis, in blob storage or a wiki, or has uploaded, changed.
	 * None is part of `data`: a panel that shows one asks for it, and asks again when its count moves.
	 */
	kept: { redis: number; blob: number; wiki: number; media: number }
}

/** A window this narrow is a phone's screen: no phone held upright is wider, and a computer's window is seldom as narrow. */
export const PHONE_WINDOW = "(max-width: 500px)"

const OPENED_AS: OpenedAs[] = ["mobile", "desktop", "fullscreen", "isolated"]
const MOD_PAGES: ModPage[] = ["queue", "modmail", "banned", "moderators", "log", "rules", "removalreasons", "settings", "postflair", "userflair", "wiki"]

/** What a link's `devvitshare` says, its name in any case, as Reddit reads it. Nothing, where it says nothing that can be read. */
export function sharedBy(search: string): Shared | undefined {
	const raw = [...new URLSearchParams(search)].find(([name]) => name.toLowerCase() === "devvitshare")?.[1]
	if (!raw) return undefined
	try {
		const given = JSON.parse(raw) as { userData?: unknown; presentation?: unknown; title?: unknown } | null
		if (!given || typeof given !== "object") return undefined
		return { userData: typeof given.userData === "string" ? given.userData : undefined, expanded: given.presentation === 1 || given.presentation === "EXPANDED", title: typeof given.title === "string" ? given.title : undefined }
	} catch {
		return undefined
	}
}

export function parseRoute(where: { pathname: string; search: string } = location): Route {
	const mod = /^\/mod\/([^/]+)(?:\/([a-z]+))?/i.exec(where.pathname)
	if (mod) return { name: "mod", id: MOD_PAGES.find((page) => page === mod[2]?.toLowerCase()) ?? "queue", subreddit: mod[1]! }
	const subreddit = /^\/r\/([^/]+)/i.exec(where.pathname)?.[1]
	// A subreddit's About and its Create Post, at Reddit's addresses for them.
	const page = /^\/r\/[^/]+\/(about|submit)\/?$/i.exec(where.pathname)?.[1]?.toLowerCase()
	if (subreddit && page) return { name: page as "about" | "submit", subreddit }
	const post = /^\/r\/[^/]+\/comments\/([a-z0-9]+)/i.exec(where.pathname)
	const share = sharedBy(where.search)
	const expanded = OPENED_AS.find((one) => one === new URLSearchParams(where.search).get("expanded")?.toLowerCase())
	if (post) return { name: "post", id: `t3_${post[1]}`, ...(share ? { share } : {}), ...(expanded ? { expanded } : {}), ...(subreddit ? { subreddit } : {}) }
	// Reddit's address for a post with no subreddit in it, `/comments/<id>`, and the shell's own, `/?post=<id>`: the
	// post is found wherever it is, and the address it has takes their place.
	const wanted = /^\/comments\/([a-z0-9]+)/i.exec(where.pathname)?.[1] ?? new URLSearchParams(where.search).get("post")
	if (wanted) return { name: "find", ref: wanted, ...(subreddit ? { subreddit } : {}) }
	return { name: "feed", ...(subreddit ? { subreddit } : {}) }
}
const sameName = (a?: string, b?: string) => a?.toLowerCase() === b?.toLowerCase()
export const sameRoute = (a?: Route, b?: Route) => a?.name === b?.name && (a as { id?: string } | undefined)?.id === (b as { id?: string } | undefined)?.id && sameName(a?.subreddit, b?.subreddit)

/** What's been chosen of the apps' own options, which one browser keeps for every project whose shell is at this address. */
export function savedDev(): Shell["dev"] {
	try {
		const kept: unknown = JSON.parse(saved.get("dev", "{}"))
		return kept && typeof kept === "object" ? (kept as Shell["dev"]) : {}
	} catch {
		return {}
	}
}

const way = saved.get("pages", "")
let shell: Shell = {
	// Who an address names, by name or id, or else whoever this tab viewed as last.
	viewer: new URLSearchParams(location.search).get("user") ?? saved.get("viewer", ""),
	views: [{ key: 0, route: parseRoute() }],
	theme: saved.get("theme", "dark") === "light" ? "light" : "dark",
	feed: saved.get("feed", "desktop") === "mobile" ? "mobile" : "desktop",
	phoneWindow: matchMedia(PHONE_WINDOW).matches,
	sort: (["best", "hot", "new", "top"] as const).find((one) => one === saved.get("sort", "new")) ?? "new",
	way: way === "fresh" || way === "stacked" ? way : "kept",
	keyboard: saved.get("keyboard", "") === "on",
	dev: savedDev(),
	listening: new Map(),
	tick: 0,
	kept: { redis: 0, blob: 0, wiki: 0, media: 0 },
}
const listeners = new Set<() => void>()

export const get = (): Shell => shell
export function set(patch: Partial<Shell>): void {
	shell = { ...shell, ...patch }
	for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
	listeners.add(listener)
	return () => void listeners.delete(listener)
}
/** How things stand, for a component, which is drawn again whenever anything changes. */
export const useShell = (): Shell => useSyncExternalStore(subscribe, get)

// What follows from how things stand

export function viewerId(s: Shell = shell): string {
	if (s.viewer === "none") return "none"
	const named = s.data?.users.find((user) => user.id === s.viewer || user.name.toLowerCase() === s.viewer.replace(/^u\//i, "").toLowerCase())
	return named?.id ?? s.data?.users[0]?.id ?? "none"
}
/** Whether Reddit is shown as on a phone: chosen in General, or because the window is one. */
export const onPhone = (s: Shell = shell): boolean => s.phoneWindow || s.feed === "mobile"
export const viewerUser = (s: Shell = shell): User | undefined => s.data?.users.find((user) => user.id === viewerId(s))
/** The posts this viewer can see. What's been removed is still there for a moderator, as it is on Reddit. */
export const visiblePosts = (s: Shell = shell): Post[] => (s.data?.posts ?? []).filter((post) => !post.removed || viewerUser(s)?.moderator)
export const menuItemsFor = (location: string, s: Shell = shell): MenuItem[] => (s.data?.menu ?? []).filter((item) => item.location.includes(location) && (item.forUserType !== "moderator" || viewerUser(s)?.moderator))
/** The private messages sent to whoever is viewing, newest first. */
export const inbox = (s: Shell = shell): Message[] => {
	const name = viewerUser(s)?.name.toLowerCase()
	return name ? (s.data?.messages ?? []).filter((message) => message.to.toLowerCase() === name).reverse() : []
}
/** The notifications the app has sent whoever's viewing, newest first. */
export const notified = (s: Shell = shell): State["notifications"] => {
	const id = viewerUser(s)?.id
	return id ? (s.data?.notifications ?? []).filter((one) => one.userId === id).reverse() : []
}
/** Posts only open once seeding is done, so no page loads against a half-made world. */
export const seeding = (s: Shell = shell): boolean => s.data?.phase === "seeding" || s.data?.phase === "starting"
export const topRoute = (s: Shell = shell): Route => s.views.at(-1)!.route
/** The subreddit being shown, by the name the address gives it. Nothing, for the first the app is installed on. */
export const shownSubreddit = (s: Shell = shell): string | undefined => topRoute(s).subreddit
/**
 * Whether what the emulator last said is about the subreddit being shown. It isn't, for a moment, after going from
 * one subreddit to another: what's shown then is nothing, not the other subreddit's posts.
 */
export const loaded = (s: Shell = shell): boolean => isAbout(topRoute(s), s)
/** Whether what the emulator last said is about the subreddit a place is in. */
export const isAbout = (route: Route, s: Shell = shell): boolean => {
	if (!s.data) return false
	return route.subreddit ? sameName(s.data.subreddit.name, route.subreddit) : s.data.subreddit.id === s.data.subreddits[0]?.id
}
/** The address of a subreddit's feed: `/` for the first the app is installed on, as it's always been. */
export const feedOf = (name: string | undefined, s: Shell = shell): string => (!name || sameName(name, s.data?.subreddits[0]?.name) ? "/" : `/r/${name}/`)
/** The address of a subreddit's About, or its Create Post: `/r/<subreddit>/about/`, `/r/<subreddit>/submit`. */
export const pageOf = (page: "about" | "submit", name: string | undefined = shownSubreddit(), s: Shell = shell): string => `/r/${name ?? s.data?.subreddits[0]?.name ?? ""}/${page}${page === "about" ? "/" : ""}`
/** The address of one of Mod Tools' pages for a subreddit, as Reddit's: `/mod/<subreddit>/queue`. */
export const modOf = (page: ModPage, name: string | undefined = shownSubreddit(), s: Shell = shell): string => `/mod/${name ?? s.data?.subreddits[0]?.name ?? ""}/${page}`
/** A request to the emulator about the subreddit being shown: its address, with what's asked. */
export function about(pathname: string, query: Record<string, string> = {}, subreddit: string | undefined = shownSubreddit()): string {
	const asked = new URLSearchParams(query)
	if (subreddit) asked.set("subreddit", subreddit)
	const text = asked.toString()
	return text ? `${pathname}?${text}` : pathname
}
/**
 * What a view's posts were drawn for. A different world, viewer or place means drawing them again from nothing,
 * with new pages.
 */
export const columnKey = (view: View, s: Shell = shell): string =>
	`${s.data?.subreddit.id}|${s.data?.runId}|${viewerId(s)}|${view.route.name}|${"id" in view.route ? view.route.id : ""}|${view.route.name === "post" ? (view.route.share?.userData ?? "") : ""}`

/** What each of the app's own options is set to: what was chosen, where the config still has it, or what it starts as. */
export function devValues(s: Shell = shell): Record<string, boolean | string> {
	const chosen = (s.data && s.dev[s.data.app.name]) ?? {}
	const values: Record<string, boolean | string> = {}
	for (const one of s.data?.devOptions ?? []) {
		if (one.type === "action") continue
		const value = chosen[one.name]
		const fits = one.type !== "select" ? typeof value === one.type : one.options.some((option) => option.value === value)
		values[one.name] = fits ? value! : one.defaultValue
	}
	return values
}

// Small pieces

/** The time by the emulator's clock, which may have been moved on from the real one. */
export const emuNow = (): number => Date.now() + (shell.data?.clock ?? 0)

/** How far ahead the clock is, in the biggest unit that fits. */
export function ahead(ms: number): string {
	const minutes = Math.round(ms / 60_000)
	if (minutes < 60) return `${minutes} min`
	if (minutes < 1440) return `${Math.round(minutes / 6) / 10} hr`
	const days = Math.round(minutes / 144) / 10
	return `${days} ${days === 1 ? "day" : "days"}`
}

export function ago(time: number): string {
	const minutes = Math.floor((emuNow() - time) / 60_000)
	if (minutes < 1) return "just now"
	if (minutes < 60) return `${minutes} min. ago`
	const hours = Math.floor(minutes / 60)
	if (hours < 24) return `${hours} hr. ago`
	const days = Math.floor(hours / 24)
	if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`
	// Months and years, as Reddit's feed says them.
	if (days < 365) return `${Math.floor(days / 30)} mo. ago`
	return `${Math.floor(days / 365)} yr. ago`
}

/** How long ago, in as little room as it can be said: there's one on every line of a list. */
export function since(at: number): string {
	const seconds = Math.max(0, Math.round((emuNow() - at) / 1000))
	if (seconds < 60) return "now"
	if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
	if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`
	return `${Math.floor(seconds / 86_400)}d`
}

/** How long until a time, by the emulator's clock, in the biggest unit that fits: "40 sec", "5 min", "3 days". */
export function until(time: number): string {
	const seconds = Math.max(0, Math.round((time - emuNow()) / 1000))
	if (seconds < 60) return `${seconds} sec`
	const minutes = Math.round(seconds / 60)
	if (minutes < 60) return `${minutes} min`
	const hours = Math.round(minutes / 60)
	if (hours < 48) return `${hours} hr`
	return `${Math.round(hours / 24)} days`
}

export const pretty = (value: unknown): string => {
	if (typeof value !== "string") return JSON.stringify(value, null, 2)
	try {
		return JSON.stringify(JSON.parse(value), null, 2)
	} catch {
		return value
	}
}
