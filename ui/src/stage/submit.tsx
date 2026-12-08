import { ChevronDown, Link as LinkIcon, Tag, X } from "lucide-react"
import { type FormEvent, useState } from "react"
import { go, loadState } from "@/actions"
import { act } from "@/emu"
import { Menu } from "@/overlay/menu"
import { get, viewerUser, type Shell } from "@/store"
import { SubredditIcon } from "./subreddit"

/**
 * Create Post, a page of its own as on Reddit: the subreddit, a title, flair, a link where one's added, and the
 * text. Posting it sends the app onPostSubmit and onPostCreate, and goes to the post, as Reddit does.
 */
export function Submit({ s }: { s: Shell }) {
	const data = s.data!
	const me = viewerUser(s)
	const [title, setTitle] = useState("")
	const [linking, setLinking] = useState(false)
	const [flair, setFlair] = useState<string>()
	const [sending, setSending] = useState(false)
	const sub = data.subreddit.name
	if (!me) return <p className="empty is-page">Log in to post to r/{sub}.</p>
	if (data.banned.includes(me.id)) return <p className="empty is-page">u/{me.name} is banned from r/{sub}, and can't post there.</p>
	const templates = data.postFlair.filter((template) => !template.modOnly || me.moderator)
	const chosen = templates.find((template) => template.id === flair)
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		const form = new FormData(event.currentTarget)
		setSending(true)
		try {
			const { id } = await act("post", { title, text: linking ? "" : String(form.get("text") ?? ""), link: linking ? String(form.get("link") ?? "") : "", ...(flair ? { flairTemplateId: flair } : {}) })
			await loadState()
			const post = get().data?.posts.find((one) => one.id === id)
			if (post) go(post.permalink)
		} catch {
			// Said in a toast. What was written stays, to be put right.
			setSending(false)
		}
	}
	return (
		<form className="submit" aria-label="Create post" onSubmit={(event) => void submit(event)}>
			<h1 className="submit-title">Create post</h1>
			<div className="submit-where">
				<SubredditIcon name={sub} className="is-small" />
				r/{sub}
			</div>
			<label className="submit-field">
				<span className="sr-only">Title</span>
				<input name="title" placeholder="Title*" maxLength={300} required value={title} onChange={(event) => setTitle(event.target.value)} />
				<span className="submit-count">{title.length}/300</span>
			</label>
			<div className="submit-flair">
				{chosen && (
					<span className="chip is-flair">
						{chosen.text}
						<button type="button" aria-label="Remove flair" onClick={() => setFlair(undefined)}>
							<X />
						</button>
					</span>
				)}
				{templates.length > 0 && (
					<Menu
						align="start"
						trigger={
							<button type="button" className="rd-button is-bordered is-small">
								<Tag /> {chosen ? "Change flair" : "Add flair and tags"} <ChevronDown />
							</button>
						}
						entries={() => templates.map((template) => ({ label: template.text, chosen: template.id === flair, run: () => setFlair(template.id) }))}
					/>
				)}
			</div>
			{linking ? (
				<label className="submit-field">
					<span className="sr-only">Link</span>
					<input name="link" type="url" placeholder="Link URL*" required autoFocus />
					<button type="button" className="submit-clear" aria-label="Remove link" onClick={() => setLinking(false)}>
						<X />
					</button>
				</label>
			) : (
				<div className="submit-media">
					<span>Links (optional)</span>
					<button type="button" className="rd-button is-grey is-small" onClick={() => setLinking(true)}>
						<LinkIcon /> Add link
					</button>
				</div>
			)}
			{!linking && <textarea className="submit-body" name="text" aria-label="Body text" placeholder="Body text (optional)" rows={6} />}
			<div className="submit-buttons">
				<button type="submit" className="rd-button is-blue" disabled={!title.trim() || sending}>
					Post
				</button>
			</div>
		</form>
	)
}
