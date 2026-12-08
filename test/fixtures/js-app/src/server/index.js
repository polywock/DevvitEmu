import { context, createServer, getServerPort, redis } from "@devvit/web/server"

/**
 * An app written in JavaScript, for devvit-emu's tests. Devvit's own build takes only a TypeScript server, so this is
 * the shape of a project that builds its server some other way: one route, which counts who has called it.
 */
createServer(async (req, res) => {
	const answer = (status, payload, text = JSON.stringify(payload)) => res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text)
	if (req.url !== "/api/visit") return answer(404, {})
	try {
		answer(200, { visits: await redis.incrBy("visits", 1), as: context.username ?? null, subreddit: context.subredditName })
	} catch (error) {
		answer(500, { error: String(error) })
	}
}).listen(getServerPort())
