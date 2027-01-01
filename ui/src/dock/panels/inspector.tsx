import { useState } from "react"
import { setDevOption, setFeed, setKeyboard, setPages, setViewer, showSubreddit, toggleTheme } from "@/actions"
import { PillButton, Row, Rule, Switch, TextValue, ValueButton } from "@/components/reddit"
import { StandardTooltip } from "@/components/standard-tooltip"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { act } from "@/emu"
import { many } from "@/format"
import { tellDevAction, WAYS } from "@/frames"
import { Menu } from "@/overlay/menu"
import { ahead, devValues, emuNow, useShell, viewerId, type Shell } from "@/store"
import type { DevOption, Latency, LatencyFigures, Way } from "@/types"
import type { PanelProps } from "../dock"
import { InboxButton } from "../inbox"

/** How wide the feed is shown: as Reddit shows it on a computer, or on a phone. */
const FEEDS: Record<Shell["feed"], string> = { desktop: "Desktop", mobile: "Phone" }

/** How long the app waits for what it asks, as a share of how long Reddit takes. */
const LATENCIES: Latency[] = [0, 0.25, 0.5, 1, 2, 5]
const latencyNamed = (latency: Latency) => (latency === 0 ? "None" : `${Math.round(latency * 100)}%`)

/** What the row says when the pointer rests on it, with how long Reddit takes, which is 100%. */
const latencyTip = (figures: LatencyFigures) =>
	`How long the app waits for a page's request, and for each call to Redis, the Reddit API and the rest. 100% is as on Reddit: a request ${ms(figures.request)}, a Redis call ${ms(figures.redis)}, a Reddit API call ${ms(figures.reddit)}, any other ${ms(figures.settings)}. The seed never waits.`
const ms = (figure: number) => `${figure < 10 ? figure.toFixed(1) : Math.round(figure)} ms`

/** How far the clock can be moved on at once. */
const STEPS: [string, number][] = [
	["+1 minute", 60_000],
	["+1 hour", 3_600_000],
	["+1 day", 86_400_000],
	["+1 week", 7 * 86_400_000],
]

/**
 * How this Reddit is being looked at, laid out as Reddit's settings are: a row for each thing that's chosen, what it's
 * set to on the right, and starting it over at the foot. What each does is said when
 * the pointer rests on it.
 */
