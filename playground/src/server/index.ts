import type { IncomingMessage } from "node:http"
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3"
import { newS3Client } from "@devvit/blob"
import { context, createServer, getServerPort, media, notifications, realtime, reddit, redis, RichTextBuilder, scheduler, settings, type Comment, type Post } from "@devvit/web/server"

/**
 * Gatekeeper: the playground's app, a small mod tool with a post of its own. It weighs up whoever posts or comments,
 * and reports or removes what a young or karma-less account writes; answers new modmail and notes what it knows of
 * whoever wrote; bans a bot from a comment's menu, with a note; and keeps a board, its post, of what it has caught,
 * live. It's here to give every part of devvit-emu's shell something to show, and it does each the way an app on
 * Reddit would. Nothing in it is the emulator's own.
 */

const DAY = 86_400_000
/** What the app uploads for its board's welcome, a badge: a picture Reddit would keep and the Media panel shows. */
const BADGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAq0lEQVR42tWXUQ7AIAhDPd1+d/8D7Bzb77KAUKXakezP0CdOLK39Ke5kbBGlwFgJz+PqfmUQqHAEMiyOCvdAlovDEAzxNARTPAUhA8AS/0Is2b2Vz6wCS9zLSQeIKkoFyBwnDSD7L8EA6CME34RsySrEpwCiazXcC5Bze68b7R8uAAIxK+52Q9RolLRitB1XuKTp17AcYLshkbBkEqZUwpZLDCYSo5nEcMqOB0G6mh9j6kIwAAAAAElFTkSuQmCC"
/** Another subreddit, where people keep a list of known bots on a wiki page, which Gatekeeper reads. */
const WATCHLIST = { subreddit: "botwatch", page: "known" }

type Verdict = { name: string; ok: boolean; why: string }
type Caught = { name: string; why: string; kind: "post" | "comment"; id: string; permalink: string; at: number }

const read = async (req: IncomingMessage): Promise<Record<string, any>> => {
	let text = ""
	for await (const chunk of req) text += chunk
	return text ? JSON.parse(text) : {}
}

const appName = async (): Promise<string> => (await reddit.getAppUser())?.username ?? context.appSlug
const isModerator = async (name: string): Promise<boolean> => (await reddit.getModerators({ subredditName: context.subredditName!, username: name }).all()).length > 0

/** The names r/botwatch lists, one to a line. Nothing, if it can't be read. */
async function watchlist(): Promise<string[]> {
	const page = await reddit.getWikiPage(WATCHLIST.subreddit, WATCHLIST.page).catch(() => undefined)
	return (page?.content ?? "").split("\n").map((line) => line.replace(/^[\s*-]*(u\/)?/, "").trim().toLowerCase()).filter(Boolean)
}

/** Weighs somebody up by what Reddit says of them, against the subreddit's settings. */
async function weigh(name: string): Promise<Verdict> {
	const user = await reddit.getUserByUsername(name)
	// Banned, shadowbanned and deleted accounts are all nobody, as Reddit answered.
	if (!user) return { name, ok: false, why: "nobody by that name: banned, shadowbanned or deleted" }
	const flair = await user.getUserFlairBySubreddit(context.subredditName!).catch(() => undefined)
	if (flair?.flairCssClass?.endsWith("proof")) return { name, ok: true, why: `trusted by flair (${flair.flairCssClass})` }
	if ((await watchlist()).includes(name.toLowerCase())) return { name, ok: false, why: `listed on r/${WATCHLIST.subreddit}` }
	const days = Math.floor((Date.now() - user.createdAt.getTime()) / DAY)
	const karma = user.linkKarma + user.commentKarma
	const problems = [
		...(days < Number((await settings.get("minAgeDays")) ?? 7) ? [`${days} ${days === 1 ? "day" : "days"} old`] : []),
		...(karma < Number((await settings.get("minKarma")) ?? 10) ? [`${karma} karma`] : []),
	]
	return { name, ok: problems.length === 0, why: problems.length ? problems.join(", ") : `${days} days old, ${karma} karma` }
}

/** Keeps what was caught, newest last, tells every board that's open, and whoever has asked to be told. */
async function caught(what: Caught): Promise<void> {
	await redis.zAdd("caught", { member: JSON.stringify(what), score: what.at })
	await redis.hIncrBy("stats", "caught", 1)
	await realtime.send("board", { caught: what })
	// Said beside the subreddit's name for a day, which Devvit can from the release after 0.15.8.
	const subreddit = (await reddit.getCurrentSubreddit()) as unknown as { setCommunityStatus?: (status: { emojiName: string; text: string; expiresAt: Date }) => Promise<void> }
	await subreddit.setCommunityStatus?.({ emojiName: "snoo_shrug", text: `Gatekeeper caught u/${what.name} at the door`, expiresAt: new Date(Date.now() + 86_400_000) })
	const { userIds } = await notifications.listOptedInUsers({})
	if (userIds.length) await notifications.enqueue({ title: "Gatekeeper caught someone", body: `u/${what.name}'s ${what.kind}: ${what.why}`, recipients: userIds.map((userId) => ({ userId: userId as `t2_${string}`, link: what.id as `t1_${string}` | `t3_${string}`, data: { name: what.name } })) })
}

