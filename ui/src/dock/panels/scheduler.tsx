import { Line, Nothing, PillButton, Section } from "@/components/reddit"
import { act } from "@/emu"
import { until, useShell } from "@/store"

/** The app's tasks, to run by hand, and the jobs it has started that are waiting to come due. */
export function Scheduler() {
	const data = useShell().data!
	return (
		<>
			{data.tasks.length > 0 && (
				<Section title="Tasks">
					{data.tasks.map((task) => (
						<Line key={task.name} title={task.name} under={task.cron ? (data.cron ? task.cron : `${task.cron}, off`) : "On demand"}>
							<PillButton aria-label={`Run ${task.name}`} onClick={() => void act("task", { name: task.name })}>
								Run
							</PillButton>
						</Line>
					))}
				</Section>
			)}
			<Section title="Waiting">
				{data.jobs.length ? data.jobs.map((job, index) => <Line key={index} title={job.name} aside={job.runAt ? `in ${until(job.runAt)}` : job.cron} />) : <Nothing>Nothing waiting</Nothing>}
			</Section>
		</>
	)
}
