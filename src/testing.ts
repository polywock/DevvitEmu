import { AsyncLocalStorage } from "node:async_hooks"
import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createActing, type Acting, type MenuItem } from "./acting.ts"
import { clock } from "./clock.ts"
import { everyKey, refuseUnknownKeys, type Emu, type EmuUserConfig, type Granted, type SubredditDress, type UserRef } from "./config.ts"
import { hidesUser, installApp, lookOf, ownerIn, refusedInstall, readAppConfig, refund as refundOrder, secretSettings, seenBy, sell, settingNames, settingsAsHeld, worldsElsewhere, type Installed } from "./installation.ts"
import { complain, describe, say } from "./io.ts"
import { resolveLimits, type Limits } from "./limits.ts"
import type { Blob } from "./plugins/blob.ts"
import type { orderSent } from "./plugins/payments.ts"
import { clockMover, type Job } from "./plugins/platform.ts"
import { createRedis, type Metadata } from "./plugins/redis.ts"
import { captureAppServer, contextHeaders, headersFor, installPlatform, nativeFetch, NativeRequest, NativeResponse, requestMetadataOf, sendFetch, type Sites, type Viewer } from "./runtime.ts"
import { beginRun, during, endRun, explain, hearConsole, keysUsed, looping, outside, runNow, type Run, type RunKind, type Runs } from "./runs.ts"
import { defaultUserIn, seedApi, userIn } from "./seed.ts"
import { readSnapshot, takeUp, withoutSecrets, writeSnapshot } from "./snapshot.ts"
import { warnIfUntested } from "./tested.ts"
import { takeAnswer, triggerBody, triggersOf, type Answer } from "./triggers.ts"
import { fillInto, loadReddit, newReddit, redditState, resetReddit, subredditIdFor, World, type JsonObject, type Post, type Product, type SubredditType, type User } from "./world.ts"

/**
 * The emulated platform on its own, for unit tests: no shell, no Vite, no HTTP. A test imports the real
 * `@devvit/web/server`, hands it over, and runs code as whoever it likes:
 *
 * ```ts
 * import * as devvit from "@devvit/web/server"
 * import { createTestPlatform } from "devvit-emu/testing"
 *
 * const platform = createTestPlatform(devvit, { appName: "my-app", users: [{ name: "alice" }] })
 * beforeEach(() => platform.reset())
 *
 * it("counts a vote", () =>
 * 	platform.as("alice", platform.createPost({ title: "Poll" })).run(async () => {
 * 		expect((await router.request("/api/vote", { method: "POST" })).status).toBe(200)
 * 	}))
 * ```
 *
 * Or, for tests that change who's asking partway through, wrap every test in `platform.run` and steer with
 * `platform.context`:
 *
 * ```ts
 * aroundEach((runTest) => platform.run(runTest)) // Vitest 4.1+
 *
 * it("keeps drafts private", async () => {
 * 	await saveDraft()
 * 	platform.context.userId = "t2_someone_else"
 * 	expect(await listDrafts()).toEqual([])
 * })
 * ```
 */

type DevvitServer = {
	runWithContext: (context: any, run: () => any) => Promise<any>
	Context: (headers: Record<string, string>) => any
	context?: unknown
}

type DeclaredSetting = { type?: string; defaultValue?: unknown; [key: string]: unknown }

export type TestPlatformOptions = {
	appName?: string
	subreddit?: string
	/**
	 * The subreddits the app is installed on, where it's more than one: each a name, or a name with who moderates it
	 * and what settings are its own. Each has its own posts, moderators and settings, and code runs on whichever
	 * `context.subredditName` says. The first is where it starts, and is `platform.world`.
	 */
	subreddits?: (string | ({ name: string; moderators?: string[]; settings?: Record<string, unknown>; type?: SubredditType } & SubredditDress))[]
	/**
	 * Who the subreddit lets in, which is what `subreddit.type` tells the code under test. Defaults to "private", as
	 * the subreddit a playtest makes is. A test changes it for itself with `platform.world.subreddit.type`.
	 */
	subredditType?: SubredditType
	/**
	 * Other subreddits there are, which the app isn't installed on: each a name, or a name and who it lets in
	 * ("public" unless it says). The code under test reads them, as Reddit lets an app, and can't post or comment
	 * there. `platform.elsewhere(name)` puts things in one.
	 */
	elsewhere?: (string | { name: string; type?: SubredditType })[]
	/** The first is who code runs as when it isn't told. Each as the emulator config has them, profile and all. */
	users?: EmuUserConfig[]
	/** The `t2_…` id of the app's own account, for code that checks it's running as itself. Made from the app's name unless given. */
	appUserId?: string
	/**
	 * App settings, by name. One left out is unset, and the SDK gives its default. A test changes them for itself
	 * with `platform.settings`, and `reset()` puts them back.
	 */
	settings?: Record<string, unknown>
	/**
	 * `true` reads a setting that isn't given from the environment, under its name in capitals (`openaiApiKey` is
	 * `OPENAI_API_KEY`), as the emulator does. Off unless asked, so that what a test finds doesn't hang on the shell
	 * it's run from.
	 */
	env?: boolean
	/**
	 * Which variant of each experiment the server's `experiments.experimentVariant` answers, by name:
	 * `{ new_onboarding: "enabled" }`. Only for the experiments `devvit.json` names under `featureConfig.experiments`,
	 * and only to somebody signed in. A test changes them for itself with `platform.experiments`.
	 */
	experiments?: Record<string, string>
	/** Reddit's limits, which the platform holds the code under test to. Give the ones to change, or `false` for none. */
	limits?: false | Partial<Limits>
	/**
	 * What answers the code under test in place of a site it fetches from, by the site's name: `{ "discord.com": () =>
	 * new Response(null, { status: 204 }) }`. A name covers the names under it. What's sent while the platform has
	 * the app's server running, to these or anywhere else, is in `platform.fetched()`.
	 */
	sites?: Sites
	/**
	 * Whether this version of the app has passed Reddit's review. Until it has, its notifications reach only its owner,
	 * and it can't badge a post in the games drawer. Defaults to `false`.
	 */
	approved?: boolean
	/** What Reddit has let the app have, which asking for in devvit.json isn't enough for. Each defaults to `false`. */
	granted?: Granted
	/**
	 * Keeps what the app's `server` writes to the console, in a trigger or a task it's sent, out of the test's output.
	 * It's kept with the run, in `platform.runs()`, and printed for one that fails.
	 */
	quiet?: boolean
	/**
	 * A snapshot to start from: a file the emulator or a test platform saved, with `--save`, "Save snapshot" in the
	 * shell, or `platform.save`. Reddit is as it was then, the time included, where it would otherwise start empty,
	 * and `reset()` puts it back. `setupTestPlatform` sends the app `onAppUpgrade` on each subreddit, in place of
	 * `beforeInstall` and `onAppInstall`, as Reddit does when a new version is installed. With `createTestPlatform`,
	 * send it yourself: `await platform.trigger("onAppUpgrade")`.
	 */
	from?: string
	/**
	 * `devvit.json`, when the code under test depends on its entrypoints, settings, products or permissions. As
	 * written, anything it doesn't say is allowed. `setupTestPlatform` hands over Devvit's own reading of it, where
	 * what wasn't asked for is refused, as on Reddit.
	 */
	devvitJson?: {
		schema?: string
		name?: string
		post?: { entrypoints?: Record<string, { entry: string; height?: string | number }> }
		permissions?: { reddit?: boolean | { enable?: boolean; asUser?: (string | number)[] }; hideUserFromContext?: boolean; redis?: boolean; media?: boolean; realtime?: boolean; blob?: boolean }
		settings?: { global?: Record<string, DeclaredSetting>; subreddit?: Record<string, DeclaredSetting> }
		payments?: { products?: Product[]; productsFile?: string; endpoints?: { fulfillOrder?: string; refundOrder?: string } }
		triggers?: Record<string, string>
		scheduler?: { tasks?: Record<string, string | { endpoint: string; cron?: string; data?: unknown }> }
		dev?: { subreddit?: string }
		featureConfig?: { experiments?: string[] }
		menu?: { items?: MenuItem[] }
		forms?: Record<string, string>
		server?: { externalEndpoints?: Record<string, { endpoint: string; scopes?: string[] }> }
		/** devvit.json as written, where this is Devvit's reading of it. */
		json?: { triggers?: Record<string, string>; forms?: Record<string, string>; server?: { externalEndpoints?: Record<string, { endpoint: string; scopes?: string[] }> } }
	}
	/**
	 * The app's server, which the platform sends triggers, tasks and orders to, at the endpoints `devvit.json` names,
	 * as Reddit does: a Hono app, or anything with `fetch`, or a Node request listener, such as an Express app.
	 * Without one, nothing is sent, and a test calls the app's handlers itself.
	 */
	server?: AppServer
}