/** Screens a post or a comment by its author, and acts on it as the settings say. */
async function screen(kind: "post" | "comment", id: string, author: string | undefined): Promise<void> {
	if (!author || author === (await appName()) || (await isModerator(author))) return
	await redis.hIncrBy("stats", "screened", 1)
	const verdict = await weigh(author)
	// Said on the console, which is where the shell's Activity and `emu.why` have a run's own account of itself from.
	console.log(`Gatekeeper: u/${author}'s ${kind} ${verdict.ok ? "passes" : "is caught"}: ${verdict.why}`)
	if (verdict.ok) return
	const thing: Post | Comment = kind === "post" ? await reddit.getPostById(id as `t3_${string}`) : await reddit.getCommentById(id as `t1_${string}`)
	// A choice is kept as a list of what's chosen, and its default as the one.
	const action = [(await settings.get<string | string[]>("action")) ?? "report"].flat()[0]
	if (action === "remove") await thing.remove()
	else await reddit.report(thing, { reason: `Gatekeeper: ${verdict.why}` })
	await caught({ name: author, why: verdict.why, kind, id, permalink: thing.permalink, at: Date.now() })
}

/** What the board shows. */
async function board() {
	const recent = await redis.zRange("caught", 0, 9, { by: "rank", reverse: true })
	const supporters = await redis.hGetAll("supporters")
	// How the subreddit is dressed, as its moderators set it: the board wears its icon and key colour.
	const look = (await reddit.getCurrentSubreddit()).settings
	return {
		// The Key color, which Reddit answers as `primaryColor`.
		look: { icon: look.communityIcon ?? "", key: look.primaryColor ?? "" },
		viewer: context.username ?? null,
		subreddit: context.subredditName,
		stats: await redis.hGetAll("stats"),
		modActions: await redis.hGetAll("modActions"),
		caught: recent.map((one) => JSON.parse(one.member) as Caught),
		supporters: Object.values(supporters),
		mine: Boolean(context.userId && supporters[context.userId]),
	}
}

