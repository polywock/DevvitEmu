import { ArrowBigDown, ArrowBigUp, ArrowLeft, Bot, Braces, Ellipsis, ExternalLink, Flag, Gamepad2, Link, Lock, Maximize2, MessageCircle, Pin, RotateCw, Share, Trash2 } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { useLayoutEffect, useRef } from "react"
import { editItems, go, markItems, runMenuItem, showContent, toast } from "@/actions"
import { Json } from "@/components/json"
import { cn } from "@/lib/utils"
import { StandardTooltip } from "@/components/standard-tooltip"
import { act } from "@/emu"
import { holdPost, openExpanded, reloadPost } from "@/frames"
import { Menu } from "@/overlay/menu"
import { report } from "@/overlay/report"
import { ago, feedOf, get, menuItemsFor, shownSubreddit, topRoute, viewerId, viewerUser, type Shell } from "@/store"
import type { Flair, MenuEntry, Post } from "@/types"
import { Flags, flagged } from "./flags"
import { Author, Distinguished, ModActions } from "./people"
import { Rich } from "./rich"
import { SubredditIcon } from "./subreddit"

/** A flair as Reddit draws one: its text on its colour. */
export function FlairChip({ flair, title }: { flair?: Flair; title: string }) {
	if (!flair?.text) return null
	const colored = flair.backgroundColor && flair.backgroundColor !== "transparent"
	return (
		<StandardTooltip text={title}>
			<span className="chip is-flair" style={colored ? { background: flair.backgroundColor, color: flair.textColor === "light" ? "#fff" : "#111" } : undefined}>
				{flair.text}
			</span>
		</StandardTooltip>
	)
}


/** A score as Reddit writes it: 1.2k from a thousand. */
const counted = (score: number): string => (Math.abs(score) >= 1000 ? `${(score / 1000).toFixed(score >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k` : String(score))

/**
 * Up, the score, and down, in one pill, as Reddit has it under a post, coloured by whoever's viewing's own vote.
 * Pressing the way they've already voted takes it back.
 */
function Vote({ post, s }: { post: Post; s: Shell }) {
	const me = viewerUser(s)
	const mine = (me && post.votes[me.id]) || 0
	const cast = (direction: 1 | -1) => void act("vote", { targetId: post.id, direction: mine === direction ? 0 : direction })
	return (
		<span className="vote" data-vote={mine === 1 ? "up" : mine === -1 ? "down" : undefined}>
			<StandardTooltip text={me ? "Upvote" : "Log in to vote"}>
				<button type="button" aria-label="Upvote" aria-pressed={mine === 1} disabled={!me} onClick={() => cast(1)}>
					<ArrowBigUp />
				</button>
			</StandardTooltip>
			<span aria-label={`Score: ${post.score}`}>{counted(post.score)}</span>
			<StandardTooltip text={me ? "Downvote" : "Log in to vote"}>
				<button type="button" aria-label="Downvote" aria-pressed={mine === -1} disabled={!me} onClick={() => cast(-1)}>
					<ArrowBigDown />
				</button>
			</StandardTooltip>
		</span>
	)
}

/** Copies the post's address here, in the shell, where Reddit copies its own. */
const copyLink = (post: Post) => {
	void navigator.clipboard?.writeText(new URL(post.permalink, location.origin).href)
	toast("Copied link!")
}

/** What on a card does something of its own, which a click on it is for, and not for opening the post. */
const OWN_CLICK = "a, button, input, textarea, select, label, summary, [role='menu'], [role='menuitem'], [role='dialog'], .frame"

/**
 * Anywhere on a card in the feed opens its post, as on Reddit, but what does something of its own, and a click that
 * ends a selection of its text. A modifier opens it in a tab of its own, as a link would.
 */
function openFromCard(event: React.MouseEvent<HTMLElement>, post: Post) {
	const target = event.target as HTMLElement
	if (target.closest(OWN_CLICK) || !event.currentTarget.contains(target)) return
	if (window.getSelection()?.toString()) return
	if (event.metaKey || event.ctrlKey || event.shiftKey) return void window.open(post.permalink, "_blank", "noopener")
	go(post.permalink)
}

