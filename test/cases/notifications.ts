import { asked, withPost } from "./api.ts"
import { setting, type Known, type Suite } from "./run.ts"

/**
 * Notifications and the games drawer's badge, as `@devvit/notifications` asks Reddit for them. What's sent goes to
 * whoever moderates the subreddit besides the app, who hasn't opted in to the probe's notifications: a suite runs
 * with nobody signed in, so it can't opt anybody in, and nothing reaches anyone's phone. What's asked is what Reddit
 * answers: whether somebody who hasn't opted in counts, and what becomes of an id nobody has.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A moderator of the subreddit who isn't the app, with what to call them in a record. */
const moderator = async (sdk: any): Promise<{ id: string; known: Known }> => {
	const app = await sdk.reddit.getAppUser()
	const mods: any[] = await sdk.reddit.getModerators({ subredditName: sdk.context.subredditName }).all()
	const mod = mods.find((one) => one.id !== app.id)
	if (!mod) throw new Error("the subreddit has no moderator but the app")
	return { id: mod.id, known: [[mod.id, "a moderator's id"], [mod.username, "a moderator"]] }
}

/** An id of the right shape that nobody has. */
const NOBODY = "t2_zzzzzzzzzz"

/** A notification as `enqueue` takes it, about a post, to these people. */
const about = (post: any, userIds: string[]) => ({ title: "A probe's notification", body: "Nobody is meant to see this.", recipients: userIds.map((userId) => ({ userId, link: post.id, data: { probe: "yes" } })) })

export const notifications: Suite = {
	subject: (sdk) => sdk,
	// The badge is one to an app, and the cases that send and that badge look at what's become of it.
	atOnce: 1,
	cases: {
		"who's opted in, and whether a moderator is": async (sdk) => {
			const { id, known } = await moderator(sdk)
			const all = [...known, ...(await setting(sdk))]
			return {
				listed: await asked(() => sdk.notifications.listOptedInUsers({}), all),
				"the moderator": await asked(() => sdk.notifications.isOptedIn(id), all),
				"an id nobody has": await asked(() => sdk.notifications.isOptedIn(NOBODY), all),
			}
		},
		"a notification to somebody who hasn't opted in, to an id nobody has, and to nobody": withPost("text", async (post, known, sdk) => {
			const { id, known: theirs } = await moderator(sdk)
			const all = [...known, ...theirs, [NOBODY, "nobody's id"] as [string, string]]
			return {
				"to the moderator": await asked(() => sdk.notifications.enqueue(about(post, [id])), all),
				"to an id nobody has": await asked(() => sdk.notifications.enqueue(about(post, [NOBODY])), all),
				"to them both": await asked(() => sdk.notifications.enqueue(about(post, [id, NOBODY])), all),
				"to nobody": await asked(() => sdk.notifications.enqueue(about(post, [])), all),
			}
		}),
		"the games drawer's badge, on a post and taken away": withPost("the app's own", async (post, known, sdk) => {
			const until = new Date(Date.now() + 3_600_000)
			try {
				return {
					"before": await asked(() => sdk.notifications.getGameBadgeStatus(), known),
					"shown, for an hour": await asked(() => sdk.notifications.requestShowGameBadge({ post: post.id, expiresAt: until }), known),
					"after": await asked(() => sdk.notifications.getGameBadgeStatus(), known),
					"its time, as asked": await asked(async () => {
						const status = await sdk.notifications.getGameBadgeStatus()
						return status?.expiresAt ? Math.round((new Date(status.expiresAt).getTime() - until.getTime()) / 1000) : "none given back"
					}, known),
					"taken away": await asked(() => sdk.notifications.dismissGameBadge(), known),
					"after that": await asked(() => sdk.notifications.getGameBadgeStatus(), known),
				}
			} finally {
				await sdk.notifications.dismissGameBadge().catch(() => undefined)
			}
		}),
		"the games drawer's badge on a post that isn't there, and with no time": async (sdk) => {
			const known = await setting(sdk)
			try {
				return {
					"a post that isn't there": await asked(() => sdk.notifications.requestShowGameBadge({ post: "t3_zzzzzzz" }), known),
					"then": await asked(() => sdk.notifications.getGameBadgeStatus(), known),
				}
			} finally {
				await sdk.notifications.dismissGameBadge().catch(() => undefined)
			}
		},
	},
}
