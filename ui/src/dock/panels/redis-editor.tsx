import { Clock3, Plus, Trash2, X } from "lucide-react"
import { useState } from "react"
import { Aside, Code, Hint, SmallButton } from "@/components/parts"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { act } from "@/emu"
import { emuNow, until } from "@/store"
import type { RedisContents, RedisValue } from "@/types"

export type KeyKind = "string" | "hash" | "zset"
/** A key that's been picked. `fresh` is the kind it's to be, when it's one being made and isn't there yet. */
export type Picked = { scope: string; key: string; fresh?: KeyKind }

/**
 * What's being typed for a key, which isn't the key's until it's saved. Text for a string, and a row for each field
 * of a hash or member of a sorted set, with a sorted set's scores kept as they're typed.
 */
type Draft = { kind: "string"; text: string; compact: boolean } | { kind: "hash"; rows: { field: string; value: string }[] } | { kind: "zset"; rows: { member: string; score: string }[] }

/** More fields or members than this are shown and not edited: saving sets the whole key, so all of it has to be here. */
const MOST_ROWS = 500

/**
 * A string, as it's shown to be edited. JSON written with no spaces, which is how an app writes it, is laid out to
 * be read, and remembered as `compact` so it's saved the way it was written.
 */
function textOf(text: string): { text: string; compact: boolean } {
	try {
		const parsed: unknown = JSON.parse(text)
		if (parsed && typeof parsed === "object" && JSON.stringify(parsed) === text) return { text: JSON.stringify(parsed, null, 2), compact: true }
	} catch {
		// Not JSON: it's shown as it is.
	}
	return { text, compact: false }
}

const draftOf = (kind: string, contents: RedisContents): Draft =>
	typeof contents === "string"
		? { kind: "string", ...textOf(contents) }
		: Array.isArray(contents)
			? { kind: "zset", rows: contents.map(({ member, score }) => ({ member, score: String(score) })) }
			: kind === "zset"
				? { kind: "zset", rows: [] }
				: { kind: "hash", rows: Object.entries(contents).map(([field, value]) => ({ field, value })) }

const emptyDraft = (kind: KeyKind): Draft => (kind === "string" ? { kind, text: "", compact: false } : kind === "hash" ? { kind, rows: [{ field: "", value: "" }] } : { kind, rows: [{ member: "", score: "0" }] })

/** What a draft would make the key hold, or what's wrong with it. */
function contentsOf(draft: Draft): RedisContents | Error {
	if (draft.kind === "string") {
		if (!draft.compact) return draft.text
		try {
			// Written back the way the app wrote it, with no spaces.
			return JSON.stringify(JSON.parse(draft.text))
		} catch {
			// It's no longer JSON, so there's no other way to write it than as it's typed.
			return draft.text
		}
	}
	if (draft.kind === "hash") {
		const fields = draft.rows.map((row) => row.field)
		if (fields.some((field) => !field)) return new Error("Every field needs a name")
		if (new Set(fields).size !== fields.length) return new Error("Two fields have the same name")
		return Object.fromEntries(draft.rows.map((row) => [row.field, row.value]))
	}
	const members = draft.rows.map((row) => row.member)
	if (members.some((member) => !member)) return new Error("Every member needs a name")
	if (new Set(members).size !== members.length) return new Error("Two members have the same name")
	if (draft.rows.some((row) => row.score.trim() === "" || !Number.isFinite(Number(row.score)))) return new Error("Every score has to be a number")
	return draft.rows.map((row) => ({ member: row.member, score: Number(row.score) }))
}

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b)

/** Something typed into, in a key: on the page's own darker ground, in the type a key's contents are read in. */
const FIELD = "h-7 bg-page font-mono text-xs md:text-xs"
/** How long a key has left is given in one of these, each so many seconds. */
const UNITS: [string, number][] = [
	["seconds", 1],
	["minutes", 60],
	["hours", 3600],
	["days", 86_400],
]

