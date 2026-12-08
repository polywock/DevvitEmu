import { useEffect, useState } from "react"
import { ChevronRight } from "lucide-react"
import { Json } from "@/components/json"
import { Aside, Code } from "@/components/parts"
import { Nothing } from "@/components/reddit"
import { fetchRun } from "@/emu"
import { cn } from "@/lib/utils"
import { since, useShell } from "@/store"
import type { LogEntry, Run, RunListed } from "@/types"

/** What's said about a line, laid out as JSON where that's what it is. */
function Detail({ text }: { text: string }) {
	try {
		const parsed: unknown = JSON.parse(text)
		if (parsed && typeof parsed === "object") return <Json value={parsed} className="mt-0" />
	} catch {
		// Words, then, and shown as they are.
	}
	return <Code className="mt-0">{text}</Code>
}

// A line opens and closes, so clicking it, twice included, selects nothing. What it opens to is selectable.
const ROW = "flex min-h-9 list-none flex-wrap items-center gap-x-2 rounded-lg px-1.5 py-1.5 text-sm text-(--text) select-none hover:bg-(--surface-hover) [&::-webkit-details-marker]:hidden"
const KIND = "w-[54px] flex-none text-xs"
// Beside what kind of thing it is where there's room, and under it, the line's whole width, where there isn't.
const TEXT = "min-w-0 flex-1 wrap-break-word @max-[300px]:order-last @max-[300px]:basis-full @max-[300px]:pl-[22px]"
const UNDER = "mb-2 ml-[26px] border-l border-border pl-3"

// A line that opens. Its arrow turns when it's open itself, and not when a line it's inside of is.
const OPENS = "[&[open]>summary>svg]:rotate-90"

/** Something to open, where there is: a line with no more to it has none. */
function Opens({ hidden }: { hidden?: boolean }) {
	return <ChevronRight className={cn("size-3.5 flex-none text-muted-foreground transition-transform", hidden && "invisible")} aria-hidden="true" />
}

/** A line that's nobody's run: what somebody did on Reddit, what a page asked of the shell, what the emulator has to say. */
function Line({ entry }: { entry: LogEntry }) {
	return (
		<details className={OPENS}>
			<summary className={cn(ROW, entry.detail ? "cursor-pointer" : "cursor-default")}>
				<Opens hidden={!entry.detail} />
				<span className={cn(KIND, entry.kind === "error" ? "text-destructive" : "text-(--muted)")}>{entry.kind}</span>
				<span className={cn(TEXT, entry.kind === "error" && "text-destructive")}>{entry.text}</span>
				<Aside className="ml-auto flex-none text-xs text-(--muted)">{since(entry.at)}</Aside>
			</summary>
			{entry.detail && (
				<div className={UNDER}>
					<Detail text={entry.detail} />
				</div>
			)}
		</details>
	)
}

/** What a run was and what came of it: what set it off, what it did on Reddit, what the app said, and what it answered. */
function Inside({ run, did, answer, runs }: { run: RunListed; did: LogEntry[]; answer: LogEntry | undefined; runs: Map<number, RunListed> }) {
	// What the app said isn't sent with the list, which is asked for again whenever anything happens.
	const [whole, setWhole] = useState<Run>()
	useEffect(() => {
		if (!run.said) return
		let over = false
		void fetchRun(run.id).then((found) => !over && setWhole(found))
		return () => {
			over = true
		}
	}, [run.id, run.said])
	const from = run.cause === undefined ? undefined : runs.get(run.cause)
	const why = run.cron ? `on its schedule, ${run.cron}` : run.cause === undefined ? undefined : `${run.kind === "task" ? "queued by" : "set off by"} run ${run.cause}${from ? `, ${from.kind} ${from.name}` : ""}`
	return (
		<div className={cn(UNDER, "flex flex-col gap-1.5 text-xs")}>
			<Aside className="text-[11px]">{[`Run ${run.id}`, `r/${run.subreddit}`, run.took === undefined ? "still going" : `${run.took} ms`, why].filter(Boolean).join(" · ")}</Aside>
			{did.map((entry) => (
				<div key={entry.id}>
					<span className={cn(entry.kind === "error" && "text-destructive")}>{entry.text}</span>
					{entry.detail && <Detail text={entry.detail} />}
				</div>
			))}
			{whole && whole.said.length > 0 && (
				<Code className="mt-0">
					{whole.said.map((line, index) => (
						<span key={index} className={cn("block", line.level === "error" ? "text-destructive" : line.level === "warn" && "text-amber-600 dark:text-amber-400")}>
							{line.text}
						</span>
					))}
				</Code>
			)}
			{/* An answer with nothing in it says nothing the line doesn't. */}
			{answer?.detail && answer.detail !== "{}" && <Detail text={answer.detail} />}
		</div>
	)
}

