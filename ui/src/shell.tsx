import { PanelBottom, PanelLeft } from "lucide-react"
import { type KeyboardEvent, type PointerEvent, useEffect, useState } from "react"
import { Banner } from "@/banner"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Dock } from "@/dock/dock"
import { cn } from "@/lib/utils"
import { Dialogs } from "@/overlay/dialogs"
import { saved } from "@/saved"
import { ExpandedView } from "@/stage/expanded"
import { Isolated } from "@/stage/isolated"
import { plainTones, Stage } from "@/stage/stage"
import { topRoute, useShell } from "@/store"

const under = matchMedia("(max-width: 860px)")

/**
 * The dock on the left, the stage, where Reddit is, beside it, and a bar between to drag or to move with the arrow
 * keys. Beside the stage the bar sets the dock's width, and under it, in a narrow window, its height. Each is
 * remembered, and so is whether the dock is hidden: then the button that shows it again floats over the stage.
 *
 * Where the window is a phone's screen, the stage is all of it, and the dock is a sheet over its foot, as tall as the
 * dock under the stage was dragged to, opened by a button in the corner and closed again. It starts closed, since the
 * phone is what's wanted, and it's drawn over the stage and doesn't make it shorter: the phone stays the size it is.
 */
function Workspace() {
	const s = useShell()
	// Reddit's own colours, the same whatever the subreddit is dressed in.
	const tones = plainTones(s.theme)
	const [beneath, setBeneath] = useState(under.matches)
	const [hidden, setHidden] = useState(() => saved.get("dock-hidden", "") === "yes")
	const [sheet, setSheet] = useState(false)
	const sheetOnly = s.phoneWindow
	const shut = sheetOnly ? !sheet : hidden
	const hide = (now: boolean) => {
		if (sheetOnly) return setSheet(!now)
		saved.set("dock-hidden", now ? "yes" : "")
		setHidden(now)
	}
	const [size, setSize] = useState(() => ({ width: Number(saved.get("dock-width", "")) || 360, height: Number(saved.get("dock-height", "")) || undefined }))
	useEffect(() => {
		const changed = () => setBeneath(under.matches)
		under.addEventListener("change", changed)
		return () => under.removeEventListener("change", changed)
	}, [])
	const dock = () => document.getElementById("dock")!
	const resize = (to: number) => {
		const rounded = Math.round(Math.max(120, to))
		saved.set(under.matches ? "dock-height" : "dock-width", String(rounded))
		setSize((now) => (under.matches ? { ...now, height: rounded } : { ...now, width: rounded }))
	}
	const startDrag = (event: PointerEvent<HTMLDivElement>) => {
		if (!event.isPrimary) return
		event.preventDefault()
		const splitter = event.currentTarget
		const start = under.matches ? { at: event.clientY, size: dock().offsetHeight } : { at: event.clientX, size: dock().offsetWidth }
		// Dragging toward the stage grows the dock: rightward beside it, and upward under it.
		const drag = (moved: globalThis.PointerEvent) => resize(under.matches ? start.size - (moved.clientY - start.at) : start.size + (moved.clientX - start.at))
		const stop = () => {
			document.body.classList.remove("is-sizing")
			splitter.removeEventListener("pointermove", drag)
			splitter.removeEventListener("pointerup", stop)
			splitter.removeEventListener("pointercancel", stop)
		}
		// Captured, and the pages made deaf to it, so the drag carries on while the pointer is over one of them.
		splitter.setPointerCapture(event.pointerId)
		document.body.classList.add("is-sizing")
		splitter.addEventListener("pointermove", drag)
		splitter.addEventListener("pointerup", stop)
		splitter.addEventListener("pointercancel", stop)
	}
	const onKey = (event: KeyboardEvent) => {
		// Toward the stage grows it, as dragging does.
		const toward: Record<string, number> = under.matches ? { ArrowUp: 1, ArrowDown: -1 } : { ArrowRight: 1, ArrowLeft: -1 }
		const step = (event.shiftKey ? 64 : 16) * (toward[event.key] ?? 0)
		if (!step) return
		event.preventDefault()
		resize((under.matches ? dock().offsetHeight : dock().offsetWidth) + step)
	}
	// Under the stage, or over the foot of a phone's window, as tall as it was last dragged to, within what leaves
	// room for the stage.
	const tall = (otherwise: string, room: string) => `clamp(140px, ${size.height ? `${size.height}px` : otherwise}, calc(100% - ${room}))`
	const sheetTall = tall("60%", "64px")
	return (
		// In a narrow window the dock goes under the stage, and the bar between them lies flat. Hidden, the dock is
		// kept, with its tabs and what's typed in them, and only not shown. Each part stays where it is in the tree
		// whatever the window is, so neither the dock nor the stage, with the pages in it, is drawn again.
		<div className="relative flex min-h-0 flex-1 max-[860px]:flex-col-reverse">
			{/* As wide, or under the stage as tall, as it was last dragged to, within what leaves room for the stage. */}
			{/* Drawn as Reddit would draw it, in Reddit's own colours, whatever the subreddit's are. */}
			<aside
				{...tones}
				hidden={shut}
				className={cn("flex min-h-0 min-w-0 shrink-0 grow-0 flex-col bg-(--bg) text-(--text) [&[hidden]]:hidden", sheetOnly && "absolute inset-x-0 bottom-0 z-40 shadow-[0_-8px_24px_rgb(0_0_0/0.3)]")}
				id="dock"
				aria-label="Tools"
				style={{ ...tones.style, ...(sheetOnly ? { height: sheetTall } : { flexBasis: beneath ? tall("42%", "200px") : `clamp(260px, ${size.width}px, calc(100% - 320px))` }) }}
			>
				<div className="flex h-12 flex-none items-center gap-2 px-3">
					<SidebarButton label="Hide the tools" sheet={sheetOnly} onClick={() => hide(true)} />
					<span className="text-base font-semibold">Devvit Emu</span>
				</div>
				<Dock />
			</aside>
			<div
				className={cn("splitter [&[hidden]]:hidden", sheetOnly && "absolute inset-x-0 z-40")}
				hidden={shut}
				id="splitter"
				role="separator"
				tabIndex={0}
				aria-label="Resize the tools"
				aria-controls="dock"
				aria-orientation={beneath ? "horizontal" : "vertical"}
				style={sheetOnly ? { bottom: sheetTall } : undefined}
				onPointerDown={startDrag}
				onKeyDown={onKey}
			/>
			<Stage />
			{/* Over the stage's corner: at its top beside the dock's place, and at the foot of a phone's window, over the
			    expanded view too, where a thumb is. */}
			{shut && (
				<div {...tones} className={sheetOnly ? "absolute right-3 bottom-3 z-40" : "absolute top-3 left-3 z-30"}>
					<SidebarButton label="Show the tools" sheet={sheetOnly} onClick={() => hide(false)} className="bg-(--surface-2) shadow-md hover:bg-(--surface-2-hover)" />
				</div>
			)}
		</div>
	)
}