/**
 * The box one of the app's pages goes in. React draws the box and nothing in it: the page is put there, and taken
 * away with the box, by frames.ts, so that drawing the post again never loads its page again.
 */
function PostFrame({ post, theme }: { post: Post; theme: Shell["theme"] }) {
	const holder = useRef<HTMLDivElement>(null)
	useLayoutEffect(() => holdPost(holder.current!), [])
	// What's behind the page until it has loaded: the post's own colour, where the app gave it one.
	const background = theme === "dark" ? post.background.dark : post.background.light
	return <div className="frame" data-post={post.id} style={{ height: post.height, ...(background ? { background } : {}) }} ref={holder} />
}

/**
 * What's behind a post's dots, for whoever's viewing: the app's own menu items for a post, what the emulator can do
 * with its page, and what anyone can do to a post. What only a moderator can do is under the post, as on Reddit.
 */
function postEntries(post: Post, article: HTMLElement | null): MenuEntry[] {
	const mine = viewerUser()
	const holder = article?.querySelector<HTMLElement>(".frame") ?? null
	const custom = post.kind === "custom"
	const appItems = menuItemsFor("post").map((item) => ({ label: item.label, icon: Bot, run: () => void runMenuItem(item, "post", post.id), what: item.description }))
	const entrypoints = get().data?.entrypoints ?? {}
	const gone = () => void act("deletePost", { postId: post.id }).then(() => topRoute().name === "post" && go(feedOf(shownSubreddit())))
	const forAnyone: MenuEntry[] = [
		...editItems(post),
		...(mine ? [{ label: "Report", icon: Flag, run: () => report(post.id) }] : []),
		// A moderator's are with the rest of what a moderator does, under the post.
		...(mine && !mine.moderator && mine.id === post.authorId ? markItems(post) : []),
		// Reddit lets only whoever wrote a post delete it: a moderator removes one, which is under the post. Here a
		// moderator can also delete it as its author would, so that an app can be shown a post going that way, and
		// it says so.
		...(mine?.id === post.authorId ? [{ label: "Delete post", icon: Trash2, run: gone }] : mine?.moderator ? [{ label: `Delete as u/${post.author}`, icon: Trash2, run: gone }] : []),
	]
	return [
		...appItems,
		...(appItems.length ? [null] : []),
		...(custom && holder ? [{ label: "Reload this post", icon: RotateCw, run: () => reloadPost(holder) }] : []),
		...(custom ? [{ label: "Open expanded", icon: Maximize2, run: () => openExpanded(post.id, { from: holder?.querySelector("iframe") ?? undefined }) }] : []),
		...(custom ? [{ label: "Open in a new tab", icon: ExternalLink, run: () => void window.open(`${entrypoints[post.entry] ?? entrypoints.default}?${new URLSearchParams({ post: post.id, user: viewerId() })}`, "_blank") }] : []),
		{ label: "See post data", icon: Braces, run: () => showContent("Post data", <Json className="max-h-[60vh] text-xs" value={post.postData ?? null} />, { description: `${post.id} · what context.postData holds for this post`, wide: true }) },
		...(forAnyone.length ? [null, ...forAnyone] : []),
	]
}

/**
 * A post, in the feed or on a page of its own. On its own page it's the same post, drawn again with a different top,
 * so that its page is never loaded again: a way back, the subreddit, and its author under that, as Reddit has it.
 */