/**
 * The app's server, as a test hands it over: something that answers a `Request` with a `Response`, as a Hono app's
 * `fetch` does, or a Node request listener, as an Express app is.
 */
export type AppServer = { fetch(request: Request): Response | Promise<Response> } | ((req: http.IncomingMessage, res: http.ServerResponse) => unknown)

/**
 * Who a `platform.run` is, and what they're looking at: the fields of Devvit's `context` a test may set. Change them
 * whenever; the code under test sees the change on its next read.
 */
export type LiveContext = {
	/** Who's signed in, as a `t2_…` id. `""` is a logged-out visitor. */
	userId: string
	/** Their name. Left unset, it's that user's name, or the id without its prefix. `""` is a user who came without one. */
	username?: string | undefined
	/** The post being looked at, or `""` for none. It doesn't have to be one the platform holds. */
	postId: string
	postData: JsonObject | undefined
	/** The comment a menu item was chosen on, and a form it opened is about, as a `t1_…` id. Unset for none. */
	commentId?: string | undefined
	subredditName: string
	/** Left unset, it follows `subredditName`. */
	subredditId?: string | undefined
	/** The id Reddit gives every visitor. Unset by default, so a logged-out visitor is nobody at all. */
	loid: string | undefined | null
	snoovatar?: string | undefined
}

const SCOPES: Record<string, number> = { SUBMIT_POST: 1, SUBMIT_COMMENT: 2, SUBSCRIBE_TO_SUBREDDIT: 3 }

// One Devvit runtime, for every platform there is
//
// The SDK reaches the platform through one global, so a process has one Devvit runtime however many platforms there
// are. Each platform's requests carry its id in a header of their own, which Devvit keeps in a request's metadata as
// it keeps every `devvit-` header, and the runtime answers each call with the platform that header names. A call
// made in no request at all, as code at a module's top level makes, is the newest platform's.

const PLATFORM = "devvit-emu-platform"

/** What the runtime asks of a platform, for a request that's its. */
type Runtime = {
	/** The metadata of the request being handled, which is the SDK's to say. */
	metadata: () => unknown
	services: () => Record<string, Record<string, unknown>>
	appConfig: unknown
	asUserScopes: number[]
	settings: { app: unknown[]; installation: unknown[] }
	blob: () => Blob
	sites: Sites | undefined
	runs: Runs
}
/** The Devvit where the tests are run from, for a snapshot to say which it was saved on. */
const devvitVersionHere = (): string | undefined => {
	try {
		return String(createRequire(path.join(process.cwd(), "package.json"))("@devvit/web/package.json").version)
	} catch {
		return undefined
	}
}
/** Every platform there is, by its id, kept only as long as the platform is kept. */
const runtimes = new Map<string, WeakRef<Runtime>>()
/** Holds each platform's runtime for as long as the platform is held. */
const runtimeOf = new WeakMap<object, Runtime>()
/** How each platform is made to hold a copy of another's state, for `clone`. */
const loaders = new WeakMap<object, (state: any) => void>()
let newest: Runtime | undefined
let platformsMade = 0
/** The platform the request being handled is for. */
const runtimeNow = (): Runtime => {
	const id = (newest!.metadata() as Metadata | undefined)?.[PLATFORM]?.values[0]
	return (id ? runtimes.get(id)?.deref() : undefined) ?? newest!
}

/** Adds a platform to the runtime, which it installs as the SDK's if it isn't, and gives back the platform's id. */
function register(runtime: Runtime): string {
	for (const [id, held] of runtimes) if (!held.deref()) runtimes.delete(id)
	const id = String(++platformsMade)
	runtimes.set(id, new WeakRef(runtime))
	newest = runtime
	// Again each time, in case anything else has put a runtime of its own in Devvit's global since.
	installPlatform({
		services: () => runtimeNow().services(),
		metadata: () => runtimeNow().metadata(),
		appConfig: () => runtimeNow().appConfig,
		asUserScopes: () => runtimeNow().asUserScopes,
		settings: () => runtimeNow().settings,
	})
	answerFetch()
	return id
}

/**
 * `@devvit/blob` reaches its storage with `fetch`, so the blob storage of the platform the request is for answers the
 * requests made of its bucket, and its `sites` the requests made of theirs. Everything else goes to whatever `fetch`
 * was there, and a test that replaces `fetch` replaces this too. What the app sends in a run is noted on it.
 */
let answeringFetch = false
function answerFetch(): void {
	if (answeringFetch) return
	answeringFetch = true
	const passOn = globalThis.fetch
	globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
		const request = input instanceof NativeRequest ? input : undefined
		let url: URL | undefined
		try {
			url = new URL(request ? request.url : String(input))
		} catch {
			// Not a URL: whatever fetch was there can say so.
		}
		const runtime = newest && runtimeNow()
		const blob = runtime?.blob()
		if (!url || !runtime) return passOn(input, init)
		if (blob?.owns(url)) return blob.answer(request ?? new Request(input, init))
		return sendFetch(runtime.runs, runtime.sites, input, init, { send: () => passOn(input, init) })
	}) as typeof fetch
}

/**
 * A Node request listener is served on one loopback port for the whole process, made the first time one is asked
 * for. Each call's listener and context wait for it there, under the id the request carries.
 */
type Call = { listener: (req: http.IncomingMessage, res: http.ServerResponse) => unknown; headers: Record<string, string>; devvit: DevvitServer; within: <T>(run: () => T) => T }
const waiting = new Map<string, Call>()
let loopback: Promise<number> | undefined
let callsMade = 0
const servedOn = (): Promise<number> =>
	(loopback ??= new Promise((resolve, reject) => {
		const made = http.createServer((req, res) => {
			const call = waiting.get(String(req.headers["x-emu-call"]))
			if (!call) return void res.writeHead(500).end()
			// As Devvit's own createServer does: the listener is called inside the request's context, and what it
			// awaits keeps it. A callback an event calls later doesn't, there as here.
			void call.within(() => call.devvit.runWithContext(call.devvit.Context(call.headers), async () => call.listener(req, res)))
		})
		made.on("error", reject)
		// Nothing the platform serves keeps the test process going: not the server, and not a connection kept open.
		made.on("connection", (socket) => socket.unref())
		made.listen(0, "127.0.0.1", () => resolve((made.address() as AddressInfo).port))
		made.unref()
	}))

/** What `createTestPlatform` takes, for refusing what it doesn't. */
const TEST_KEYS = everyKey<TestPlatformOptions>()(["appName", "subreddit", "subreddits", "subredditType", "elsewhere", "users", "appUserId", "settings", "env", "experiments", "limits", "approved", "granted", "sites", "quiet", "from", "devvitJson", "server"])

