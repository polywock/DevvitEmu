import { ChevronDown, ChevronUp, Pin } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { memo, useEffect, useRef, useState } from "react"
import { setSort } from "@/actions"
import { openExpanded } from "@/frames"
import { Menu } from "@/overlay/menu"
import { subredditTones } from "@/lib/tone"
import { cn } from "@/lib/utils"
import { columnKey, isAbout, loaded, onPhone, seeding, sorted, topRoute, useShell, visiblePosts, type Expanded, type Shell, type Sort, type View } from "@/store"
import type { Post, Shared } from "@/types"
import { Comments } from "./comments"
import { FeedKeyboard, useFieldBroughtIntoSight } from "./keyboard"
import { ModTools } from "./modtools"
import { Submit } from "./submit"
import { PostCard } from "./post"
import { Sidebar, SubredditHeader } from "./subreddit"

/**
 * Has the list of posts move one that's out of place without taking it off the page, where the browser can
 * (moveBefore). React moves a node by putting it in again, which loads a frame inside it again.
 */
function keepPagesThroughMoves(list: HTMLDivElement | null) {
	if (!list || typeof list.moveBefore !== "function") return
	list.insertBefore = <T extends Node>(node: T, before: Node | null): T => {
		if (node.parentNode === list) list.moveBefore(node as unknown as Element, before)
		else Node.prototype.insertBefore.call(list, node, before)
		return node
	}
	list.appendChild = <T extends Node>(node: T): T => list.insertBefore(node, null)
}

const SORTS: { sort: Sort; label: string }[] = [
	{ sort: "best", label: "Best" },
	{ sort: "hot", label: "Hot" },
	{ sort: "new", label: "New" },
	{ sort: "top", label: "Top" },
]

/** Over the feed, as Reddit has it: how the posts are ordered. A feed that changes its order keeps its pages. */
function SortRow({ s }: { s: Shell }) {
	return (
		<div className="sort-row">
			<Menu
				align="start"
				tip="Open sort options"
				trigger={
					<button type="button" className="sort-button" aria-label="Sort by">
						{SORTS.find((one) => one.sort === s.sort)?.label}
						<ChevronDown />
					</button>
				}
				entries={() => SORTS.map((one) => ({ label: one.label, chosen: one.sort === s.sort, run: () => setSort(one.sort) }))}
			/>
		</div>
	)
}

/**
 * What moderators have pinned, over the feed, as Reddit's Community highlights, which can be folded away. One by
 * itself stays at the top of the feed under this heading, so that pinning a post never loads its page again; more
 * than one are cards to open.
 */
function Highlights({ pinned, folded, fold }: { pinned: Post[]; folded: boolean; fold(folded: boolean): void }) {
	if (!pinned.length) return null
	return (
		<section className="highlights" aria-label="Community highlights" data-one={pinned.length === 1 || undefined}>
			<button type="button" className="highlights-head" aria-expanded={!folded} onClick={() => fold(!folded)}>
				<Pin /> Community highlights
				<span className="flex-1" />
				{folded ? <ChevronDown /> : <ChevronUp />}
			</button>
			{!folded && pinned.length > 1 && (
				<div className="highlight-cards">
					{pinned.map((post) => (
						<a key={post.id} className="highlight-card" href={post.permalink} data-link>
							<strong>{post.title}</strong>
							<span>
								{post.score} {Math.abs(post.score) === 1 ? "vote" : "votes"} • {post.comments} {post.comments === 1 ? "comment" : "comments"}
							</span>
							<Avatar name={post.author} />
						</a>
					))}
				</div>
			)}
		</section>
	)
}

/**
 * A post opened from a link that asks for it expanded, as `navigateToPost(id, { presentation: "expanded" })` makes
 * one, opens so, under the title the link gives, or else the post's. Once for each time it's gone to: closed, it stays
 * closed.
 */
function OpensExpanded({ postId, share, device, viewKey }: { postId: string; share?: Shared; device?: Expanded["device"]; viewKey: number }) {
	useEffect(() => openExpanded(postId, { ...(share?.title ? { title: share.title } : {}), ...(device ? { device } : {}) }), [postId, share?.title, share?.userData, device, viewKey])
	return null
}

