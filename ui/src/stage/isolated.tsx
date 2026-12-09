import { useEffect, useLayoutEffect, useRef } from "react"
import { dropFrames, mountFrame } from "@/frames"
import { useShell } from "@/store"

/**
 * A post's page alone, filling the window, as an address with `?expanded=isolated` asks: nothing of Reddit around it,
 * for a look at the page itself, and the shell still answering what the page asks of Reddit. It's shown as expanded,
 * since it has the whole window. As in the feed, React draws the box and frames.ts puts the page in it.
 */
export function Isolated({ postId }: { postId: string }) {
	const { data, theme } = useShell()
	const post = data?.posts.find((one) => one.id === postId)
	const holder = useRef<HTMLDivElement>(null)
	const found = Boolean(post)
	useLayoutEffect(() => {
		const box = holder.current
		if (!box || !found) return
		void mountFrame(box, postId, "expanded")
		return () => dropFrames(box)
	}, [postId, found])
	const title = post?.title
	useEffect(() => {
		if (title) document.title = `${title} · devvit-emu`
	}, [title])
	if (!data) return <div className="frame-wait">Loading…</div>
	if (!post) return <div className="frame-wait">There's no post {postId} on r/{data.subreddit.name}.</div>
	return <div ref={holder} className="isolated" style={{ background: (theme === "dark" ? post.background.dark : post.background.light) || undefined }} />
}