export function createTestPlatform(devvit: DevvitServer, options: TestPlatformOptions = {}) {
	refuseUnknownKeys(options, TEST_KEYS, "The test platform's options")
	warnIfUntested(devvitVersionHere())
	const json = options.devvitJson
	// Reddit wouldn't install it, so there's nothing to test it on.
	const refused = refusedInstall(json, options.granted ?? {})
	if (refused) throw new Error(refused)
	const appName = options.appName ?? json?.name ?? "test-app"
	const limits = resolveLimits(options.limits)
	// What every subreddit shares: ids, the activity log, the runs of the app's server, and the wikis, which one can read of another.
	const reddit = newReddit()
	reddit.runs.quiet = options.quiet === true
	/** Whose keys a Redis scope is, as it's said: Redis keeps a subreddit's by its id. */
	const scopeNamed = (scope: string) => [...places.values()].find((place) => place.world.subreddit.id === scope)?.world.subreddit.name ?? scope
	const redis = createRedis(limits, { name: appName, global: () => options.granted?.globalRedis === true, used: (scope, read, wrote, parts) => keysUsed(reddit.runs, scopeNamed(scope), read, wrote, parts) })
	hearConsole()
	/** What the app sells: devvit.json's products. Ones in a `productsFile` are read in by `setupTestPlatform`, which knows where the project is. */
	const products: Product[] = json?.payments?.products ?? []
	const { fulfillOrder, refundOrder: refundOrderAt } = json?.payments?.endpoints ?? {}
	const metadata = requestMetadataOf(devvit)

	/** A subreddit the app is installed on, and what's that subreddit's own. */
	type Place = Installed & { world: World; triggers: ReturnType<typeof triggersOf>; moderators: string[] | undefined; settings: Record<string, unknown>; startingSettings: Record<string, unknown> | undefined }
	/** The settings every subreddit has, which a test changes as it goes. Each subreddit's own are on its `Place`, and win. */
	const settings: Record<string, unknown> = { ...options.settings }
	/** The variant of each experiment, which a test changes as it goes. */
	const experiments: Record<string, string> = { ...options.experiments }
	const install = (subreddit: { name: string; moderators?: string[]; settings?: Record<string, unknown>; type?: SubredditType } & SubredditDress): Place => {
		// How it's dressed, a picture in it read from where the tests are run.
		const world = new World({ appName, subreddit: subreddit.name, type: subreddit.type ?? options.subredditType, reddit, look: lookOf(subreddit, process.cwd(), subreddit.name) })
		const own: Record<string, unknown> = { ...subreddit.settings }
		const installed = installApp(world, {
			appConfig: json,
			limits,
			redis,
			products,
			settings: {
				global: [...new Set([...settingNames(json, "global"), ...Object.keys(options.settings ?? {})])],
				subreddit: [...new Set([...settingNames(json, "subreddit"), ...Object.keys(subreddit.settings ?? {})])],
				// Read afresh on every call, as the SDK reads them on every `settings.get`, so a change in a test shows at once.
				configured: () => ({ ...settings, ...own }),
				env: options.env === true,
			},
			// Nothing comes due by itself in a test, however long it takes: only when it moves the clock, with
			// `advance`, does a job come due, and its task is sent to the app's server then.
			runTask: (name, data, job) => runJob(place, name, data, job),
			timers: false,
			experiments: () => experiments,
			approved: () => options.approved === true,
			granted: () => options.granted ?? {},
			owner: () => ownerIn(world, options.users ?? [{ name: "test_user" }]),
		})
		const triggers = triggersOf(world, appName, () => [...world.users.values()].find((user) => user.listed))
		const place: Place = { world, ...installed, triggers, moderators: subreddit.moderators, settings: own, startingSettings: subreddit.settings }
		// What happens there sends the triggers it would on Reddit, once there's a server to send them to.
		if (options.server) triggers.wire((name, payload) => void sendTrigger(place, name, payload, false).catch(() => {}))
		return place
	}
	/** Puts an object back as it started, and keeps it the same object, so a test that held on to it still has the live one. */
	const restore = (target: Record<string, unknown>, from: Record<string, unknown> | undefined): void => {
		for (const key of Object.keys(target)) delete target[key]
		Object.assign(target, from)
	}
	const installed = options.subreddits?.length ? options.subreddits.map((one) => (typeof one === "string" ? { name: one } : one)) : [{ name: options.subreddit ?? json?.dev?.subreddit ?? `${appName}_test` }]
	const places = new Map(installed.map((one) => [one.name.toLowerCase(), install(one)]))
	/** The subreddits there are that the app isn't installed on, which have nothing of the app's: only what's on them. */
	const elsewhere = new Map([...worldsElsewhere(options.elsewhere, (name) => places.has(name.toLowerCase()), appName, reddit)].map(([name, one]) => [name, { world: one } as Place]))
	/** The first, which is where anything is that isn't said to be somewhere else. */
	const home: Place = places.values().next().value!
	const { world } = home
	/** The installation on a subreddit, by name. One the app isn't installed on is stood in for by the first. */
	const placed = (name: string | undefined): Place => (name ? places.get(name.toLowerCase()) : undefined) ?? home
	/** The installation a call is for: the subreddit Devvit's own context says the request is in. */
	const placeOfRequest = (): Place => placed((metadata() as Metadata)?.["devvit-subreddit-name"]?.values[0])
	const entrypoints = Object.fromEntries(
		Object.entries(json?.post?.entrypoints ?? { default: { entry: "index.html" } }).map(([name, entry]) => [name, { name, height: "tall", inline: true, ...entry }]),
	)
	// Every `asUser` scope is granted unless devvit.json says which ones the app has. Devvit's reading of it says, by number.
	const redditPermissions = typeof json?.permissions?.reddit === "object" ? json.permissions.reddit : undefined
	const asUserScopes = redditPermissions?.asUser?.map((scope) => (typeof scope === "number" ? scope : (SCOPES[scope] ?? 0))) ?? Object.values(SCOPES)
	/** With `hideUserFromContext`, nobody is anybody to the app, as in the emulator. */
	const hides = hidesUser(json)
	const seen = seenBy(json)

	// The app's server, and what's sent to it

	const server = options.server
	const raw = json?.json ?? json
	const triggerEndpoints: Record<string, string> = raw?.triggers ?? {}
	const forms: Record<string, string> = raw?.forms ?? {}
	const menuItems: MenuItem[] = json?.menu?.items ?? []
	const tasks = json?.scheduler?.tasks ?? {}
	const noServer = (what: string) => new Error(`devvit-emu: there's no server to send ${what} to. Hand the app's server to the platform as \`server\`: a Hono app, or an Express app.`)
	/**
	 * Sends a request to the app's `server` as `viewer`, inside `run`, and gives back the answer as it came. As on
	 * Reddit, the request is the platform's: it isn't the test's, whatever that is running as.
	 */
	const toServer = async (at: Place, viewer: Viewer, urlPath: string, init: { method: string; headers?: Record<string, string>; body?: RequestInit["body"] }, run: Run): Promise<Response> => {
		if (!server) throw noServer(urlPath)
		const headers = stamped(contextHeaders(at.world, seen(viewer)))
		const sent: RequestInit = { method: init.method, headers: { ...init.headers, ...headers }, ...(init.body === undefined || init.body === null ? {} : { body: init.body }) }
		if (typeof server === "object") return during(reddit.runs, run, () => devvit.runWithContext(devvit.Context(headers), async () => server.fetch(new Request(`http://localhost${urlPath}`, sent))))
		const call = String(++callsMade)
		waiting.set(call, { listener: server, headers, devvit, within: (listen) => during(reddit.runs, run, listen) })
		try {
			const response = await nativeFetch(`http://127.0.0.1:${await servedOn()}${urlPath}`, { ...sent, headers: { ...(sent.headers as Record<string, string>), "x-emu-call": call } })
			// Read while the call is still known, and handed on whole.
			return new Response(await response.arrayBuffer(), { status: response.status, statusText: response.statusText, headers: response.headers })
		} finally {
			waiting.delete(call)
		}
	}
	/**
	 * Calls one of the app's platform-only endpoints, as `viewer`, in a request of its own, and takes its answer as
	 * Reddit's bridge does. It's a run of the app's server, kept as the emulator keeps one, with what set it off where
	 * a run did.
	 */
	const callServer = async (at: Place, viewer: Viewer, endpoint: string, body: unknown, as: { kind: RunKind; name: string; cause?: number | undefined; cron?: string | undefined }): Promise<Answer & { run: Run }> => {
		if (!server) throw noServer(endpoint)
		const run = beginRun(reddit.runs, { subreddit: at.world.subreddit.name, ...as })
		try {
			const response = await toServer(at, viewer, endpoint, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body ?? {}) }, run)
			const text = await response.text()
			// A Response handed straight back hasn't been written anywhere, so it can't have said its length yet. It's
			// taken from the body, as whatever writes it on Reddit would say it.
			const length = response.headers.get("content-length") ?? (typeof server === "object" ? String(Buffer.byteLength(text)) : null)
			const answer = takeAnswer(endpoint, { status: response.status, statusText: response.statusText, type: response.headers.get("content-type"), length, text })
			run.ok = answer.ok
			endRun(reddit.runs, run, answer.status)
			if (!answer.ok && reddit.runs.quiet) complain(explain(reddit.runs, run.id, 1))
			return { ...answer, run }
		} finally {
			// One that threw before it answered is over too, and didn't answer.
			endRun(reddit.runs, run, 0)
		}
	}
	/** Calls the app's server as `viewer`, as a page of theirs would, in a run of its own. */
	const fetchAs = async (at: Place, viewer: Viewer, urlPath: string, init: RequestInit): Promise<Response> => {
		const method = (init.method ?? "GET").toUpperCase()
		if (!server) throw noServer(`${method} ${urlPath}`)
		const run = beginRun(reddit.runs, { subreddit: at.world.subreddit.name, kind: "request", name: `${method} ${urlPath.split("?")[0]}` })
		try {
			const response = await toServer(at, viewer, urlPath, { method, headers: Object.fromEntries(new Headers(init.headers)), body: init.body }, run)
			endRun(reddit.runs, run, response.status)
			return response
		} finally {
			endRun(reddit.runs, run, 0)
		}
	}
	/** devvit.json's endpoints for callers outside Reddit, by their path. */
	const externalEndpoints = Object.values(raw?.server?.externalEndpoints ?? {}).map((one) => ({ path: new URL(one.endpoint, "http://emu").pathname, scopes: one.scopes ?? ["install"] }))
	/**
	 * A caller outside Reddit holding the app's managed token, at one of its external endpoints, which runs as the
	 * app's own account, as in the emulator. A callback URL is the emulator's: the platform makes none.
	 */
	const externalAt = async (at: Place, urlPath: string, init: { method: string; headers: Headers; body: string | undefined }): Promise<Response> => {
		const url = new URL(urlPath, "http://emu")
		if (!options.granted?.externalEndpoints) throw new Error(`devvit-emu: Reddit hasn't enabled external endpoints for ${appName}. If it has, say so with "granted: { externalEndpoints: true }".`)
		const endpoint = externalEndpoints.find((one) => one.path === url.pathname)
		if (!endpoint) throw new Error(`devvit-emu: devvit.json has no external endpoint at ${url.pathname}. It has ${externalEndpoints.map((one) => one.path).join(", ") || "none"}, under server.externalEndpoints.`)
		if (url.searchParams.has("externalToken")) throw new Error("devvit-emu: callback URLs are made by the emulator, not by the test platform. Call the endpoint with the app's managed token.")
		if (!endpoint.scopes.includes("global")) throw new Error(`devvit-emu: ${endpoint.path} takes only callback URLs the app made with getCallbackUrl. Add "global" to its scopes in devvit.json for callers with a managed token.`)
		if (!server) throw noServer(endpoint.path)
		const headers = new Headers(init.headers)
		// Reddit reads the token and keeps it.
		headers.delete("authorization")
		const run = beginRun(reddit.runs, { subreddit: at.world.subreddit.name, kind: "external", name: `${init.method} ${url.pathname}` })
		try {
			const response = await toServer(at, { user: at.world.appUser, post: undefined }, `${url.pathname}${url.search}`, { method: init.method, headers: Object.fromEntries(headers), body: init.body }, run)
			endRun(reddit.runs, run, response.status)
			at.world.record(response.ok ? "info" : "error", `External ${init.method} ${url.pathname} → ${response.status}`, undefined, run)
			return response
		} finally {
			endRun(reddit.runs, run, 0)
		}
	}
	const nobody: Viewer = { user: undefined, post: undefined }
	/** Triggers are sent one at a time, in the order things happened, as the emulator sends them. */
	let sending: Promise<unknown> = Promise.resolve()
	/** What wasn't taken of the triggers sent and jobs run by themselves, for `settled` to say. */
	let unanswered: string[] = []
	/** The triggers that weren't sent because the app kept setting them off by answering them, for `settled` to say. */
	let looped: string[] = []
	/** Which emptying of the platform this is: `reset` begins another, and what was sent before it isn't this one's. */
	let generation = 0
	const sendTrigger = (at: Place, name: string, payload: () => unknown, byHand: boolean): Promise<Answer> => {
		const endpoint = triggerEndpoints[name]
		if (!endpoint) {
			if (byHand) return Promise.reject(new Error(`devvit-emu: devvit.json has no trigger ${name}. It has ${Object.keys(triggerEndpoints).join(", ") || "none"}.`))
			return Promise.resolve({ ok: true, status: 0, data: undefined, text: "" })
		}
		// What the app did, in a run of its server, is what this trigger came of. Sending it is no part of that run.
		const doing = runNow(reddit.runs)
		const cause = doing?.id
		const stopped = looping(reddit.runs, cause, name)
		if (stopped) {
			at.world.record("error", `${name} isn't sent: the app keeps setting it off by answering it`, stopped, doing)
			// Said once, by `settled`, which would otherwise wait for it for ever.
			if (!byHand) looped.push(stopped)
			return Promise.reject(new Error(`devvit-emu: ${stopped}`))
		}
		// A reset between this being asked for and its turn coming, or its answer, makes it another test's.
		const asked = generation
		const stale = () => asked !== generation
		const sent = sending.then(() =>
			outside(async (): Promise<Answer> => {
				if (stale()) return { ok: true, status: 0, data: undefined, text: "" }
				const result = await callServer(at, nobody, endpoint, triggerBody(name, at.triggers.subredditV2(), payload() as Record<string, unknown>), { kind: "trigger", name, cause })
				if (!stale()) at.world.record(result.ok ? "trigger" : "error", `${name} → ${result.status}`, result.data ?? result.text, result.run)
				return result
			}),
		)
		sending = sent.then(
			(result) => void (!stale() && !result.ok && !byHand && unanswered.push(`${name}: ${result.text}`)),
			(error) => void (!stale() && !byHand && unanswered.push(`${name}: ${describe(error)}`)),
		)
		return sent
	}
	/** Runs one of devvit.json's scheduler tasks now, as it's run when it comes due, and gives back what the app answered. */
	const runTaskAt = async (at: Place, name: string, data?: unknown, job?: Job): Promise<unknown> => {
		const task = tasks[name]
		// Reddit takes a job for any name, and only says there's no such task when the job comes due. In its words.
		if (!task) throw new Error(`Job ${name} not found (devvit-emu: devvit.json has no scheduler task by that name.)`)
		const { endpoint, data: given } = typeof task === "string" ? { endpoint: task, data: undefined } : task
		const result = await callServer(at, nobody, endpoint, { name, data: data ?? given }, { kind: "task", name, cause: job?.by, cron: job?.cron })
		at.world.record(result.ok ? "task" : "error", `Task ${name} → ${result.status}`, result.data ?? (result.text || undefined), result.run)
		if (!result.ok) throw new Error(`devvit-emu: ${result.text}`)
		return result.data
	}
	/** A job that came due as the clock moved: one that goes wrong fails the test, as a trigger the app didn't take does. */
	const runJob = async (at: Place, name: string, data: unknown, job: Job): Promise<void> => {
		const asked = generation
		try {
			await runTaskAt(at, name, data, job)
		} catch (error) {
			if (asked === generation) unanswered.push(`job ${name}: ${describe(error)}`)
		}
	}
	/** Waits for every trigger sent so far to be answered, and says which the app's server didn't answer as Reddit takes an answer. */
	const settled = async (): Promise<void> => {
		// Waits again for what was sent while it waited, as a trigger's handler may set off another.
		let last: Promise<unknown>
		do {
			last = sending
			await last
		} while (last !== sending)
		if (!unanswered.length && !looped.length) return
		const said = [...(unanswered.length ? [`something the app was sent wasn't taken, as Reddit wouldn't take it:\n${unanswered.join("\n")}`] : []), ...looped]
		unanswered = []
		looped = []
		throw new Error(`devvit-emu: ${said.join("\n\n")}`)
	}
	const runtime: Runtime = {
		metadata,
		services: () => placeOfRequest().services,
		appConfig: json?.schema ? json : { schema: "v1", name: appName, json: json ?? { name: appName }, post: { dir: "dist/client", entrypoints }, permissions: { reddit: { enable: true, asUser: asUserScopes } } },
		asUserScopes,
		settings: { app: settingsAsHeld(json, "global"), installation: settingsAsHeld(json, "subreddit") },
		blob: () => placeOfRequest().blob,
		sites: options.sites,
		runs: reddit.runs,
	}
	const id = register(runtime)
	/** A request's headers, with whose it is: this platform's. */
	const stamped = (headers: Record<string, string>): Record<string, string> => ({ ...headers, [PLATFORM]: id })

	const addUsers = () => {
		for (const { world: one, moderators } of places.values()) {
			one.addUser({ name: appName, app: true, moderator: true, ...(options.appUserId ? { id: options.appUserId } : {}) })
			// The same people everywhere. Who moderates is each subreddit's own business.
			const moderates = (name: string) => moderators?.some((moderator) => moderator.toLowerCase() === name.toLowerCase())
			for (const user of options.users ?? [{ name: "test_user" }]) one.addUser({ ...user, listed: true, ...(moderators ? { moderator: moderates(user.name) } : {}) })
		}
		// The same people, none of whom moderates a subreddit the app isn't on.
		for (const { world: one } of elsewhere.values()) for (const user of options.users ?? [{ name: "test_user" }]) one.addUser({ ...user, listed: true, moderator: false })
	}
	addUsers()

	// The live context: plain fields a test sets, and the real Devvit context rebuilt from them whenever they change.
	const startingContext = (): LiveContext => ({ userId: defaultUserIn(world)?.id ?? "", postId: "", postData: undefined, subredditName: world.subreddit.name, loid: undefined })
	const live = startingContext()
	let builtFrom = ""
	let built: Record<PropertyKey, unknown> = {}
	/** The installation the live context is in, or the first where it's a subreddit the app isn't installed on. */
	const livePlace = () => placed(live.subredditName)
	/** The subreddit the live context is in: one the app is installed on, or a stand-in for any other name. */
	const liveSubreddit = () => {
		const there = places.get(live.subredditName.toLowerCase())
		return { name: live.subredditName, id: (live.subredditId as Post["subredditId"] | undefined) ?? (there ? there.world.subreddit.id : subredditIdFor(live.subredditName)) }
	}
	const current = (): Record<PropertyKey, unknown> => {
		const fingerprint = JSON.stringify(live)
		if (fingerprint !== builtFrom) {
			const there = livePlace().world
			const userId = hides ? "" : live.userId
			const user = userId ? there.userById(userId) : undefined
			// Goes through Devvit's own Context(), so an id it would refuse on Reddit is refused here.
			built = devvit.Context(
				stamped(
					headersFor(there, {
						userId: userId || undefined,
						username: userId ? (live.username ?? user?.name ?? userId.replace(/^t2_/, "")) : undefined,
						snoovatar: hides ? undefined : (live.snoovatar ?? user?.snoovatar),
						loid: live.loid ?? undefined,
						moderator: user?.moderator ?? false,
						postId: live.postId || undefined,
						postAuthorId: there.post(live.postId)?.authorId,
						postData: live.postData,
						commentId: live.commentId || undefined,
						subredditId: liveSubreddit().id,
						subredditName: live.subredditName,
					}),
				),
			)
			builtFrom = fingerprint
		}
		return built
	}
	// What Devvit holds as "the context of this request". It answers from whatever the live context is right now.
	const liveStore = new Proxy({} as Record<PropertyKey, unknown>, {
		get: (_target, key) => current()[key],
		// The SDK keeps a per-request cache on the context, which lasts until the live context changes.
		set: (_target, key, value) => Reflect.set(current(), key, value),
		has: (_target, key) => key in current(),
		ownKeys: () => Reflect.ownKeys(current()),
		getOwnPropertyDescriptor: (_target, key) => {
			const found = Reflect.getOwnPropertyDescriptor(current(), key)
			return found && { ...found, configurable: true }
		},
	})

	/** One of `elsewhere`, or a subreddit nobody has named before, made as one the app can read and isn't on. */
	const elsewhereNamed = (name: string): Place => {
		const known = elsewhere.get(name.toLowerCase())
		if (known) return known
		if (!/^[A-Za-z0-9][A-Za-z0-9_]{1,20}$/.test(name)) throw new Error(`r/${name} isn't a name Reddit would give a subreddit: 3 to 21 letters, digits and underscores`)
		const made = { world: new World({ appName, subreddit: name, type: "public", reddit, app: false }) } as Place
		elsewhere.set(name.toLowerCase(), made)
		return made
	}
	/** A subreddit by name, the app's or not. */
	const worldNamed = (name: string): World => (places.get(name.toLowerCase()) ?? elsewhereNamed(name)).world
	const everyWorld = () => [...[...places.values()].map((place) => place.world), ...[...elsewhere.values()].map((place) => place.world)]
	/**
	 * Puts someone on one of the moderators' lists on a subreddit, or takes them off it, as the app's own account
	 * would. It's the same list the code under test writes with `muteUser` or `banUser` and reads back.
	 */
	const standAt = (at: Place, kind: "muted" | "banned", ref: UserRef, on: boolean, details: { note?: string; reason?: string } = {}): void => {
		const user = userIn(at.world, ref)
		if (!user) throw new Error(`devvit-emu: there's nobody to ${kind === "muted" ? "mute" : "ban"}. Name a user.`)
		at.world.setStanding(kind, user, on, at.world.appUser, details)
	}
	/** The four ways of it, for a subreddit: what `platform` has for the one `context` is in, and `in(name)` for another. */
	const standings = (at: () => Place) => ({
		/** Mutes someone, as the app's account does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
		mute: (user: UserRef, note?: string) => standAt(at(), "muted", user, true, note ? { note } : {}),
		unmute: (user: UserRef) => standAt(at(), "muted", user, false),
		/** Bans someone, as the app's account does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
		ban: (user: UserRef, reason?: string) => standAt(at(), "banned", user, true, reason ? { reason } : {}),
		unban: (user: UserRef) => standAt(at(), "banned", user, false),
	})
	/** What a handler answered, whether it's the answer itself or a `Response` that carries it. */
	const answerOf = async (given: unknown): Promise<{ ok: boolean; answer: unknown }> => {
		if (!(given instanceof NativeResponse)) return { ok: true, answer: given }
		const text = await given.text()
		return { ok: given.ok, answer: given.ok && text ? JSON.parse(text) : undefined }
	}
	/** Runs code as `viewer`, on a subreddit, whatever `platform.context` says. */
	const runAs = <T>(at: Place, viewer: Viewer, fn: () => T | Promise<T>): Promise<T> => devvit.runWithContext(devvit.Context(stamped(contextHeaders(at.world, seen(viewer)))), fn)
	/**
	 * Has someone buy one of devvit.json's products, on a subreddit. `fulfill` is the app's own handler for
	 * `fulfillOrder`, run as the buyer with the order Reddit would send it. What it answers decides the order as
	 * Reddit's bridge decides it: nothing, or `{ success: true }`, and it's delivered. Without one, the app's `server` is
	 * sent it at devvit.json's endpoint, and without that it's delivered.
	 */
	const purchaseAt = async (at: Place, sku: string, options: { by?: UserRef; metadata?: Record<string, string>; fulfill?: (order: ReturnType<typeof orderSent>) => unknown } = {}) => {
		const product = products.find((one) => one.sku === sku)
		if (!product) throw new Error(`devvit-emu: devvit.json has no product with the sku "${sku}". It has ${products.map((one) => one.sku).join(", ") || "none"}.`)
		const buyer = userIn(at.world, options.by)
		if (!buyer) throw new Error("devvit-emu: somebody has to be logged in to buy something")
		let sent!: ReturnType<typeof orderSent>
		const sold = await sell(at.world, product, buyer, options.metadata ?? {}, async (order) => {
			sent = order
			if (!options.fulfill && server && fulfillOrder) return callServer(at, { user: buyer, post: undefined }, fulfillOrder, order, { kind: "payment", name: fulfillOrder })
			const { ok, answer } = options.fulfill ? await answerOf(await runAs(at, { user: buyer, post: undefined }, () => options.fulfill!(order))) : { ok: true, answer: undefined }
			return { ok, data: answer, text: "The handler answered with an error" }
		})
		return { delivered: sold.delivered, orderId: sold.order.id, reason: sold.failed ?? sold.reason, order: sent }
	}
	/** Gives the money back for an order. `refund` is the app's handler for `refundOrder`, run as the buyer. */
	const refundAt = async (at: Place, orderId: string, refund?: (order: ReturnType<typeof orderSent>) => unknown): Promise<void> => {
		if (refund) await refundOrder(at.world, orderId, async (order, buyer) => void (await runAs(at, { user: buyer as User, post: undefined }, () => refund(order))))
		else if (server && refundOrderAt) {
			const told = await refundOrder(at.world, orderId, (order, buyer) => callServer(at, { user: buyer, post: undefined }, refundOrderAt, order, { kind: "payment", name: refundOrderAt }))
			if (told && !told.ok) throw new Error(`devvit-emu: ${told.text}`)
		} else await refundOrder(at.world, orderId)
	}
	const buying = (at: () => Place) => ({
		/**
		 * Has someone buy one of devvit.json's products: the first user unless `by` says who. `fulfill` is the app's
		 * handler for `fulfillOrder`, and what it answers delivers the order or turns it back, as on Reddit.
		 */
		purchase: (sku: string, options?: Parameters<typeof purchaseAt>[2]) => purchaseAt(at(), sku, options),
		/** Gives the money back for an order, running the app's handler for `refundOrder` if it's handed one. */
		refund: (orderId: string, refund?: Parameters<typeof refundAt>[2]) => refundAt(at(), orderId, refund),
	})

	/** What anybody can do on each subreddit the app is on, its menu items and forms answered by the app's `server`. */
	const acting = new Map<Place, Acting>()
	const actingAt = (at: Place): Acting => {
		let made = acting.get(at)
		if (!made) acting.set(at, (made = createActing({ world: at.world, menuItems, forms, callInternal: (viewer, endpoint, body, as) => callServer(at, viewer, endpoint, body, { kind: as.kind, name: as.name ?? endpoint, cause: as.cause }) })))
		return made
	}
	// The process has one clock, which every platform in it moves. So each keeps where it had got to itself, for a
	// copy to start from: the next test's copy of the seed's platform starts where the seed left it, and not where the
	// last test moved the clock to.
	let time = clock.offset
	const moveClock = clockMover({ schedulers: () => [...places.values()].map((place) => place.scheduler), settled, note: (text) => livePlace().world.record("info", text) })
	const advance = async (ms: number) => {
		try {
			await moveClock(ms)
		} finally {
			time = clock.offset
		}
	}
	const { emuAt } = seedApi<Place>({
		appName,
		reddit,
		menuItems,
		installations: () => [...places.values()],
		installed: (name) => places.get(name.toLowerCase()),
		elsewhere: elsewhereNamed,
		everyWorld,
		// Each call says which subreddit it's in, and the platform has nothing else that does.
		within: (_at, fn) => fn(),
		acting: actingAt,
		settled,
		fetch: fetchAs,
		runAs,
		async buy(at, viewer, sku, metadata) {
			const { delivered, orderId, reason } = await purchaseAt(at, sku, { by: viewer.user ? { name: viewer.user.name, id: viewer.user.id } : null, ...(metadata ? { metadata } : {}) })
			return { delivered, orderId, reason }
		},
		async trigger(at, name, about) {
			const result = await sendTrigger(at, name, () => at.triggers.handSent(name, about.by, about.post, about.comment), true)
			if (!result.ok) throw new Error(`devvit-emu: ${result.text}`)
			return result.data
		},
		runTask: (at, name, data) => runTaskAt(at, name, data),
		advance,
		external: externalAt,
		say,
	})

	/**
	 * Everything the platform holds, as it's held, for `clone` to copy in one go: so what one part points to in another,
	 * a moderator's log entry to its post say, is the same thing in the copy.
	 */
	const state = () => ({
		reddit: redditState(reddit),
		worlds: [...places, ...elsewhere].map(([name, place]) => [name, place.world.state()] as const),
		redis: redis.state(),
		installations: [...places].map(([name, place]) => [name, { blob: place.blob.state(), jobs: place.scheduler.state(), settings: place.settings }] as const),
		settings,
		experiments,
		live,
		clock: time,
	})
	/** Makes the platform hold a copy of what `state` gave, made from another made with the same options. */
	const load = (copied: ReturnType<typeof state>): void => {
		loadReddit(reddit, copied.reddit)
		// A subreddit that was only made when something was put in it is made here too, to hold its copy.
		for (const [name, held] of copied.worlds) (places.get(name)?.world ?? worldNamed((held.subreddit as { name: string }).name)).load(held)
		redis.load(copied.redis)
		for (const [name, held] of copied.installations) {
			const place = places.get(name)!
			place.blob.load(held.blob)
			place.scheduler.load(held.jobs)
			fillInto(place.settings, held.settings)
		}
		fillInto(settings, copied.settings)
		fillInto(experiments, copied.experiments)
		fillInto(live, copied.live)
		// A copy starts at the time the platform it's a copy of had got to, which is behind the real time for one taken
		// up from a snapshot saved a while ago.
		clock.set(copied.clock)
		time = copied.clock
		builtFrom = ""
	}

	/** The snapshot the platform starts from, where it's given one. It's read afresh each time it's taken up. */
	const snapshotFile = options.from ? path.resolve(options.from) : undefined
	const takeUpSnapshot = (): void => {
		if (!snapshotFile) return
		if (!fs.existsSync(snapshotFile)) throw new Error(`from: there's no snapshot at ${snapshotFile}.`)
		const snapshot = readSnapshot(fs.readFileSync(snapshotFile, "utf8"), snapshotFile)
		takeUp(snapshot, snapshotFile, {
			app: appName,
			reddit,
			redis,
			installed: [...places.values()].map((place) => ({ name: place.world.subreddit.name, ...place })),
			elsewhere: (name) => elsewhereNamed(name).world,
		})
		const secrets = secretSettings(json)
		Object.assign(settings, withoutSecrets(snapshot.settings, secrets))
		for (const held of snapshot.installed) Object.assign(places.get(held.name.toLowerCase())!.settings, withoutSecrets(held.settings, secrets))
		// Whoever's first among the snapshot's people, looking at nothing.
		restore(live as Record<string, unknown>, startingContext())
		builtFrom = ""
	}
	takeUpSnapshot()
	time = clock.offset
	/** The settings a test has changed from what it was given, which a snapshot keeps, as the emulator keeps those saved from the shell. */
	const changedFrom = (now: Record<string, unknown>, given: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(now).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(given?.[name])))
	const snapshotNow = async (): Promise<string> => {
		await settled()
		const secrets = secretSettings(json)
		return writeSnapshot({
			app: appName,
			devvit: devvitVersionHere(),
			at: Date.now(),
			settings: withoutSecrets(changedFrom(settings, options.settings), secrets),
			redis: redis.state() as any,
			installed: [...places.values()].map((place) => ({ name: place.world.subreddit.name, settings: withoutSecrets(changedFrom(place.settings, place.startingSettings), secrets), world: place.world.state(), jobs: place.scheduler.state(), blob: place.blob.state() as any })),
			elsewhere: [...elsewhere.values()].map((place) => ({ name: place.world.subreddit.name, world: place.world.state() })),
			reddit: redditState(reddit),
		})
	}

	const emu = emuAt(livePlace)
	// The seed's own, which the platform's own is laid over.
	const { elsewhere: elsewhereOf } = emu
	/** What a test has beside what a seed has. */
	const own = {
		/** Reddit's state: posts, comments, users. Read it to check what the code under test did, or change it directly. With several subreddits, it's the first one's. */
		world,
		redis,
		/** Who `run` is and what they're looking at. Set its fields at any point, including in the middle of a test. */
		context: live,
		/**
		 * Runs `fn` with Devvit's `context` following `platform.context`. Wrap each test in it once, with Vitest's
		 * `aroundEach((runTest) => platform.run(runTest))`, and hooks and tests alike can call the app's code directly.
		 */
		run: <T>(fn: () => T | Promise<T>): Promise<T> => devvit.runWithContext(liveStore, fn),
		/**
		 * App settings, by name, as `settings.get` reads them: change, add or delete one at any point in a test, and the
		 * code under test reads the new value on its next call. One deleted is unset again, or read from the environment with `env`. A
		 * subreddit's own settings, which win over these, are `platform.in(name).settings`.
		 */
		settings,
		/**
		 * The variant of each experiment, by name, as the server's `experiments.experimentVariant` answers it for the
		 * experiments devvit.json names. Change it at any point in a test. `reset()` puts it back.
		 */
		experiments,
		/**
		 * Empties Reddit and Redis, puts the users and settings back, returns `context` to the first user looking at
		 * nothing, and puts the clock back. Made `from` a snapshot, it takes the snapshot up again.
		 */
		reset(): void {
			// What's still being sent belongs to the test before. It's not waited for, and nothing it says is kept:
			// what was queued and not yet sent isn't sent, and what comes back is no part of what's here now.
			sending = Promise.resolve()
			unanswered = []
			looped = []
			generation++
			resetReddit(reddit)
			for (const place of places.values()) {
				place.blob.clear()
				place.scheduler.clear()
				restore(place.settings, place.startingSettings)
			}
			restore(settings, options.settings)
			restore(experiments, options.experiments)
			redis.clear()
			addUsers()
			restore(live as Record<string, unknown>, startingContext())
			clock.reset()
			builtFrom = ""
			takeUpSnapshot()
			time = clock.offset
		},
		/**
		 * Everything the platform holds, as a snapshot's file, once what's been sent to the server is answered: every
		 * subreddit's posts, comments and people, Redis, blob storage, scheduled jobs, the settings a test changed (but
		 * for secrets), and the time. `from` takes it up again, here or in the emulator.
		 */
		snapshot: snapshotNow,
		/** Saves `snapshot()` to a file. */
		async save(file: string): Promise<void> {
			fs.writeFileSync(path.resolve(file), await snapshotNow())
		},
		...standings(livePlace),
		...buying(livePlace),
		/**
		 * Waits for the triggers sent so far, by what the code under test did, and the jobs that came due, to be
		 * answered, and throws if one wasn't answered as Reddit takes an answer. `setupTestPlatform` waits at the end
		 * of every test.
		 */
		settled,
		/**
		 * Another of the subreddits the app is installed on: everything the platform has for the one `context` is in,
		 * done there, with its state and its own settings. To have `run` be there, set `platform.context.subredditName`.
		 */
		in(subreddit: string) {
			const there = places.get(subreddit.toLowerCase())
			if (!there) throw new Error(`in: the app isn't installed on r/${subreddit}. It's on ${[...places.values()].map((place) => `r/${place.world.subreddit.name}`).join(", ")}: add to \`subreddits\`.`)
			const theirs = {
				world: there.world,
				/** This subreddit's own settings, which win over `platform.settings`. Change them as `platform.settings` is changed. */
				settings: there.settings,
				...standings(() => there),
				...buying(() => there),
			}
			return Object.defineProperties(emuAt(() => there), Object.getOwnPropertyDescriptors(theirs)) as Emu & typeof theirs
		},
		/** One of `elsewhere`, or another subreddit the app isn't installed on: its state, and a way to put things in it. */
		elsewhere(subreddit: string) {
			return { ...elsewhereOf(subreddit), world: elsewhereNamed(subreddit).world }
		},
		/**
		 * A platform of its own, holding a copy of everything this one holds now: every subreddit's posts, comments and
		 * people, Redis, blob storage, settings, scheduled jobs, `context` and the time. It's made with the same options,
		 * the app's `server` included, and from then on the two don't touch: a test may change its copy however it
		 * likes, and run beside another doing the same, so long as neither moves the clock, which the process has one
		 * of. What's still being sent to the server isn't in it: `settled` first.
		 */
		clone<T extends object>(this: T): T {
			const copy = createTestPlatform(devvit, options)
			loaders.get(copy)!(structuredClone(state()))
			return copy as unknown as T
		},
	}
	const platform = Object.defineProperties(emu, Object.getOwnPropertyDescriptors(own)) as Omit<Emu, keyof typeof own> & typeof own
	runtimeOf.set(platform, runtime)
	loaders.set(platform, load)
	return platform
}