export function PostCard({ post, s, single }: { post: Post; s: Shell; single?: boolean }) {
	const article = useRef<HTMLElement>(null)
	const moderator = viewerUser(s)?.moderator
	const data = s.data!
	return (
		<article className={cn("post", post.stickied && !single && "is-pinned", !single && "is-card")} data-id={post.id} ref={article} onClick={single ? undefined : (event) => openFromCard(event, post)}>
			{/* Who wrote it and when, Reddit's credit bar, with what's marked on it at the end, and its dots. */}
			<div className={single ? "post-meta is-single" : "post-meta"}>
				{single && (
					<StandardTooltip text={`Back to r/${data.subreddit.name}`}>
						<button type="button" className="icon-button is-filled back" aria-label="Back" onClick={() => go(feedOf(shownSubreddit()))}>
							<ArrowLeft />
						</button>
					</StandardTooltip>
				)}
				{single && <SubredditIcon name={data.subreddit.name} className="is-small" />}
				<span className="post-credit">
					{single ? (
						<span className="post-where">
							<strong>r/{data.subreddit.name}</strong> • {ago(post.createdAt)}
						</span>
					) : (
						<Avatar name={post.author} />
					)}
					<Author id={post.authorId} name={post.author} prefixed />
					<Distinguished how={post.distinguished} />
					{/* Reddit's feed gives a post's author without their flair, which their post's own page and their comments have. */}
					{single && <FlairChip flair={data.userFlair[post.authorId]} title="User flair" />}
					{!single && <span>•</span>}
					{!single && <span>{ago(post.createdAt)}</span>}
					{post.promoted && <span className="chip">Promoted</span>}
					{post.edited && <span>• edited</span>}
					{moderator && post.ignoreReports && <span className="chip">Reports ignored</span>}
					{moderator && post.crowdControl && post.crowdControl !== "OFF" && <span className="chip">Crowd control: {post.crowdControl.toLowerCase()}</span>}
					{data.banned.includes(post.authorId) && moderator && <span className="chip is-removed">Banned</span>}
					{data.muted.includes(post.authorId) && moderator && <span className="chip is-removed">Muted</span>}
				</span>
				{post.stickied && (
					<StandardTooltip text="Highlighted: at the top of the subreddit">
						<span className="meta-mark" aria-label="Highlighted">
							<Pin />
						</span>
					</StandardTooltip>
				)}
				{data.gameBadge?.postId === post.id && (
					<StandardTooltip text={`Badged in Reddit's games drawer${data.gameBadge.expiresAt ? `, until ${new Date(data.gameBadge.expiresAt).toLocaleString()}` : ""}`}>
						<span className="meta-mark" aria-label="Badged in the games drawer">
							<Gamepad2 />
						</span>
					</StandardTooltip>
				)}
				{post.locked && (
					<StandardTooltip text="Locked">
						<span className="meta-mark" aria-label="Locked">
							<Lock />
						</span>
					</StandardTooltip>
				)}
				<Menu
					trigger={
						<button type="button" className="icon-button" aria-label="Post options">
							<Ellipsis />
						</button>
					}
					entries={() => postEntries(post, article.current)}
				/>
			</div>
			<a className="post-title" href={post.permalink} data-link>
				{post.title}
			</a>
			{/* What's said of it under its title, as Reddit says it: its flair, whether it's NSFW or a spoiler, and for a
			    moderator, what it's been reported for and why it's held. */}
			{(post.flair?.text || post.nsfw || post.spoiler || (moderator && flagged(post))) && (
				<div className="post-tags">
					{post.nsfw && <span className="chip is-nsfw">NSFW</span>}
					{post.spoiler && <span className="chip is-nsfw">Spoiler</span>}
					<FlairChip flair={post.flair} title="Post flair" />
					{moderator && <Flags thing={post} />}
				</div>
			)}
			{post.kind === "custom" ? (
				<PostFrame post={post} theme={s.theme} />
			) : (
				<div className="post-body">
					{post.link ? (
						<a href={post.link} target="_blank" rel="noopener">
							{post.link}
						</a>
					) : post.rich ? (
						<Rich of={post.rich} />
					) : (
						post.body
					)}
				</div>
			)}
			{/* Reddit's action row: the vote, its comments, sharing it, and on the right what a moderator does. */}
			<div className="post-footer">
				<Vote post={post} s={s} />
				<StandardTooltip text="Comments">
					<a className="pill" href={post.permalink} data-link>
						<MessageCircle aria-hidden="true" />
						{post.comments}
						<span className="sr-only">{post.comments === 1 ? "comment" : "comments"}</span>
					</a>
				</StandardTooltip>
				<Menu
					align="start"
					trigger={
						<button type="button" className="pill">
							<Share aria-hidden="true" /> Share
						</button>
					}
					entries={() => [{ label: "Copy link", icon: Link, run: () => copyLink(post) }]}
				/>
				<span className="flex-1" />
				{moderator && <ModActions thing={post} />}
			</div>
		</article>
	)
}
