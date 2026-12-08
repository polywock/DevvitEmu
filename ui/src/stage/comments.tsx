import { ArrowBigDown, ArrowBigUp, Bot, ChevronDown, Ellipsis, Flag, Lock, MessageCircle, MinusCircle, Pin, PlusCircle, Share, Trash2 } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { useRef, useState } from "react"
import { editItems, runMenuItem, toast } from "@/actions"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Button } from "@/components/ui/button"
import { act } from "@/emu"
import { Menu } from "@/overlay/menu"
import { report } from "@/overlay/report"
import { ago, menuItemsFor, viewerUser, type Shell } from "@/store"
import type { Comment, MenuEntry, Post } from "@/types"
import { Flags, flagged } from "./flags"
import { Author, Distinguished, ModActions } from "./people"
import { FlairChip } from "./post"
import { Rich } from "./rich"

/** Where a comment is written. It keeps what's being typed for as long as it's on the page. */
function Composer({ parentId, s, onSent }: { parentId: string; s: Shell; onSent?: () => void }) {
	const input = useRef<HTMLTextAreaElement>(null)
	const user = viewerUser(s)
	const banned = user !== undefined && s.data!.banned.includes(user.id)
	const submit = async () => {
		const text = input.current!.value.trim()
		if (!text) return
		input.current!.value = ""
		// Sent, it folds back to its one line, as Reddit's does.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
		onSent?.()
		await act("comment", { parentId, text })
	}
	return (
		<div className="composer">
			<textarea ref={input} placeholder={banned ? `u/${user.name} is banned from r/${s.data!.subreddit.name}` : user ? (parentId.startsWith("t3_") ? "Join the conversation" : `Reply as u/${user.name}`) : "Log in to comment"} disabled={!user || banned} aria-label="Comment" data-parent={parentId} />
			<div className="composer-row">
				<Button disabled={!user} onClick={submit} className="rounded-full px-3">
					Comment
				</Button>
			</div>
		</div>
	)
}

/** A comment's vote, as Reddit has it under one: no pill, just up, the score and down, coloured by whoever's viewing's own. */
function CommentVote({ comment, s }: { comment: Comment; s: Shell }) {
	const me = viewerUser(s)
	const mine = (me && comment.votes[me.id]) || 0
	const cast = (direction: 1 | -1) => void act("vote", { targetId: comment.id, direction: mine === direction ? 0 : direction })
	return (
		<span className="vote is-plain" data-vote={mine === 1 ? "up" : mine === -1 ? "down" : undefined}>
			<button type="button" aria-label="Upvote" aria-pressed={mine === 1} disabled={!me} onClick={() => cast(1)}>
				<ArrowBigUp />
			</button>
			<span aria-label={`Score: ${comment.score}`}>{comment.score}</span>
			<button type="button" aria-label="Downvote" aria-pressed={mine === -1} disabled={!me} onClick={() => cast(-1)}>
				<ArrowBigDown />
			</button>
		</span>
	)
}

type Thread = { post: Post; all: Comment[]; s: Shell; sort: CommentSort; replyingTo?: string; setReplyingTo(id?: string): void }

/**
 * One comment, as Reddit draws it in a thread: its author's avatar, with a line down from it to its replies and a
 * button on that line that folds the comment away, its text, and the row under it: the vote, Reply, Share and `…`.
 */