export type TestPlatform = ReturnType<typeof createTestPlatform>

/** What `setupTestPlatform` needs of a test runner. Vitest's own module has both, from 4.1. */
export type TestRunner = {
	beforeEach?(fn: () => unknown): unknown
	aroundEach?(fn: (runTest: () => Promise<unknown>) => Promise<unknown>): unknown
}

/** What `setupTestPlatform` made: the platform every test starts from a copy of. */
let setUp: TestPlatform | undefined
/** The copy the test being run has, which is what `platform` is while it runs. */
const testsOwn = new AsyncLocalStorage<TestPlatform>()

/**
 * Everything a project's tests need of the platform, from one line in a setup file:
 *
 * ```ts
 * // vitest.setup.ts, named in the Vitest config's `setupFiles`
 * import * as vitest from "vitest"
 * import { setupTestPlatform } from "devvit-emu/testing"
 * await setupTestPlatform(vitest, { users: [{ name: "alice", moderator: true }, { name: "bob" }] })
 * ```
 *
 * It finds the project's own `@devvit/web/server` and its `devvit.json`, makes the platform, starts it as the emulator
 * starts (`beforeInstall`, then `onAppInstall` where there's a `server` to send it to, then `seed`), and runs each
 * test in a copy of its own, inside a request, so the app's code can be called directly
 * and `context`, `redis` and `reddit` are the real SDK's. Each test starts from what the seed left, and none sees
 * another's, so tests may run side by side. A test reaches its copy with `import { platform } from "devvit-emu/testing"`.
 *
 * The runner is handed in, and not imported here, so that it's the project's own copy that's told.
 */
