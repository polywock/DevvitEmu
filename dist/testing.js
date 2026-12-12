var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createActing } from "./acting.js";
import { clock } from "./clock.js";
import { everyKey, refuseUnknownKeys } from "./config.js";
import { hidesUser, installApp, lookOf, ownerIn, refusedInstall, readAppConfig, refund as refundOrder, secretSettings, seenBy, sell, settingNames, settingsAsHeld, worldsElsewhere } from "./installation.js";
import { complain, describe, say } from "./io.js";
import { resolveLimits } from "./limits.js";
import { clockMover } from "./plugins/platform.js";
import { createRedis } from "./plugins/redis.js";
import { captureAppServer, contextHeaders, headersFor, installPlatform, nativeFetch, NativeRequest, NativeResponse, requestMetadataOf, sendFetch } from "./runtime.js";
import { beginRun, during, endRun, explain, hearConsole, keysUsed, looping, outside, runNow } from "./runs.js";
import { defaultUserIn, seedApi, userIn } from "./seed.js";
import { readSnapshot, takeUp, withoutSecrets, writeSnapshot } from "./snapshot.js";
import { warnIfUntested } from "./tested.js";
import { takeAnswer, triggerBody, triggersOf } from "./triggers.js";
import { fillInto, loadReddit, newReddit, redditState, resetReddit, subredditIdFor, World } from "./world.js";
const SCOPES = { SUBMIT_POST: 1, SUBMIT_COMMENT: 2, SUBSCRIBE_TO_SUBREDDIT: 3 };
// One Devvit runtime, for every platform there is
//
// The SDK reaches the platform through one global, so a process has one Devvit runtime however many platforms there
// are. Each platform's requests carry its id in a header of their own, which Devvit keeps in a request's metadata as
// it keeps every `devvit-` header, and the runtime answers each call with the platform that header names. A call
// made in no request at all, as code at a module's top level makes, is the newest platform's.
const PLATFORM = "devvit-emu-platform";
/** The Devvit where the tests are run from, for a snapshot to say which it was saved on. */
const devvitVersionHere = () => {
    try {
        return String(createRequire(path.join(process.cwd(), "package.json"))("@devvit/web/package.json").version);
    }
    catch {
        return undefined;
    }
};
/** Every platform there is, by its id, kept only as long as the platform is kept. */
const runtimes = new Map();
/** Holds each platform's runtime for as long as the platform is held. */
const runtimeOf = new WeakMap();
/** How each platform is made to hold a copy of another's state, for `clone`. */
const loaders = new WeakMap();
let newest;
let platformsMade = 0;
/** The platform the request being handled is for. */
const runtimeNow = () => {
    const id = newest.metadata()?.[PLATFORM]?.values[0];
    return (id ? runtimes.get(id)?.deref() : undefined) ?? newest;
};
/** Adds a platform to the runtime, which it installs as the SDK's if it isn't, and gives back the platform's id. */
function register(runtime) {
    for (const [id, held] of runtimes)
        if (!held.deref())
            runtimes.delete(id);
    const id = String(++platformsMade);
    runtimes.set(id, new WeakRef(runtime));
    newest = runtime;
    // Again each time, in case anything else has put a runtime of its own in Devvit's global since.
    installPlatform({
        services: () => runtimeNow().services(),
        metadata: () => runtimeNow().metadata(),
        appConfig: () => runtimeNow().appConfig,
        asUserScopes: () => runtimeNow().asUserScopes,
        settings: () => runtimeNow().settings,
    });
    answerFetch();
    return id;
}
/**
 * `@devvit/blob` reaches its storage with `fetch`, so the blob storage of the platform the request is for answers the
 * requests made of its bucket, and its `sites` the requests made of theirs. Everything else goes to whatever `fetch`
 * was there, and a test that replaces `fetch` replaces this too. What the app sends in a run is noted on it.
 */
