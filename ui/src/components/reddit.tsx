// The dock's panels, drawn as if Reddit had made them: the parts of Reddit's own settings pages, in its colours, which
// are the page's, the subreddit's where it has them. A panel made of these reads as more of the same page: a row is a
// label on the left and its value on the right, in plain text, and what explains it is said when the pointer rests
// on it, not under it. A value that's chosen opens a menu, the shell's own, never a native select.

import { ChevronDown } from "lucide-react"
import type * as React from "react"
import { StandardTooltip } from "@/components/standard-tooltip"
import { cn } from "@/lib/utils"

/**
 * One setting: what it is on the left, and what it's set to on the right. With `tip`, the label says more when the
 * pointer rests on it, as an `Explained` does.
 */
export function Row({ label, labelId, tip, children, className }: { label: React.ReactNode; labelId?: string; tip?: React.ReactNode; children: React.ReactNode; className?: string }) {
	return (
		<div className={cn("flex h-11 items-center justify-between gap-3", className)}>
			{/* Where there isn't room for both, the value gives way: the label says what the row is. */}
			<span className="flex-none text-sm whitespace-nowrap text-(--text)">
				{tip ? (
					<Explained id={labelId} tip={tip}>
						{label}
					</Explained>
				) : (
					<span id={labelId}>{label}</span>
				)}
			</span>
			<span className="flex min-w-0 items-center justify-end">{children}</span>
		</div>
	)
}

/**
 * Words that say more when the pointer rests on them, or the keyboard reaches them, which a dotted underline tells:
 * a label short enough to read at a glance, with what it means a moment away.
 */
export function Explained({ tip, id, children }: { tip: React.ReactNode; id?: string | undefined; children: React.ReactNode }) {
	return (
		<StandardTooltip text={tip}>
			<span id={id} tabIndex={0} className="cursor-help rounded-sm underline decoration-(--muted) decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
				{children}
			</span>
		</StandardTooltip>
	)
}

/** What a value looks like: plain text, quietly shaded under the pointer, with a chevron where it opens a choice. */
const VALUE = "inline-flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-full pr-2 pl-3 text-sm text-(--text) outline-none hover:bg-(--surface-hover) focus-visible:ring-2 focus-visible:ring-ring"

/** A value that opens a menu. `tip` says what it does, when the pointer rests on it. */
export function ValueButton({ tip, className, children, ...props }: { tip?: string } & React.ComponentProps<"button">) {
	const button = (
		<button type="button" className={cn(VALUE, className)} {...props}>
			<span className="truncate">{children}</span>
			<ChevronDown className="size-4 flex-none text-(--muted)" aria-hidden="true" />
		</button>
	)
	return tip ? <StandardTooltip text={tip}>{button}</StandardTooltip> : button
}

/** Reddit's switch: on is the page's main colour, off is its secondary one. */
export function Switch({ checked, onChange, className, ...props }: { checked: boolean; onChange(checked: boolean): void } & Omit<React.ComponentProps<"button">, "onChange">) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			onClick={() => onChange(!checked)}
			className={cn("relative mr-2 h-6 w-10 flex-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring", checked ? "bg-(--button-blue)" : "bg-(--surface-2-hover)", className)}
			{...props}
		>
			<span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
		</button>
	)
}

/**
 * A value that's typed, in a box on the page's secondary colour. It's given once it's left or Enter is pressed, and
 * not at every key, and Escape puts back what was there.
 */
export function TextValue({ value, onChange, className, ...props }: { value: string; onChange(value: string): void } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
	return (
		<input
			// What's typed is the box's own until it's given. Made again when the value is another.
			key={value}
			type="text"
			defaultValue={value}
			spellCheck={false}
			autoComplete="off"
			onBlur={(event) => event.currentTarget.value !== value && onChange(event.currentTarget.value)}
			onKeyDown={(event) => {
				if (event.key === "Escape") event.currentTarget.value = value
				if (event.key === "Escape" || (event.key === "Enter" && !event.nativeEvent.isComposing)) event.currentTarget.blur()
			}}
			className={cn("mr-2 h-8 w-40 min-w-0 rounded-full bg-(--surface-2) px-3 text-sm text-(--text) outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
			{...props}
		/>
	)
}

/** A button as Reddit's secondary ones are: a pill on the page's secondary colour. */
export function PillButton({ className, ...props }: React.ComponentProps<"button">) {
	return <button type="button" className={cn("inline-flex h-8 items-center rounded-full bg-(--surface-2) px-3 text-sm font-semibold text-(--text) outline-none hover:bg-(--surface-2-hover) focus-visible:ring-2 focus-visible:ring-ring", className)} {...props} />
}

/** A line between parts of a panel, as Reddit's settings draw one. */
export const Rule = () => <hr className="my-2 border-(--line)" />

/** A part of a panel under a heading, as Reddit's settings pages group theirs: quiet, so what's under it is what's read. */
export function Section({ title, className, children }: { title: React.ReactNode; className?: string; children: React.ReactNode }) {
	return (
		<section className={cn("mt-4 first:mt-0", className)}>
			<h3 className="mb-1 text-xs font-semibold text-(--muted)">{title}</h3>
			{children}
		</section>
	)
}

/**
 * One thing in a list, as a row of General is drawn: what it is in the page's own colour, and under it, where
 * there's more to say, a quieter line. `aside` is said on the right, quietly, before whatever's done with it.
 */
export function Line({ title, under, aside, lead, className, children, ...props }: { title: React.ReactNode; under?: React.ReactNode; aside?: React.ReactNode; lead?: React.ReactNode } & Omit<React.ComponentProps<"div">, "title">) {
	return (
		<div className={cn("flex min-h-11 min-w-0 items-center gap-3 py-1.5", className)} {...props}>
			{lead}
			<div className="min-w-0 flex-1">
				<div className="truncate text-sm text-(--text)">{title}</div>
				{under && <div className="truncate text-xs text-(--muted)">{under}</div>}
			</div>
			{aside !== undefined && <span className="flex-none text-xs text-(--muted)">{aside}</span>}
			{children}
		</div>
	)
}

/** What a list says when there's nothing in it, in as few words as it takes. */
export function Nothing({ children }: { children: React.ReactNode }) {
	return <p className="py-6 text-center text-sm text-(--muted)">{children}</p>
}