export async function setupTestPlatform(
	runner: TestRunner,
	options: TestPlatformOptions & {
		/** The project. Defaults to where the tests are run from. */
		root?: string
		/** The project's `@devvit/web/server`, when it isn't to be found from `root`. */
		devvit?: DevvitServer
		/**
		 * What was there before the app, made once, before the app is sent `onAppInstall`: flair templates, wiki pages,
		 * what one subreddit keeps for the others. As the emulator config's `beforeInstall`, which can be handed here.
		 */
		beforeInstall?: (platform: TestPlatform) => unknown
		/**
		 * What every test starts from, made once, inside a request as the first user: posts, people, what's in Redis,
		 * through the app's own code if it likes. Each test has a copy of what it left. The emulator config's `seed` can
		 * be handed here, to run the tests on the world the shell shows.
		 */
		seed?: (platform: TestPlatform) => unknown
		/**
		 * The app's server entry, imported: `entry: () => import("../src/server/index")`. The server it starts with
		 * Devvit's \`createServer\` is caught, as the emulator catches it, and binds no port: it's what triggers, tasks
		 * and orders are sent to. For an entry that starts its server as it's imported, as Reddit's templates do, with
		 * nothing exported to hand over as \`server\`. Imported here, in the test runner's own way, TypeScript and all.
		 */
		entry?: () => Promise<unknown>
	} = {},
): Promise<TestPlatform> {
	if (!runner.aroundEach) throw new Error("setupTestPlatform needs a test runner with aroundEach, which Vitest has from 4.1. On an older one, make the platform with createTestPlatform and wrap each test in platform.run().")
	refuseUnknownKeys(options, [...TEST_KEYS, "root", "devvit", "beforeInstall", "seed", "entry"], "setupTestPlatform's options")
	const { root: given, devvit: handed, beforeInstall: before, seed: seeding, entry, ...rest } = options
	// The entry needs Devvit's runtime in place to start its server, so the platform is made first with a listener that
	// stands in for the server, and the entry is imported once it's there.
	let caught: http.Server | undefined
	if (entry) {
		if (rest.server) throw new Error("setupTestPlatform takes the app's `server` or its `entry`, not both: `entry` is for an entry file that starts a server and exports nothing to hand over.")
		rest.server = ((req, res) => caught!.emit("request", req, res)) as http.RequestListener
	}
	const root = path.resolve(given ?? process.cwd())
	const fromProject = async (specifier: string) => import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve(specifier)).href)
	const devvit: DevvitServer = handed ?? (await fromProject("@devvit/web/server"))
	const file = path.join(root, "devvit.json")
	const written = rest.devvitJson ?? (fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as NonNullable<TestPlatformOptions["devvitJson"]>) : undefined)
	// Read as Devvit reads it, as the emulator does, so what devvit.json doesn't ask for is refused here too.
	let devvitJson = written
	if (written) {
		const { appConfig, problem } = await readAppConfig(written, root, fromProject)
		if (problem) complain("Couldn't parse devvit.json with the project's Devvit; testing with it as written, which allows whatever it doesn't say.", problem)
		devvitJson = appConfig
	}
	const made = createTestPlatform(devvit, { ...rest, ...(devvitJson ? { devvitJson } : {}) })
	if (entry) {
		captureAppServer((server) => (caught = server))
		await entry()
		if (!caught) throw new Error("setupTestPlatform: the `entry` was imported and never called createServer() from @devvit/web/server. It has to start its server as it's imported, as Devvit runs it, or hand the app over as `server` instead.")
	}
	// From a snapshot, Reddit isn't empty and the app was installed long ago: it's told it's been upgraded instead.
	const resuming = Boolean(rest.from)
	const triggers = (devvitJson?.json ?? devvitJson)?.triggers
	const beforeInstall = resuming ? undefined : before
	const installing = !resuming && Boolean(rest.server && triggers?.onAppInstall)
	const upgrading = resuming && Boolean(rest.server && triggers?.onAppUpgrade)
	if (beforeInstall || installing || upgrading || seeding) {
		const startsAs = { ...made.context }
		// As the emulator starts: what was there before the app, then the app told it's installed, on each subreddit,
		// then the seed. Or from a snapshot, the app told it's been upgraded, then a seed given here.
		await made.run(async () => {
			await beforeInstall?.(made)
			await made.settled()
			if (installing) for (const { name } of made.subreddits) await made.in(name).trigger("onAppInstall")
			if (upgrading) for (const { name } of made.subreddits) await made.in(name).trigger("onAppUpgrade")
			await seeding?.(made)
			await made.settled()
		})
		// Every test starts as the first user looking at nothing, whoever the seed was by the end.
		fillInto(made.context, startsAs)
	}
	runner.aroundEach(async (runTest) => {
		const own = made.clone()
		await testsOwn.run(own, async () => {
			await own.run(runTest)
			// The triggers what the test did sent are part of the test, and one the app didn't take fails it.
			await own.settled()
		})
	})
	setUp = made
	return made
}

