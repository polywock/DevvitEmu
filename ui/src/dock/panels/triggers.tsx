import { Line, PillButton } from "@/components/reddit"
import { StandardTooltip } from "@/components/standard-tooltip"
import { act } from "@/emu"
import { topRoute, useShell } from "@/store"

/** The triggers the app listens for, each to send by hand, about the post that's open or the newest. */
export function Triggers() {
	const s = useShell()
	const data = s.data!
	const route = topRoute(s)
	return (
		<>
			{data.triggers.map((name) => (
				<Line key={name} title={name}>
					<StandardTooltip text="Sends it now, about the post that's open, or the newest">
						<PillButton aria-label={`Send ${name}`} onClick={() => void act("trigger", { name, postId: route.name === "post" ? route.id : undefined })}>
							Send
						</PillButton>
					</StandardTooltip>
				</Line>
			))}
		</>
	)
}
