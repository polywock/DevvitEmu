// The app's pages. Each of the app's posts is a frame running the app's real page, which talks to this page the way
// it talks to Reddit: with postMessage.
//
// These are kept by hand, and are the one part of the page React doesn't draw. A frame that's taken off the page and
// put back, or moved the ordinary way, is loaded again, and everything the app held is gone. So React draws only the
// box a page goes in, with nothing inside, and what's inside is put there, moved and taken away here.

import { bridge, note } from "./emu"
import { devValues, get, set, shownSubreddit, topRoute, viewerId, type Expanded } from "./store"
import type { Way } from "./types"

export const IMMERSIVE = { inline: 1, expanded: 2 } as const
type Mode = keyof typeof IMMERSIVE

/**
 * What becomes of a post's page as whoever's looking moves about. Reddit's clients don't agree, and each of these is
 * one of them made plain. All three were watched on Reddit with the probe's page (probe/src/client/moves.js).
 *
 * - "kept", as on Reddit's site. Asked to expand the page that's showing, the site keeps it: the same page is told
 *   its view has changed and given the new size, and it's the same page again when it's brought back. Going from the
 *   feed to a post and back loads a page afresh.
 * - "fresh", as in Reddit's app on Android. Every move loads a page afresh, with nothing in memory and an empty
 *   sessionStorage: into the expanded view, and the inline page again on the way out. Asked to expand with no entry
 *   named, it opens the expanded view on a blank page.
 * - "stacked", as in Reddit's app on an iPhone. Every move onward puts a new page over the one showing, with nothing
 *   in memory and an empty sessionStorage, and every move back shows the page beneath as it was left, having seen
 *   nothing of what happened over it: from the feed to a post, and from a post into the expanded view. A page that
 *   comes back is given focus. A page under the expanded view is told that its view is "expanded" though it isn't
 *   the one showing. Asked to expand with no entry named, it does nothing.
 *
 * "stacked" is the iPhone's way without its limits. There a post keeps only two pages stacked, the third taking the
 * oldest one's web view and its sessionStorage with it, and a page in the feed that goes unseen for long enough is
 * let go. Here the stack is as deep as it's made and nothing is let go, so that what a page finds on the way back is
 * always what it left.
 */
export const WAYS: Record<Way, [string, string]> = {
	kept: ["Web-like", "Expanding keeps the same page, with everything it holds. Going to a post's own page loads it afresh."],
	fresh: ["Android-like", "Every move loads the page again, with nothing in memory and an empty sessionStorage."],
	stacked: ["iOS-like", "Each move onward puts a new page on top, and each move back shows the page beneath as it was left."],
}

interface Live {
	postId: string
	mode: Mode
	/** The realtime channels the page is connected to. */
	channels: Set<string>
	src: string
	/** The subreddit it was loaded for, which is the one it stays in. */
	subreddit: string | undefined
}
/** Every live app frame, and which post and mode it's showing. */
export const frames = new Map<HTMLIFrameElement, Live>()

const box = (className: string, text = ""): HTMLDivElement => {
	const element = document.createElement("div")
	element.className = className
	element.textContent = text
	return element
}

/** The sessionStorage a newly loaded page gets: the tab's own where pages are kept, and otherwise an empty one that's its alone. */
const sessionFor = () => (get().way === "kept" ? undefined : crypto.randomUUID())

/** Loads one of the app's pages into `holder` for a post, handing it the context Reddit would. */
export async function mountFrame(holder: HTMLElement, postId: string, mode: Mode, src?: string): Promise<HTMLIFrameElement | undefined> {
	const query: Record<string, string> = { post: postId, mode, user: viewerId() }
	// Pages fresh are Reddit's app on Android, and stacked its app on an iPhone, and a page there is told which.
	const way = get().way
	if (way !== "kept") query.client = way === "fresh" ? "android" : "ios"
	if (src) query.src = src
	// A post opened from a link that carries share data hands it to the page, for `getShareData()`.
	const route = topRoute()
	if (route.name === "post" && route.id === postId && route.share?.userData !== undefined) query.share = route.share.userData
	const session = sessionFor()
	if (session) query.session = session
	const subreddit = shownSubreddit()
	const answer = await bridge(query, subreddit)
	// Its box may have gone while that was being asked.
	if (!holder.isConnected) return undefined
	const frame = document.createElement("iframe")
	frame.title = "Post"
	frame.allow = ["clipboard-write", "gamepad", ...(answer.allow ?? [])].join("; ")
	// The page's Devvit script reads its context from the frame's name, so it has to be set before the page loads.
	frame.name = get().data?.devOptions.length ? JSON.stringify({ ...(JSON.parse(answer.name) as object), emuDevOptions: devValues() }) : answer.name
	frame.style.colorScheme = get().theme
	frame.src = answer.src
	dropFrames(holder)
	frames.set(frame, { postId, mode, channels: new Set(), src: answer.src, subreddit })
	holder.replaceChildren(frame)
	return frame
}

