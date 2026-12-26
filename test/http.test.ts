import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { clock } from "../src/clock.ts"
import { devvitTested, startEmulator, TESTED_DEVVIT, type Emulator } from "../src/emulator.ts"
import { REDDIT_LATENCY } from "../src/latency.ts"
import { ask, errorsLogged } from "./support.ts"

/**
 * The emulator over HTTP, as a browser meets it: the fixture app's routes behind the pages' server, the shell's own
 * endpoints, and who is and isn't answered.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

let emulator: Emulator
let shell: URL
let pages: URL

before(async () => {
	emulator = await startEmulator({ root: path.join(here, "fixtures/app"), open: false, port: 5894, configFile: path.join(here, "fixtures/app.config.ts") })
	await emulator.ready
	shell = new URL(emulator.url)
	pages = new URL(emulator.webviewUrl)
})
after(() => emulator?.close())

test("a name an index re-exports is there from the start, through modules that import each other in a circle", async () => {
	// As in Node and in the bundle Reddit runs (built.test.ts), where Vite's own runner would read `undefined`: the
	// index gets to the module the name is in after the one that reads it as it loads.
	assert.deepEqual(await emulator.emu.as("mod_one").get("/api/greeting"), { greeting: "Welcome to r/HomeSub" })
})

test("a page's request reaches the app as its viewer, looking at its post", async () => {
	const post = emulator.emu.createPost({ title: "A counter", postData: { kind: "counter" } })
	// Without a token it's the default viewer, looking at nothing.
	assert.deepEqual((await ask(pages, "/api/whoami")).body, { userId: "t2_mod_one", username: "mod_one", postId: null, postData: null, subredditName: "emu_test" })

	// The shell hands each frame a context, and Devvit's script sends its token with every request.
	const bridge = (await ask(shell, `/__emu/bridge?${new URLSearchParams({ post: post.id, user: "t2_player_two", mode: "inline" })}`)).body
	assert.equal(bridge.src, `${pages.origin}/index.html`)
	assert.equal(bridge.allow, undefined, "its frame gives it what Reddit's does, and no more")
	const context = JSON.parse(bridge.name)
	assert.equal(context.webViewContext.postId, post.id)
	const authorization = `Bearer ${context.webbitToken}`
	assert.deepEqual((await ask(pages, "/api/whoami", { headers: { authorization } })).body, {
		userId: "t2_player_two",
		username: "player_two",
		postId: post.id,
		postData: { kind: "counter" },
		subredditName: "emu_test",
	})
	assert.equal((await ask(pages, "/api/count", { headers: { authorization }, body: { by: 2 } })).body.count, 2)
	assert.equal((await ask(pages, "/api/count", { headers: { authorization } })).body.count, 2)
	// Another post has its own count.
	assert.equal((await ask(pages, "/api/count")).body.count, 0)
})

test("an answer Reddit wouldn't take from a task isn't taken here", async () => {
	const refusals = async (how: string | undefined, task = "badly") => {
		const before = (await errorsLogged(shell)).length
		// A seed is told, as well as the log.
		const thrown = await emulator.emu.runTask(task, { how }).then(
			() => undefined,
			(error: Error) => error.message,
		)
		const log = (await ask(shell, "/__emu/state")).body.log.filter((entry: { kind: string }) => entry.kind === "error").slice(before)
		assert.equal(thrown, log[0] && `Task ${task}: ${log[0].detail}`)
		return log.map((entry: { detail?: string }) => entry.detail)
	}
	// Devvit's own bridge to an app's server wants nothing, or a JSON object that says its type and its length.
	// These are its words for everything else.
	const said = "Failed to POST to Node.js server endpoint /internal/tasks/badly; server responded with"
	assert.deepEqual(await refusals("no length"), [`${said} Content-Length header "null" but greater than zero required for nonempty response`])
	assert.deepEqual(await refusals("not json"), [`${said} Content-Type header "text/plain" but only "application/json" is supported`])
	assert.deepEqual(await refusals("not parsable"), [`${said} an unparsable JSON body: {oops`])
	assert.deepEqual(await refusals("not an object"), [`${said} an unrecognized JSON body instead of an object \`{}\`: [1]`])
	// An answer that isn't 2xx is refused whole, so what the app meant to say with it never arrives.
	assert.deepEqual(await refusals("a refusal of its own"), [`${said} HTTP status 400: Bad Request; body: {"showToast":"No"}`])
	assert.deepEqual(await refusals("nothing"), [])
	assert.deepEqual(await refusals(undefined, "unhandled"), [
		'Failed to POST to Node.js server endpoint /internal/tasks/nobody-home; server responded with HTTP status 404: ensure the server handles the `/internal/tasks/nobody-home` endpoint; body: {"error":"No such route"}',
	])
})

test("the platform's endpoints are the platform's alone", async () => {
	assert.equal((await ask(pages, "/internal/tasks/tick", { method: "POST" })).status, 404)
	const before = emulator.emu.posts().length
	const ran = (await ask(shell, "/__emu/act", { body: { type: "menu", index: 0, location: "subreddit", userId: "t2_mod_one" } })).body
	assert.equal(ran.ok, true)
	assert.match(ran.ui.navigateTo, /a_counter_from_the_menu/)
	assert.equal(emulator.emu.posts().length, before + 1)
	await emulator.emu.runTask("tick")
	await emulator.emu.runTask("tick")
	// The shell's Redis view shows what the task wrote.
	const ticks = (await ask(shell, "/__emu/redis")).body.keys.find((entry: { key: string }) => entry.key === "ticks")
	assert.ok(ticks, "the task's key is listed")
	const read = (await ask(shell, `/__emu/redis/key?${new URLSearchParams({ scope: ticks.scope, key: "ticks" })}`)).body
	assert.deepEqual([read.found, read.type, read.contents], [true, "string", "2"])
})

test("the page is served with Devvit's script and a context to read", async () => {
	const page = await ask(pages, "/index.html")
	assert.equal(page.status, 200)
	assert.match(page.body, /__emu\/devvit\.v1\.min\.js/)
	assert.match(page.body, /main\.ts/)
	assert.equal((await ask(pages, "/__emu/devvit.v1.min.js")).status, 200)
	assert.equal(JSON.parse(JSON.stringify((await ask(pages, "/__emu/bridge")).body)).webViewContext.subredditName, "emu_test")
})

test("only the emulator's own pages are answered", async () => {
	const signed = { authorization: `Bearer ${JSON.parse((await ask(shell, `/__emu/bridge?${new URLSearchParams({ mode: "inline" })}`)).body.name).webbitToken}` }
	for (const [base, pathname] of [
		[shell, "/__emu/state"],
		[shell, "/__emu/redis"],
		[pages, "/api/whoami"],
		[pages, "/index.html"],
	] as const) {
		const where = `${base.port}${pathname}`
		// Asked by its own name, by its own pages, or by no page at all.
		assert.equal((await ask(base, pathname)).status, 200, where)
		assert.equal((await ask(base, pathname, { headers: { host: `127.0.0.1:${base.port}` } })).status, 200, where)
		assert.equal((await ask(base, pathname, { headers: { origin: shell.origin } })).status, 200, where)
		// A page asking the app's server says who for, as Devvit's script sees to. That's another test's business.
		assert.equal((await ask(base, pathname, { headers: { origin: pages.origin, "sec-fetch-site": "same-site", "sec-fetch-mode": "cors", ...signed } })).status, 200, where)
		// Following a link here from somewhere else is only a visit.
		assert.equal((await ask(base, pathname, { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" } })).status, 200, where)

		// A domain pointed at this machine.
		assert.equal((await ask(base, pathname, { headers: { host: `evil.example:${base.port}` } })).status, 403, where)
		assert.equal((await ask(base, pathname, { headers: { host: "localhost" } })).status, 403, where)
		// Someone else's page, saying so itself or given away by the browser.
		const foreign = await ask(base, pathname, { headers: { origin: "https://evil.example" } })
		assert.equal(foreign.status, 403, where)
		assert.equal(foreign.headers["access-control-allow-origin"], undefined, where)
		assert.equal((await ask(base, pathname, { headers: { origin: "http://localhost:3000" } })).status, 403, where)
		assert.equal((await ask(base, pathname, { headers: { origin: "null" } })).status, 403, where)
		assert.equal((await ask(base, pathname, { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" } })).status, 403, where)
	}
	// And nothing gets to change anything from elsewhere.
	const posts = emulator.emu.posts().length
	const refused = await ask(shell, "/__emu/act", { headers: { origin: "https://evil.example" }, body: { type: "menu", index: 0, location: "subreddit", userId: "t2_mod_one" } })
	assert.equal(refused.status, 403)
	assert.equal(emulator.emu.posts().length, posts)
})

test("the emulator knows which Devvit releases it's been tested with", () => {
	for (const version of ["0.14.0", "0.14.8", "0.15.0", "0.15.6", "0.15.99", "0.15.7-next-2026-12-03-22-24-15-4ff3271d11.0"]) assert.equal(devvitTested(version), true, version)
	for (const version of ["0.13.11", "0.12.24", "0.11.20", "0.16.0", "1.0.0"]) assert.equal(devvitTested(version), false, version)
	// The floor is the one npm enforces at install, so the two have to agree.
	const manifest = JSON.parse(fs.readFileSync(path.join(here, "../package.json"), "utf8"))
	assert.equal(manifest.peerDependencies["@devvit/web"], `>=${TESTED_DEVVIT.from}`)
})

test("a request too big is refused in Reddit's words, a big answer isn't, and a slow one is ended", async () => {
	// 4 MB in, which is what Reddit's documentation says: more never reaches the app, and is refused as Reddit
	// refuses a body it gave up on.
	const fine = await ask(pages, "/api/count", { body: { by: 0, padding: "x".repeat(3_900_000) } })
	assert.equal(fine.status, 200)
	const before = fine.body.count
	const tooMuch = await ask(pages, "/api/count", { body: { by: 1, padding: "x".repeat(4_100_000) } })
	assert.equal(tooMuch.status, 400)
	assert.equal(tooMuch.headers["content-type"], "text/plain; charset=utf-8")
	assert.equal(tooMuch.body, "failed to read request body\n")
	assert.equal((await ask(pages, "/api/count")).body.count, before)

	// Out, Reddit was found to have no limit, whatever its documentation says. Going over that is said and let by.
	const big = await ask(pages, "/api/big?bytes=10100000")
	assert.equal(big.status, 200)
	assert.equal(big.body.filler.length, 10_100_000)

	// 30 seconds, which the fixture's config makes a fifth of one. Whoever asked is told then, in Reddit's words,
	// and what the app answers when it gets there goes nowhere.
	const slow = await ask(pages, "/api/slow?ms=400")
	assert.equal(slow.status, 500)
	assert.equal(slow.headers["content-type"], "text/plain; charset=utf-8")
	assert.equal(slow.body, "failed to call devvit application: rpc error: code = Code(36) desc = DEADLINE_EXCEEDED\n")
	assert.deepEqual((await ask(pages, "/api/slow?ms=50")).body, { slow: true })

	const errors = await errorsLogged(shell)
	assert.ok(errors.some((text) => /POST \/api\/count was sent 4\.1 MB, and was refused before it reached the app/.test(text)), errors.join("\n"))
	assert.ok(errors.some((text) => /GET \/api\/slow has taken more than 0\.2 seconds/.test(text)), errors.join("\n"))
	const said = (await ask(shell, "/__emu/state")).body.log.filter((entry: { kind: string }) => entry.kind === "info").map((entry: { text: string }) => entry.text)
	assert.ok(said.some((text: string) => /GET \/api\/big answered with 10 MB\. Reddit sent that much on when it was measured, but its documentation says 10 MB/.test(text)), said.join("\n"))
})

test("a page's request that carries no token is refused as Reddit refuses it", async () => {
	// A browser says when a request is a page's doing, and only `fetch` in a page is given Devvit's token.
	const fromAPage = { "sec-fetch-site": "same-origin" }
	const bare = await ask(pages, "/api/whoami", { headers: fromAPage })
	assert.equal(bare.status, 401)
	assert.equal(bare.headers["content-type"], "text/plain; charset=utf-8")
	assert.equal(bare.body, "missing authorization header\n")
	const madeUp = await ask(pages, "/api/whoami", { headers: { ...fromAPage, authorization: "Bearer made-up" } })
	assert.equal(madeUp.status, 401)
	assert.equal(madeUp.body, "invalid JWT token: rpc error: code = Unauthenticated desc = token validation failed with all available keys\n")

	// With the token the shell hands a page, it's answered, and the app's server isn't shown the token.
	const context = JSON.parse((await ask(shell, `/__emu/bridge?${new URLSearchParams({ user: "t2_player_two", mode: "inline" })}`)).body.name)
	const signed = await ask(pages, "/api/whoami", { headers: { ...fromAPage, authorization: `Bearer ${context.webbitToken}` } })
	assert.equal(signed.status, 200)
	assert.equal(signed.body.username, "player_two")

	// Someone trying the server by hand, from a terminal or the browser's address bar, is the first of the users.
	assert.equal((await ask(pages, "/api/whoami")).body.username, "mod_one")
	assert.equal((await ask(pages, "/api/whoami", { headers: { "sec-fetch-site": "none" } })).body.username, "mod_one")

	const errors = await errorsLogged(shell)
	assert.ok(errors.some((text) => /GET \/api\/whoami came from the page with nothing to say who's asking, and was refused, as Reddit refuses it\. .*XMLHttpRequest.*sendBeacon/.test(text)), errors.join("\n"))
})

test("an answer reaches the page only when it's whole, and says how long it is", async () => {
	// The app writes two pieces and doesn't say how long they'll come to. Reddit keeps what's written until the
	// answer is ended, and adds the length.
	const began = Date.now()
	const pieces = await ask(pages, "/api/pieces?ms=100")
	assert.equal(pieces.status, 200)
	assert.equal(pieces.body, "one two")
	assert.equal(pieces.headers["content-length"], "7")
	assert.equal(pieces.headers["transfer-encoding"], undefined)
	assert.ok(Date.now() - began >= 100)
})

test("the app's fetch goes only where devvit.json says, and only over https", async () => {
	await emulator.emu.as().run(async () => {
		// Reddit's words first, then a note of the emulator's on what to change.
		await assert.rejects(() => fetch("https://not-asked-for.invalid/data"), /^Error: 7 PERMISSION_DENIED: HTTP request to domain: not-asked-for\.invalid is not allowed \(devvit-emu: "not-asked-for\.invalid" isn't in devvit\.json's permissions\.http\.domains\.\)$/)
		// example.com is in the fixture's devvit.json, but not like this.
		await assert.rejects(() => fetch("http://example.com/"), /^Error: 2 UNKNOWN: Fetch access is only allowed for https URLs: http:\/\/example\.com\/ \(devvit-emu:/)
		// Reddit asks whether it's a site the app may fetch from before it asks how.
		await assert.rejects(() => fetch("http://not-asked-for.invalid/data"), /7 PERMISSION_DENIED: HTTP request to domain: not-asked-for\.invalid is not allowed/)
	})
	// The same call from anything that isn't the app is none of Reddit's business: it fails for want of a host.
	await assert.rejects(
		() => fetch("https://not-asked-for.invalid/data"),
		(error: Error) => !/not allowed/.test(error.message),
	)
	const errors = await errorsLogged(shell)
	assert.ok(errors.some((text) => /not-asked-for\.invalid is not allowed/.test(text)), errors.join("\n"))
})

test("what the app sends a site is answered by the config's sites, and kept with the run it was sent in", async () => {
	const answered = await emulator.emu.as("player_two").post("/api/alert", { text: "removed a spammer" })
	assert.deepEqual(answered, { status: 202, said: "taken: removed a spammer" })
	const [sent, ...more] = emulator.emu.fetched("example.com")
	assert.equal(more.length, 0)
	assert.deepEqual({ ...sent, run: typeof sent?.run }, { method: "POST", url: "https://example.com/hooks/alert", body: '{"text":"removed a spammer"}', status: 202, failed: undefined, bySites: true, after: 0, run: "number" })
	// A site's name, or an address, and nothing for one never fetched.
	assert.equal(emulator.emu.fetched("https://example.com/anything").length, 1)
	assert.deepEqual(emulator.emu.fetched("discord.com"), [])
	// Why says it too, as part of what the run did.
	assert.match(emulator.emu.why(sent!.run), /fetched POST https:\/\/example\.com\/hooks\/alert → 202, answered by sites/)
	// What Reddit would refuse is refused first, sites or not, and noted as what came of it.
	await emulator.emu.as().run(async () => assert.rejects(() => fetch("http://example.com/hooks/alert", { method: "POST" }), /Fetch access is only allowed for https URLs/))
})

test("a page is held to Reddit's policy on what it may load and run, and what it's refused is logged", async () => {
	const page = await ask(pages, "/index.html")
	// Reddit's own policy, as read from a page on Reddit, with the page's own domain where Reddit names the app's
	// hosts, and a nonce for what Vite writes into a page that's being worked on.
	const policy = String(page.headers["content-security-policy"]).replace(/'nonce-[0-9a-f]+'/, "'nonce-…'")
	assert.equal(
		policy,
		[
			"default-src 'self'",
			"form-action 'self'",
			"object-src 'none'",
			"script-src 'self' 'nonce-…' 'wasm-unsafe-eval'",
			"style-src 'self' fonts.googleapis.com 'unsafe-inline'",
			"font-src 'self' *.redditmedia.com *.redditstatic.com fonts.gstatic.com data: blob:",
			"frame-ancestors 'self' *.reddit.com http://localhost:* https://localhost:* http://127.0.0.1:* https://127.0.0.1:*",
			"connect-src 'self' *.redditmedia.com *.redditstatic.com *.redd.it https://error-tracking.reddit.com blob:",
			"img-src 'self' *.redditmedia.com *.redditstatic.com *.redd.it data: blob:",
			"media-src 'self' *.redditmedia.com *.redditstatic.com *.redd.it data: blob:",
			"worker-src 'self' data: blob:",
			"frame-src 'self' *.reddit.com",
			"report-uri /__emu/csp",
		].join("; "),
	)
	assert.equal(page.headers["content-security-policy-report-only"], undefined)
	// What the emulator itself puts in a page is a file, as every script in a post's page has to be.
	assert.match(String(page.body), /<script src="\/__emu\/bootstrap\.js"/)
	assert.match(String((await ask(pages, "/__emu/bootstrap.js")).headers["content-type"]), /^text\/javascript/)

	const report = { "csp-report": { "document-uri": `${pages.origin}/index.html`, "effective-directive": "connect-src", "blocked-uri": "https://api.elsewhere.example/v1/things" } }
	for (let i = 0; i < 2; i++) assert.equal((await ask(pages, "/__emu/csp", { body: report, headers: { origin: pages.origin } })).status, 204)
	const errors = await errorsLogged(shell)
	// Said once, however often it happens.
	assert.equal(errors.filter((text) => text === "A page asked https://api.elsewhere.example for data (fetch, XHR or a socket).").length, 1, errors.join("\n"))
})

test("settings: what devvit.json declares, set from the shell through the app's own checks", async () => {
	const settings = async () => (await ask(pages, "/api/settings")).body
	const save = (values: Record<string, unknown>, userId = "t2_mod_one") => ask(shell, "/__emu/act", { body: { type: "settings", values, userId } })
	// Before anyone sets anything, the app gets the defaults, a group's included, and what the emulator config gave. A
	// select's default is a list of one, as Reddit's bridge hands it to Devvit, and as a saved select reads.
	assert.deepEqual(await settings(), { welcomeMessage: "Welcome!", maxPlayers: 4, chatty: false, mode: ["easy"], dailyGames: 10, openaiApiKey: "sk-from-config" })

	const listed = (await ask(shell, "/__emu/state")).body.settings
	assert.deepEqual(listed.map((setting: any) => [setting.scope, setting.group, setting.name, setting.type]), [
		["subreddit", undefined, "welcomeMessage", "string"],
		["subreddit", undefined, "maxPlayers", "number"],
		["subreddit", undefined, "chatty", "boolean"],
		["subreddit", undefined, "mode", "select"],
		["subreddit", "Limits", "dailyGames", "number"],
		["global", undefined, "openaiApiKey", "string"],
	])
	// A secret says that it's set and never what to.
	assert.deepEqual([listed.at(-1).isSecret, listed.at(-1).isSet, listed.at(-1).value], [true, true, undefined])

	assert.deepEqual((await save({ welcomeMessage: "Hi all", maxPlayers: "6", chatty: true, mode: ["hard"], dailyGames: 3 })).body, { ok: true })
	assert.deepEqual(await settings(), { welcomeMessage: "Hi all", maxPlayers: 6, chatty: true, mode: ["hard"], dailyGames: 3, openaiApiKey: "sk-from-config" })

	// The app's own check can refuse a value, and then nothing in that save is kept.
	assert.deepEqual((await save({ welcomeMessage: "a badword here", maxPlayers: 9 })).body, { ok: false, errors: { welcomeMessage: "Keep it friendly" } })
	assert.equal((await settings()).maxPlayers, 6)
	assert.match((await save({ welcomeMessage: "x".repeat(2_100) })).body.errors.welcomeMessage, /Reddit's limit for a setting's value is 2 KB/)

	// The subreddit's settings are a moderator's to change.
	const refused = await save({ maxPlayers: 2 }, "t2_player_two")
	assert.deepEqual([refused.status, refused.body.error], [400, "Only a moderator can change the subreddit's settings"])
})

test("the clock moves on, and what was due on the way happens", async () => {
	const act = (body: Record<string, unknown>) => ask(shell, "/__emu/act", { body: { userId: "t2_mod_one", ...body } })
	const ticks = async () => Number((await ask(shell, `/__emu/redis/key?${new URLSearchParams({ scope: (await ask(shell, "/__emu/redis")).body.keys.find((entry: { key: string }) => entry.key === "ticks").scope, key: "ticks" })}`)).body.contents)
	const real = Date.now()
	try {
		await ask(pages, "/api/remember", { method: "POST" })
		await ask(pages, "/api/later", { body: { ms: 30 * 60_000 } })
		await ask(pages, "/api/later", { body: { ms: 3 * 3_600_000 } })
		const before = await ticks()

		// Three quarters of an hour on: the app's server is there too, the job set for half an hour has run, and
		// the key that lasts an hour hasn't long to go but is still there.
		assert.equal((await act({ type: "clock", advance: 45 * 60_000 })).body.clock, 45 * 60_000)
		const shifted = (await ask(pages, "/api/now")).body.now
		assert.ok(Math.abs(shifted - (real + 45 * 60_000)) < 10_000, `the server's clock is ${shifted - real}ms ahead`)
		assert.equal(await ticks(), before + 1)
		assert.equal((await ask(pages, "/api/remember")).body.remembered, "yes")
		assert.equal((await ask(shell, "/__emu/state")).body.jobs.length, 1)

		await emulator.emu.advance(30 * 60_000)
		assert.equal((await ask(pages, "/api/remember")).body.remembered, null)
		assert.equal(await ticks(), before + 1)
		// A page asking for its context is told how far on the clock is.
		assert.equal((await ask(pages, "/__emu/bridge")).body.emuClock, 75 * 60_000)

		// Only on: what's happened can't be made not to have. Reset is the way back.
		assert.equal((await act({ type: "clock", advance: -5 })).status, 400)
		assert.equal((await act({ type: "clock", advance: 0 })).status, 400)
	} finally {
		// The emulator shares this process, and the tests after this one want the real time.
		clock.reset()
	}
})

test("what the server keeps in memory is gone once it has been idle, as on Reddit", async () => {
	const served = async () => (await ask(pages, "/api/memory")).body.served
	const first = await served()
	// One request after another, the same copy of the server answers.
	assert.equal(await served(), first + 1)
	assert.equal(await served(), first + 2)
	// Left alone, it's loaded afresh: the count starts again, and what's in Redis is as it was.
	const kept = (await ask(pages, "/api/count")).body.count
	await new Promise((resolve) => setTimeout(resolve, 2600))
	assert.equal(await served(), 1)
	assert.equal((await ask(pages, "/api/count")).body.count, kept)
})

test("the shell is told what changed, and no more than that, over a WebSocket", async () => {
	const socket = new WebSocket(new URL("/__emu/events", shell).href.replace(/^http/, "ws"))
	const arrived: string[][] = []
	let wake = () => {}
	socket.onmessage = (event) => {
		const told = JSON.parse(String(event.data))
		if (told.changed) arrived.push(told.changed)
		wake()
	}
	/** The next message that's a list of what changed. */
	const next = async (): Promise<string[]> => {
		while (!arrived.length) await new Promise<void>((resolve) => (wake = resolve))
		return arrived.shift()!
	}
	try {
		// Everything, to whoever has only just connected.
		assert.deepEqual(await next(), ["state", "log", "redis", "blob", "wiki", "media"])
		// The app writes to Redis, and nothing about Reddit changes.
		await ask(pages, "/api/count", { method: "POST", body: { by: 1 } })
		assert.deepEqual(await next(), ["redis"])
		// A line in the activity log is the log's alone.
		await ask(shell, "/__emu/act", { body: { type: "log", text: "A line", userId: "t2_mod_one" } })
		assert.deepEqual(await next(), ["log"])
		assert.equal((await ask(shell, "/__emu/log")).body.log.at(-1).text, "A line")
		// A post is Reddit's state.
		emulator.emu.createPost({ title: "Announced" })
		assert.deepEqual(await next(), ["state"])
		// The clock moving is how things stand, and what's in Redis follows the time, so both are asked for again:
		// with nothing else happening on the way, the page would otherwise go on showing the time before.
		const heard = async (wanted: string[]) => {
			const told = new Set<string>()
			while (!wanted.every((one) => told.has(one))) for (const one of await next()) told.add(one)
		}
		await ask(shell, "/__emu/act", { body: { type: "clock", advance: 1000, userId: "t2_mod_one" } })
		await heard(["state", "redis"])
		clock.reset()
		// A wiki page written is the wikis', and nothing of Reddit's state. It goes in the moderation log too, which the
		// app is sent a trigger for, and what the app keeps of that is Redis's.
		emulator.emu.writeWiki("told/about", "Something")
		const told = await next()
		assert.deepEqual([told.includes("wiki"), told.includes("state")], [true, false])
	} finally {
		socket.close()
	}
})

