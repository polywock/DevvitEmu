import { Button } from "@/components/ui/button"
import { act } from "@/emu"
import { cn } from "@/lib/utils"
import { useShell } from "@/store"

const PRE = "mt-2 max-h-55 overflow-auto font-mono text-xs leading-[1.4] whitespace-pre-wrap text-foreground"

/** Over the page while Reddit is being set up, and when something went wrong setting it up. */
export function Banner() {
	const { data } = useShell()
	if (!data || (data.phase === "ready" && !data.serverError)) return null
	const failed = data.phase === "error" || Boolean(data.serverError)
	return (
		<div className={cn("flex-none border-b border-border bg-background px-4 py-2.5 text-[13px]", failed && "text-destructive")} id="banner">
			{data.serverError ? (
				<>
					The app's server failed to load. Fix it and it loads again by itself.
					<pre className={PRE}>{data.serverError}</pre>
				</>
			) : data.phase === "error" ? (
				<>
					Seeding failed, so this Reddit is only partly filled.{" "}
					<Button variant="outline" size="xs" onClick={() => void act("reset", {})}>
						Try again
					</Button>
					<pre className={PRE}>{data.error ?? ""}</pre>
				</>
			) : (
				`Setting up r/${data.subreddit.name}… ${data.posts.length} posts so far.`
			)}
		</div>
	)
}
