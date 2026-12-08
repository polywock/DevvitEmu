// The dock: one pane of tabs beside the stage, for everything that isn't Reddit itself. General is always the first
// of them. The rest are there because whoever's looking added them, and only what the app has anything for can be
// added: an app with no scheduled tasks is never offered a Scheduler.

import { X, Plus } from "lucide-react"
import { type ComponentType, type KeyboardEvent, useEffect, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Menu } from "@/overlay/menu"
import { saved } from "@/saved"
import { useShell, type Shell } from "@/store"
import { Activity } from "./panels/activity"
import { Blob } from "./panels/blob"
import { Inspector } from "./panels/inspector"
import { Media } from "./panels/media"
import { People } from "./panels/people"
import { Redis } from "./panels/redis"
import { Scheduler } from "./panels/scheduler"
import { Settings } from "./panels/settings"
import { Payments } from "./panels/payments"
import { Triggers } from "./panels/triggers"

/** What the dock tells the panel that's showing. */
export interface PanelProps {
	/** Errors in Activity that haven't been looked at. */
	errors: number
	/** Opens a panel, adding it first if it hasn't been. */
	show(key: string): void
}

interface Panel {
	key: string
	label: string
	view: ComponentType<PanelProps>
	/** Whether the app has anything for it, which is what decides whether it can be added. */
	there(s: Shell): boolean
	/** What it's for, said where it's offered. */
	what?: string
}

/** Every panel there is, in the order they're offered. General, which is `inspector` here and in what's remembered, can't be taken away. */
const PANELS: Panel[] = [
	{ key: "inspector", label: "General", view: Inspector, there: () => true },
	{ key: "activity", label: "Activity", view: Activity, there: () => true, what: "What's happened: posts, comments, toasts, triggers, and everything the app got wrong." },
	{ key: "people", label: "People", view: People, there: ({ data }) => data!.users.length > 0, what: "Who's on this Reddit, as the app reads them: age, karma, profile, and what they've posted everywhere." },
	{ key: "redis", label: "Redis", view: Redis, there: () => true, what: "Every key the app has stored, as it stores it." },
	{ key: "scheduler", label: "Scheduler", view: Scheduler, there: ({ data }) => data!.tasks.length > 0 || data!.jobs.length > 0, what: "The app's tasks, to run by hand, and its jobs waiting to come due." },
	{ key: "triggers", label: "Triggers", view: Triggers, there: ({ data }) => data!.triggers.length > 0, what: "The triggers the app listens for, to send by hand." },
	{ key: "settings", label: "Settings", view: Settings, there: ({ data }) => data!.settings.length > 0, what: "The app's settings, as a moderator and its developer set them." },
	{ key: "payments", label: "Payments", view: Payments, there: ({ data }) => Boolean(data!.payments), what: "What the app sells, and what's been bought, to refund." },
	{ key: "media", label: "Media", view: Media, there: ({ data }) => data!.media, what: "Every picture and video the app has uploaded." },
	{ key: "blob", label: "Blob storage", view: Blob, there: ({ data }) => data!.blob, what: "Every object the app has stored." },
]

export function Dock() {
	const s = useShell()
	if (!s.data) return null
	// A subreddit's own each: the key picked in one's Redis, or the settings typed for one, aren't another's.
	return <Tabs key={s.data.subreddit.id} s={s} />
}