function Rows({ draft, set }: { draft: Extract<Draft, { rows: unknown }>; set(draft: Draft): void }) {
	const hash = draft.kind === "hash"
	// Either kind is a list of two things to a row: a field and its value, or a member and its score.
	const rows = draft.rows as Record<string, string>[]
	const [first, second] = hash ? (["field", "value"] as const) : (["member", "score"] as const)
	const put = (next: Record<string, string>[]) => set({ ...draft, rows: next } as Draft)
	const change = (index: number, name: string, text: string) => put(rows.map((row, at) => (at === index ? { ...row, [name]: text } : row)))
	return (
		<div className="flex flex-col gap-1">
			{/* What each column is, said once above them. */}
			<div className="flex gap-1 pr-7 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
				<span className={hash ? "w-2/5 pl-1" : "flex-1 pl-1"}>{first}</span>
				<span className={hash ? "flex-1 pl-1" : "w-24 pl-1"}>{second}</span>
			</div>
			{rows.map((row, index) => (
				<div key={index} className="flex items-center gap-1">
					<Input aria-label={hash ? "Field" : "Member"} spellCheck={false} placeholder={first} value={row[first]} onChange={(event) => change(index, first, event.target.value)} className={hash ? `w-2/5 ${FIELD}` : FIELD} />
					<Input
						aria-label={hash ? "Value" : "Score"}
						spellCheck={false}
						placeholder={second}
						type={hash ? "text" : "number"}
						step="any"
						value={row[second]}
						onChange={(event) => change(index, second, event.target.value)}
						className={hash ? FIELD : `w-24 ${FIELD}`}
					/>
					<StandardTooltip text="Remove">
						<Button variant="ghost" size="icon-xs" className="flex-none rounded-full text-muted-foreground" aria-label={`Remove ${row[first] || "this row"}`} onClick={() => put(rows.filter((_, at) => at !== index))}>
							<X />
						</Button>
					</StandardTooltip>
				</div>
			))}
			<div>
				<Button variant="ghost" size="xs" className="rounded-full text-muted-foreground" onClick={() => put([...rows, hash ? { field: "", value: "" } : { member: "", score: "0" }])}>
					<Plus /> {hash ? "Add a field" : "Add a member"}
				</Button>
			</div>
		</div>
	)
}

/**
 * One key, to read and to change. What's typed is a draft until it's saved, and saving makes the key hold exactly
 * that. The app may write the key meanwhile: what's shown follows it while nothing has been typed, and once
 * something has, the draft is left alone and the editor says the key has moved on.
 */
