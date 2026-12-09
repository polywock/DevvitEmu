import type { IncomingMessage } from "node:http"
import { context, createServer, externalEndpoints, getServerPort, reddit, redis, scheduler, settings, type Comment } from "@devvit/web/server"
// A CommonJS package Node can't read names off without running it, as Bot Bouncer's regjsparser is. Devvit bundles
// the server, so this works on Reddit.
import { shout } from "wrapped-cjs"

/**
 * A mod tool with no post of its own, for devvit-emu's tests. Menu items on comments: one removes and locks a comment
 * and everything under it, the shape of Reddit's own mod-tool template. Another opens a form, and the form acts on
 * the comment the menu item was chosen on, which it knows only from `context.commentId`, as Bot Bouncer's report
 * does. And endpoints for callers outside Reddit: one that weighs up an account, as a bot-finding service would ask,
 * and one a callback URL the app made is for.
 */

async function* thread(comment: Comment): AsyncGenerator<Comment> {
	yield comment
	for (const reply of await comment.replies.all()) yield* thread(reply)
}

const body = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
	let text = ""
	for await (const chunk of req) text += chunk
	return text ? JSON.parse(text) : {}
}

// Started only where Devvit's runtime says the port, as some apps do, so that a test can import the file.
if (process.env.WEBBIT_PORT) createServer(async (req, res) => {
	// Reddit takes a menu item's answer only if it says how long it is.
	const answer = (status: number, payload: unknown, text = JSON.stringify(payload)) => res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text)
	const url = new URL(req.url ?? "/", "http://app")
	try {
		// What a caller outside Reddit sent, as it reached the app: for a webhook, its signature and its bytes.
		if (url.pathname === "/external/echo") {
			const sent: Buffer[] = []
			for await (const chunk of req) sent.push(chunk as Buffer)
			res.writeHead(200, { "content-type": "application/json", "x-echoed": "yes", location: "/somewhere" })
			return res.end(JSON.stringify({ signature: req.headers["x-hub-signature-256"] ?? null, authorization: req.headers.authorization ?? null, ours: Object.keys(req.headers).filter((name) => name.startsWith("x-emu-")), bytes: [...Buffer.concat(sent)] }))
		}
		if (url.pathname === "/external/lookup") {
			const name = url.searchParams.get("username") ?? ""
			const user = await reddit.getUserByUsername(name)
			const app = await reddit.getAppUser()
			const externalUrl = await externalEndpoints.getExternalUrl({ appSlug: context.appSlug, locationId: context.subredditId })
			return answer(200, {
				as: context.username,
				appId: app?.id,
				subreddit: context.subredditName,
				externalUrl,
				user: user && {
					karma: [user.linkKarma, user.commentKarma],
					daysOld: Math.round((Date.now() - user.createdAt.getTime()) / 86_400_000),
					displayName: user.displayName,
					about: user.about,
					nsfw: user.nsfw,
					verifiedEmail: user.hasVerifiedEmail,
					links: (await user.getSocialLinks()).map((link) => `${link.type} ${link.title} ${link.outboundUrl}`),
				},
			})
		}
		if (req.method !== "POST") return answer(404, {})
		const sent = await body(req)
		if (url.pathname === "/external/done") return answer(200, { by: context.username ?? null, comment: context.commentId ?? null, said: sent })
		if (req.url === "/internal/triggers/install") {
			// What the subreddit had before the app came, which a config's beforeInstall sets up.
			const templates = await reddit.getPostFlairTemplates(context.subredditName!)
			await redis.set("flairAtInstall", templates.map((template) => `${template.id} ${template.text}`).join(",") || "none")
			return answer(200, {})
		}
		// A rule that answers a comment beginning "Echo" with the same words, and forgets that its own answer is one.
		if (req.url === "/internal/triggers/comment") {
			const { comment } = sent as { comment?: { id: `t1_${string}`; body: string } }
			if (comment?.body.startsWith("Echo")) await reddit.submitComment({ id: comment.id, text: comment.body })
			return answer(200, {})
		}
		// A queue worked through a job at a time, as Bot Bouncer's are: each minute's sweep takes the next one waiting and
		// sets a job to settle it half a minute on.
		if (req.url === "/internal/tasks/sweep") {
			const [next] = await redis.zRange("waiting", 0, 0)
			if (next) {
				await redis.zRem("waiting", [next.member])
				await scheduler.runJob({ name: "settle", runAt: new Date(Date.now() + 30_000), data: { name: next.member } })
			}
			return answer(200, {})
		}
		if (req.url === "/internal/tasks/settle") {
			await redis.hSet("settled", { [String((sent.data as { name: string }).name)]: String(Date.now()) })
			return answer(200, {})
		}
		if (req.url === "/internal/menu/callback") return answer(200, { showToast: await externalEndpoints.getCallbackUrl("done") })
		if (req.url === "/internal/menu/remove-thread") {
			let removed = 0
			for await (const comment of thread(await reddit.getCommentById(sent.targetId as `t1_${string}`))) {
				await comment.remove()
				await comment.lock()
				removed++
			}
			return answer(200, { showToast: `Removed ${removed} comments` })
		}
		if (req.url === "/internal/menu/report-author") {
			return answer(200, { showForm: { name: "reportAuthor", form: { title: "Why?", fields: [{ type: "string", name: "why", label: "Why" }] } } })
		}
		if (req.url === "/internal/form/report-author") {
			// Read the way Bot Bouncer reads it: the comment if there is one, else the post.
			const target = context.commentId ? await reddit.getCommentById(context.commentId) : await reddit.getPostById(context.postId!)
			const action = (await settings.get<string[]>("action")) ?? []
			return answer(200, { showToast: `${shout(action[0] ?? "nothing")} u/${target.authorName} (${String(sent.why)}), on ${context.commentId ?? "no comment"} in ${context.postId ?? "no post"}` })
		}
		answer(404, {})
	} catch (error) {
		answer(500, { error: String(error) })
	}
}).listen(getServerPort())