/** One place: the feed, or a post with its comments. */
function Column({ view, s }: { view: View; s: Shell }) {
	// Whether the highlights are folded away. Before anything is returned, as a hook has to be.
	const [folded, fold] = useState(false)
	const { route } = view
	// A post asked for by name hasn't been found yet.
	if (route.name === "find") return null
	if (route.name === "mod") return <ModTools page={route.id} s={s} />
	if (route.name === "submit") return <Submit s={s} />
	if (route.name === "about") return <Sidebar s={s} inPage />
	const shown = route.name === "post" ? visiblePosts(s).filter((post) => post.id === route.id) : sorted(visiblePosts(s), s.sort)
	// On the feed, more than one pinned are cards in the highlights over it, and not in it. One stays at its top.
	const pinned = route.name === "feed" ? shown.filter((post) => post.stickied) : []
	const listed = pinned.length > 1 ? shown.filter((post) => !post.stickied) : shown
	return (
		<>
			{route.name === "feed" && <SortRow s={s} />}
			{route.name === "feed" && <Highlights pinned={pinned} folded={folded} fold={fold} />}
			<div className="posts" ref={keepPagesThroughMoves} data-highlight={pinned.length === 1 ? (folded ? "folded" : "shown") : undefined}>
				{listed.map((post) => (
					<PostCard key={post.id} post={post} s={s} single={route.name === "post"} />
				))}
			</div>
			{route.name === "post" && (shown[0] ? <Comments post={shown[0]} s={s} /> : <p className="empty is-page">That post isn't here. It may have been deleted, or belong to an earlier run.</p>)}
			{/* A link the app shared that asks for its post expanded, or an address that does, with `?expanded=`. */}
			{route.name === "post" && (route.share?.expanded || (route.expanded && route.expanded !== "isolated")) && shown[0] && (
				<OpensExpanded postId={route.id} share={route.share} device={route.expanded === "isolated" ? undefined : route.expanded} viewKey={view.key} />
			)}
			{route.name === "feed" && !shown.length && <p className="empty is-page">No posts yet. Seed some in devvit-emu.config.ts, or use the app's menu, under the subreddit's ….</p>}
		</>
	)
}

/**
 * A view's column, drawn again only while what the emulator last said is about the view's own subreddit. What's
 * known is one subreddit's at a time, so a view of another, beneath this one with pages stacked or just left for
 * this one, is held as it was, with its pages, and not drawn from this one's posts.
 */
const Held = memo(
	function Held({ view, s }: { view: View; s: Shell }) {
		return <Column view={view} s={s} />
	},
	(_before, after) => !isAbout(after.view.route, after.s),
)

/**
 * The subreddit's own colours, which stage.css tones its page by, as Reddit does: Base for the whole of it, Key for
 * its main buttons, Pinned for pinned posts. Mod Tools are Reddit's own, and aren't toned.
 */
function toned(subreddit: { baseColor: string; keyColor: string; pinnedColor: string } | undefined, theme: "dark" | "light") {
	if (!subreddit) return { style: {} as React.CSSProperties }
	return {
		style: subredditTones(subreddit, theme) as React.CSSProperties,
		...(subreddit.baseColor ? { "data-base": "" } : {}),
		"data-key": "",
	}
}

/** The subreddit's colours as they're shown where it's shown, which is the stage, everywhere but Mod Tools. */
function tonesOf(s: Shell) {
	const known = Boolean(s.data) && !seeding(s) && loaded(s)
	return toned(known && topRoute(s).name !== "mod" ? s.data!.subreddit : undefined, s.theme)
}

/**
 * Reddit's own colours, as a subreddit that has set none has them: the dock's, which is drawn as Reddit would draw it,
 * and stays the same whatever the subreddit being looked at is dressed in.
 */
export function plainTones(theme: Shell["theme"]) {
	return toned({ baseColor: "", keyColor: "", pinnedColor: "" }, theme)
}

/**
 * Where Reddit is. There's one view at a time, except when pages are stacked: then there's one for each place been
 * to on the way here, the last of them showing and the rest hidden with their pages alive.
 */
export function Stage() {
	const s = useShell()
	// What each view's column was last drawn for, while what was known was about its subreddit. A different world,
	// viewer or place is drawn from nothing, with new pages.
	const drawnFor = useRef(new Map<number, string>())
	for (const view of s.views) if (isAbout(view.route, s)) drawnFor.current.set(view.key, columnKey(view, s))
	// The subreddit's own parts, about the subreddit that's showing, once it's known: its header over its feed, and
	// its sidebar beside the feed and a post, where the feed is as wide as Reddit's.
	const known = Boolean(s.data) && !seeding(s) && loaded(s)
	const route = topRoute(s)
	const [stage, setStage] = useState<HTMLElement | null>(null)
	useFieldBroughtIntoSight(stage)
	return (
		<>
			{/* What scrolls. The feed is a column in the middle of it, as wide as Reddit shows one, with the sidebar
			    beside it where there's room for both. At Mobile width it's a phone's screen instead, as wide and as tall
			    as one, in the middle of what's left, and in a window as narrow as a phone's, the whole window. It's the
			    same element every way, so that no page in it is loaded again. There, the foot has room for the button
			    that brings up the tools, for the end of the feed to scroll clear of it. */}
			<main className={cn("min-h-0 min-w-0 overflow-auto [container-type:inline-size]", onPhone(s) ? "is-phone pb-6 max-[500px]:pb-16" : "flex-1 px-4 pt-3 pb-20")} id="stage" ref={setStage} {...tonesOf(s)}>
				<div className={cn("page", onPhone(s) && "is-mobile", route.name === "mod" && "is-wide")}>
					{/* Each part keeps its place among its siblings, there or not, so that the column is never made again. */}
					{known && (route.name === "feed" || route.name === "about") && <SubredditHeader s={s} />}
					<div className="page-body">
						<div className="column" id="column">
							{!s.data ? null : seeding(s) ? (
								<div className="view">
									<p className="empty">Seeding…</p>
								</div>
							) : (
								s.views.map((view, index) => (
									<div className="view" key={view.key} hidden={index !== s.views.length - 1}>
										{/* Nothing yet, for a view of a subreddit that hasn't been heard about since it was gone to. */}
										{drawnFor.current.has(view.key) && <Held key={drawnFor.current.get(view.key)} view={view} s={s} />}
									</div>
								))
							)}
						</div>
						{known && !onPhone(s) && (route.name === "feed" || route.name === "post" || route.name === "submit") && <Sidebar s={s} />}
					</div>
				</div>
			</main>
			<FeedKeyboard stage={stage} />
		</>
	)
}
