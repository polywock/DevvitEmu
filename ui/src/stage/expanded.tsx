import { Moon, Sun, X } from "lucide-react"
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { toggleTheme } from "@/actions"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Button } from "@/components/ui/button"
import { closeExpanded, fillExpanded } from "@/frames"
import { cn } from "@/lib/utils"
import { saved } from "@/saved"
import { parseRoute, useShell, type Expanded } from "@/store"
import { ExpandedKeyboard, expandedTyping, TALL } from "./keyboard"

/** The sizes the expanded view offers. The first two are Reddit's own; Custom is dragged to whatever's wanted. */
const DEVICES = ["mobile", "desktop", "fullscreen", "custom"] as const
type Device = (typeof DEVICES)[number]
const CUSTOM_SMALLEST = { width: 200, height: 160 }
type Axis = "x" | "y" | "xy"

/**
 * On a post's own page, its address says how it's open, `?expanded=` and the size, so that it can be kept and opened
 * the same way again. A Custom size can't be said, and nor can closed: both leave it out. The feed's address says
 * nothing of the view, and an address that has gone on elsewhere is left alone.
 */
function addressSays(postId: string, device: Device | undefined) {
	const here = parseRoute()
	if (here.name !== "post" || here.id !== postId || here.expanded === "isolated") return
	const address = new URL(location.href)
	if (device && device !== "custom") address.searchParams.set("expanded", device)
	else address.searchParams.delete("expanded")
	if (address.href !== location.href) history.replaceState(history.state, "", address)
}

/**
 * The expanded view, as Reddit shows it: a title bar with a close button, and the size picker app owners get. This
 * draws the view and its sizes. The page inside is frames.ts's: the box for it is drawn empty, and filled there.
 */