/** One run of the app's server, in a line: what it was and what the app answered. Opened, the rest of it. */
function RunRow({ run, did, answer, runs }: { run: RunListed; did: LogEntry[]; answer: LogEntry | undefined; runs: Map<number, RunListed> }) {
	const [open, setOpen] = useState(false)
	const failed = run.ok === false
	return (
		<details className={OPENS} onToggle={(event) => setOpen(event.currentTarget.open)}>
			<summary className={cn(ROW, "cursor-pointer")}>
				<Opens />
				<span className={cn(KIND, failed ? "text-destructive" : "text-(--muted)")}>{run.kind}</span>
				<span className={cn(TEXT, failed && "text-destructive")}>
					{run.name}
					{run.took === undefined ? " …" : ` → ${run.status || "no answer"}`}
				</span>
				<Aside className="ml-auto flex-none text-xs text-(--muted)">{since(run.at)}</Aside>
			</summary>
			{open && <Inside run={run} did={did} answer={answer} runs={runs} />}
		</details>
	)
}

/** Runs that left nothing here, one after another, in one line: a task that comes round every minute and finds nothing to do. */
function Quiet({ runs, all, answers }: { runs: RunListed[]; all: Map<number, RunListed>; answers: Map<number, LogEntry> }) {
	const [open, setOpen] = useState(false)
	const counts = new Map<string, number>()
	for (const run of runs) counts.set(run.name, (counts.get(run.name) ?? 0) + 1)
	const names = [...counts].sort((a, b) => b[1] - a[1])
	return (
		<details className={OPENS} onToggle={(event) => event.target === event.currentTarget && setOpen(event.currentTarget.open)}>
			<summary className={cn(ROW, "cursor-pointer text-(--muted)")}>
				<Opens />
				<span className={KIND}>{runs.length} quiet</span>
				<span className={TEXT}>
					{names
						.slice(0, 3)
						.map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
						.join(", ")}
					{names.length > 3 && ` and ${names.length - 3} more`}
				</span>
				<Aside className="ml-auto flex-none text-xs text-(--muted)">{since(runs[0]!.at)}</Aside>
			</summary>
			{open && (
				<div className="ml-[13px] border-l border-border pl-1">
					{runs.map((run) => (
						<RunRow key={run.id} run={run} did={[]} answer={answers.get(run.id)} runs={all} />
					))}
				</div>
			)}
		</details>
	)
}

type Item = { at: number; order: number } & ({ line: LogEntry } | { run: RunListed })
/** Whether a run left nothing here: it answered well, and nothing it did is in the log. */
const quiet = (run: RunListed) => run.took !== undefined && run.ok !== false && run.lines === 0

/**
 * Everything that's happened, newest first. Each time the app's server was asked something is a line, a run, with
 * what it did inside it. Whatever else happened is a line of its own.
 */
export function Activity() {
	const data = useShell().data!
	if (!data.log.length && !data.runs.length) return <Nothing>Nothing yet</Nothing>
	const runs = new Map(data.runs.map((run) => [run.id, run]))
	const did = new Map<number, LogEntry[]>()
	const answers = new Map<number, LogEntry>()
	const items: Item[] = data.runs.map((run, order) => ({ at: run.at, order, run }))
	for (const [order, entry] of data.log.entries()) {
		const run = entry.run === undefined ? undefined : runs.get(entry.run)
		if (!run) items.push({ at: entry.at, order, line: entry })
		else if (run.answer === entry.id) answers.set(run.id, entry)
		else did.set(run.id, [...(did.get(run.id) ?? []), entry])
	}
	items.sort((a, b) => b.at - a.at || b.order - a.order)

	const rows: React.ReactNode[] = []
	for (let i = 0; i < items.length; i++) {
		const item = items[i]!
		if ("line" in item) {
			rows.push(<Line key={`l${item.line.id}`} entry={item.line} />)
			continue
		}
		// The quiet ones that follow one another are one line, named by its oldest, so it stays open as more join it.
		const together = [item.run]
		if (quiet(item.run)) for (let next = items[i + 1]; next && "run" in next && quiet(next.run); next = items[++i + 1]) together.push(next.run)
		if (together.length > 1) rows.push(<Quiet key={`q${together.at(-1)!.id}`} runs={together} all={runs} answers={answers} />)
		else rows.push(<RunRow key={`r${item.run.id}`} run={item.run} did={did.get(item.run.id) ?? []} answer={answers.get(item.run.id)} runs={runs} />)
	}
	// Its own measure, so a line can lay itself out by how wide the dock has been dragged.
	return <div className="@container">{rows}</div>
}
