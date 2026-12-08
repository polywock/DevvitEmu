import type { ReactElement, ReactNode } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * What a `title` would say of something, in the shell's own dress: shown when the pointer rests on whatever this is
 * around, or the keyboard reaches it. It's the one way the shell says such a thing, so every one looks and behaves
 * alike. With nothing to say, it's only what it's around.
 *
 * `quiet` has it say nothing for now. That's not the same as leaving it out, which would put what it's around
 * somewhere else in the page's tree and so make it anew: a menu that's found by the button that opened it would
 * lose its place.
 */
export function StandardTooltip({ text, side, quiet, children }: { text: ReactNode; side?: "top" | "bottom" | "left" | "right"; quiet?: boolean; children: ReactElement }) {
	if (!text) return children
	return (
		<Tooltip disabled={quiet}>
			<TooltipTrigger render={children} />
			{/* As it's written, line for line: some of what's said is a list. */}
			<TooltipContent side={side} className="block text-[13px] whitespace-pre-line">
				{text}
			</TooltipContent>
		</Tooltip>
	)
}
