import { Cake, Check, Shield, StickyNote, X } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { approve, moderatorItems, remove, userItems } from "@/actions"
import { StandardTooltip } from "@/components/standard-tooltip"
import { cn } from "@/lib/utils"
import { Menu } from "@/overlay/menu"
import { giveRemovalReason } from "@/overlay/removal"
import { ago, emuNow, useShell, viewerUser } from "@/store"
import type { Comment, Post } from "@/types"

/** An app's own account, as Reddit marks one right after its name: "App", in plain words. */
export function AppBadge() {
	return <span className="badge-app">App</span>
}

/**
 * How something is marked by whoever wrote it, as Reddit writes it right after their name: a moderator's in green,
 * and Reddit's own, an admin's, in red.
 */
export function Distinguished({ how }: { how: string }) {
	if (!how) return null
	return how === "admin" ? <span className="badge-admin">ADMIN</span> : <span className="badge-mod">MOD</span>
}

/**
 * Whoever wrote something, by their name alone, as Reddit gives it in a subreddit. Their name opens what can be done
 * about them, where there's anything. The app's own account is marked as one, as Reddit marks it.
 */
export function Author({ id, name, prefixed, avatar }: { id: string; name: string; /** Said as `u/name`, as a post in a subreddit's feed has it. A comment has the name alone. */ prefixed?: boolean; /** Their picture before their name, as the avatar's class: it opens the same menu, as it does on Reddit. */ avatar?: string }) {
	const shown = prefixed ? `u/${name}` : name
	// Drawn again when who's viewing or who's banned changes, since what's in the menu follows from both.
	const { data } = useShell()
	const app = data?.appUser === name && <AppBadge />
	return (
		<>
			<Menu
				align="start"
				trigger={
					<button type="button" className={cn("author", avatar !== undefined && "has-avatar")}>
						{avatar !== undefined && <Avatar name={name} className={avatar} />}
						{shown}
					</button>
				}
				card={() => <UserCard id={id} name={name} />}
				entries={() => userItems(id, name)}
			/>
			{app}
			<NotesMark name={name} />
		</>
	)
}

/** The labels a note can have, as Reddit names them. */
const NOTE_LABELS: Record<string, string> = {
	HELPFUL_USER: "Helpful",
	SOLID_CONTRIBUTOR: "Good Contributor",
	SPAM_WATCH: "Spam Watch",
	SPAM_WARNING: "Spam Warning",
	ABUSE_WARNING: "Abuse Warning",
	BAN: "Ban",
	PERMA_BAN: "Permanent Ban",
	BOT_BAN: "Bot Ban",
}
const labelOf = (label: string | undefined): string => (label ? (NOTE_LABELS[label] ?? label) : "Note")

/**
 * The notes moderators keep about someone, marked beside their name, for a moderator: one mark whatever the notes
 * are, which says the newest when the pointer rests on it, and opens every note. They're the app's to write, with `addModNote`, and here to read.
 */