/**
 * The platform `setupTestPlatform` made, for a test to import: while a test runs, that test's own copy, and outside
 * any test, the one every test starts from.
 */
export const platform: TestPlatform = new Proxy({} as TestPlatform, {
	get(_target, key) {
		if (!setUp) throw new Error("`platform` from \"devvit-emu/testing\" is the one setupTestPlatform makes, and it hasn't been called. Call it in a file the test runner's `setupFiles` names.")
		const now = testsOwn.getStore() ?? setUp
		const value = Reflect.get(now, key, now)
		return typeof value === "function" ? value.bind(now) : value
	},
})

/**
 * `platform.context`, for a test to import: who the code under test is and what it's looking at, in whichever test is
 * running. Each test has a context of its own, so one kept from `platform.context` as a file loads is the starting
 * platform's, which no test runs in. This one is never out of step: setting, deleting, reading and spreading it are
 * all done to the running test's.
 */
export const context: LiveContext = new Proxy({} as LiveContext, {
	get: (_target, key) => Reflect.get(platform.context, key),
	set: (_target, key, value) => Reflect.set(platform.context, key, value),
	deleteProperty: (_target, key) => Reflect.deleteProperty(platform.context, key),
	has: (_target, key) => Reflect.has(platform.context, key),
	ownKeys: () => Reflect.ownKeys(platform.context),
	getOwnPropertyDescriptor: (_target, key) => {
		const found = Reflect.getOwnPropertyDescriptor(platform.context, key)
		// A proxy may only say a property can't be reconfigured if its own target agrees, and the target here is empty.
		return found && { ...found, configurable: true }
	},
})
// What the platform hands out, so a project can name the types of what it keeps.
export type { Emu, EmuActor, EmuAnswer, EmuElsewhere, EmuPerson, EmuUser, EmuUserConfig, ModmailInput, NewCommentInput, NewPostInput, PostInfo, SubredditDress, PostRef, UserChanges, UserRef, When } from "./config.ts"
export type { Limits } from "./limits.ts"
export type { Comment, FlairTemplate, JsonObject, NewFlairTemplate, Post, User, UserProfile, World } from "./world.ts"
