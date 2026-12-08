import { tried, type Suite } from "./run.ts"

/**
 * How often a recurring job runs, by the cron line it's started with: one of six fields, the first being seconds,
 * and one of five. Devvit's schema for devvit.json says a cron line may have "a six-part version with second-level
 * granularity". This asks what Reddit does with one.
 *
 * Two suites, since it takes time: `ticking` starts the jobs, and `ticked`, two and a half minutes later, says how
 * far apart each one's runs were, and of the two that go every minute, started at different points in their minute,
 * whether each ran in the first minute after it was started and when in the minute it ran. They need a scheduler
 * task called `tick` in devvit.json, which keeps when it ran under the key it's handed.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Where the probe's `tick` task keeps when it ran, a sorted set to a job's key, scored by the time. */
export const TICKS = "probe:ticks"

/**
 * Long enough for a job that runs every minute to have run twice, wherever in the minute it was started. Reddit runs
 * one late in the minute, and a few seconds later some minutes than others, so 130 seconds now and then saw one run.
 */
const SECONDS = 150
/** How long after the first the second job that runs every minute is started, so the two start at different points in their minute. */
const LATER = 12_000
const KEYS = ["six", "five", "five-later"]

const stop = async (scheduler: any): Promise<void> => {
	for (const job of await scheduler.listJobs()) if (job.name === "tick") await scheduler.cancelJob(job.id)
}

export const ticking: Suite = {
	subject: (sdk) => sdk,
	atOnce: 1,
	cases: {
		"a recurring job is started, by a cron line with seconds and by one without": async ({ scheduler, redis }) => {
			// Whatever an earlier run left going would be counted too.
			await stop(scheduler)
			for (const key of KEYS) await redis.del(`${TICKS}:${key}`)
			// When each was started, which `ticked` measures its runs from.
			const start = async (key: string, cron: string): Promise<string> => {
				await redis.set(`${TICKS}:${key}:started`, String(Date.now()))
				return tried(() => scheduler.runJob({ name: "tick", cron, data: { key } }))
			}
			const six = await start("six", "*/10 * * * * *")
			const five = await start("five", "* * * * *")
			await new Promise((resolve) => setTimeout(resolve, LATER))
			return {
				"every ten seconds, in six fields": six,
				"every minute, in five": five,
				"every minute, in five, started a little later": await start("five-later", "* * * * *"),
			}
		},
	},
}

export const ticked: Suite = {
	subject: (sdk) => sdk,
	atOnce: 1,
	waitFirst: SECONDS,
	cases: {
		"how far apart each one's runs were": async ({ scheduler, redis }) => {
			await stop(scheduler)
			const runsOf = async (key: string): Promise<number[]> => {
				const times: number[] = (await redis.zRange(`${TICKS}:${key}`, 0, -1)).map((kept: any) => Number(kept.score)).sort((a: number, b: number) => a - b)
				// Reddit runs a job twice now and then: two within a couple of seconds are one run.
				return times.filter((at, index) => index === 0 || at - times[index - 1]! > 2000)
			}
			const apart = (runs: number[]): string => {
				if (runs.length < 2) return runs.length ? "it ran once" : "it never ran"
				const gaps = runs.slice(1).map((at, index) => at - runs[index]!).sort((a, b) => a - b)
				// The middle one, to the nearest ten seconds: Reddit is a second or two late or early with any of them.
				return `about ${Math.round(gaps[Math.floor(gaps.length / 2)]! / 10_000) * 10} seconds`
			}
			/** Each run of one that goes every minute: when, from the start of the minute it ran in, and whether it ran in the first minute that began after it was started. */
			const minutely = async (key: string) => {
				const runs = await runsOf(key)
				const started = Number(await redis.get(`${TICKS}:${key}:started`))
				// Every time, for whoever reads the log: none of it goes in the record.
				console.log(`@@PROBE-TICKS ${JSON.stringify({ key, startedInItsMinute: started % 60_000, after: runs.map((at) => at - started) })}`)
				const first = Math.ceil(started / 60_000) * 60_000
				const late = Math.max(0, ...runs.map((at) => at % 60_000))
				// Which second, the log says: it was 37 to 40 when it was first asked, and may not be the same every time.
				return {
					"how far apart": apart(runs),
					"in the first minute after it was started": runs.some((at) => at >= first && at < first + 60_000) ? "it ran" : "it didn't run",
					"when in its minute": late < 5_000 ? "as the minute began" : "later in the minute",
				}
			}
			const six = await runsOf("six")
			console.log(`@@PROBE-TICKS ${JSON.stringify({ key: "six", inTheirMinute: six.map((at) => at % 60_000) })}`)
			return {
				"the one every ten seconds": apart(six),
				"the one every minute": await minutely("five"),
				"the one every minute, started a little later": await minutely("five-later"),
			}
		},
	},
}
