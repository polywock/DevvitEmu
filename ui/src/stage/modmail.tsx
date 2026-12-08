import { Archive, ArchiveRestore, Cake, Gavel, VolumeX } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { type FormEvent, useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { act } from "@/emu"
import { readFields } from "@/lib/fields"
import { cn } from "@/lib/utils"
import { ago, emuNow, useShell, viewerUser } from "@/store"
import type { FormField, ModmailConversation, User } from "@/types"
import { Distinguished } from "./people"

const STATES: Record<ModmailConversation["state"], string> = { new: "New", inprogress: "In progress", archived: "Archived" }

/** Modmail's folders, as Reddit has them on the left, each a question about a conversation, as the app's `getConversations` asks it. */
const FOLDERS: { name: string; holds: (one: ModmailConversation) => boolean }[] = [
	{ name: "Inbox", holds: (one) => one.type !== "internal" && !one.auto && one.state !== "archived" },
	{ name: "New", holds: (one) => one.type !== "internal" && !one.auto && one.state === "new" },
	{ name: "In Progress", holds: (one) => one.type !== "internal" && one.state === "inprogress" },
	{ name: "Archived", holds: (one) => one.type !== "internal" && one.state === "archived" },
	{ name: "Mod Discussions", holds: (one) => one.type === "internal" },
	{ name: "Notifications", holds: (one) => one.auto },
]

/**
 * Mod Mail, for a moderator, laid out as Reddit's is: its folders, the conversations in the one that's open, and
 * the conversation that's open beside them, with what's known of whoever wrote in. What's written here is sent to
 * the app's onModMail.
 */
export function Modmail() {
	const s = useShell()
	const data = s.data!
	const [folder, setFolder] = useState("Inbox")
	const [open, setOpen] = useState<string>()
	const holds = FOLDERS.find((one) => one.name === folder)!.holds
	const shown = data.modmail.filter(holds)
	const conversation = data.modmail.find((one) => one.id === open)
	const me = viewerUser(s)!
	return (
		<div className="modmail">
			<nav className="modmail-folders" aria-label="Modmail folders">
				{FOLDERS.map((one) => (
					<button key={one.name} type="button" className="mod-nav-item" aria-current={one.name === folder ? "page" : undefined} onClick={() => setFolder(one.name)}>
						{one.name}
						<span className="modmail-count">{data.modmail.filter(one.holds).length || ""}</span>
					</button>
				))}
			</nav>
			<div className="modmail-list" role="list" aria-label="Conversations">
				{shown.length ? (
					shown.map((one) => (
						<button key={one.id} type="button" role="listitem" className="modmail-item" aria-current={one.id === open ? "true" : undefined} onClick={() => setOpen(one.id)}>
							<span className="modmail-item-who">
								{one.type === "internal" ? "Mod discussion" : one.auto ? "Notification" : one.participant ? `u/${one.participant.name}` : `r/${data.subreddit.name}`}
								<span>{ago(one.updatedAt)}</span>
							</span>
							<strong>{one.subject}</strong>
							<span className="modmail-item-last">{one.messages.at(-1)?.body}</span>
						</button>
					))
				) : (
					<p className="modmail-empty">Nothing in {folder}.</p>
				)}
			</div>
			<div className="modmail-open">{conversation ? <Thread key={conversation.id} conversation={conversation} me={me} /> : <p className="modmail-empty">Pick a conversation to read it.</p>}</div>
		</div>
	)
}

const ANSWER: FormField[] = [
	{ type: "paragraph", name: "body" },
	{ type: "boolean", name: "internal" },
]

/** One conversation, every message in it, a way to answer, and what's known of whoever it's with. */
function Thread({ conversation, me }: { conversation: ModmailConversation; me: User }) {
	const data = useShell().data!
	const canNote = conversation.type === "sr_user"
	// Made anew once it's sent, which empties it, the checkbox included.
	const [sent, setSent] = useState(0)
	const send = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		const values = readFields(event.currentTarget, ANSWER)
		await act("modmailReply", { conversationId: conversation.id, body: String(values.body ?? ""), internal: Boolean(values.internal) })
		setSent(sent + 1)
	}
	const who = conversation.participant && data.users.find((user) => user.id === conversation.participant!.id)
	return (
		<div className="modmail-thread">
			<div className="modmail-head">
				<div>
					<h2>{conversation.subject}</h2>
					<span className="modmail-state">
						{conversation.type === "internal" ? "Among the moderators" : conversation.participant ? `With u/${conversation.participant.name}` : `From r/${data.subreddit.name}`} · {STATES[conversation.state]}
						{conversation.highlighted ? " · highlighted" : ""}
					</span>
				</div>
				{conversation.type !== "internal" && (
					<button type="button" className="mod-button is-filled" onClick={() => void act("modmailArchive", { conversationId: conversation.id, archived: conversation.state !== "archived" })}>
						{conversation.state === "archived" ? <ArchiveRestore /> : <Archive />} {conversation.state === "archived" ? "Unarchive" : "Archive"}
					</button>
				)}
			</div>
			<div className="modmail-body">
				<div className="modmail-messages" role="list" aria-label="Messages">
					{conversation.messages.map((message) => (
						<article key={message.id} role="listitem" className={cn("modmail-message", message.internal && "is-note", message.byModerator && "is-mod")}>
							<div className="modmail-message-head">
								<strong>u/{message.author}</strong>
								{message.byModerator && <Distinguished how="moderator" />}
								{message.internal && <span className="chip">moderators only</span>}
								<span>{ago(message.at)}</span>
							</div>
							{/* As it was written, line for line. */}
							<p>{message.body}</p>
						</article>
					))}
					<form key={sent} aria-label="Answer" onSubmit={(event) => void send(event).catch(() => {})} className="modmail-answer">
						<textarea name="body" aria-label="Answer" placeholder={`Answer as u/${me.name}`} rows={3} required />
						<div className="modmail-answer-row">
							{canNote && (
								<label>
									{/* Base UI's checkbox puts a hidden one in the form, with the name, for readFields to read. */}
									<Checkbox name="internal" />
									Only for moderators
								</label>
							)}
							<span className="flex-1" />
							<button type="submit" className="rd-button is-blue is-small">
								Send
							</button>
						</div>
					</form>
				</div>
				{who && <Participant user={who} />}
			</div>
		</div>
	)
}

