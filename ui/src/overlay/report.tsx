import { useState } from "react"
import { closeDialog, showContent } from "@/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { act } from "@/emu"
import { get } from "@/store"

/** What Reddit offers to report something for, after the subreddit's own rules. The app is told the one chosen. */
const REASONS = [
	"Harassment",
	"Threatening violence",
	"Hate",
	"Minor abuse or sexualization",
	"Sharing personal information",
	"Non-consensual intimate media",
	"U.S. Take It Down Act",
	"Prohibited transaction",
	"Impersonation",
	"Manipulated Content",
	"Copyright violation",
	"Trademark violation",
	"Self-harm or suicide",
	"Spam",
	"Contributor Program violation",
]

function ReportForm({ targetId }: { targetId: string }) {
	const rules = `Breaks r/${get().data?.subreddit.name} rules`
	const [reason, setReason] = useState<string>()
	const [rule, setRule] = useState("")
	const send = async () => {
		if (!reason) return
		await act("report", { targetId, reason: reason === rules ? rule.trim() || rules : reason })
		closeDialog()
	}
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault()
				void send()
			}}
		>
			<div className="flex flex-wrap gap-2" role="group" aria-label="Reason">
				{[rules, ...REASONS].map((one) => (
					<Button key={one} type="button" variant={reason === one ? "default" : "secondary"} size="sm" className="rounded-full px-3" aria-pressed={reason === one} onClick={() => setReason(one)}>
						{one}
					</Button>
				))}
			</div>
			{reason === rules && <Input className="mt-3" name="rule" aria-label="Which rule" placeholder="Which rule? The app is told what's written here" value={rule} onChange={(event) => setRule(event.target.value)} autoFocus />}
			<div className="mt-4 flex justify-end">
				<Button type="submit" disabled={!reason}>
					Submit
				</Button>
			</div>
		</form>
	)
}

/** Asks what's wrong with a post or a comment, then reports it as the viewer. */
export function report(targetId: string) {
	showContent("Submit a report", <ReportForm targetId={targetId} />, { description: `The app hears of it in ${targetId.startsWith("t1_") ? "onCommentReport" : "onPostReport"}, with the reason.` })
}