let answeringFetch = false;
function answerFetch() {
    if (answeringFetch)
        return;
    answeringFetch = true;
    const passOn = globalThis.fetch;
    globalThis.fetch = ((input, init) => {
        const request = input instanceof NativeRequest ? input : undefined;
        let url;
        try {
            url = new URL(request ? request.url : String(input));
        }
        catch {
            // Not a URL: whatever fetch was there can say so.
        }
        const runtime = newest && runtimeNow();
        const blob = runtime?.blob();
        if (!url || !runtime)
            return passOn(input, init);
        if (blob?.owns(url))
            return blob.answer(request ?? new Request(input, init));
        return sendFetch(runtime.runs, runtime.sites, input, init, { send: () => passOn(input, init) });
    });
}
const waiting = new Map();
let loopback;
let callsMade = 0;
const servedOn = () => (loopback ??= new Promise((resolve, reject) => {
    const made = http.createServer((req, res) => {
        const call = waiting.get(String(req.headers["x-emu-call"]));
        if (!call)
            return void res.writeHead(500).end();
        // As Devvit's own createServer does: the listener is called inside the request's context, and what it
        // awaits keeps it. A callback an event calls later doesn't, there as here.
        void call.within(() => call.devvit.runWithContext(call.devvit.Context(call.headers), async () => call.listener(req, res)));
    });
    made.on("error", reject);
    // Nothing the platform serves keeps the test process going: not the server, and not a connection kept open.
    made.on("connection", (socket) => socket.unref());
    made.listen(0, "127.0.0.1", () => resolve(made.address().port));
    made.unref();
}));
/** What `createTestPlatform` takes, for refusing what it doesn't. */
const TEST_KEYS = everyKey()(["appName", "subreddit", "subreddits", "subredditType", "elsewhere", "users", "appUserId", "settings", "env", "experiments", "limits", "approved", "granted", "sites", "quiet", "from", "devvitJson", "server"]);
export function createTestPlatform(devvit, options = {}) {
    refuseUnknownKeys(options, TEST_KEYS, "The test platform's options");
    warnIfUntested(devvitVersionHere());
    const json = options.devvitJson;
    // Reddit wouldn't install it, so there's nothing to test it on.
    const refused = refusedInstall(json, options.granted ?? {});
    if (refused)
        throw new Error(refused);
    const appName = options.appName ?? json?.name ?? "test-app";
    const limits = resolveLimits(options.limits);
    // What every subreddit shares: ids, the activity log, the runs of the app's server, and the wikis, which one can read of another.
    const reddit = newReddit();
    reddit.runs.quiet = options.quiet === true;
    /** Whose keys a Redis scope is, as it's said: Redis keeps a subreddit's by its id. */
    const scopeNamed = (scope) => [...places.values()].find((place) => place.world.subreddit.id === scope)?.world.subreddit.name ?? scope;
    const redis = createRedis(limits, { name: appName, global: () => options.granted?.globalRedis === true, used: (scope, read, wrote, parts) => keysUsed(reddit.runs, scopeNamed(scope), read, wrote, parts) });
    hearConsole();
    /** What the app sells: devvit.json's products. Ones in a `productsFile` are read in by `setupTestPlatform`, which knows where the project is. */
    const products = json?.payments?.products ?? [];
    const { fulfillOrder, refundOrder: refundOrderAt } = json?.payments?.endpoints ?? {};
    const metadata = requestMetadataOf(devvit);
    /** The settings every subreddit has, which a test changes as it goes. Each subreddit's own are on its `Place`, and win. */
    const settings = { ...options.settings };
    /** The variant of each experiment, which a test changes as it goes. */
    const experiments = { ...options.experiments };
    const install = (subreddit) => {
        // How it's dressed, a picture in it read from where the tests are run.
        const world = new World({ appName, subreddit: subreddit.name, type: subreddit.type ?? options.subredditType, reddit, look: lookOf(subreddit, process.cwd(), subreddit.name) });
        const own = { ...subreddit.settings };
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
        });
        const triggers = triggersOf(world, appName, () => [...world.users.values()].find((user) => user.listed));
        const place = { world, ...installed, triggers, moderators: subreddit.moderators, settings: own, startingSettings: subreddit.settings };
        // What happens there sends the triggers it would on Reddit, once there's a server to send them to.
        if (options.server)
            triggers.wire((name, payload) => void sendTrigger(place, name, payload, false).catch(() => { }));
        return place;
    };
    /** Puts an object back as it started, and keeps it the same object, so a test that held on to it still has the live one. */
    const restore = (target, from) => {
        for (const key of Object.keys(target))
            delete target[key];
        Object.assign(target, from);
    };
    const installed = options.subreddits?.length ? options.subreddits.map((one) => (typeof one === "string" ? { name: one } : one)) : [{ name: options.subreddit ?? json?.dev?.subreddit ?? `${appName}_test` }];
    const places = new Map(installed.map((one) => [one.name.toLowerCase(), install(one)]));
    /** The subreddits there are that the app isn't installed on, which have nothing of the app's: only what's on them. */
    const elsewhere = new Map([...worldsElsewhere(options.elsewhere, (name) => places.has(name.toLowerCase()), appName, reddit)].map(([name, one]) => [name, { world: one }]));
    /** The first, which is where anything is that isn't said to be somewhere else. */
    const home = places.values().next().value;
    const { world } = home;
    /** The installation on a subreddit, by name. One the app isn't installed on is stood in for by the first. */
    const placed = (name) => (name ? places.get(name.toLowerCase()) : undefined) ?? home;
    /** The installation a call is for: the subreddit Devvit's own context says the request is in. */
    const placeOfRequest = () => placed(metadata()?.["devvit-subreddit-name"]?.values[0]);
    const entrypoints = Object.fromEntries(Object.entries(json?.post?.entrypoints ?? { default: { entry: "index.html" } }).map(([name, entry]) => [name, { name, height: "tall", inline: true, ...entry }]));
    // Every `asUser` scope is granted unless devvit.json says which ones the app has. Devvit's reading of it says, by number.
    const redditPermissions = typeof json?.permissions?.reddit === "object" ? json.permissions.reddit : undefined;
    const asUserScopes = redditPermissions?.asUser?.map((scope) => (typeof scope === "number" ? scope : (SCOPES[scope] ?? 0))) ?? Object.values(SCOPES);
    /** With `hideUserFromContext`, nobody is anybody to the app, as in the emulator. */
    const hides = hidesUser(json);
    const seen = seenBy(json);
    // The app's server, and what's sent to it
    const server = options.server;
    const raw = json?.json ?? json;
    const triggerEndpoints = raw?.triggers ?? {};
    const forms = raw?.forms ?? {};
    const menuItems = json?.menu?.items ?? [];
    const tasks = json?.scheduler?.tasks ?? {};
    const noServer = (what) => new Error(`devvit-emu: there's no server to send ${what} to. Hand the app's server to the platform as \`server\`: a Hono app, or an Express app.`);
    /**
     * Sends a request to the app's `server` as `viewer`, inside `run`, and gives back the answer as it came. As on
     * Reddit, the request is the platform's: it isn't the test's, whatever that is running as.
     */
    const toServer = async (at, viewer, urlPath, init, run) => {
        if (!server)
            throw noServer(urlPath);
        const headers = stamped(contextHeaders(at.world, seen(viewer)));
        const sent = { method: init.method, headers: { ...init.headers, ...headers }, ...(init.body === undefined || init.body === null ? {} : { body: init.body }) };
        if (typeof server === "object")
            return during(reddit.runs, run, () => devvit.runWithContext(devvit.Context(headers), async () => server.fetch(new Request(`http://localhost${urlPath}`, sent))));
        const call = String(++callsMade);
        waiting.set(call, { listener: server, headers, devvit, within: (listen) => during(reddit.runs, run, listen) });
        try {
            const response = await nativeFetch(`http://127.0.0.1:${await servedOn()}${urlPath}`, { ...sent, headers: { ...sent.headers, "x-emu-call": call } });
            // Read while the call is still known, and handed on whole.
            return new Response(await response.arrayBuffer(), { status: response.status, statusText: response.statusText, headers: response.headers });
        }
        finally {
            waiting.delete(call);
        }
    };
    /**
     * Calls one of the app's platform-only endpoints, as `viewer`, in a request of its own, and takes its answer as
     * Reddit's bridge does. It's a run of the app's server, kept as the emulator keeps one, with what set it off where
     * a run did.
     */
    const callServer = async (at, viewer, endpoint, body, as) => {
        if (!server)
            throw noServer(endpoint);
        const run = beginRun(reddit.runs, { subreddit: at.world.subreddit.name, ...as });
        try {
            const response = await toServer(at, viewer, endpoint, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body ?? {}) }, run);
            const text = await response.text();
            // A Response handed straight back hasn't been written anywhere, so it can't have said its length yet. It's
            // taken from the body, as whatever writes it on Reddit would say it.
            const length = response.headers.get("content-length") ?? (typeof server === "object" ? String(Buffer.byteLength(text)) : null);
            const answer = takeAnswer(endpoint, { status: response.status, statusText: response.statusText, type: response.headers.get("content-type"), length, text });
            run.ok = answer.ok;
            endRun(reddit.runs, run, answer.status);
            if (!answer.ok && reddit.runs.quiet)
                complain(explain(reddit.runs, run.id, 1));
            return { ...answer, run };
        }
        finally {
            // One that threw before it answered is over too, and didn't answer.
            endRun(reddit.runs, run, 0);
        }
    };
    /** Calls the app's server as `viewer`, as a page of theirs would, in a run of its own. */
    const fetchAs = async (at, viewer, urlPath, init) => {
        const method = (init.method ?? "GET").toUpperCase();
        if (!server)
            throw noServer(`${method} ${urlPath}`);
        const run = beginRun(reddit.runs, { subreddit: at.world.subreddit.name, kind: "request", name: `${method} ${urlPath.split("?")[0]}` });
        try {
            const response = await toServer(at, viewer, urlPath, { method, headers: Object.fromEntries(new Headers(init.headers)), body: init.body }, run);
            endRun(reddit.runs, run, response.status);
            return response;
        }
        finally {
            endRun(reddit.runs, run, 0);
        }
    };
    /** devvit.json's endpoints for callers outside Reddit, by their path. */
    const externalEndpoints = Object.values(raw?.server?.externalEndpoints ?? {}).map((one) => ({ path: new URL(one.endpoint, "http://emu").pathname, scopes: one.scopes ?? ["install"] }));
    /**
     * A caller outside Reddit holding the app's managed token, at one of its external endpoints, which runs as the
     * app's own account, as in the emulator. A callback URL is the emulator's: the platform makes none.
     */
    const externalAt = async (at, urlPath, init) => {
        const url = new URL(urlPath, "http://emu");
        if (!options.granted?.externalEndpoints)
            throw new Error(`devvit-emu: Reddit hasn't enabled external endpoints for ${appName}. If it has, say so with "granted: { externalEndpoints: true }".`);
        const endpoint = externalEndpoints.find((one) => one.path === url.pathname);
        if (!endpoint)
            throw new Error(`devvit-emu: devvit.json has no external endpoint at ${url.pathname}. It has ${externalEndpoints.map((one) => one.path).join(", ") || "none"}, under server.externalEndpoints.`);
        if (url.searchParams.has("externalToken"))
            throw new Error("devvit-emu: callback URLs are made by the emulator, not by the test platform. Call the endpoint with the app's managed token.");
        if (!endpoint.scopes.includes("global"))
            throw new Error(`devvit-emu: ${endpoint.path} takes only callback URLs the app made with getCallbackUrl. Add "global" to its scopes in devvit.json for callers with a managed token.`);
        if (!server)
            throw noServer(endpoint.path);
        const headers = new Headers(init.headers);
        // Reddit reads the token and keeps it.
        headers.delete("authorization");
        const run = beginRun(reddit.runs, { subreddit: at.world.subreddit.name, kind: "external", name: `${init.method} ${url.pathname}` });
        try {
            const response = await toServer(at, { user: at.world.appUser, post: undefined }, `${url.pathname}${url.search}`, { method: init.method, headers: Object.fromEntries(headers), body: init.body }, run);
            endRun(reddit.runs, run, response.status);
            at.world.record(response.ok ? "info" : "error", `External ${init.method} ${url.pathname} → ${response.status}`, undefined, run);
            return response;
        }
        finally {
            endRun(reddit.runs, run, 0);
        }
    };
    const nobody = { user: undefined, post: undefined };
    /** Triggers are sent one at a time, in the order things happened, as the emulator sends them. */
    let sending = Promise.resolve();
    /** What wasn't taken of the triggers sent and jobs run by themselves, for `settled` to say. */
    let unanswered = [];
    /** The triggers that weren't sent because the app kept setting them off by answering them, for `settled` to say. */
    let looped = [];
    /** Which emptying of the platform this is: `reset` begins another, and what was sent before it isn't this one's. */
    let generation = 0;
    const sendTrigger = (at, name, payload, byHand) => {
        const endpoint = triggerEndpoints[name];
        if (!endpoint) {
            if (byHand)
                return Promise.reject(new Error(`devvit-emu: devvit.json has no trigger ${name}. It has ${Object.keys(triggerEndpoints).join(", ") || "none"}.`));
            return Promise.resolve({ ok: true, status: 0, data: undefined, text: "" });
        }
        // What the app did, in a run of its server, is what this trigger came of. Sending it is no part of that run.
        const doing = runNow(reddit.runs);
        const cause = doing?.id;
        const stopped = looping(reddit.runs, cause, name);
        if (stopped) {
            at.world.record("error", `${name} isn't sent: the app keeps setting it off by answering it`, stopped, doing);
            // Said once, by `settled`, which would otherwise wait for it for ever.
            if (!byHand)
                looped.push(stopped);
            return Promise.reject(new Error(`devvit-emu: ${stopped}`));
        }
        // A reset between this being asked for and its turn coming, or its answer, makes it another test's.
        const asked = generation;
        const stale = () => asked !== generation;
        const sent = sending.then(() => outside(async () => {
            if (stale())
                return { ok: true, status: 0, data: undefined, text: "" };
            const result = await callServer(at, nobody, endpoint, triggerBody(name, at.triggers.subredditV2(), payload()), { kind: "trigger", name, cause });
            if (!stale())
                at.world.record(result.ok ? "trigger" : "error", `${name} → ${result.status}`, result.data ?? result.text, result.run);
            return result;
        }));
        sending = sent.then((result) => void (!stale() && !result.ok && !byHand && unanswered.push(`${name}: ${result.text}`)), (error) => void (!stale() && !byHand && unanswered.push(`${name}: ${describe(error)}`)));
        return sent;
    };
    /** Runs one of devvit.json's scheduler tasks now, as it's run when it comes due, and gives back what the app answered. */
    const runTaskAt = async (at, name, data, job) => {
        const task = tasks[name];
        // Reddit takes a job for any name, and only says there's no such task when the job comes due. In its words.
        if (!task)
            throw new Error(`Job ${name} not found (devvit-emu: devvit.json has no scheduler task by that name.)`);
        const { endpoint, data: given } = typeof task === "string" ? { endpoint: task, data: undefined } : task;
        const result = await callServer(at, nobody, endpoint, { name, data: data ?? given }, { kind: "task", name, cause: job?.by, cron: job?.cron });
        at.world.record(result.ok ? "task" : "error", `Task ${name} → ${result.status}`, result.data ?? (result.text || undefined), result.run);
        if (!result.ok)
            throw new Error(`devvit-emu: ${result.text}`);
        return result.data;
    };
    /** A job that came due as the clock moved: one that goes wrong fails the test, as a trigger the app didn't take does. */
    const runJob = async (at, name, data, job) => {
        const asked = generation;
        try {
            await runTaskAt(at, name, data, job);
        }
        catch (error) {
            if (asked === generation)
                unanswered.push(`job ${name}: ${describe(error)}`);
        }
    };
    /** Waits for every trigger sent so far to be answered, and says which the app's server didn't answer as Reddit takes an answer. */
    const settled = async () => {
        // Waits again for what was sent while it waited, as a trigger's handler may set off another.
        let last;
        do {
            last = sending;
            await last;
        } while (last !== sending);
        if (!unanswered.length && !looped.length)
            return;
        const said = [...(unanswered.length ? [`something the app was sent wasn't taken, as Reddit wouldn't take it:\n${unanswered.join("\n")}`] : []), ...looped];
        unanswered = [];
        looped = [];
        throw new Error(`devvit-emu: ${said.join("\n\n")}`);
    };
    const runtime = {
        metadata,
        services: () => placeOfRequest().services,
        appConfig: json?.schema ? json : { schema: "v1", name: appName, json: json ?? { name: appName }, post: { dir: "dist/client", entrypoints }, permissions: { reddit: { enable: true, asUser: asUserScopes } } },
        asUserScopes,
        settings: { app: settingsAsHeld(json, "global"), installation: settingsAsHeld(json, "subreddit") },
        blob: () => placeOfRequest().blob,
        sites: options.sites,
        runs: reddit.runs,
    };
    const id = register(runtime);
    /** A request's headers, with whose it is: this platform's. */
    const stamped = (headers) => ({ ...headers, [PLATFORM]: id });
    const addUsers = () => {
        for (const { world: one, moderators } of places.values()) {
            one.addUser({ name: appName, app: true, moderator: true, ...(options.appUserId ? { id: options.appUserId } : {}) });
            // The same people everywhere. Who moderates is each subreddit's own business.
            const moderates = (name) => moderators?.some((moderator) => moderator.toLowerCase() === name.toLowerCase());
            for (const user of options.users ?? [{ name: "test_user" }])
                one.addUser({ ...user, listed: true, ...(moderators ? { moderator: moderates(user.name) } : {}) });
        }
        // The same people, none of whom moderates a subreddit the app isn't on.
        for (const { world: one } of elsewhere.values())
            for (const user of options.users ?? [{ name: "test_user" }])
                one.addUser({ ...user, listed: true, moderator: false });
    };
    addUsers();
    // The live context: plain fields a test sets, and the real Devvit context rebuilt from them whenever they change.
    const startingContext = () => ({ userId: defaultUserIn(world)?.id ?? "", postId: "", postData: undefined, subredditName: world.subreddit.name, loid: undefined });
    const live = startingContext();
    let builtFrom = "";
    let built = {};
    /** The installation the live context is in, or the first where it's a subreddit the app isn't installed on. */
    const livePlace = () => placed(live.subredditName);
    /** The subreddit the live context is in: one the app is installed on, or a stand-in for any other name. */
    const liveSubreddit = () => {
        const there = places.get(live.subredditName.toLowerCase());
        return { name: live.subredditName, id: live.subredditId ?? (there ? there.world.subreddit.id : subredditIdFor(live.subredditName)) };
    };
    const current = () => {
        const fingerprint = JSON.stringify(live);
        if (fingerprint !== builtFrom) {
            const there = livePlace().world;
            const userId = hides ? "" : live.userId;
            const user = userId ? there.userById(userId) : undefined;
            // Goes through Devvit's own Context(), so an id it would refuse on Reddit is refused here.
            built = devvit.Context(stamped(headersFor(there, {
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
            })));
            builtFrom = fingerprint;
        }
        return built;
    };
    // What Devvit holds as "the context of this request". It answers from whatever the live context is right now.
    const liveStore = new Proxy({}, {
        get: (_target, key) => current()[key],
        // The SDK keeps a per-request cache on the context, which lasts until the live context changes.
        set: (_target, key, value) => Reflect.set(current(), key, value),
        has: (_target, key) => key in current(),
        ownKeys: () => Reflect.ownKeys(current()),
        getOwnPropertyDescriptor: (_target, key) => {
            const found = Reflect.getOwnPropertyDescriptor(current(), key);
            return found && { ...found, configurable: true };
        },
    });
    /** One of `elsewhere`, or a subreddit nobody has named before, made as one the app can read and isn't on. */
    const elsewhereNamed = (name) => {
        const known = elsewhere.get(name.toLowerCase());
        if (known)
            return known;
        if (!/^[A-Za-z0-9][A-Za-z0-9_]{1,20}$/.test(name))
            throw new Error(`r/${name} isn't a name Reddit would give a subreddit: 3 to 21 letters, digits and underscores`);
        const made = { world: new World({ appName, subreddit: name, type: "public", reddit, app: false }) };
        elsewhere.set(name.toLowerCase(), made);
        return made;
    };
    /** A subreddit by name, the app's or not. */
    const worldNamed = (name) => (places.get(name.toLowerCase()) ?? elsewhereNamed(name)).world;
    const everyWorld = () => [...[...places.values()].map((place) => place.world), ...[...elsewhere.values()].map((place) => place.world)];
    /**
     * Puts someone on one of the moderators' lists on a subreddit, or takes them off it, as the app's own account
     * would. It's the same list the code under test writes with `muteUser` or `banUser` and reads back.
     */
    const standAt = (at, kind, ref, on, details = {}) => {
        const user = userIn(at.world, ref);
        if (!user)
            throw new Error(`devvit-emu: there's nobody to ${kind === "muted" ? "mute" : "ban"}. Name a user.`);
        at.world.setStanding(kind, user, on, at.world.appUser, details);
    };
    /** The four ways of it, for a subreddit: what `platform` has for the one `context` is in, and `in(name)` for another. */
    const standings = (at) => ({
        /** Mutes someone, as the app's account does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
        mute: (user, note) => standAt(at(), "muted", user, true, note ? { note } : {}),
        unmute: (user) => standAt(at(), "muted", user, false),
        /** Bans someone, as the app's account does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
        ban: (user, reason) => standAt(at(), "banned", user, true, reason ? { reason } : {}),
        unban: (user) => standAt(at(), "banned", user, false),
    });
    /** What a handler answered, whether it's the answer itself or a `Response` that carries it. */
    const answerOf = async (given) => {
        if (!(given instanceof NativeResponse))
            return { ok: true, answer: given };
        const text = await given.text();
        return { ok: given.ok, answer: given.ok && text ? JSON.parse(text) : undefined };
    };
    /** Runs code as `viewer`, on a subreddit, whatever `platform.context` says. */
    const runAs = (at, viewer, fn) => devvit.runWithContext(devvit.Context(stamped(contextHeaders(at.world, seen(viewer)))), fn);
    /**
     * Has someone buy one of devvit.json's products, on a subreddit. `fulfill` is the app's own handler for
     * `fulfillOrder`, run as the buyer with the order Reddit would send it. What it answers decides the order as
     * Reddit's bridge decides it: nothing, or `{ success: true }`, and it's delivered. Without one, the app's `server` is
     * sent it at devvit.json's endpoint, and without that it's delivered.
     */
    const purchaseAt = async (at, sku, options = {}) => {
        const product = products.find((one) => one.sku === sku);
        if (!product)
            throw new Error(`devvit-emu: devvit.json has no product with the sku "${sku}". It has ${products.map((one) => one.sku).join(", ") || "none"}.`);
        const buyer = userIn(at.world, options.by);
        if (!buyer)
            throw new Error("devvit-emu: somebody has to be logged in to buy something");
        let sent;
        const sold = await sell(at.world, product, buyer, options.metadata ?? {}, async (order) => {
            sent = order;
            if (!options.fulfill && server && fulfillOrder)
                return callServer(at, { user: buyer, post: undefined }, fulfillOrder, order, { kind: "payment", name: fulfillOrder });
            const { ok, answer } = options.fulfill ? await answerOf(await runAs(at, { user: buyer, post: undefined }, () => options.fulfill(order))) : { ok: true, answer: undefined };
            return { ok, data: answer, text: "The handler answered with an error" };
        });
        return { delivered: sold.delivered, orderId: sold.order.id, reason: sold.failed ?? sold.reason, order: sent };
    };
    /** Gives the money back for an order. `refund` is the app's handler for `refundOrder`, run as the buyer. */
    const refundAt = async (at, orderId, refund) => {
        if (refund)
            await refundOrder(at.world, orderId, async (order, buyer) => void (await runAs(at, { user: buyer, post: undefined }, () => refund(order))));
        else if (server && refundOrderAt) {
            const told = await refundOrder(at.world, orderId, (order, buyer) => callServer(at, { user: buyer, post: undefined }, refundOrderAt, order, { kind: "payment", name: refundOrderAt }));
            if (told && !told.ok)
                throw new Error(`devvit-emu: ${told.text}`);
        }
        else
            await refundOrder(at.world, orderId);
    };
    const buying = (at) => ({
        /**
         * Has someone buy one of devvit.json's products: the first user unless `by` says who. `fulfill` is the app's
         * handler for `fulfillOrder`, and what it answers delivers the order or turns it back, as on Reddit.
         */
        purchase: (sku, options) => purchaseAt(at(), sku, options),
        /** Gives the money back for an order, running the app's handler for `refundOrder` if it's handed one. */
        refund: (orderId, refund) => refundAt(at(), orderId, refund),
    });
    /** What anybody can do on each subreddit the app is on, its menu items and forms answered by the app's `server`. */
    const acting = new Map();
    const actingAt = (at) => {
        let made = acting.get(at);
        if (!made)
            acting.set(at, (made = createActing({ world: at.world, menuItems, forms, callInternal: (viewer, endpoint, body, as) => callServer(at, viewer, endpoint, body, { kind: as.kind, name: as.name ?? endpoint, cause: as.cause }) })));
        return made;
    };
    // The process has one clock, which every platform in it moves. So each keeps where it had got to itself, for a
    // copy to start from: the next test's copy of the seed's platform starts where the seed left it, and not where the
    // last test moved the clock to.
    let time = clock.offset;
    const moveClock = clockMover({ schedulers: () => [...places.values()].map((place) => place.scheduler), settled, note: (text) => livePlace().world.record("info", text) });
    const advance = async (ms) => {
        try {
            await moveClock(ms);
        }
        finally {
            time = clock.offset;
        }
    };
    const { emuAt } = seedApi({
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
            const { delivered, orderId, reason } = await purchaseAt(at, sku, { by: viewer.user ? { name: viewer.user.name, id: viewer.user.id } : null, ...(metadata ? { metadata } : {}) });
            return { delivered, orderId, reason };
        },
        async trigger(at, name, about) {
            const result = await sendTrigger(at, name, () => at.triggers.handSent(name, about.by, about.post, about.comment), true);
            if (!result.ok)
                throw new Error(`devvit-emu: ${result.text}`);
            return result.data;
        },
        runTask: (at, name, data) => runTaskAt(at, name, data),
        advance,
        external: externalAt,
        say,
    });
    /**
     * Everything the platform holds, as it's held, for `clone` to copy in one go: so what one part points to in another,
     * a moderator's log entry to its post say, is the same thing in the copy.
     */
    const state = () => ({
        reddit: redditState(reddit),
        worlds: [...places, ...elsewhere].map(([name, place]) => [name, place.world.state()]),
        redis: redis.state(),
        installations: [...places].map(([name, place]) => [name, { blob: place.blob.state(), jobs: place.scheduler.state(), settings: place.settings }]),
        settings,
        experiments,
        live,
        clock: time,
    });
    /** Makes the platform hold a copy of what `state` gave, made from another made with the same options. */
    const load = (copied) => {
        loadReddit(reddit, copied.reddit);
        // A subreddit that was only made when something was put in it is made here too, to hold its copy.
        for (const [name, held] of copied.worlds)
            (places.get(name)?.world ?? worldNamed(held.subreddit.name)).load(held);
        redis.load(copied.redis);
        for (const [name, held] of copied.installations) {
            const place = places.get(name);
            place.blob.load(held.blob);
            place.scheduler.load(held.jobs);
            fillInto(place.settings, held.settings);
        }
        fillInto(settings, copied.settings);
        fillInto(experiments, copied.experiments);
        fillInto(live, copied.live);
        // A copy starts at the time the platform it's a copy of had got to, which is behind the real time for one taken
        // up from a snapshot saved a while ago.
        clock.set(copied.clock);
        time = copied.clock;
        builtFrom = "";
    };
    /** The snapshot the platform starts from, where it's given one. It's read afresh each time it's taken up. */
    const snapshotFile = options.from ? path.resolve(options.from) : undefined;
    const takeUpSnapshot = () => {
        if (!snapshotFile)
            return;
        if (!fs.existsSync(snapshotFile))
            throw new Error(`from: there's no snapshot at ${snapshotFile}.`);
        const snapshot = readSnapshot(fs.readFileSync(snapshotFile, "utf8"), snapshotFile);
        takeUp(snapshot, snapshotFile, {
            app: appName,
            reddit,
            redis,
            installed: [...places.values()].map((place) => ({ name: place.world.subreddit.name, ...place })),
            elsewhere: (name) => elsewhereNamed(name).world,
        });
        const secrets = secretSettings(json);
        Object.assign(settings, withoutSecrets(snapshot.settings, secrets));
        for (const held of snapshot.installed)
            Object.assign(places.get(held.name.toLowerCase()).settings, withoutSecrets(held.settings, secrets));
        // Whoever's first among the snapshot's people, looking at nothing.
        restore(live, startingContext());
        builtFrom = "";
    };
    takeUpSnapshot();
    time = clock.offset;
    /** The settings a test has changed from what it was given, which a snapshot keeps, as the emulator keeps those saved from the shell. */
    const changedFrom = (now, given) => Object.fromEntries(Object.entries(now).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(given?.[name])));
    const snapshotNow = async () => {
        await settled();
        const secrets = secretSettings(json);
        return writeSnapshot({
            app: appName,
            devvit: devvitVersionHere(),
            at: Date.now(),
            settings: withoutSecrets(changedFrom(settings, options.settings), secrets),
            redis: redis.state(),
            installed: [...places.values()].map((place) => ({ name: place.world.subreddit.name, settings: withoutSecrets(changedFrom(place.settings, place.startingSettings), secrets), world: place.world.state(), jobs: place.scheduler.state(), blob: place.blob.state() })),
            elsewhere: [...elsewhere.values()].map((place) => ({ name: place.world.subreddit.name, world: place.world.state() })),
            reddit: redditState(reddit),
        });
    };
    const emu = emuAt(livePlace);
    // The seed's own, which the platform's own is laid over.
    const { elsewhere: elsewhereOf } = emu;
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
        run: (fn) => devvit.runWithContext(liveStore, fn),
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
        reset() {
            // What's still being sent belongs to the test before. It's not waited for, and nothing it says is kept:
            // what was queued and not yet sent isn't sent, and what comes back is no part of what's here now.
            sending = Promise.resolve();
            unanswered = [];
            looped = [];
            generation++;
            resetReddit(reddit);
            for (const place of places.values()) {
                place.blob.clear();
                place.scheduler.clear();
                restore(place.settings, place.startingSettings);
            }
            restore(settings, options.settings);
            restore(experiments, options.experiments);
            redis.clear();
            addUsers();
            restore(live, startingContext());
            clock.reset();
            builtFrom = "";
            takeUpSnapshot();
            time = clock.offset;
        },
        /**
         * Everything the platform holds, as a snapshot's file, once what's been sent to the server is answered: every
         * subreddit's posts, comments and people, Redis, blob storage, scheduled jobs, the settings a test changed (but
         * for secrets), and the time. `from` takes it up again, here or in the emulator.
         */
        snapshot: snapshotNow,
        /** Saves `snapshot()` to a file. */
        async save(file) {
            fs.writeFileSync(path.resolve(file), await snapshotNow());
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
        in(subreddit) {
            const there = places.get(subreddit.toLowerCase());
            if (!there)
                throw new Error(`in: the app isn't installed on r/${subreddit}. It's on ${[...places.values()].map((place) => `r/${place.world.subreddit.name}`).join(", ")}: add to \`subreddits\`.`);
            const theirs = {
                world: there.world,
                /** This subreddit's own settings, which win over `platform.settings`. Change them as `platform.settings` is changed. */
                settings: there.settings,
                ...standings(() => there),
                ...buying(() => there),
            };
            return Object.defineProperties(emuAt(() => there), Object.getOwnPropertyDescriptors(theirs));
        },
        /** One of `elsewhere`, or another subreddit the app isn't installed on: its state, and a way to put things in it. */
        elsewhere(subreddit) {
            return { ...elsewhereOf(subreddit), world: elsewhereNamed(subreddit).world };
        },
        /**
         * A platform of its own, holding a copy of everything this one holds now: every subreddit's posts, comments and
         * people, Redis, blob storage, settings, scheduled jobs, `context` and the time. It's made with the same options,
         * the app's `server` included, and from then on the two don't touch: a test may change its copy however it
         * likes, and run beside another doing the same, so long as neither moves the clock, which the process has one
         * of. What's still being sent to the server isn't in it: `settled` first.
         */
        clone() {
            const copy = createTestPlatform(devvit, options);
            loaders.get(copy)(structuredClone(state()));
            return copy;
        },
    };
    const platform = Object.defineProperties(emu, Object.getOwnPropertyDescriptors(own));
    runtimeOf.set(platform, runtime);
    loaders.set(platform, load);
    return platform;
}
/** What `setupTestPlatform` made: the platform every test starts from a copy of. */
let setUp;
/** The copy the test being run has, which is what `platform` is while it runs. */
const testsOwn = new AsyncLocalStorage();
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
export async function setupTestPlatform(runner, options = {}) {
    if (!runner.aroundEach)
        throw new Error("setupTestPlatform needs a test runner with aroundEach, which Vitest has from 4.1. On an older one, make the platform with createTestPlatform and wrap each test in platform.run().");
    refuseUnknownKeys(options, [...TEST_KEYS, "root", "devvit", "beforeInstall", "seed", "entry"], "setupTestPlatform's options");
    const { root: given, devvit: handed, beforeInstall: before, seed: seeding, entry, ...rest } = options;
    // The entry needs Devvit's runtime in place to start its server, so the platform is made first with a listener that
    // stands in for the server, and the entry is imported once it's there.
    let caught;
    if (entry) {
        if (rest.server)
            throw new Error("setupTestPlatform takes the app's `server` or its `entry`, not both: `entry` is for an entry file that starts a server and exports nothing to hand over.");
        rest.server = ((req, res) => caught.emit("request", req, res));
    }
    const root = path.resolve(given ?? process.cwd());
    const fromProject = async (specifier) => import(__rewriteRelativeImportExtension(pathToFileURL(createRequire(path.join(root, "package.json")).resolve(specifier)).href));
    const devvit = handed ?? (await fromProject("@devvit/web/server"));
    const file = path.join(root, "devvit.json");
    const written = rest.devvitJson ?? (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined);
    // Read as Devvit reads it, as the emulator does, so what devvit.json doesn't ask for is refused here too.
    let devvitJson = written;
    if (written) {
        const { appConfig, problem } = await readAppConfig(written, root, fromProject);
        if (problem)
            complain("Couldn't parse devvit.json with the project's Devvit; testing with it as written, which allows whatever it doesn't say.", problem);
        devvitJson = appConfig;
    }
    const made = createTestPlatform(devvit, { ...rest, ...(devvitJson ? { devvitJson } : {}) });
    if (entry) {
        captureAppServer((server) => (caught = server));
        await entry();
        if (!caught)
            throw new Error("setupTestPlatform: the `entry` was imported and never called createServer() from @devvit/web/server. It has to start its server as it's imported, as Devvit runs it, or hand the app over as `server` instead.");
    }
    // From a snapshot, Reddit isn't empty and the app was installed long ago: it's told it's been upgraded instead.
    const resuming = Boolean(rest.from);
    const triggers = (devvitJson?.json ?? devvitJson)?.triggers;
    const beforeInstall = resuming ? undefined : before;
    const installing = !resuming && Boolean(rest.server && triggers?.onAppInstall);
    const upgrading = resuming && Boolean(rest.server && triggers?.onAppUpgrade);
    if (beforeInstall || installing || upgrading || seeding) {
        const startsAs = { ...made.context };
        // As the emulator starts: what was there before the app, then the app told it's installed, on each subreddit,
        // then the seed. Or from a snapshot, the app told it's been upgraded, then a seed given here.
        await made.run(async () => {
            await beforeInstall?.(made);
            await made.settled();
            if (installing)
                for (const { name } of made.subreddits)
                    await made.in(name).trigger("onAppInstall");
            if (upgrading)
                for (const { name } of made.subreddits)
                    await made.in(name).trigger("onAppUpgrade");
            await seeding?.(made);
            await made.settled();
        });
        // Every test starts as the first user looking at nothing, whoever the seed was by the end.
        fillInto(made.context, startsAs);
    }
    runner.aroundEach(async (runTest) => {
        const own = made.clone();
        await testsOwn.run(own, async () => {
            await own.run(runTest);
            // The triggers what the test did sent are part of the test, and one the app didn't take fails it.
            await own.settled();
        });
    });
    setUp = made;
    return made;
}
/**
 * The platform `setupTestPlatform` made, for a test to import: while a test runs, that test's own copy, and outside
 * any test, the one every test starts from.
 */
