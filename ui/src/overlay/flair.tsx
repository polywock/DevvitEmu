import { Search } from "lucide-react"
import { useState } from "react"
import { closeDialog, showContent } from "@/actions"
import { Button } from "@/components/ui/button"
import { act } from "@/emu"
import { get, viewerUser } from "@/store"
import { FlairChip } from "@/stage/post"
import type { Post } from "@/types"

/** Picks a post's flair from the subreddit's, as Reddit's dialog does: a search, a choice of one, and Apply. */
function FlairPicker({ post }: { post: Post }) {
	const me = viewerUser()
	const templates = (get().data?.postFlair ?? []).filter((template) => !template.modOnly || me?.moderator)
	const had = templates.find((template) => template.text === post.flair?.text)?.id ?? ""
	const [chosen, choose] = useState(had)
	const [looking, look] = useState("")
	const shown = templates.filter((template) => template.text.toLowerCase().includes(looking.trim().toLowerCase()))
	const apply = async () => {
		await act("postFlair", { postId: post.id, ...(chosen ? { flairTemplateId: chosen } : {}) })
		closeDialog()
	}
	return (
		<div className="flair-picker">
			<label className="flair-search">
				<Search />
				<input aria-label="Search flair" placeholder="Search" value={looking} onChange={(event) => look(event.target.value)} autoFocus />
			</label>
			<div role="radiogroup" aria-label="Post flair" className="flair-choices">
				{[{ id: "", text: "No flair" }, ...shown].map((template) => (
					<label key={template.id} className="flair-choice">
						<input type="radio" name="flair" value={template.id} checked={chosen === template.id} onChange={() => choose(template.id)} />
						{"backgroundColor" in template ? <FlairChip flair={{ ...template, cssClass: "" }} title="Post flair" /> : template.text}
					</label>
				))}
				{!shown.length && looking && <p className="flair-none">No flair matches “{looking}”.</p>}
			</div>
			<div className="flex justify-end gap-2">
				<Button variant="secondary" className="rounded-full px-4" onClick={closeDialog}>
					Cancel
				</Button>
				<Button className="rounded-full px-4" disabled={chosen === had} onClick={() => void apply()}>
					Apply
				</Button>
			</div>
		</div>
	)
}

/** Opens Reddit's dialog for a post's flair. The app hears of the change in onPostFlairUpdate. */
export function pickPostFlair(post: Post) {
	showContent("Select post flair", <FlairPicker post={post} />)
}