function NotesMark({ name }: { name: string }) {
	const s = useShell()
	const me = viewerUser(s)
	const notes = (s.data?.moderation.notes ?? []).filter((note) => note.type === "NOTE" && note.user === name)
	if (!me?.moderator || !notes.length) return null
	return (
		<Menu
			align="start"
			tip={`${labelOf(notes[0]!.label)}: ${notes[0]!.note}`}
			trigger={
				<button type="button" className="note-mark" aria-label={`Mod notes about u/${name}`}>
					<StickyNote />
				</button>
			}
			card={() => (
				<div className="note-card">
					{notes.map((note) => {
						return (
							<article key={note.id}>
								<div className="note-label">{labelOf(note.label)}</div>
								<p>{note.note}</p>
								<span className="note-by">
									{note.by} • {new Date(note.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
								</span>
							</article>
						)
					})}
				</div>
			)}
			entries={() => []}
		/>
	)
}

/**
 * Who someone is, as Reddit's card says when their name is pointed at: their avatar, their name, when they joined
 * and their karma, and for a moderator whether they're banned or muted here. What can be done about them is under it.
 */
function UserCard({ id, name }: { id: string; name: string }) {
	const { data } = useShell()
	const user = data?.users.find((one) => one.id === id)
	const joined = user && new Date(user.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
	const days = user && Math.floor((emuNow() - user.createdAt) / 86_400_000)
	const karma = user && [user.profile.linkKarma ?? 1, user.profile.commentKarma ?? 1]
	const standing = [data?.banned.includes(id) && "Banned", data?.muted.includes(id) && "Muted"].filter(Boolean).join(" · ")
	return (
		<div className="user-card">
			<div className="user-card-who">
				<Avatar name={name} className="is-large" />
				<div>
					<strong>{user?.profile.displayName ?? name}</strong>
					<span>u/{name}</span>
					{joined && (
						<span>
							<Cake /> {joined} · {days} {days === 1 ? "day" : "days"} old
						</span>
					)}
				</div>
			</div>
			{karma && (
				<div className="user-card-karma">
					<span>
						<strong>{karma[0]!.toLocaleString()}</strong>Post karma
					</span>
					<span>
						<strong>{karma[1]!.toLocaleString()}</strong>Comment karma
					</span>
				</div>
			)}
			{standing && <span className="user-card-standing">{standing} here</span>}
		</div>
	)
}

/** A moderator's hand on a post or a comment, as Reddit lays it out: approve, remove, and the rest behind the shield. */
export function ModActions({ thing }: { thing: Post | Comment }) {
	if (thing.removedBy) return <Decided thing={thing} removed />
	if (thing.approvedBy) return <Decided thing={thing} removed={false} />
	// Nothing decided yet, AutoModerator holding it included: neither is pressed, as on Reddit.
	return (
		<span className="mod-actions">
			<StandardTooltip text={thing.filtered ? "Approve: put it up" : "Approve"}>
				<button type="button" className="icon-button is-filled" aria-label="Approve" onClick={() => approve(thing)}>
					<Check />
				</button>
			</StandardTooltip>
			<StandardTooltip text="Remove">
				<button type="button" className="icon-button is-filled" aria-label="Remove" onClick={() => remove(thing)}>
					<X />
				</button>
			</StandardTooltip>
			<Menu
				tip="Moderator actions"
				trigger={
					<button type="button" className="icon-button" aria-label="Moderator actions">
						<Shield />
					</button>
				}
				entries={() => moderatorItems(thing)}
			/>
		</span>
	)
}

/**
 * What a moderator decided about something, as Reddit shows it to moderators: who removed it, marked red, and why or
 * a way to say why, or who approved it, marked green, and when. With little room, only who, and the rest in the
 * tooltip and behind the shield.
 */
function Decided({ thing, removed }: { thing: Post | Comment; removed: boolean }) {
	const by = (removed ? thing.removedBy : thing.approvedBy)!
	const when = ago((removed ? thing.removedAt : thing.approvedAt) ?? emuNow())
	const what = removed ? "Removed" : "Approved"
	return (
		<span className="mod-actions">
			<StandardTooltip text={`${what} by u/${by} ${when}${removed && thing.removalReason ? `: ${thing.removalReason}` : ""}`}>
				<Avatar name={by} className={cn("decided-by", removed ? "is-removed" : "is-approved")} aria-label={`${what} by u/${by}`}>
					{removed ? <X className="decided-mark" aria-hidden="true" /> : <Check className="decided-mark" aria-hidden="true" />}
				</Avatar>
			</StandardTooltip>
			{removed && !thing.removalReason ? (
				<button type="button" className="removed-add" onClick={() => giveRemovalReason(thing)}>
					Add removal reason
				</button>
			) : (
				<span className="decided-said">
					<span>
						{what} {when}
					</span>
					{removed && <span>{thing.removalReason}</span>}
				</span>
			)}
			<Menu
				tip="Moderator actions"
				trigger={
					<button type="button" className="icon-button" aria-label="Moderator actions">
						<Shield />
					</button>
				}
				entries={() => moderatorItems(thing)}
			/>
		</span>
	)
}