function Tabs({ s }: { s: Shell }) {
	const data = s.data!
	// The panels that have been added, which is remembered, and the one that's showing. Activity starts out added,
	// being where the emulator says what the app got wrong.
	const [added, setAdded] = useState<string[]>(() => {
		try {
			return JSON.parse(saved.get("panels", '["activity"]'))
		} catch {
			return ["activity"]
		}
	})
	const [tab, setTab] = useState(() => saved.get("tab", "inspector"))
	// The newest error that's been looked at, which is any that was there while Activity was showing.
	const [seen, setSeen] = useState(0)
	const row = useRef<HTMLDivElement>(null)

	const open = PANELS.filter((panel) => panel.key === "inspector" || (added.includes(panel.key) && panel.there(s)))
	const showing = open.find((panel) => panel.key === tab) ?? open[0]!
	const toAdd = PANELS.filter((panel) => !open.includes(panel) && panel.there(s))
	const newest = data.log.findLast((entry) => entry.kind === "error")?.id ?? 0
	// While Activity is what's showing, there's none that hasn't been looked at.
	const errors = showing.key === "activity" ? 0 : data.log.filter((entry) => entry.kind === "error" && entry.id > seen).length
	useEffect(() => {
		if (showing.key === "activity" && seen !== newest) setSeen(newest)
	}, [showing.key, seen, newest])
	// A tab that's been opened is brought into view, where there are more than fit.
	useEffect(() => void row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }), [showing.key])

	const keep = (keys: string[]) => {
		setAdded(keys)
		saved.set("panels", JSON.stringify(keys))
	}
	const show = (key: string) => {
		if (key !== "inspector" && !added.includes(key)) keep([...added, key])
		setTab(key)
		saved.set("tab", key)
	}
	const close = (key: string) => {
		keep(added.filter((one) => one !== key))
		if (showing.key === key) show(open[Math.max(open.findIndex((panel) => panel.key === key) - 1, 0)]!.key)
	}
	const onKey = (event: KeyboardEvent) => {
		const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[event.key]
		const at = open.indexOf(showing)
		const to = event.key === "Home" ? 0 : event.key === "End" ? open.length - 1 : step === undefined ? undefined : (at + step + open.length) % open.length
		if (to === undefined) return
		event.preventDefault()
		show(open[to]!.key)
		// The keyboard goes with the tab it opened.
		requestAnimationFrame(() => row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
	}
	const View = showing.view
	return (
		<>
			{/* The tabs, as Reddit's are: General, then whatever has been added, each with a way to take it off again,
			    and a way to add more. Where there are more than fit, the row scrolls. */}
			<div className="flex flex-none items-center gap-1 border-b border-(--line) px-3 py-2" ref={row}>
				<div className="flex min-w-0 flex-[0_1_auto] gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Tools" onKeyDown={onKey}>
					{open.map((panel) => {
						const selected = panel === showing
						return (
							<span
								key={panel.key}
								className={cn(
									"group flex h-8 flex-none items-center rounded-full text-sm font-semibold whitespace-nowrap text-(--muted) hover:bg-(--surface-hover) hover:text-(--text)",
									selected && "bg-(--surface-2-selected,var(--surface-2)) text-(--text) hover:bg-(--surface-2-selected,var(--surface-2))",
								)}
							>
								<button
									type="button"
									role="tab"
									id={`tab-${panel.key}`}
									aria-selected={selected}
									aria-controls="pane"
									tabIndex={selected ? 0 : -1}
									onClick={() => show(panel.key)}
									className="h-full rounded-full px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
								>
									{panel.label}
									{panel.key === "activity" && errors > 0 && (
										<>
											{" "}
											<Badge variant="destructive">{errors}</Badge>
										</>
									)}
								</button>
								{panel.key !== "inspector" && (
									// Its close sits inside the tab, and shows when the tab is open or pointed at.
									<StandardTooltip text={`Close ${panel.label}`}>
										<button
											type="button"
											aria-label={`Close ${panel.label}`}
											onClick={() => close(panel.key)}
											className={cn(
												"-ml-2 rounded-full pr-2 pl-0.5 opacity-0 outline-none group-hover:opacity-60 hover:opacity-100! focus-visible:opacity-60 focus-visible:ring-2 focus-visible:ring-ring",
												selected && "opacity-60",
											)}
										>
											<X className="size-3.5" />
										</button>
									</StandardTooltip>
								)}
							</span>
						)
					})}
				</div>
				{toAdd.length > 0 && (
					<Menu
						tip="Add a panel"
						trigger={
							<Button variant="ghost" size="icon" className="size-8 flex-none rounded-full text-(--muted) hover:bg-(--surface-hover) hover:text-(--text)" aria-label="Add a panel">
								<Plus className="size-5" />
							</Button>
						}
						entries={() => toAdd.map((panel) => ({ label: panel.label, run: () => show(panel.key), what: panel.what }))}
					/>
				)}
			</div>
			<div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pt-3 pb-4 outline-none" id="pane" role="tabpanel" tabIndex={0} aria-labelledby={`tab-${showing.key}`} key={showing.key}>
				<View errors={errors} show={show} />
			</div>
		</>
	)
}
