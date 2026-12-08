import type { HTMLAttributes } from "react"
import { cn } from "@/lib/utils"
import { useShell } from "@/store"

/** Colours far enough apart to tell people by, each with the white figure plain on it. */
const COLOURS = ["#ff4500", "#0079d3", "#46d160", "#ffb000", "#7193ff", "#ff585b", "#db0064", "#00a6a5", "#9147ff", "#ff66ac", "#a5a4a4", "#ea0027"]

/** A colour of somebody's own, from their name, so that the same person is the same colour wherever they're drawn. */
const colourOf = (name: string): string => {
	// FNV-1a: names that differ by a letter at the end land far apart.
	let hash = 2166136261
	for (const character of name.toLowerCase()) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
	return COLOURS[(hash >>> 0) % COLOURS.length]!
}

/**
 * Somebody's picture, as Reddit gives one beside their name: their own, where the config gave them a `snoovatar`, and
 * otherwise a figure on a colour of their own. What's put inside it goes over it, like the mark of what a moderator did.
 */
export function Avatar({ name, className, children, ...rest }: { name: string } & HTMLAttributes<HTMLSpanElement>) {
	const picture = useShell().data?.users.find((user) => user.name === name)?.snoovatar
	return (
		<span className={cn("avatar", className)} style={picture ? undefined : { background: colourOf(name) }} {...rest}>
			{picture ? (
				<img src={picture} alt="" />
			) : (
				<svg className="avatar-figure" viewBox="0 0 24 24" aria-hidden="true">
					<circle cx="12" cy="9.5" r="4.5" />
					<path d="M3.5 24c.6-5.2 4.1-8.5 8.5-8.5s7.9 3.3 8.5 8.5z" />
				</svg>
			)}
			{children}
		</span>
	)
}