test("the live updates are refused to whoever isn't the shell, and to anything but a WebSocket", async () => {
	// From another site, a WebSocket is refused as everything else is.
	const foreign = new WebSocket(new URL("/__emu/events", shell).href.replace(/^http/, "ws"), { headers: { origin: "https://evil.example" } } as never)
	assert.equal(await new Promise((resolve) => ((foreign.onopen = () => resolve("open")), (foreign.onerror = () => resolve("refused")))), "refused")
	// Asked for as a page, there's no such thing: it's only ever a WebSocket.
	assert.equal((await ask(shell, "/__emu/events")).status, 404)
})

test("the shell's Redis: a page of keys at a time, one key, and writes held to Reddit's rules", async () => {
	const act = (body: Record<string, unknown>) => ask(shell, "/__emu/act", { body: { userId: "t2_mod_one", ...body } })
	const list = async (query: Record<string, string> = {}) => (await ask(shell, `/__emu/redis?${new URLSearchParams(query)}`)).body
	const scope: string = (await list()).keys.find((entry: { key: string }) => entry.key === "ticks").scope
	const look = async (key: string) => (await ask(shell, `/__emu/redis/key?${new URLSearchParams({ scope, key })}`)).body

	// A key the app reads is set from the shell, and the app reads what was set.
	await ask(pages, "/api/remember", { method: "POST" })
	const goes = (await look("remembered")).expiresAt
	assert.equal((await act({ type: "redisSet", scope, key: "remembered", contents: "edited" })).status, 200)
	assert.equal((await ask(pages, "/api/remember")).body.remembered, "edited")
	// It keeps the time it had left.
	assert.equal((await look("remembered")).expiresAt, goes)

	// Each kind of key, set whole and read back.
	await act({ type: "redisSet", scope, key: "page:hash", contents: { b: "2", a: "1" } })
	await act({ type: "redisSet", scope, key: "page:zset", contents: [{ member: "second", score: 2 }, { member: "first", score: 1 }] })
	for (const name of ["a", "b", "c"]) await act({ type: "redisSet", scope, key: `page:${name}`, contents: name })
	assert.deepEqual([(await look("page:hash")).type, (await look("page:hash")).contents], ["hash", { b: "2", a: "1" }])
	assert.deepEqual((await look("page:zset")).contents, [{ member: "first", score: 1 }, { member: "second", score: 2 }])
	// Setting a key makes it hold that and nothing else, whatever it held.
	await act({ type: "redisSet", scope, key: "page:hash", contents: { c: "3" } })
	assert.deepEqual((await look("page:hash")).contents, { c: "3" })

	// A page at a time, of the keys with the letters asked for in their names.
	const first = await list({ match: "PAGE:", limit: "2" })
	assert.deepEqual([first.keys.map((entry: { key: string }) => entry.key), first.matching], [["page:a", "page:b"], 5])
	assert.ok(first.total > first.matching)
	assert.deepEqual((await list({ match: "page:", limit: "2", offset: "4" })).keys.map((entry: { key: string }) => entry.key), ["page:zset"])

	// What Reddit would refuse the app is refused here, in Reddit's words, and the key is left as it was.
	const refused = await act({ type: "redisSet", scope, key: "page:a", contents: "x".repeat(5_000_001) })
	assert.equal(refused.status, 400)
	assert.match(refused.body.error, /exceeded max request size limit/)
	assert.equal((await look("page:a")).contents, "a")

	// A key is made to go at a time, and deleted.
	const at = Date.now() + 60_000
	await act({ type: "redisExpire", scope, key: "page:b", expiresAt: at })
	assert.ok(Math.abs((await look("page:b")).expiresAt - at) < 2000)
	await act({ type: "redisDelete", scope, key: "page:c" })
	assert.deepEqual(await look("page:c"), { found: false })
	assert.equal((await list({ match: "page:" })).matching, 4)
})

