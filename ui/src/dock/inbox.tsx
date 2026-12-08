import { ArrowRight, Bell, Reply } from "lucide-react"
import { useState } from "react"
import { askForm, go, toast } from "@/actions"
import { Nothing, PillButton } from "@/components/reddit"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { saved } from "@/saved"
import { act } from "@/emu"
import { ago, inbox, notified, useShell, viewerUser, type Shell } from "@/store"
import type { Message, State } from "@/types"

/** Answers a moderator's message from modmail, which writes in its conversation and sends the app onModMail. */
async function answer(message: Message) {
	const values = await askForm({ title: `Answer ${message.from}`, description: message.subject, fields: [{ type: "paragraph", name: "body", label: "Message", required: true }], acceptLabel: "Send" })
	if (!values || !message.conversationId) return
	await act("modmailReply", { conversationId: message.conversationId, body: String(values.body ?? "") })
	toast(`Sent to ${message.from}'s moderators`, undefined, "success")
}

type Notified = State["notifications"][number]

/** Where a notification sends whoever opens it: the post it's about, or the post of the comment it's about. */
function openedAt(s: Shell, link: string | undefined): string | undefined {
	if (!link) return undefined
	const postId = link.startsWith("t1_") ? s.data?.comments.find((comment) => comment.id === link)?.postId : link
	return s.data?.posts.find((post) => post.id === postId)?.permalink
}

/**
 * A bell beside whoever's viewing, as Reddit has one by your name, where they've been sent anything: it opens what
 * they've been sent, to read and answer. Its dot is for what's come since they last opened it, which is remembered
 * for each person, in this run of the emulator.
 */
export function InboxButton() {
	const s = useShell()
	const [open, setOpen] = useState(false)
	const items = [...inbox(s), ...notified(s)]
	const seenKey = `inbox-seen:${s.data?.runId}:${viewerUser(s)?.id}`
	const [seen, setSeen] = useState(() => Number(saved.get(seenKey, "0")))
	// Another person, or another run, has seen what they've seen, which may be nothing.
	const [seenFor, setSeenFor] = useState(seenKey)
	if (seenFor !== seenKey) {
		setSeenFor(seenKey)
		setSeen(Number(saved.get(seenKey, "0")))
	}
	if (!items.length) return null
	const newest = Math.max(...items.map((item) => item.at))
	// What arrives while it's open is seen as it arrives.
	if (open && newest > seen) {
		saved.set(seenKey, String(newest))
		setSeen(newest)
	}
	const unseen = items.filter((item) => item.at > seen).length
	return (
		<Popover
			open={open}
			onOpenChange={(opening) => {
				setOpen(opening)
				// Opened, everything in it is seen.
				if (opening) {
					saved.set(seenKey, String(newest))
					setSeen(newest)
				}
			}}
		>
			<StandardTooltip text={unseen ? `Inbox, ${unseen} new` : "Inbox"}>
				<PopoverTrigger
					render={
						<button type="button" id="inbox" className="relative -mr-2 grid size-8 flex-none place-items-center rounded-full text-(--text) outline-none hover:bg-(--surface-hover) focus-visible:ring-2 focus-visible:ring-ring" aria-label={unseen ? `Inbox, ${unseen} new` : "Inbox"} data-unseen={unseen || undefined} />
					}
				>
					<Bell className="size-4.5" />
					{unseen > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-(--bad)" aria-hidden="true" />}
				</PopoverTrigger>
			</StandardTooltip>
			<PopoverContent align="end" className="max-h-[70vh] w-80 overflow-auto bg-(--bg) px-4 py-1 text-(--text)" aria-label="Inbox">
				<Inbox onLeave={() => setOpen(false)} />
			</PopoverContent>
		</Popover>
	)
}

/**
 * What's been sent to whoever's viewing, newest first: the private messages the app sends, what a subreddit's
 * moderators answer from modmail, which can be answered here, as from Reddit's inbox, and the app's notifications.
 * `onLeave` is told when one of them is opened, which goes somewhere else.
 */
function Inbox({ onLeave }: { onLeave(): void }) {
	const s = useShell()
	const items: ({ at: number } & ({ message: Message } | { notification: Notified }))[] = [...inbox(s).map((message) => ({ at: message.at, message })), ...notified(s).map((notification) => ({ at: notification.at, notification }))].sort((a, b) => b.at - a.at)
	if (!items.length) return <Nothing>Nothing for u/{viewerUser(s)?.name} yet</Nothing>
	return (
		<div className="flex flex-col divide-y divide-(--line)">
			{items.map((item, index) => ("message" in item ? <MessageItem key={index} message={item.message} /> : <NotificationItem key={index} s={s} notification={item.notification} onLeave={onLeave} />))}
		</div>
	)
}

/** One thing sent: who from and when, what it's about, what it says, and what can be done with it. */
function Sent({ label, title, from, at, body, children }: { label: string; title: string; from: React.ReactNode; at: number; body: string; children?: React.ReactNode }) {
	return (
		<article aria-label={label} className="py-3">
			<div className="flex items-baseline gap-2 text-xs text-(--muted)">
				<span className="min-w-0 flex-1 truncate">{from}</span>
				<span className="flex-none">{ago(at)}</span>
			</div>
			<div className="mt-0.5 truncate text-sm font-semibold text-(--text)">{title}</div>
			{/* As it was written, line for line: a message is read, and isn't code. */}
			<p className="mt-1 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-(--body)">{body}</p>
			{children && <div className="mt-2 flex gap-2">{children}</div>}
		</article>
	)
}

function MessageItem({ message }: { message: Message }) {
	return (
		<Sent label={`Message: ${message.subject}`} title={message.subject} from={message.from.startsWith("r/") ? message.from : `u/${message.from}`} at={message.at} body={message.body}>
			{message.conversationId && (
				<PillButton onClick={() => void answer(message).catch(() => {})}>
					<Reply className="mr-1.5 size-4" /> Reply
				</PillButton>
			)}
		</Sent>
	)
}

/** A notification the app sent, as it would arrive, and said so where Reddit wouldn't have delivered it. */
function NotificationItem({ s, notification, onLeave }: { s: Shell; notification: Notified; onLeave(): void }) {
	const opens = openedAt(s, notification.link)
	return (
		<Sent label={`Notification: ${notification.title}`} title={notification.title} from={notification.undelivered ? `Notification, not delivered: ${notification.undelivered}` : notification.optedIn ? "Notification" : "Notification, not delivered: they hadn't opted in"} at={notification.at} body={notification.body}>
			{opens && (
				<PillButton
					onClick={() => {
						onLeave()
						go(opens)
					}}
				>
					<ArrowRight className="mr-1.5 size-4" /> Open
				</PillButton>
			)}
		</Sent>
	)
}