export function ExpandedView({ expanded }: { expanded: Expanded }) {
	const s = useShell()
	const { theme, data } = s
	// What's behind the page until it has loaded, as in the feed.
	const post = data?.posts.find((one) => one.id === expanded.postId)
	const background = theme === "dark" ? post?.background.dark : post?.background.light
	const box = useRef<HTMLDivElement>(null)
	const holder = useRef<HTMLDivElement>(null)
	const [device, setDevice] = useState<Device>(() => {
		if (expanded.device) return expanded.device
		const last = saved.get("device", "mobile") as Device
		return DEVICES.includes(last) ? last : "mobile"
	})
	// A Custom size, in pixels. The others are the stylesheet's.
	const [custom, setCustom] = useState<{ width: number; height: number }>()
	const [size, setSize] = useState<{ width: number; height: number }>()
	// What the page has to work with, which the keyboard takes its height from.
	const typing = expandedTyping(s, device)
	const sizeSaid = size && `${size.width} × ${size.height - (typing ? Math.round(size.width * TALL) : 0)}`
	const [resizing, setResizing] = useState(false)

	/** Gives the page a Custom size, within what this window can show, and remembers it for next time. */
	const fitCustom = (width: number, height: number) => {
		const style = getComputedStyle(box.current!)
		const spare = 32 + parseFloat(style.getPropertyValue("--grip"))
		const fit = (wanted: number, smallest: number, largest: number) => Math.round(Math.max(smallest, Math.min(wanted, largest)))
		const w = fit(width, CUSTOM_SMALLEST.width, innerWidth - spare)
		const tall = fit(height, CUSTOM_SMALLEST.height, innerHeight - spare - parseFloat(style.getPropertyValue("--expanded-bar")))
		setCustom({ width: w, height: tall })
		saved.set("custom", `${w}x${tall}`)
	}
	const choose = (name: Device) => {
		const showing = holder.current!.getBoundingClientRect()
		setDevice(name)
		saved.set("device", name)
		if (name !== "custom") return setCustom(undefined)
		// Custom starts from the size dragged to last time, or else from the size that was just showing. When the view
		// has only now opened, nothing was: start from Reddit's phone size.
		const [width, height] = saved.get("custom", "").split("x").map(Number)
		const shown = showing.width >= CUSTOM_SMALLEST.width && showing.height >= CUSTOM_SMALLEST.height
		fitCustom(width || (shown ? showing.width : 375), height || (shown ? showing.height : 596))
	}

	useEffect(() => addressSays(expanded.postId, device), [expanded.postId, device])
	useEffect(() => () => addressSays(expanded.postId, undefined), [expanded.postId])

	useLayoutEffect(() => {
		const element = holder.current!
		if (device === "custom") {
			const [width, height] = saved.get("custom", "").split("x").map(Number)
			fitCustom(width || 375, height || 596)
		}
		const measure = new ResizeObserver(() => setSize({ width: element.offsetWidth, height: element.offsetHeight }))
		measure.observe(element)
		fillExpanded(element)
		return () => measure.disconnect()
		// Once, when the view opens: what's in it is put there then, and stays through every size.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	const startResize = (event: PointerEvent<HTMLDivElement>, axis: Axis) => {
		event.preventDefault()
		const grip = event.currentTarget
		const start = { x: event.clientX, y: event.clientY, width: holder.current!.offsetWidth, height: holder.current!.offsetHeight }
		const drag = (moved: globalThis.PointerEvent) =>
			// The view stays centred, so its edge follows the pointer when the size grows by twice the distance.
			fitCustom(axis.includes("x") ? start.width + 2 * (moved.clientX - start.x) : start.width, axis.includes("y") ? start.height + 2 * (moved.clientY - start.y) : start.height)
		const stop = () => {
			setResizing(false)
			grip.removeEventListener("pointermove", drag)
			grip.removeEventListener("pointerup", stop)
			grip.removeEventListener("pointercancel", stop)
		}
		// Captured, so the drag carries on while the pointer is over the page.
		grip.setPointerCapture(event.pointerId)
		setResizing(true)
		grip.addEventListener("pointermove", drag)
		grip.addEventListener("pointerup", stop)
		grip.addEventListener("pointercancel", stop)
	}
	const grip = (axis: Axis, mark: string) => (
		<StandardTooltip text="Drag to resize">
			<div className={`grip grip-${axis}`} onPointerDown={(event) => startResize(event, axis)}>
				{mark}
			</div>
		</StandardTooltip>
	)

	return (
		<div className="scrim" onPointerDown={(event) => event.target === event.currentTarget && closeExpanded()}>
			<div className={cn("expanded", resizing && "is-resizing")} role="dialog" aria-modal="true" aria-label={expanded.title} data-device={device} data-keyboard={typing || undefined} ref={box}>
				<div className="expanded-bar">
					<span className="expanded-title">{expanded.title}</span>
					<StandardTooltip text="The size the page has to work with">
						<span className="expanded-size">{sizeSaid}</span>
					</StandardTooltip>
					<StandardTooltip text="Switch between dark and light">
						<Button variant="secondary" size="icon" className="rounded-full" aria-label="Switch between dark and light" onClick={toggleTheme}>
							{theme === "dark" ? <Moon /> : <Sun />}
						</Button>
					</StandardTooltip>
					<StandardTooltip text="Only the app's own developers see this picker on Reddit">
						<select aria-label="Size" value={device} onChange={(event) => choose(event.target.value as Device)}>
							{DEVICES.map((name) => (
								<option key={name} value={name}>
									{name[0]!.toUpperCase() + name.slice(1)}
								</option>
							))}
						</select>
					</StandardTooltip>
					<Button variant="ghost" size="icon-lg" className="rounded-full" aria-label="Close" onClick={closeExpanded}>
						<X className="size-5" />
					</Button>
				</div>
				<div className="expanded-body">
					{/* Drawn empty: the page is put in it by frames.ts. */}
					<div className="expanded-frame" ref={holder} style={{ ...(custom ? { width: custom.width, height: custom.height } : {}), ...(background ? { background } : {}) }} />
					{typing && <ExpandedKeyboard />}
					{grip("x", "⋮")}
					{grip("y", "⋯")}
					{grip("xy", "◢")}
				</div>
			</div>
		</div>
	)
}
