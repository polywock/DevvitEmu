import { ChevronRight, Plus } from "lucide-react"
import { useState } from "react"
import { Code, Grow, Row, SmallButton } from "@/components/parts"
import { Nothing } from "@/components/reddit"
import { cn } from "@/lib/utils"
import { StandardTooltip } from "@/components/standard-tooltip"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { many } from "@/format"
import { useAsked } from "@/lib/use-asked"
import { about, until, useShell } from "@/store"
import type { RedisKeys, RedisValue } from "@/types"
import { KeyEditor, type KeyKind, type Picked } from "./redis-editor"

const PAGE = 200

/** Where a key that isn't there yet is named, and what kind it's to be. */
function NewKey({ scopes, onMade, onCancel }: { scopes: string[]; onMade(picked: Picked): void; onCancel(): void }) {
	const [name, setName] = useState("")
	const [kind, setKind] = useState<KeyKind>("string")
	const [scope, setScope] = useState(scopes[0] ?? "")
	return (
		<form
			className="mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-border p-2"
			onSubmit={(event) => {
				event.preventDefault()
				if (name) onMade({ scope, key: name, fresh: kind })
			}}
		>
			<Input aria-label="The new key's name" spellCheck={false} placeholder="Name" autoFocus value={name} onChange={(event) => setName(event.target.value)} className="h-7 min-w-0 flex-1 basis-full font-mono text-xs md:text-xs" />
			<NativeSelect aria-label="Kind" size="sm" value={kind} onChange={(event) => setKind(event.target.value as KeyKind)}>
				<NativeSelectOption value="string">string</NativeSelectOption>
				<NativeSelectOption value="hash">hash</NativeSelectOption>
				<NativeSelectOption value="zset">sorted set</NativeSelectOption>
			</NativeSelect>
			{scopes.length > 1 && (
				<NativeSelect aria-label="Whose keys it's among" size="sm" value={scope} onChange={(event) => setScope(event.target.value)}>
					{scopes.map((one) => (
						<NativeSelectOption key={one} value={one}>
							{one === "global" ? "global" : "this subreddit's"}
						</NativeSelectOption>
					))}
				</NativeSelect>
			)}
			<span className="flex-1" />
			<SmallButton onClick={onCancel}>Cancel</SmallButton>
			<Button type="submit" size="xs" disabled={!name}>
				Next
			</Button>
		</form>
	)
}

/**
 * Everything the app has stored, to read and to change. The emulator says when any of it changes, and it's asked
 * for again then, so it shows as it's written. The list comes a page at a time, narrowed by the emulator, since an
 * app can keep thousands.
 */
export function Redis() {
	const { kept } = useShell()
	const [filter, setFilter] = useState("")
	const [limit, setLimit] = useState(PAGE)
	const [picked, setPicked] = useState<Picked>()
	const [naming, setNaming] = useState(false)
	const listed = useAsked<RedisKeys>(about("/__emu/redis", { match: filter, limit: String(limit) }), kept.redis, { keep: true })
	// The key being looked at is looked at again with every change, since it may be what changed.
	const value = useAsked<RedisValue>(picked && about("/__emu/redis/key", { scope: picked.scope, key: picked.key }), kept.redis)
	const keys = listed?.keys ?? []
	const more = (listed?.matching ?? 0) - keys.length
	const isPicked = (entry: { scope: string; key: string }) => picked?.key === entry.key && picked?.scope === entry.scope
	// What the picked key holds, to read and to change. It opens under the key's own line in the list.
	const opened = !picked ? null : value === undefined ? (
		<Code id="redis-value">{`${picked.key}\n\n…`}</Code>
	) : (
		// A key of its own each, so that what's typed for one is never another's.
		<KeyEditor key={`${picked.scope} ${picked.key}`} picked={picked} value={value} onGone={() => setPicked(undefined)} under={keys.some(isPicked)} />
	)
	return (
		<>
			<div className="mb-2 flex items-center gap-1.5">
				<Input
					aria-label="Filter keys"
					spellCheck={false}
					placeholder={`Filter ${many(listed?.total ?? 0, "key")}`}
					value={filter}
					onChange={(event) => {
						setFilter(event.target.value)
						setLimit(PAGE)
					}}
				/>
				<StandardTooltip text="New key">
					<Button variant="outline" size="icon" aria-label="New key" onClick={() => setNaming(!naming)}>
						<Plus />
					</Button>
				</StandardTooltip>
			</div>
			{naming && (
				<NewKey
					scopes={listed?.scopes ?? []}
					onCancel={() => setNaming(false)}
					onMade={(made) => {
						setNaming(false)
						setPicked(made)
					}}
				/>
			)}
			{/* A key that isn't in the list, being made or narrowed out of it, is opened above it. */}
			{picked && !keys.some(isPicked) && <div className="mb-3 border-b border-border pb-3">{opened}</div>}
			{keys.length ? (
				<div>
					{keys.map((entry) => (
						<div key={`${entry.scope} ${entry.key}`}>
							{/* The whole line opens the key, and closes it again. */}
							<button
								type="button"
								className={cn("group flex h-10 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm outline-none hover:bg-(--surface-hover) focus-visible:ring-2 focus-visible:ring-ring", isPicked(entry) && "bg-(--surface-hover)")}
								aria-expanded={isPicked(entry)}
								data-key={entry.key}
								onClick={() => setPicked(isPicked(entry) ? undefined : { scope: entry.scope, key: entry.key })}
							>
								<ChevronRight className="size-4 flex-none text-(--muted) transition-transform group-aria-expanded:rotate-90" aria-hidden="true" />
								{/* The whole name, for one too long for its line. */}
								<StandardTooltip text={entry.key}>
									<Grow className="font-mono text-(--text)">{entry.key}</Grow>
								</StandardTooltip>
								<span className="flex-none text-xs text-(--muted)">
									{entry.scope === "global" ? "global · " : ""}
									{entry.type} · {entry.size}
									{entry.expiresAt ? ` · goes in ${until(entry.expiresAt)}` : ""}
								</span>
							</button>
							{/* Under its line and set in from it, so it reads as that key's and not as the next thing in the list. */}
							{isPicked(entry) && <div className="mt-1.5 mb-3 ml-[11px] border-l border-border pl-3">{opened}</div>}
						</div>
					))}
					{more > 0 && (
						<Row>
							<Grow className="text-muted-foreground">{many(more, "more key")}</Grow>
							<SmallButton onClick={() => setLimit(limit + PAGE)}>Show more</SmallButton>
						</Row>
					)}
				</div>
			) : (
				listed && <Nothing>{listed.total ? "No key has that in its name" : "Nothing stored"}</Nothing>
			)}
		</>
	)
}
