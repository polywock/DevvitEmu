import { Bot, Flag } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { StandardTooltip } from "@/components/standard-tooltip"
import type { Comment, Post } from "@/types"

/** Whether there's anything said of something for moderators to look at. */
export const flagged = (thing: Post | Comment): boolean => thing.userReports.length > 0 || thing.modReports.length > 0 || thing.heldFor !== undefined

/**
 * What's been said of a post or a comment for its moderators, as Reddit puts it under the title or the name, beside
 * flair: why AutoModerator is holding it, each moderator's report with who made it, and each reason it was reported
 * for, with how many gave it. For moderators only; whoever's drawing it says so.
 */
export function Flags({ thing }: { thing: Post | Comment }) {
	return (
		<>
			{thing.heldFor !== undefined && (
				<StandardTooltip text="Held by AutoModerator until a moderator approves or removes it">
					<span className="flag">
						<Bot aria-hidden="true" />
						AutoModerator{thing.heldFor ? `: ${thing.heldFor}` : ""}
					</span>
				</StandardTooltip>
			)}
			{thing.modReports.map((report) => (
				<StandardTooltip key={`m ${report.by}`} text={`Reported by u/${report.by}, a moderator`}>
					<span className="flag">
						<Avatar name={report.by} className="is-flag" />
						{report.reason}
					</span>
				</StandardTooltip>
			))}
			{thing.userReports.map((report) => (
				<StandardTooltip key={`u ${report.reason}`} text={`Reported by ${report.count === 1 ? "somebody" : `${report.count} people`}, who Reddit doesn't name`}>
					<span className="flag">
						<Flag aria-hidden="true" />
						{report.reason}
						{report.count > 1 && <span className="flag-count">{report.count}</span>}
					</span>
				</StandardTooltip>
			))}
		</>
	)
}
