import { plain, setting, tried, type Known, type Suite } from "./run.ts"

/**
 * What an app's new version finds of what the version before it left, and what it's told as it arrives. That takes
 * two uploads, and every recording is one: `upgrading`, near the end of a recording's run, leaves three jobs and
 * notes them, and `upgraded`, which the next version runs in its upgrade trigger before anything else, says what's
 * become of them. The first recording after these were written has nothing left for it, and says so.
 *
 * The jobs are a month off, so they're still to come however long it is between recordings, and the recurring one
 * comes round once a year. Each version takes away what the one before left.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Where a version notes what it left for the next. */
export const LEFT = "probe:upgrade:left"
/** Where the upgrade trigger's body is kept, for `upgraded` to read. */
export const ARRIVED = "probe:upgrade:arrived"

const MONTH = 30 * 86_400_000
/** A task no version of the probe has. */
const NOBODYS = "a-task-no-version-has"
/** Once a year, so the job started with it doesn't run between one recording and the next. */
const YEARLY = "0 0 1 1 *"

type Left = { version: string; runAt: number; oneOff: string; unknown: string; recurring: string; cron: { id: string; name: string }[] }

const leftBefore = async (redis: any): Promise<Left | null> => JSON.parse((await redis.get(LEFT)) ?? "null")

/** Takes away what a version left, whoever's taking it. */
const takeAway = async (scheduler: any, redis: any, left: Left): Promise<void> => {
	for (const id of [left.oneOff, left.unknown, left.recurring]) await scheduler.cancelJob(id).catch(() => undefined)
	await redis.del(LEFT)
}

export const upgrading: Suite = {
	subject: (sdk) => sdk,
	atOnce: 1,
	cases: {
		"three jobs left for the next version": async ({ scheduler, redis, context }) => {
			// Left by a version whose next never ran `upgraded`, as when its trigger never came.
			const stale = await leftBefore(redis)
			if (stale) await takeAway(scheduler, redis, stale)
			const runAt = Date.now() + MONTH
			const ids: Record<string, string> = {}
			const queue = (as: string, job: Record<string, unknown>) => tried(async () => void (ids[as] = await scheduler.runJob(job)))
			const queued = {
				"a one-off job, a month off, for a task this version has": await queue("oneOff", { name: "tick", runAt: new Date(runAt), data: { key: "upgrade" } }),
				"a one-off job, a month off, for a task no version has": await queue("unknown", { name: NOBODYS, runAt: new Date(runAt) }),
				"a recurring job, once a year": await queue("recurring", { name: "tick", cron: YEARLY, data: { key: "upgrade" } }),
			}
			const listed: any[] = await scheduler.listJobs()
			// devvit.json's own cron tasks are listed beside them, and the next version is asked whether it has the same ones.
			const cron = listed.filter((job) => job.cron && !Object.values(ids).includes(job.id)).map((job) => ({ id: job.id, name: job.name }))
			await redis.set(LEFT, JSON.stringify({ version: context.appVersion, runAt, ...ids, cron } satisfies Partial<Left>))
			return {
				...queued,
				"devvit.json's cron tasks, listed beside them": cron.map((job) => job.name).sort(),
				// The probe runs each suite in a job of its own, a one-off that was due when it started.
				"the job this suite is running in, listed while it runs": listed.some((job) => job.name === "suite" && job.data?.suite === "upgrading"),
			}
		},
	},
}

export const upgraded: Suite = {
	subject: (sdk) => sdk,
	atOnce: 1,
	cases: {
		"what the version before left, as this one finds it": async ({ scheduler, redis, context }) => {
			const left = await leftBefore(redis)
			if (!left) return "(not asked: no version before this one left anything)"
			if (left.version === context.appVersion) return "(not asked: what's left was left by this version)"
			try {
				const jobs: any[] = await scheduler.listJobs()
				const theirs = [left.oneOff, left.unknown, left.recurring]
				const found = (id: string) => {
					const job = jobs.find((one) => one.id === id)
					if (!job) return "not listed"
					return {
						name: job.name,
						...(job.runAt ? { runAt: Math.abs(new Date(job.runAt).getTime() - left.runAt) < 1000 ? "as it was asked for" : "another time" } : {}),
						...(job.cron ? { cron: job.cron } : {}),
						data: job.data ?? "<undefined>",
					}
				}
				return {
					"a one-off job, for a task this version has": found(left.oneOff),
					"a one-off job, for a task no version has": found(left.unknown),
					"a recurring job it started": found(left.recurring),
					// devvit.json's own, which this version has as the one before did: whether each is the one that was listed then.
					"devvit.json's cron tasks": jobs.filter((job) => job.cron && !theirs.includes(job.id)).map((job) => ({ name: job.name, cron: job.cron, id: left.cron.some((was) => was.id === job.id) ? "the same as before" : "another" })),
					"anything else": jobs.filter((job) => !job.cron && !theirs.includes(job.id)).map((job) => job.name),
				}
			} finally {
				await takeAway(scheduler, redis, left)
			}
		},
		"what onAppUpgrade carried": async (sdk) => {
			const sent = JSON.parse((await sdk.redis.get(ARRIVED)) ?? "null")
			if (!sent) return "(not asked: the upgrade trigger didn't come)"
			// Whoever installed the new version is a person, whose name and id are nobody else's business.
			const installer: Known = [
				[sent.installer?.id ?? "", "the installer's id"],
				[sent.installer?.name ?? "", "the installer"],
			]
			return plain(sent, [...installer, ...(await setting(sdk))])
		},
	},
}