export function KeyEditor({ picked, value, onGone, under = false }: { picked: Picked; value: RedisValue; onGone(): void; /** Whether it's under the key's own line of the list, which already says which key it is. */ under?: boolean }) {
	const loaded = value.found ? draftOf(value.type, value.contents) : undefined
	// What the draft began as. For a key being made that's nothing yet, so whatever's typed for it is unsaved.
	const [begun, setBegun] = useState(loaded)
	const [draft, setDraft] = useState<Draft>(loaded ?? emptyDraft(picked.fresh ?? "string"))
	const [problem, setProblem] = useState<string>()
	const [deleting, setDeleting] = useState(false)
	// Giving the key a time to go is a step of its own, opened from its button: how long, in what, and a button to set it.
	const [expiring, setExpiring] = useState(false)
	const [amount, setAmount] = useState("")
	const [unit, setUnit] = useState("hours")

	const dirty = !begun || !same(draft, begun)
	// The key holds something other than what the draft began as: the app wrote it, or a save put it in Redis's order.
	const moved = loaded !== undefined && (!begun || !same(loaded, begun))
	// With nothing typed, what's shown is what the key holds now.
	if (moved && !dirty) {
		setBegun(loaded)
		setDraft(loaded)
	}

	const tooMany = draft.kind !== "string" && draft.rows.length > MOST_ROWS
	const save = async () => {
		const contents = contentsOf(draft)
		if (contents instanceof Error) return setProblem(contents.message)
		if (typeof contents !== "string" && (Array.isArray(contents) ? contents.length : Object.keys(contents).length) === 0) return setProblem("Redis keeps no empty hash or sorted set. Delete the key instead.")
		setProblem(undefined)
		// A refusal is said in a toast, in Reddit's words, and the draft stays to be put right.
		await act("redisSet", { scope: picked.scope, key: picked.key, contents })
			.then(() => setBegun(draft))
			.catch(() => {})
	}
	const expire = async () => {
		const wanted = Number(amount)
		if (!amount.trim() || !Number.isFinite(wanted) || wanted < 0) return setProblem(`How long the key has left is a number of ${unit}`)
		setProblem(undefined)
		const each = UNITS.find(([name]) => name === unit)![1]
		await act("redisExpire", { scope: picked.scope, key: picked.key, expiresAt: emuNow() + wanted * each * 1000 }).catch(() => {})
		setAmount("")
		setExpiring(false)
	}
	const remove = async () => {
		await act("redisDelete", { scope: picked.scope, key: picked.key }).catch(() => {})
		onGone()
	}

	if (!value.found && !picked.fresh) return <Code id="redis-value">{`${picked.key}\n\nThis key is gone.`}</Code>
	const expires = value.found ? (value.expiresAt ? `Goes in ${until(value.expiresAt)}` : "Doesn't expire") : "New"
	return (
		<section className="flex flex-col gap-2" aria-label={`The key ${picked.key}`}>
			{/* Which key it is, where no line of the list says so: one being made, or one the list is narrowed past. */}
			{!under && (
				<div className="flex min-w-0 items-baseline gap-2">
					<StandardTooltip text={picked.key}>
						<strong className="min-w-0 flex-1 truncate font-mono text-xs" id="redis-key">
							{picked.key}
						</strong>
					</StandardTooltip>
					<Aside>
						{draft.kind}
						{picked.scope === "global" ? " · global" : ""}
						{value.found ? "" : " · new"}
					</Aside>
				</div>
			)}

			{moved && dirty && (
				<div className="flex items-center gap-2 rounded-lg border border-destructive px-2.5 py-1 text-xs text-destructive">
					<span className="flex-1">The app has written this key since you began.</span>
					<SmallButton
						onClick={() => {
							setBegun(loaded)
							setDraft(loaded!)
						}}
					>
						Load it
					</SmallButton>
				</div>
			)}

			{tooMany ? (
				<>
					<Hint>
						{draft.rows.length} of them, which is more than can be edited here. The first {MOST_ROWS}:
					</Hint>
					<Code id="redis-value">{JSON.stringify(draft.rows.slice(0, MOST_ROWS), null, 2)}</Code>
				</>
			) : draft.kind === "string" ? (
				<Textarea id="redis-value" aria-label="Value" spellCheck={false} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} className="max-h-72 min-h-16 bg-page font-mono text-xs leading-relaxed md:text-xs" />
			) : (
				<Rows draft={draft} set={setDraft} />
			)}

			{problem && !expiring && <p className="text-xs text-destructive">{problem}</p>}

			{/* What's done with the key, in a row of its own that nothing opens into: when it goes, and deleting it, each
			    asked in a popover by its button. */}
			<div className="flex flex-wrap items-center gap-1.5">
				{!tooMany && (
					<Button size="xs" variant={dirty ? "default" : "secondary"} className="rounded-full px-3" disabled={!dirty} onClick={save}>
						{value.found ? "Save" : "Create"}
					</Button>
				)}
				{!tooMany && dirty && begun && (
					<Button variant="ghost" size="xs" className="rounded-full" onClick={() => (setDraft(begun), setProblem(undefined))}>
						Undo changes
					</Button>
				)}
				{value.found && (
					<Popover
						open={expiring}
						onOpenChange={(open) => {
							setExpiring(open)
							if (!open) setProblem(undefined)
						}}
					>
						<PopoverTrigger render={<SmallButton />}>
							<Clock3 /> Update expiration
						</PopoverTrigger>
						<PopoverContent align="start" className="w-64">
							<form
								className="flex flex-col gap-2"
								onSubmit={(event) => {
									event.preventDefault()
									void expire()
								}}
							>
								{/* Reddit has no way to take an expiry off a key again, short of setting a string anew. */}
								<p className="text-xs text-muted-foreground">{expires}. Once it has a time to go, Reddit can change it and can't take it away.</p>
								<div className="flex items-center gap-1.5">
									<Input aria-label="How long until the key goes" type="number" min="0" step="any" autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} className={`w-20 ${FIELD}`} />
									<NativeSelect aria-label="In what" size="sm" value={unit} onChange={(event) => setUnit(event.target.value)}>
										{UNITS.map(([name]) => (
											<NativeSelectOption key={name} value={name}>
												{name}
											</NativeSelectOption>
										))}
									</NativeSelect>
								</div>
								{problem && <p className="text-xs text-destructive">{problem}</p>}
								<div className="flex justify-end gap-1.5">
									<Button type="button" variant="ghost" size="xs" className="rounded-full" onClick={() => (setExpiring(false), setProblem(undefined))}>
										Cancel
									</Button>
									<Button type="submit" size="xs" className="rounded-full px-3" disabled={!amount.trim()}>
										Set
									</Button>
								</div>
							</form>
						</PopoverContent>
					</Popover>
				)}
				<span className="flex-1" />
				{value.found && (
					<Popover open={deleting} onOpenChange={setDeleting}>
						<StandardTooltip text="Delete this key">
							<PopoverTrigger render={<Button variant="ghost" size="xs" className="rounded-full text-muted-foreground hover:text-destructive" aria-label="Delete" />}>
								<Trash2 />
							</PopoverTrigger>
						</StandardTooltip>
						<PopoverContent align="end" className="w-auto">
							<p className="text-xs">Delete this key?</p>
							<div className="flex justify-end gap-1.5">
								<Button variant="ghost" size="xs" className="rounded-full" onClick={() => setDeleting(false)}>
									Keep it
								</Button>
								<Button variant="destructive" size="xs" className="rounded-full px-3" onClick={remove}>
									Delete it
								</Button>
							</div>
						</PopoverContent>
					</Popover>
				)}
			</div>
		</section>
	)
}
