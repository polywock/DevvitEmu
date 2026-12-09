import { useState } from "react"
import { closeDialog, showContent } from "@/actions"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { act } from "@/emu"
import { get, viewerUser } from "@/store"
import type { Comment, PlatformRules, Post } from "@/types"

/** Reddit's own removal reason, which it offers whether the subreddit has any of its own or not. */
const PLATFORM_RULES: { id: PlatformRules; title: string; message: string } = { id: "breaking-platform-rules", title: "Breaking platform rules", message: "" }

type Notify = "comment" | "modmail" | "none"
type As = "team" | "moderator"

/** A row of choices, one pressed at a time, as Reddit's pills are. */
function Pills<T extends string>({ label, choices, chosen, choose }: { label: string; choices: [T, string][]; chosen: T; choose: (one: T) => void }) {
	return (
		<fieldset className="removal-pills">
			<legend>{label}</legend>
			<div role="group" aria-label={label}>
				{choices.map(([value, text]) => (
					<Button key={value} type="button" variant={chosen === value ? "default" : "secondary"} size="sm" className="rounded-full px-3" aria-pressed={chosen === value} onClick={() => choose(value)}>
						{text}
					</Button>
				))}
			</div>
		</fieldset>
	)
}

function RemovalForm({ thing }: { thing: Post | Comment }) {
	const data = get().data!
	const own = data.removalReasons
	const reasons = [PLATFORM_RULES, ...own]
	const me = viewerUser()
	const [reasonId, setReasonId] = useState("")
	const [message, setMessage] = useState("")
	const [notify, setNotify] = useState<Notify>("comment")
	const [as, setAs] = useState<As>("team")
	const [note, setNote] = useState("")
	const [lock, setLock] = useState(true)
	const ready = Boolean(reasonId) && (notify === "none" || message.trim() !== "")
	const send = async () => {
		if (!ready) return
		await act("removalReason", { targetId: thing.id, reasonId, message, notify, as, ...(note.trim() ? { note } : {}), lock: notify === "comment" && lock })
		closeDialog()
	}
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={(event) => {
				event.preventDefault()
				void send()
			}}
		>
			<NativeSelect
				aria-label="Removal reason"
				className="w-full"
				value={reasonId}
				onChange={(event) => {
					setReasonId(event.target.value)
					// Choosing a reason writes its message in, as Reddit's does, to be changed or kept.
					setMessage(reasons.find((one) => one.id === event.target.value)?.message ?? "")
				}}
			>
				<NativeSelectOption value="" disabled>
					Select a removal reason
				</NativeSelectOption>
				{reasons.map((reason) => (
					<NativeSelectOption key={reason.id} value={reason.id}>
						{reason.title}
					</NativeSelectOption>
				))}
				{/* As Reddit's list says so, under its own. The app adds a subreddit's with addSubredditRemovalReason. */}
				{!own.length && (
					<NativeSelectOption value="none" disabled>
						r/{data.subreddit.name} has no removal reasons of its own yet
					</NativeSelectOption>
				)}
			</NativeSelect>
			<Textarea aria-label="Message to the user" placeholder={notify === "none" ? "Message to the user, which won't be sent" : "Message to the user"} value={message} onChange={(event) => setMessage(event.target.value)} className="min-h-28" />
			<Pills<Notify>
				label="Notify user via"
				choices={[
					["comment", "Comment"],
					["modmail", "Mod Mail"],
					["none", "Don't Notify"],
				]}
				chosen={notify}
				choose={setNotify}
			/>
			{notify !== "none" && (
				<Pills<As>
					label="Send message as"
					choices={[
						["team", "Mod Team"],
						["moderator", `u/${me?.name ?? "you"}`],
					]}
					chosen={as}
					choose={setAs}
				/>
			)}
			<Input aria-label="Mod note" placeholder="Mod note (optional)" value={note} onChange={(event) => setNote(event.target.value)} />
			<div className="flex items-center gap-2">
				{notify === "comment" && (
					// The comment the message is sent as, which nobody can answer once it's locked.
					<label className="flex flex-1 items-center gap-2 text-sm">
						<Checkbox checked={lock} onCheckedChange={(checked) => setLock(checked === true)} aria-label="Lock Thread" />
						Lock Thread
					</label>
				)}
				<div className="ml-auto flex gap-2">
					<Button type="button" variant="ghost" onClick={closeDialog}>
						Cancel
					</Button>
					<Button type="submit" disabled={!ready}>
						Submit
					</Button>
				</div>
			</div>
		</form>
	)
}

/** Asks why something removed was removed, and how to tell whoever wrote it, as Reddit's "Add removal reason" does. */
export function giveRemovalReason(thing: Post | Comment) {
	showContent("Give a removal reason", <RemovalForm thing={thing} />, { description: "The reason goes on it, and a note about it on whoever wrote it, in the mod log." })
}