/** What's known of whoever wrote in, as Reddit shows it beside a conversation: who they are, how old, and how they stand here. */
function Participant({ user }: { user: User }) {
	const data = useShell().data!
	const days = Math.floor((emuNow() - user.createdAt) / 86_400_000)
	const banned = data.banned.includes(user.id)
	const muted = data.muted.includes(user.id)
	const karma = (user.profile.linkKarma ?? 1) + (user.profile.commentKarma ?? 1)
	return (
		<aside className="modmail-who" aria-label={`About u/${user.name}`}>
			<Avatar name={user.name} className="is-large" />
			<strong>u/{user.name}</strong>
			<span>
				<Cake /> {days} {days === 1 ? "day" : "days"} old · {karma} karma
			</span>
			{(banned || muted) && <span className="is-removed">{[banned && "Banned", muted && "Muted"].filter(Boolean).join(" · ")}</span>}
			<div className="modmail-who-buttons">
				<button type="button" className="mod-button is-filled" onClick={() => void act(banned ? "unban" : "ban", { targetUserId: user.id })}>
					<Gavel /> {banned ? "Unban" : "Ban"}
				</button>
				<button type="button" className="mod-button is-filled" onClick={() => void act(muted ? "unmute" : "mute", { targetUserId: user.id })}>
					<VolumeX /> {muted ? "Unmute" : "Mute"}
				</button>
			</div>
		</aside>
	)
}