function CommentView({ comment, thread }: { comment: Comment; thread: Thread }) {
	const { post, all, s, replyingTo, setReplyingTo } = thread
	const [folded, setFolded] = useState(false)
	const mine = viewerUser(s)
	const data = s.data!
	const appItems = menuItemsFor("comment", s)
	const replies = ordered(
		all.filter((other) => other.parentId === comment.id),
		thread.sort,
	)
	// Behind a comment's dots: the app's own menu items for a comment, then what Reddit has there.
	const more = (): MenuEntry[] => [
		...appItems.map((item) => ({ label: item.label, icon: Bot, run: () => void runMenuItem(item, "comment", comment.id), what: item.description })),
		...(appItems.length && mine ? [null] : []),
		...editItems(comment),
		...(mine ? [{ label: "Report", icon: Flag, run: () => report(comment.id) }] : []),
		// Only whoever wrote it deletes it on Reddit. A moderator can here too, as its author would, and it says so.
		...(mine?.id === comment.authorId
			? [{ label: "Delete", icon: Trash2, run: () => void act("deleteComment", { commentId: comment.id }) }]
			: mine?.moderator
				? [{ label: `Delete as u/${comment.author}`, icon: Trash2, run: () => void act("deleteComment", { commentId: comment.id }) }]
				: []),
	]
	const copyLink = () => {
		void navigator.clipboard?.writeText(new URL(`${post.permalink}${comment.id.slice(3)}/`, location.origin).href)
		toast("Copied link!")
	}
	return (
		<div className="comment" data-id={comment.id} data-folded={folded || undefined}>
			<div className="post-meta comment-head">
				{folded ? (
					<button type="button" className="comment-fold" aria-label="Expand comment" onClick={() => setFolded(false)}>
						<PlusCircle />
					</button>
				) : (
					<Avatar name={comment.author} className="is-comment" />
				)}
				<Author id={comment.authorId} name={comment.author} />
				{comment.authorId === post.authorId && <span className="badge-op">OP</span>}
				<Distinguished how={comment.distinguished} />
				<span>•</span>
				<span>{ago(comment.createdAt)}</span>
				{comment.edited && <span>• Edited</span>}
				{comment.stickied && (
					<span className="meta-mark">
						• <Pin /> Stickied comment
					</span>
				)}
				{comment.locked && (
					<StandardTooltip text="Locked">
						<span className="meta-mark" aria-label="Locked">
							<Lock />
						</span>
					</StandardTooltip>
				)}
				{mine?.moderator && comment.ignoreReports && <span className="chip">Reports ignored</span>}
				{data.banned.includes(comment.authorId) && mine?.moderator && <span className="chip is-removed">Banned</span>}
				{data.muted.includes(comment.authorId) && mine?.moderator && <span className="chip is-removed">Muted</span>}
			</div>
			{!folded && (
				<>
					{/* Their flair has a line to itself under their name, as Reddit gives it under a comment, and for a
					    moderator, what it's been reported for and why it's held. */}
					{(data.userFlair[comment.authorId]?.text || (mine?.moderator && flagged(comment))) && (
						<div className="comment-flair">
							<FlairChip flair={data.userFlair[comment.authorId]} title="User flair" />
							{mine?.moderator && <Flags thing={comment} />}
						</div>
					)}
					<div className="comment-main" data-thread={replies.length > 0 || undefined}>
						<div className="comment-body">{comment.removed && !mine?.moderator ? "[removed]" : <Rich of={comment.rich} />}</div>
						<div className="comment-actions">
							{replies.length > 0 && (
								<button type="button" className="comment-fold is-on-line" aria-label="Collapse comment" onClick={() => setFolded(true)}>
									<MinusCircle />
								</button>
							)}
							<CommentVote comment={comment} s={s} />
							{mine && (
								<button type="button" className="reply" onClick={() => setReplyingTo(replyingTo === comment.id ? undefined : comment.id)}>
									<MessageCircle aria-hidden="true" />
									Reply
								</button>
							)}
							<button type="button" className="reply" onClick={copyLink}>
								<Share aria-hidden="true" />
								Share
							</button>
							{more().length > 0 && (
								<Menu
									align="start"
									trigger={
										<button type="button" className="icon-button is-small" aria-label="More actions">
											<Ellipsis />
										</button>
									}
									entries={more}
								/>
							)}
							<span className="flex-1" />
							{mine?.moderator && <ModActions thing={comment} />}
						</div>
						{replyingTo === comment.id && <Composer parentId={comment.id} s={s} onSent={() => setReplyingTo(undefined)} />}
					</div>
					{replies.length > 0 && (
						<div className="replies">
							{replies.map((child) => (
								<CommentView key={child.id} comment={child} thread={thread} />
							))}
						</div>
					)}
				</>
			)}
		</div>
	)
}

type CommentSort = "best" | "top" | "new" | "old"
const SORTS: { sort: CommentSort; label: string }[] = [
	{ sort: "best", label: "Best" },
	{ sort: "top", label: "Top" },
	{ sort: "new", label: "New" },
	{ sort: "old", label: "Old" },
]

/**
 * Comments in an order, as Reddit sorts them, with a stickied one first whatever the order. Best, which on Reddit
 * weighs how sure it is of a comment's votes, is taken here as the score, newest first among the same.
 */
function ordered(comments: Comment[], sort: CommentSort): Comment[] {
	const by: Record<CommentSort, (a: Comment, b: Comment) => number> = {
		best: (a, b) => b.score - a.score || b.createdAt - a.createdAt,
		top: (a, b) => b.score - a.score || b.createdAt - a.createdAt,
		new: (a, b) => b.createdAt - a.createdAt,
		old: (a, b) => a.createdAt - b.createdAt,
	}
	return [...comments].sort((a, b) => Number(b.stickied) - Number(a.stickied) || by[sort](a, b))
}

export function Comments({ post, s }: { post: Post; s: Shell }) {
	const [replyingTo, setReplyingTo] = useState<string>()
	// As the post's suggested sort has it, where the app or a moderator suggested one, as Reddit opens it.
	const [sort, setSort] = useState<CommentSort>(({ NEW: "new", TOP: "top", OLD: "old" } as Record<string, CommentSort>)[post.suggestedSort ?? ""] ?? "best")
	const all = s.data!.comments.filter((comment) => comment.postId === post.id)
	const top = ordered(
		all.filter((comment) => comment.parentId === post.id),
		sort,
	)
	const thread: Thread = { post, all, s, sort, replyingTo, setReplyingTo }
	return (
		<section className="comments">
			{post.locked ? <p className="empty">This post is locked. Only moderators and the app can comment.</p> : <Composer parentId={post.id} s={s} />}
			{all.length > 1 && (
				<div className="comment-sort">
					Sort by:
					<Menu
						align="start"
						trigger={
							<button type="button" className="sort-button" aria-label="Sort comments by">
								{SORTS.find((one) => one.sort === sort)?.label}
								<ChevronDown />
							</button>
						}
						entries={() => SORTS.map((one) => ({ label: one.label, chosen: one.sort === sort, run: () => setSort(one.sort) }))}
					/>
				</div>
			)}
			{top.length ? top.map((comment) => <CommentView key={comment.id} comment={comment} thread={thread} />) : <p className="empty">No comments yet.</p>}
		</section>
	)
}