/** The sidebar's own button, which hides it, or where it's hidden, shows it again. */
function SidebarButton({ label, sheet, onClick, className = "" }: { label: string; sheet: boolean; onClick(): void; className?: string }) {
	const Icon = sheet ? PanelBottom : PanelLeft
	return (
		<StandardTooltip text={label}>
			<button type="button" aria-label={label} onClick={onClick} className={`grid size-8 flex-none place-items-center rounded-full text-(--muted) outline-none hover:bg-(--surface-hover) hover:text-(--text) focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
				<Icon className="size-5" />
			</button>
		</StandardTooltip>
	)
}

/** The whole page. */
export function ShellPage() {
	const s = useShell()
	const { data, expanded } = s
	const name = data?.subreddit.name
	const route = topRoute(s)
	const alone = route.name === "post" && route.expanded === "isolated" ? route.id : undefined
	useEffect(() => {
		if (name && !alone) document.title = `r/${name} · devvit-emu`
	}, [name, alone])
	// A post's page alone, with only what it may ask the shell to show over it.
	if (alone)
		return (
			<TooltipProvider delay={400}>
				<Isolated postId={alone} />
				<Dialogs />
				<Toaster position="bottom-center" />
			</TooltipProvider>
		)
	return (
		// A moment before anything is said of what the pointer is on, as a title waits, and none between one and the next.
		<TooltipProvider delay={400}>
			<Banner />
			<Workspace />
			{expanded && <ExpandedView key={expanded.key} expanded={expanded} />}
			<Dialogs />
			<Toaster position="bottom-center" />
		</TooltipProvider>
	)
}
