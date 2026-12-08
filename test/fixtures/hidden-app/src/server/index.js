import { context, createServer, getServerPort } from "@devvit/web/server"

/**
 * An app that asks, with `hideUserFromContext`, not to be told who's looking, for devvit-emu's tests. Its one route
 * says who a request seems to be from.
 */
createServer(async (req, res) => {
	const answer = (status, payload, text = JSON.stringify(payload)) => res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text)
	if (req.url !== "/api/whoami") return answer(404, {})
	answer(200, { userId: context.userId ?? null, username: context.username ?? null, subreddit: context.subredditName })
}).listen(getServerPort())
