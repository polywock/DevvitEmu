import type { IncomingMessage, ServerResponse } from "node:http"
import { context, createServer, getServerPort, realtime, reddit, redis, scheduler, settings } from "@devvit/web/server"
import { greeting } from "./cycle/index.ts"

/**
 * The smallest Devvit Web app worth emulating, for devvit-emu's own tests: a counter per post, a menu item that
 * posts one, an install trigger and a scheduled task. It uses Devvit and nothing else, so it runs on whichever
 * `@devvit/web` is installed.
 */

const send = (res: ServerResponse, status: number, body: unknown): void => {
	const text = JSON.stringify(body)
	// Reddit takes an answer from a trigger, task, menu or form only if it says how long it is.
	res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) })
	res.end(text)
}

const body = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
	let text = ""
	for await (const chunk of req) text += chunk
	return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

const counterKey = () => `count:${context.postId}`

/** How many requests this copy of the server has answered: memory, which Reddit keeps for as long as it likes and no longer. */
let served = 0

const routes: Record<string, (req: IncomingMessage) => Promise<unknown>> = {
	"GET /api/whoami": async () => ({
		userId: context.userId ?? null,
		username: context.username ?? null,
		postId: context.postId ?? null,
		postData: context.postData ?? null,
		subredditName: context.subredditName,
	}),
	// A constant read through modules that import each other in a circle.
	"GET /api/greeting": async () => ({ greeting }),
	"GET /api/count": async () => ({ count: Number((await redis.get(counterKey())) ?? 0) }),
	"POST /api/count": async (req) => ({ count: await redis.incrBy(counterKey(), Number((await body(req)).by ?? 1)) }),
	// For the emulator's limits: an answer as big as asked for, and one that takes as long as asked.
	"GET /api/big": async (req) => ({ filler: "x".repeat(Number(new URL(req.url ?? "/", "http://app").searchParams.get("bytes") ?? 0)) }),
	"GET /api/slow": async (req) => {
		await new Promise((resolve) => setTimeout(resolve, Number(new URL(req.url ?? "/", "http://app").searchParams.get("ms") ?? 0)))
		return { slow: true }
	},
	// A webhook, as a mod tool sends one to say what it did.
	"POST /api/alert": async (req) => {
		const sent = await fetch("https://example.com/hooks/alert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: (await body(req)).text }) })
		return { status: sent.status, said: await sent.text() }
	},
	"POST /internal/menu/new-counter": async () => {
		const post = await reddit.submitCustomPost({ title: "A counter from the menu", postData: { kind: "counter" } })
		return { navigateTo: post.url }
	},
	"POST /internal/triggers/install": async () => {
		await reddit.submitCustomPost({ title: "Welcome", postData: { kind: "welcome" } })
		return { status: "success" }
	},
	"POST /internal/tasks/tick": async () => ({ ticks: await redis.incrBy("ticks", 1) }),
	// Every trigger Reddit sends is kept in Redis, in the order it came, for the tests to read back.
	"POST /internal/triggers/any": async (req) => {
		await redis.hSet("triggered", { [String(await redis.incrBy("triggered:count", 1)).padStart(6, "0")]: JSON.stringify(await body(req)) })
		return { status: "success" }
	},
	"GET /api/triggered": async () => {
		const kept = await redis.hGetAll("triggered")
		return { triggered: Object.keys(kept).sort().map((key) => JSON.parse(kept[key]!)) }
	},
	"GET /api/memory": async () => ({ served: ++served }),
	// What time the server thinks it is, and a key that lasts an hour, for the emulator's clock.
	"GET /api/now": async () => ({ now: Date.now(), iso: new Date().toISOString() }),
	"POST /api/remember": async () => {
		await redis.set("remembered", "yes", { expiration: new Date(Date.now() + 3_600_000) })
		return { remembered: true }
	},
	"GET /api/remember": async () => ({ remembered: (await redis.get("remembered")) ?? null }),
	// Work handed on, as an app hands it: a request leaves what's to be done in Redis and queues a job, and the job
	// picks it up and does it. It says what it's doing on the console as it goes.
	"POST /api/flag": async (req) => {
		const { id } = await body(req)
		console.log(`Flagged ${String(id)} by ${context.username}`)
		await redis.hSet("flagged", { [String(id)]: context.username ?? "" })
		return { job: await scheduler.runJob({ name: "sweep", runAt: new Date() }) }
	},
	"POST /internal/tasks/sweep": async () => {
		const flagged = await redis.hGetAll("flagged")
		for (const id of Object.keys(flagged)) {
			console.warn(`Sweeping ${id}`)
			await reddit.remove(id as `t3_${string}`, false)
			await redis.hDel("flagged", [id])
		}
		return { swept: Object.keys(flagged).length }
	},
	// An app that's refused something and carries on without a word, as apps do.
	"POST /api/approve": async (req) => {
		const id = String((await body(req)).id) as `t3_${string}`
		const approved = await reddit.approve(id).then(
			() => true,
			() => false,
		)
		if (approved) await redis.set("approved", id)
		return { approved }
	},
	"POST /api/later": async (req) => ({ id: await scheduler.runJob({ name: "a-task", runAt: new Date(Date.now() + Number((await body(req)).ms ?? 0)) }) }),
	// What the app's settings are just now, and the check Reddit runs before a moderator may save one of them.
	"GET /api/settings": async () => settings.getAll(),
	"POST /internal/settings/validate-welcome": async (req) => {
		const { value } = await body(req)
		return String(value).includes("badword") ? { success: false, error: "Keep it friendly" } : { success: true }
	},
	// Says something to everyone with the post open.
	"POST /api/shout": async (req) => {
		await realtime.send("shouts", { from: context.username ?? "someone", text: String((await body(req)).text ?? "") })
		return { sent: true }
	},
}

/** Answers a task each way Reddit won't take an answer, for the test that it's refused here too. */
const badly: Record<string, (res: ServerResponse) => void> = {
	// Headers written before the body, with no length among them: the easiest mistake to make with a server of one's own.
	"no length": (res) => void res.writeHead(200, { "content-type": "application/json" }).end('{"ticks":1}'),
	"not json": (res) => void res.writeHead(200, { "content-type": "text/plain", "content-length": 2 }).end("ok"),
	"not parsable": (res) => void res.writeHead(200, { "content-type": "application/json", "content-length": 5 }).end("{oops"),
	"not an object": (res) => void res.writeHead(200, { "content-type": "application/json", "content-length": 3 }).end("[1]"),
	"a refusal of its own": (res) => send(res, 400, { showToast: "No" }),
	nothing: (res) => void res.writeHead(200).end(),
}

createServer(async (req, res) => {
	const { pathname } = new URL(req.url ?? "/", "http://app")
	if (pathname === "/internal/tasks/badly") return badly[String(((await body(req)).data as { how?: string } | undefined)?.how)]!(res)
	// An answer written in two pieces some while apart, with nothing said of how long it'll be.
	if (pathname === "/api/pieces") {
		res.writeHead(200, { "content-type": "text/plain" })
		res.write("one ")
		await new Promise((resolve) => setTimeout(resolve, Number(new URL(req.url ?? "/", "http://app").searchParams.get("ms") ?? 0)))
		return void res.end("two")
	}
	const route = routes[`${req.method} ${pathname}`]
	if (!route) return send(res, 404, { error: "No such route" })
	try {
		send(res, 200, await route(req))
	} catch (error) {
		send(res, 500, { error: String(error) })
	}
}).listen(getServerPort())
