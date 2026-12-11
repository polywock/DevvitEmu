import { useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { frames } from "@/frames"
import { cn } from "@/lib/utils"
import { onPhone, useShell, type Shell } from "@/store"

/** How tall a phone's keyboard is for how wide: Gboard's, with its row of tools, on a Pixel 7 in Reddit's app. */
export const TALL = 336 / 411

/** Each row's keys, by how wide each is: 1 is a letter's. */
const ROWS = [Array<number>(10).fill(1), Array<number>(9).fill(1), [1.5, ...Array<number>(7).fill(1), 1.5], [2.5, 5, 2.5]]

/**
 * The page a field is being typed into, where the keyboard's switched on and that page is in the feed or in the
 * expanded view, as asked: the keyboard comes up over that page and no other.
 */
function typingIn(s: Shell, mode: "inline" | "expanded"): HTMLIFrameElement | undefined {
	const frame = s.typing?.frame
	return s.keyboard && frame?.isConnected && frames.get(frame)?.mode === mode ? frame : undefined
}

/**
 * The shape of a phone's keyboard, which types nothing: what an app's page looks like with one over it is what's
 * wanted. A press on it doesn't take focus from the field, as a press on a keyboard doesn't.
 */
function Keyboard({ className, style }: { className?: string; style?: CSSProperties }) {
	return (
		<div className={cn("keyboard", className)} style={style} aria-hidden="true" onPointerDown={(event) => event.preventDefault()}>
			{ROWS.map((row, index) => (
				<div className="keyboard-row" key={index}>
					{row.map((wide, key) => (
						<span className="key" key={key} style={{ flexGrow: wide }} />
					))}
				</div>
			))}
		</div>
	)
}

/**
 * Whether the expanded view has the keyboard up, at its foot, which makes its page shorter: on the phone, and in the
 * window at Reddit's phone size.
 */
export function expandedTyping(s: Shell, device: string): boolean {
	return (device === "phone" || device === "mobile") && Boolean(typingIn(s, "expanded"))
}

/** At the foot of the expanded view, whose page is made shorter by it, as a phone's browser is. */
export function ExpandedKeyboard({ phone }: { phone?: boolean }) {
	return <Keyboard className={phone ? "is-phone" : "is-expanded"} />
}

/** Where what the stage shows ends, inside the phone's body around it. */
const screenBottom = (stage: HTMLElement) => stage.getBoundingClientRect().top + stage.clientTop + stage.clientHeight

/**
 * At the foot of the feed at a phone's width, where nothing's expanded, over whatever's there. The feed stays where it
 * is, as in Reddit's app on Android's emulator, and so does the post's box, but the page in it may slide up, to bring
 * the field being typed into to the middle of what Android's WebView takes to be seen of it. How much it takes to be
 * seen was measured, and isn't the part above the keyboard: it's the box made shorter by the keyboard's height less
 * twice what's under the box, so a box well clear of the foot of the screen doesn't slide at all, and one reaching it
 * slides as far as the page goes, which can leave the field under the keyboard.
 */
export function FeedKeyboard({ stage }: { stage: HTMLElement | null }) {
	const s = useShell()
	const frame = onPhone(s) && !s.expanded ? typingIn(s, "inline") : undefined
	const [place, setPlace] = useState<{ left: number; width: number; bottom: number }>()
	useLayoutEffect(() => {
		if (!frame || !stage) return
		const measure = () => {
			const column = stage.querySelector("#column")!.getBoundingClientRect()
			setPlace({ left: column.left, width: column.width, bottom: innerHeight - screenBottom(stage) })
		}
		measure()
		const watch = new ResizeObserver(measure)
		watch.observe(stage)
		return () => watch.disconnect()
	}, [frame, stage])
	const typing = s.typing
	useLayoutEffect(() => {
		if (!frame || !place || !stage || !typing) return
		const slide = () => {
			const box = frame.parentElement!.getBoundingClientRect()
			const top = box.top + frame.parentElement!.clientTop
			const tall = frame.offsetHeight
			const under = screenBottom(stage) - (top + tall)
			const seen = tall - Math.min(tall, Math.max(0, place.width * TALL - 2 * under))
			const field = typing.bottom - typing.top
			const by = typing.bottom <= seen ? 0 : Math.round(Math.min(tall - seen, Math.max(0, typing.top + field / 2 - seen / 2)))
			frame.style.transform = by ? `translateY(${-by}px)` : ""
		}
		slide()
		stage.addEventListener("scroll", slide, { passive: true })
		return () => {
			stage.removeEventListener("scroll", slide)
			frame.style.transform = ""
		}
	}, [frame, place, stage, typing])
	if (!frame || !place) return null
	return <Keyboard className="is-feed" style={{ left: place.left, width: place.width, bottom: place.bottom }} />
}

/**
 * The feed at a phone's width moved to bring a field into sight, the first time one in a post's page takes focus, as
 * in Reddit's app on Android's emulator: a field whose top is off the top of the screen, down to just under it. One
 * low on the screen isn't, even under the keyboard. Again in the same page it doesn't move, until a field in another
 * page has had focus or the feed was left. A button pressed first doesn't count. It's the field being typed into,
 * whether or not the keyboard's switched on, since it's Android's focus that does it and not the keyboard.
 */
export function useFieldBroughtIntoSight(stage: HTMLElement | null) {
	const s = useShell()
	const last = useRef<HTMLIFrameElement>(undefined)
	const phone = onPhone(s)
	const where = `${s.views.at(-1)?.key}:${Boolean(s.expanded)}:${phone}`
	const was = useRef(where)
	if (was.current !== where) {
		was.current = where
		last.current = undefined
	}
	const typing = s.typing
	useLayoutEffect(() => {
		if (!typing || !stage || !phone || s.expanded || typing.frame === last.current) return
		last.current = typing.frame
		if (frames.get(typing.frame)?.mode !== "inline") return
		const box = typing.frame.parentElement!.getBoundingClientRect()
		const at = box.top + typing.frame.parentElement!.clientTop
		const top = stage.getBoundingClientRect().top + stage.clientTop
		const by = at + typing.top - top
		if (by <= -1) stage.scrollBy({ top: by, behavior: "smooth" })
	}, [typing, stage, phone, s.expanded])
}