export function Inspector({ errors, show }: PanelProps) {
	const s = useShell()
	const data = s.data!
	const [resetting, setResetting] = useState(false)
	const moved = data.clock
	const viewer = data.users.find((user) => user.id === viewerId(s))
	const viewing = viewer ? `u/${viewer.name}` : "Logged out"
	return (
		<>
			{errors > 0 && (
				<button type="button" onClick={() => show("activity")} className="mb-3 flex w-full items-center justify-between rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none hover:bg-destructive/15 focus-visible:ring-2 focus-visible:ring-ring">
					{many(errors, "error")} in Activity
					<span className="font-semibold">Show</span>
				</button>
			)}

			{/* Where the app is installed on more than one subreddit, which of them is shown. */}
			{data.subreddits.length > 1 && (
				<Row label="Subreddit">
					<Menu
						trigger={
							<ValueButton id="subreddit" aria-label={`Subreddit: r/${data.subreddit.name}`} data-value={data.subreddit.name}>
								r/{data.subreddit.name}
							</ValueButton>
						}
						entries={() => data.subreddits.map((one) => ({ label: `r/${one.name}`, chosen: one.name === data.subreddit.name, run: () => showSubreddit(one.name), data: { value: one.name } }))}
					/>
				</Row>
			)}

			<Row label="User">
				<InboxButton />
				<Menu
					trigger={
						<ValueButton id="viewer" aria-label={`User: ${viewing}`} data-value={viewerId(s)}>
							{viewing}
						</ValueButton>
					}
					entries={() => [...data.users.map((user) => ({ id: user.id, label: `u/${user.name}${user.moderator ? " (mod)" : ""}` })), { id: "none", label: "Logged out" }].map((one) => ({ label: one.label, chosen: one.id === viewerId(s), run: () => setViewer(one.id), data: { value: one.id } }))}
				/>
			</Row>

			{/* This Reddit's clock, which a test of anything that takes time moves on. It says so when it has been. */}
			<Row label="Time" tip={`${moved ? `It's ${new Date(emuNow()).toLocaleString()} here.\n` : ""}Push forward Reddit's clock, for scheduled jobs and Redis expiration.`}>
				<Menu
					trigger={
						<ValueButton id="clock" className={moved ? "text-(--link)" : undefined}>
							{/* Behind, where it was taken up from a snapshot saved earlier, which goes on from when it was saved. */}
							{moved > 0 ? `${ahead(moved)} ahead` : moved < 0 ? `${ahead(-moved)} behind` : "Now"}
						</ValueButton>
					}
					entries={() => STEPS.map(([label, ms]) => ({ label, run: () => void act("clock", { advance: ms }) }))}
				/>
			</Row>

			{/* How long the app waits for what it asks: as quickly as this machine can, or as long as on Reddit. */}
			<Row label="Latency" labelId="latency-label" tip={latencyTip(data.latency.figures)}>
				<Menu
					trigger={
						<ValueButton id="latency" aria-labelledby="latency-label latency" data-value={data.latency.now}>
							{latencyNamed(data.latency.now)}
						</ValueButton>
					}
					entries={() =>
						LATENCIES.map((latency) => ({
							label: latencyNamed(latency),
							chosen: latency === data.latency.now,
							run: () => void act("latency", { latency }),
							data: { value: String(latency) },
						}))
					}
				/>
			</Row>

			{/* A window as narrow as a phone's is the phone, and there's nothing to choose until it's wider. */}
			<Row label="Device" tip={s.phoneWindow ? "The window is as narrow as a phone's screen, so it's the phone. Widen it to choose." : undefined}>
				{s.phoneWindow ? (
					<span id="feed" data-value="mobile" className="pr-2 text-sm text-(--muted)">
						{FEEDS.mobile}
					</span>
				) : (
					<Menu
						trigger={
							<ValueButton id="feed" aria-label={`Device: ${FEEDS[s.feed]}`} data-value={s.feed}>
								{FEEDS[s.feed]}
							</ValueButton>
						}
						entries={() => (Object.keys(FEEDS) as Shell["feed"][]).map((feed) => ({ label: FEEDS[feed], chosen: feed === s.feed, run: () => setFeed(feed), data: { value: feed } }))}
					/>
				)}
			</Row>

			{/* A phone's keyboard, over a page with a field being typed into, to see what the page makes of it. */}
			<Row label="Keyboard" labelId="keyboard-label" tip="A phone's keyboard comes up when a text field in the app's page has focus: on the phone, and in the expanded window at Mobile size, where it makes the page shorter. It's only the shape of one, and types nothing.">
				<Switch id="keyboard" aria-labelledby="keyboard-label" checked={s.keyboard} onChange={setKeyboard} />
			</Row>

			{/* What becomes of a post's page as it's moved about, which each of Reddit's clients does its own way. */}
			<Row label="Behavior" labelId="pages-label" tip="What happens to an app's page when it's expanded or moved.">
				<Menu
					trigger={
						<ValueButton id="pages" aria-labelledby="pages-label pages">
							{WAYS[s.way][0]}
						</ValueButton>
					}
					entries={() => (Object.keys(WAYS) as Way[]).map((way) => ({ label: WAYS[way][0], what: WAYS[way][1], chosen: way === s.way, run: () => setPages(way), data: { way } }))}
				/>
			</Row>

			<Row label="Dark mode">
				<Switch id="theme" aria-label="Dark mode" checked={s.theme === "dark"} onChange={toggleTheme} />
			</Row>

			{/* The project's own, from its config: what its debug panels and the like are turned on and off by. */}
			{data.devOptions.length > 0 && (
				<>
					<Rule />
					{data.devOptions.map((option) => (
						<DevRow key={option.name} option={option} />
					))}
				</>
			)}

			<Rule />

			<div className="-ml-3 flex">
				{/* Everything this Reddit holds, as a file, for --from to take up again, in this version of the app or the next. */}
				<StandardTooltip text="Downloads everything this Reddit holds, to start from again with devvit-emu --from <file>.">
					<a id="save-snapshot" href="/__emu/snapshot" download className="flex h-8 items-center rounded-full px-3 text-sm outline-none select-none hover:bg-(--surface-hover) focus-visible:ring-2 focus-visible:ring-ring">
						Save snapshot
					</a>
				</StandardTooltip>
				{/* It throws away everything on this Reddit, so it's in red, and it asks first. */}
				<StandardTooltip text={data.takenUpFrom ? `Takes up ${data.takenUpFrom} again, sends onAppUpgrade, and forgets what's changed since.` : "Seeds this Reddit again from the config, and forgets what's changed since."}>
					<button type="button" id="reset" onClick={() => setResetting(true)} className="h-8 rounded-full px-3 text-sm text-destructive outline-none hover:bg-(--surface-hover) focus-visible:ring-2 focus-visible:ring-ring">
						Start over
					</button>
				</StandardTooltip>
			</div>

			<AlertDialog open={resetting} onOpenChange={setResetting}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Start over?</AlertDialogTitle>
						{/* With a hyphen that keeps "in-memory" in one piece, and wrapped so that no word is left on a line by itself. */}
						<AlertDialogDescription className="text-pretty">Restarts the emulation and clears any in{"‑"}memory changes.</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							onClick={() => {
								setResetting(false)
								void act("reset", {})
							}}
						>
							Reset
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	)
}

/** One of the project's own options, or a button for one of its actions. */
function DevRow({ option }: { option: DevOption }) {
	const s = useShell()
	const id = `dev-${option.name}`
	if (option.type === "action") {
		const heard = [...s.listening.values()].some((names) => names.includes(option.name))
		return (
			<Row label={option.label} labelId={`${id}-label`} tip={option.helpText}>
				{/* A button that can't be pressed says nothing under the pointer, so what's around it does. */}
				<StandardTooltip text="Nothing in the app's pages is listening for this now." quiet={heard}>
					<span className="mr-2 inline-flex">
						<PillButton id={id} aria-labelledby={`${id}-label ${id}`} disabled={!heard} onClick={() => tellDevAction(option.name)} className="disabled:pointer-events-none disabled:opacity-50">
							Run
						</PillButton>
					</span>
				</StandardTooltip>
			</Row>
		)
	}
	const value = devValues(s)[option.name]
	if (option.type === "boolean") {
		return (
			<Row label={option.label} labelId={`${id}-label`} tip={option.helpText}>
				<Switch id={id} aria-labelledby={`${id}-label`} checked={value === true} onChange={(on) => setDevOption(option.name, on)} />
			</Row>
		)
	}
	if (option.type === "string") {
		return (
			<Row label={option.label} labelId={`${id}-label`} tip={option.helpText}>
				<TextValue id={id} aria-labelledby={`${id}-label`} value={String(value)} onChange={(text) => setDevOption(option.name, text)} />
			</Row>
		)
	}
	const at = option.options.findIndex((one) => one.value === value)
	return (
		<Row label={option.label} labelId={`${id}-label`} tip={option.helpText}>
			<Menu
				trigger={
					<ValueButton
						id={id}
						aria-labelledby={`${id}-label ${id}`}
						data-value={value}
						// Up and down go through a long list without opening it, as they do in a browser's own select.
						onKeyDown={(event) => {
							const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
							if (!step) return
							event.preventDefault()
							;(event as typeof event & { preventBaseUIHandler?(): void }).preventBaseUIHandler?.()
							setDevOption(option.name, option.options[(at + step + option.options.length) % option.options.length]!.value)
						}}
					>
						{option.options[at]?.label}
					</ValueButton>
				}
				entries={() => option.options.map((one) => ({ label: one.label, chosen: one.value === value, run: () => setDevOption(option.name, one.value), data: { value: one.value } }))}
			/>
		</Row>
	)
}