/** Tells a page that's been kept that its view is another now, which is how the SDK in it comes to know. */
function tellMode(frame: HTMLIFrameElement, mode: Mode) {
	const live = frames.get(frame)
	if (live) live.mode = mode
	reply(frame, { immersiveModeEvent: { immersiveMode: IMMERSIVE[mode] } })
}

/** Forgets every frame inside `root`, which is about to go. */
export function dropFrames(root: Element) {
	for (const frame of frames.keys()) if (root.contains(frame)) frames.delete(frame)
	const { listening } = get()
	if ([...listening.keys()].some((frame) => !frames.has(frame))) set({ listening: new Map([...listening].filter(([frame]) => frames.has(frame))) })
}

// Only to the app's own pages: a frame that has wandered off to another site gets no answers.
export const reply = (frame: HTMLIFrameElement, payload: unknown) => {
	const origin = get().data?.webviewOrigin
	if (origin) frame.contentWindow?.postMessage({ type: "devvit-message", data: payload }, origin)
}

/** Tells every page here what the emulator's clock says, so their Date keeps up with it. */
export function tellClock(offset: number) {
	const origin = get().data?.webviewOrigin
	if (origin) for (const frame of frames.keys()) frame.contentWindow?.postMessage({ type: "devvit-emu-clock", offset }, origin)
}

/** Tells a page, or every page here, what the app's own options are set to. */
export function tellDevOptions(to: Iterable<HTMLIFrameElement> = frames.keys()) {
	const origin = get().data?.webviewOrigin
	if (origin) for (const frame of to) frame.contentWindow?.postMessage({ type: "devvit-emu-dev-options", values: devValues() }, origin)
}

/** Has every page with something listening for one of the app's own actions do it. */
export function tellDevAction(name: string) {
	const { data, listening } = get()
	if (data) for (const [frame, names] of listening) if (names.includes(name)) frame.contentWindow?.postMessage({ type: "devvit-emu-dev-action", name }, data.webviewOrigin)
}

export function tellTheme(theme: string) {
	for (const frame of frames.keys()) frame.style.colorScheme = theme
}

/** Posts off-screen wait to load until they're near, as a long feed would otherwise start every app at once. */
let nearby: IntersectionObserver | undefined
function watcher(): IntersectionObserver {
	// The stage is what scrolls, so it's the stage a post is near or far from.
	const stage = document.getElementById("stage")
	if (nearby && nearby.root === stage) return nearby
	nearby?.disconnect()
	nearby = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue
				const holder = entry.target as HTMLElement
				nearby?.unobserve(holder)
				void mountFrame(holder, holder.dataset.post!, "inline")
			}
		},
		{ root: stage, rootMargin: "600px 0px" },
	)
	return nearby
}

/** A post's box has been drawn: its page loads once it's near. Gives back what to do when the box goes. */
export function holdPost(holder: HTMLElement): () => void {
	holder.replaceChildren(box("frame-wait", "Loading…"))
	watcher().observe(holder)
	return () => {
		nearby?.unobserve(holder)
		dropFrames(holder)
	}
}

/** Loads a post's page again, in the box it's in. */
export function reloadPost(holder: HTMLElement) {
	dropFrames(holder)
	void mountFrame(holder, holder.dataset.post!, "inline")
}

// The expanded view. Its bar and its sizes are drawn by React (stage/expanded.tsx). What's in it is put there here.

let opened = 0
let warnedOfMoving = false