const routes: Record<string, (sent: Record<string, any>) => Promise<unknown>> = {
	// Installed: a board to show what's caught, a wiki page saying how it works, and a word to the moderators.
	"/internal/triggers/install": async (sent) => {
		const post = await reddit.submitCustomPost({ title: "Gatekeeper board", postData: { kind: "board" } })
		// At the top of the subreddit, where moderators keep what everyone should see, in a tint of the board's own.
		await post.sticky()
		await post.setCustomPostStyles({ backgroundColor: "#EEF0FFFF", backgroundColorDark: "#15172BFF" })
		// And badged in Reddit's games drawer for its first week, so moderators find it there too.
		await notifications.requestShowGameBadge({ post: post.id, expiresAt: new Date(Date.now() + 7 * 86_400_000) })
		const image = await media.upload({ url: BADGE, type: "image" })
		const welcome = await reddit.submitComment({
			id: post.id,
			richtext: new RichTextBuilder()
				.paragraph((p) => p.text({ text: "Gatekeeper is watching the door. What it catches shows on this board as it happens." }))
				.image({ mediaUrl: image.mediaUrl }),
		})
		await welcome.distinguish(true)
		// A link to how it works, with a word on it under the link. Devvit's types have no `text` on a link before 0.15.8.
		await reddit.submitPost({ subredditName: context.subredditName!, title: "How Gatekeeper decides", url: "https://developers.reddit.com/docs", text: "What it looks at, and what to do when it's wrong. **Questions** go to modmail." } as unknown as Parameters<typeof reddit.submitPost>[0])
		await reddit.updateWikiPage({ subredditName: context.subredditName!, page: "gatekeeper", content: "# Gatekeeper\n\nScreens every post and comment by its author's age and karma, as set in the app's settings.\n\nAnyone listed on r/botwatch's `known` page is caught whatever their numbers.", reason: "Installed" })
		// What it screens by, kept where moderators can read it, under the page about it.
		const thresholds = { minAgeDays: Number((await settings.get("minAgeDays")) ?? 7), minKarma: Number((await settings.get("minKarma")) ?? 10), action: [(await settings.get<string | string[]>("action")) ?? "report"].flat()[0] }
		await reddit.updateWikiPage({ subredditName: context.subredditName!, page: "gatekeeper/thresholds", content: JSON.stringify(thresholds, null, 2), reason: "Installed" })
		await reddit.modMail.createModNotification({ subject: "Gatekeeper is installed", bodyMarkdown: "It's screening posts and comments now. Its settings say how strict it is.", subredditId: context.subredditId })
		if (sent.installer?.name) await reddit.sendPrivateMessage({ to: sent.installer.name, subject: "Welcome to Gatekeeper", text: "Your board is up, at the top of the subreddit's feed." })
		return {}
	},
	// Upgraded, as it is when a snapshot is taken up with --from: whoever it caught before is weighed again by this
	// version's rules. A few seconds on, since a job asked to run at once from here is run by the version being replaced.
	"/internal/triggers/upgrade": async () => {
		const names = new Set((await redis.zRange("caught", 0, -1)).map((one) => (JSON.parse(one.member) as Caught).name))
		for (const name of names) await scheduler.runJob({ name: "recheck", data: { name }, runAt: new Date(Date.now() + 5000) })
		return {}
	},
	"/internal/triggers/post": async (sent) => (await screen("post", sent.post.id, sent.author?.name), {}),
	"/internal/triggers/comment": async (sent) => (await screen("comment", sent.comment.id, sent.author?.name), {}),
	"/internal/triggers/count": async (sent) => (await redis.hIncrBy("stats", String(sent.type), 1), {}),
	"/internal/triggers/mod-action": async (sent) => (await redis.hIncrBy("modActions", String(sent.action), 1), {}),
	"/internal/triggers/held": async (sent) => {
		const thing = sent.post ?? sent.comment
		await caught({ name: String(sent.author), why: `held by AutoModerator: ${sent.reason}`, kind: sent.post ? "post" : "comment", id: thing.id, permalink: thing.permalink, at: Date.now() })
		return {}
	},
	// Somebody calls on Gatekeeper in a comment: "u/emu-playground check u/someone", or just its name for the caller.
	"/internal/triggers/mention": async (sent) => {
		const args: string[] = sent.mentions?.items?.[0]?.params?.args ?? []
		const name = args[0] === "check" && args[1] ? args[1].replace(/^u\//, "") : String(sent.author.name)
		const verdict = await weigh(name)
		await reddit.submitComment({ id: sent.comment.id, text: `u/${name}: ${verdict.ok ? "looks fine" : "would be caught"}, ${verdict.why}.` })
		return {}
	},
	// Someone new writes in: an answer, and a note for the moderators of what Gatekeeper makes of them.
	"/internal/triggers/modmail": async (sent) => {
		if (sent.messageAuthorType !== "participant_user" || !(await settings.get<boolean>("autoReply"))) return {}
		const { conversation } = await reddit.modMail.getConversation({ conversationId: sent.conversationId })
		if (Object.keys(conversation?.messages ?? {}).length !== 1) return {}
		await reddit.modMail.reply({ conversationId: sent.conversationId, body: String((await settings.get("replyText")) ?? "Thanks."), isAuthorHidden: true })
		const verdict = await weigh(String(sent.messageAuthor.name))
		await reddit.modMail.reply({ conversationId: sent.conversationId, body: `Gatekeeper: u/${verdict.name} ${verdict.ok ? "looks fine" : "would be caught"}, ${verdict.why}.`, isInternal: true })
		return {}
	},

	// Every hour, the tally is written down, and kept in blob storage as well.
	"/internal/tasks/tally": async () => {
		const stats = await redis.hGetAll("stats")
		await redis.hSet("tallies", { [new Date().toISOString().slice(0, 13)]: stats.caught ?? "0" })
		await exportCaught("tallies")
		return {}
	},
	// A second look at somebody, some while after they were flagged.
	"/internal/tasks/recheck": async (sent) => {
		const verdict = await weigh(String(sent.data?.name))
		await redis.hSet("rechecked", { [verdict.name]: `${verdict.ok ? "fine" : "still caught"}: ${verdict.why}` })
		return {}
	},

	"/internal/menu/new-board": async () => {
		const post = await reddit.submitCustomPost({ title: "Gatekeeper board", postData: { kind: "board" } })
		return { navigateTo: post.url }
	},
	"/internal/menu/check-user": async () => ({
		showForm: { name: "checkUser", form: { title: "Check a user", description: "As Gatekeeper would weigh them up.", fields: [{ type: "string", name: "username", label: "Username", required: true }], acceptLabel: "Check" } },
	}),
	"/internal/form/check-user": async (sent) => {
		const verdict = await weigh(String(sent.username ?? "").replace(/^u\//, ""))
		return { showToast: { text: `u/${verdict.name}: ${verdict.ok ? "fine" : "would be caught"}, ${verdict.why}`, appearance: verdict.ok ? "success" : "neutral" } }
	},
	"/internal/menu/check-author": async (sent) => {
		const verdict = await weigh((await reddit.getPostById(sent.targetId)).authorName)
		return { showToast: `u/${verdict.name}: ${verdict.ok ? "fine" : "would be caught"}, ${verdict.why}` }
	},
	"/internal/menu/flag-bot": async () => ({
		showForm: {
			name: "flagBot",
			form: {
				title: "Flag the author as a bot",
				description: "Bans them for a week, keeps a note of why, takes this comment down, and has Gatekeeper look again tomorrow.",
				fields: [
					{ type: "select", name: "why", label: "Why", options: ["Spam", "Karma farming", "Impersonation"].map((label) => ({ label, value: label })), defaultValue: ["Spam"], required: true },
					{ type: "paragraph", name: "note", label: "Note for the moderators" },
				],
				acceptLabel: "Ban",
			},
		},
	}),
	// The form knows which comment from `context.commentId`, as a form a comment's menu opened does on Reddit.
	"/internal/form/flag-bot": async (sent) => {
		const comment = await reddit.getCommentById(context.commentId!)
		const why = [sent.why ?? []].flat()[0] ?? "Spam"
		await reddit.banUser({ subredditName: context.subredditName!, username: comment.authorName, duration: 7, reason: why, note: String(sent.note ?? "") })
		await reddit.addModNote({ subreddit: context.subredditName!, user: comment.authorName, note: `${why}${sent.note ? `: ${sent.note}` : ""}`, label: "BOT_BAN", redditId: comment.id })
		await comment.remove()
		await scheduler.runJob({ name: "recheck", runAt: new Date(Date.now() + DAY), data: { name: comment.authorName } })
		return { showToast: { text: `u/${comment.authorName} is banned for a week`, appearance: "success" } }
	},
	"/internal/menu/thank": async (sent) => {
		const comment = await reddit.getCommentById(sent.targetId)
		await reddit.sendPrivateMessage({ to: comment.authorName, subject: `Thanks from r/${context.subredditName}`, text: `u/${context.username ?? "Someone"} liked what you wrote:\n\n> ${comment.body}` })
		return { showToast: `Thanked u/${comment.authorName}` }
	},

	"/internal/settings/validate-age": async (sent) => (Number(sent.value) >= 0 && Number(sent.value) <= 365 ? { success: true } : { success: false, error: "Between 0 and 365 days" }),

	// Buying: a supporter is named on the board, and a coffee is counted.
	"/internal/payments/fulfill": async (order) => {
		const sku = order.products?.[0]?.sku
		if (sku === "supporter") await redis.hSet("supporters", { [context.userId!]: context.username ?? "someone" })
		if (sku === "coffee") await redis.hIncrBy("stats", "coffees", 1)
		await realtime.send("board", { bought: sku })
		return { success: true }
	},
	"/internal/payments/refund": async (order) => {
		if (order.products?.[0]?.sku === "supporter") await redis.hDel("supporters", [context.userId!])
		return {}
	},

	// The board's own.
	"/api/board": async () => board(),
	"/api/check": async (sent) => weigh(String(sent.name ?? "").replace(/^u\//, "")),
	"/api/recheck-later": async (sent) => ({ jobId: await scheduler.runJob({ name: "recheck", runAt: new Date(Date.now() + 3_600_000), data: { name: String(sent.name) } }) }),
	"/api/export": async () => ({ key: await exportCaught("exports") }),
	"/api/wave": async () => (await realtime.send("board", { wave: context.username ?? "someone" }), {}),
}

/** Writes what's been caught to blob storage, as a file of JSON, and answers with where. */
async function exportCaught(folder: string): Promise<string> {
	const client = await newS3Client()
	const send = client.send.bind(client) as (command: unknown) => Promise<any>
	const all = await redis.zRange("caught", 0, -1)
	const key = `${folder}/caught-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
	await send(new PutObjectCommand({ Bucket: "", Key: key, Body: JSON.stringify(all.map((one) => JSON.parse(one.member)), null, 2), ContentType: "application/json" }))
	// Read back, as an app checking its export would.
	await send(new ListObjectsV2Command({ Bucket: "", Prefix: `${folder}/` }))
	await send(new GetObjectCommand({ Bucket: "", Key: key }))
	return key
}

createServer(async (req, res) => {
	// Reddit takes an answer from a trigger, task, menu item or form only if it says how long it is.
	const answer = (status: number, payload: unknown) => {
		const text = JSON.stringify(payload)
		res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text)
	}
	const route = routes[new URL(req.url ?? "/", "http://app").pathname]
	if (!route) return answer(404, { error: "No such route" })
	try {
		answer(200, await route(req.method === "POST" ? await read(req) : {}))
	} catch (error) {
		console.error(error)
		answer(500, { error: String(error) })
	}
}).listen(getServerPort())