export const platform = new Proxy({}, {
    get(_target, key) {
        if (!setUp)
            throw new Error("`platform` from \"devvit-emu/testing\" is the one setupTestPlatform makes, and it hasn't been called. Call it in a file the test runner's `setupFiles` names.");
        const now = testsOwn.getStore() ?? setUp;
        const value = Reflect.get(now, key, now);
        return typeof value === "function" ? value.bind(now) : value;
    },
});
/**
 * `platform.context`, for a test to import: who the code under test is and what it's looking at, in whichever test is
 * running. Each test has a context of its own, so one kept from `platform.context` as a file loads is the starting
 * platform's, which no test runs in. This one is never out of step: setting, deleting, reading and spreading it are
 * all done to the running test's.
 */
export const context = new Proxy({}, {
    get: (_target, key) => Reflect.get(platform.context, key),
    set: (_target, key, value) => Reflect.set(platform.context, key, value),
    deleteProperty: (_target, key) => Reflect.deleteProperty(platform.context, key),
    has: (_target, key) => Reflect.has(platform.context, key),
    ownKeys: () => Reflect.ownKeys(platform.context),
    getOwnPropertyDescriptor: (_target, key) => {
        const found = Reflect.getOwnPropertyDescriptor(platform.context, key);
        // A proxy may only say a property can't be reconfigured if its own target agrees, and the target here is empty.
        return found && { ...found, configurable: true };
    },
});