/** A page's address as Reddit tells one from another: all of it, but for the token the SDK puts on a server's page. */
const address = (src: string) => {
	const url = new URL(src, location.href)
	url.searchParams.delete("token")
	url.hash = ""
	return `${url}`
}

export function openExpanded(postId: string, { src, title, from, blank, device }: { src?: string; title?: string; from?: HTMLIFrameElement; blank?: boolean; device?: Expanded["device"] } = {}) {
	closeExpanded()
	const { data, way } = get()
	const post = data?.posts.find((candidate) => candidate.id === postId)
	if (!post) return
	// Reddit's site keeps the page when the address asked for is the one showing, its query and all: the entry it was
	// loaded from, or none named. Another entry, or the same with another query, is a page loaded afresh, which is how
	// a page has its expanded view opened with a query of its own (watched on Reddit's site and its app on Android).
	const showing = from && frames.get(from)
	const same = showing && (!src || address(src) === address(showing.src))
	const home = way === "kept" && same ? (from.closest(".frame") as HTMLElement | null) : null
	// A frame moved in the page the ordinary way is loaded again. Only a browser with moveBefore can keep it.
	const keeps = home !== null && typeof home.moveBefore === "function"
	if (home && !keeps && !warnedOfMoving) {
		warnedOfMoving = true
		note("info", "Reddit's site keeps a page when it's expanded, with everything it has in memory. This browser can't move a frame without loading it again, so here the page was loaded afresh, as Reddit's app would. Chrome, Edge and Firefox can.")
	}
	// With pages stacked the inline page isn't touched: it waits beneath the view, and is told the view is "expanded".
	const waits = !keeps && way === "stacked" && Boolean(from?.isConnected) && frames.has(from!)
	// Reddit's site, asked for another address, opens a page of its own and brings back the one it had when it closes.
	const stays = way === "kept" && !same && Boolean(from?.isConnected) && frames.has(from!)
	set({ expanded: { key: ++opened, postId, title: title || post.title, src, blank, from, home: keeps ? home : undefined, waits, stays, device } })
}

/** The expanded view's box has been drawn: this puts in it what it was opened for. */
export function fillExpanded(holder: HTMLElement) {
	const expanded = get().expanded
	if (!expanded) return
	expanded.holder = holder
	const { home, from } = expanded
	if (home && from) {
		// The same page, in the same frame, with all it holds: only where it's shown changes, and it's told so.
		expanded.frame = from
		holder.moveBefore(from, null)
		home.append(box("frame-wait", "Showing in the expanded view"))
		tellMode(from, "expanded")
		return
	}
	if (expanded.waits && from) reply(from, { immersiveModeEvent: { immersiveMode: IMMERSIVE.expanded } })
	if (expanded.blank) return void holder.replaceChildren(box("frame-blank"))
	void mountFrame(holder, expanded.postId, "expanded", expanded.src).then((frame) => {
		if (get().expanded === expanded) expanded.frame = frame
	})
}

export function closeExpanded() {
	const expanded = get().expanded
	if (!expanded) return
	const { holder, from, home, frame, waits, stays } = expanded
	if (home && frame) {
		// The page that was expanded goes back where it was, still the same page. If the post has gone from the
		// feed meanwhile, there's nowhere for it to go.
		if (home.isConnected && frame.isConnected) {
			home.replaceChildren()
			home.moveBefore(frame, null)
			tellMode(frame, "inline")
		}
	}
	// What's still in the view goes with it. This is done before the view is taken off the page, not after.
	if (holder) dropFrames(holder)
	set({ expanded: undefined })
	if (home || stays) return
	if (waits) {
		// The page that waited is the one that was there, with all it held and no idea what happened over it. It's
		// told its view is inline again and given focus, which is its one chance to look.
		if (!from?.isConnected) return
		reply(from, { immersiveModeEvent: { immersiveMode: IMMERSIVE.inline } })
		from.focus()
		return
	}
	// Coming back from an expanded view that was a page of its own, the inline page is loaded again: nothing it had
	// in memory is still there. That's "fresh", which is what Reddit's app on Android does.
	const inlineHolder = from?.isConnected ? (from.closest(".frame") as HTMLElement | null) : null
	const inline = from && frames.get(from)
	if (inlineHolder && inline) {
		dropFrames(inlineHolder)
		void mountFrame(inlineHolder, inline.postId, "inline")
	}
}