test("the shell's actions are held to who's asking: nobody it doesn't know, and nobody else's post to delete", async () => {
	const act = (body: Record<string, unknown>) => ask(shell, "/__emu/act", { body })
	const { id } = (await act({ type: "post", title: "Mine to delete", text: "Hi", userId: "t2_player_two" })).body
	// An id that isn't anybody's is a page that hasn't caught up, and isn't taken for whoever's first, a moderator say.
	const stale = await act({ type: "deletePost", postId: id, userId: "t2_gone_since_reset" })
	assert.deepEqual([stale.status, stale.body.error], [400, "There's nobody with the id t2_gone_since_reset on r/emu_test. Choose who to view as again."])
	// Only whoever wrote it deletes it. A moderator may too, as its author, which the shell offers.
	assert.deepEqual((await act({ type: "deletePost", postId: id, userId: "none" })).body.error, "Only whoever wrote it can delete it")
	assert.equal((await act({ type: "deletePost", postId: id, userId: "t2_player_two" })).status, 200)
})

test("a promoted post is shown as one, and its page is given the ad's payload only where devvit.json says the app is an ad", async () => {
	const { bridgeContext } = await import("../src/runtime.ts")
	const promoted = emulator.emu.createPost({ title: "Play now", postData: {}, adPayload: { clickUrl: "https://ads.example/c" } })
	assert.equal((await ask(shell, "/__emu/state")).body.posts.find((one: { id: string }) => one.id === promoted.id).promoted, true)
	// This app doesn't say it's an ad, so its page gets nothing, and the log says why.
	const context = JSON.parse((await ask(shell, `/__emu/bridge?${new URLSearchParams({ post: promoted.id, user: "t2_player_two", mode: "inline" })}`)).body.name)
	assert.equal(context.adPayload, undefined)
	assert.ok((await errorsLogged(shell)).some((text) => text.includes(`"ad": true`)))
	// One that does says what the page reads with getAdPayload().
	const { World } = await import("../src/world.ts")
	const elsewhere = new World({ appName: "ad-app", subreddit: "ad_test" })
	const post = Object.assign(elsewhere.createPost({ title: "Play now", author: elsewhere.appUser }), { adPayload: { clickUrl: "https://ads.example/c" } })
	assert.deepEqual((bridgeContext(elsewhere, { user: undefined, post }, { mode: "inline", entrypoints: {}, asUserScopes: [], ad: true }) as { adPayload: unknown }).adPayload, { data: { clickUrl: "https://ads.example/c" } })
	assert.throws(() => emulator.emu.createPost({ title: "Too much", adPayload: { blob: "x".repeat(3000) } }), /an ad's payload is 2 KB at most/)
})

test("with latency, a page's request waits as one does on Reddit, times the share chosen, and so does each call its route makes", async () => {
	const latency = (chosen: unknown) => ask(shell, "/__emu/act", { body: { type: "latency", latency: chosen, userId: "t2_mod_one" } })
	const timed = async () => {
		const started = performance.now()
		assert.equal((await ask(pages, "/api/count")).status, 200)
		return performance.now() - started
	}
	try {
		assert.deepEqual((await latency(1)).body, { latency: 1 })
		assert.equal(((await ask(shell, "/__emu/state")).body as { latency: { now: number } }).latency.now, 1)
		// The request there and back, and the one Redis command the route makes.
		const once = REDDIT_LATENCY.request + REDDIT_LATENCY.redis
		const waited = await timed()
		assert.ok(waited >= once - 1, `waited ${waited} ms`)
		// Twice as long.
		await latency(2)
		const twice = await timed()
		assert.ok(twice >= 2 * once - 1, `waited ${twice} ms`)
		// Anything else is refused, in words that say what it may be.
		for (const refused of ["slow", -1, 11]) assert.equal((await latency(refused)).status, 400, String(refused))
	} finally {
		await latency(0)
	}
	assert.ok((await timed()) < REDDIT_LATENCY.request + REDDIT_LATENCY.redis, "with none, it's answered at once")
})
