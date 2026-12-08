import { type CSSProperties, type ReactElement, type ReactNode, useRef, useState } from "react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { StandardTooltip } from "@/components/standard-tooltip"
import type { MenuEntry } from "@/types"

/** An entry as it reads in a menu: its icon where it has one, as Reddit's menus have, then what it is and what's said of it. */
const Line = ({ entry }: { entry: NonNullable<MenuEntry> }) => (
	<>
		{entry.icon && <entry.icon className="size-4.5 flex-none text-foreground" aria-hidden="true" />}
		<span className="flex min-w-0 flex-col">
			<span>{entry.label}</span>
			{entry.what && <span className="text-xs leading-snug text-muted-foreground">{entry.what}</span>}
		</span>
	</>
)

/**
 * A menu of things to do, opened by `trigger`. What's in it is asked for when it's opened, so it's about how things
 * stand then. Where any entry says whether it's `chosen`, the menu is a choice of one, and the one chosen is marked.
 */
export function Menu({
	trigger,
	entries,
	align = "end",
	tip,
	card,
}: {
	trigger: ReactElement
	entries: () => MenuEntry[]
	align?: "start" | "center" | "end"
	/** What's said of what opens it, when the pointer rests there. */
	tip?: string
	/** Something to read at the top, before what can be done: who someone is, over what can be done about them. */
	card?: () => ReactNode
}) {
	const [open, setOpen] = useState(false)
	const opener = useRef<HTMLButtonElement>(null)
	const list = open ? entries() : []
	const choice = list.some((entry) => entry && entry.chosen !== undefined)
	const chosen = list.find((entry) => entry?.chosen)?.label
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			{/* Not while it's open: what's in the menu says more than a word about it could. It's hushed and not taken
			    away, since the menu is placed by this button, which taking it away would make anew. */}
			<StandardTooltip text={tip} quiet={open}>
				<DropdownMenuTrigger ref={opener} render={trigger} />
			</StandardTooltip>
			<DropdownMenuContent align={align} className="w-auto max-w-80 min-w-50" style={open ? colorsOf(opener.current) : undefined}>
				{open && card?.()}
				{open && card && list.length > 0 && <DropdownMenuSeparator />}
				{choice ? (
					<DropdownMenuRadioGroup value={chosen}>
						{list.map(
							(entry) =>
								entry && (
									<DropdownMenuRadioItem key={entry.label} value={entry.label} closeOnClick onClick={entry.run} className="items-start py-1.5" {...dataOf(entry)}>
										<Line entry={entry} />
									</DropdownMenuRadioItem>
								),
						)}
					</DropdownMenuRadioGroup>
				) : (
					list.map((entry, index) =>
						entry ? (
							<DropdownMenuItem key={entry.label} onClick={entry.run} className="gap-2.5 py-1.5" {...dataOf(entry)}>
								<Line entry={entry} />
							</DropdownMenuItem>
						) : (
							<DropdownMenuSeparator key={index} />
						),
					)
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	)
}

/**
 * A menu opened from the subreddit's page, or the dock beside it, is in the subreddit's colours, as Reddit's are: its background, its words,
 * what's under the pointer and its lines. The menu is drawn outside the page, so it's told them, in the shell's own
 * names, which shadcn's are written as (`@theme inline` in index.css).
 */
function colorsOf(opener: HTMLElement | null): CSSProperties | undefined {
	const stage = opener?.closest<HTMLElement>("#stage, #dock")
	if (!stage) return undefined
	const read = (name: string) => getComputedStyle(stage).getPropertyValue(name).trim()
	const line = read("--menu-line")
	return {
		"--surface": read("--menu-bg"),
		"--surface-2": read("--surface-hover"),
		"--text": read("--text"),
		"--muted": read("--muted"),
		...(line ? { "--line": line } : {}),
	} as CSSProperties
}

const dataOf = (entry: NonNullable<MenuEntry>) => Object.fromEntries(Object.entries(entry.data ?? {}).map(([name, value]) => [`data-${name}`, value]))
