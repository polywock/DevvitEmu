import { AsyncLocalStorage } from "node:async_hooks";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { notEmulated } from "./plugins/reddit.js";
import { called, noteFetch } from "./runs.js";
import { waitFor } from "./latency.js";
const IMMERSIVE_MODE = { inline: 1, expanded: 2 };
/** Reddit's site, and its apps, as a frame names them to Devvit's page script, which gives the apps' to `context.client`. */
const CLIENT = { SITE: 3, ANDROID: 1, IOS: 2 };
/**
 * The version an app names itself with. Only its shape was recorded: these are a recent release's numbers, later than
 * 2026.05, before which Devvit's page script takes Android to be unable to act as its user.
 */
const NATIVE_VERSION = { yyyy: 2026, release: 49, number: 0, attempt: 0 };
const CONSENT_GRANTED = 2;
const CONSENT_NOT_ASKED = 0;
const base64Json = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** JSON with only ASCII in it, which is all a request header may hold. It parses to the same value. */
const asciiJson = (value) => JSON.stringify(value).replace(/[^\x00-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
export const identityOf = (world, viewer) => ({
    userId: viewer.user?.id,
    username: viewer.user?.name,
    snoovatar: viewer.user?.snoovatar,
    // The id Reddit gives a visitor who isn't signed in. Someone who is has none, here as there.
    loid: viewer.user ? undefined : "emuloggedoutloid",
    moderator: viewer.user?.moderator ?? false,
    postId: viewer.post?.id,
    postAuthorId: viewer.post?.authorId,
    postData: viewer.post?.postData,
    commentId: viewer.comment?.id,
    subredditId: world.subreddit.id,
    subredditName: world.subreddit.name,
});
/**
 * The token a page sends with every request, as Reddit's is: a JWT whose `devvit` claim says who and where. Nothing
 * checks its signature here, so it has none.
 */
function tokenForIdentity(world, who) {
    const payload = {
        devvit: {
            app: { name: world.appName, slug: world.appName, version: world.appVersion },
            installation: { id: "emu-installation" },
            subreddit: { id: who.subredditId, name: who.subredditName },
            post: who.postId ? { id: who.postId, author: who.postAuthorId } : undefined,
            comment: who.commentId ? { id: who.commentId } : undefined,
            user: who.userId ? { id: who.userId, name: who.username, snoovatar: who.snoovatar, devvitLoid: who.loid } : who.loid ? { devvitLoid: who.loid } : undefined,
        },
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 30 * 86_400,
        emu: { u: who.userId ?? null, n: who.username ?? null, p: who.postId ?? null, ...(who.commentId ? { c: who.commentId } : {}) },
    };
    return `${base64Json({ alg: "none", typ: "JWT" })}.${base64Json(payload)}.emu`;
}
export const tokenFor = (world, viewer) => tokenForIdentity(world, identityOf(world, viewer));
/** A short-lived stand-in for a user a seed acts as without adding them to the world. */
const passingUser = (id, name) => ({
    id: id,
    name,
    moderator: false,
    snoovatar: undefined,
    createdAt: Date.now(),
    loid: `emu${id.slice(3)}loid`,
    app: false,
    listed: false,
});
export function viewerFromClaims(world, claims) {
    const user = claims?.u ? (world.userById(claims.u) ?? passingUser(claims.u, claims.n ?? claims.u.replace(/^t2_/, ""))) : undefined;
    const comment = claims?.c ? world.comment(claims.c) : undefined;
    return { user, post: world.post(claims?.p ?? undefined), ...(comment ? { comment } : {}) };
}
export function viewerFromToken(world, token) {
    const payload = token?.split(".")[1];
    if (!payload)
        return undefined;
    try {
        return viewerFromClaims(world, JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).emu);
    }
    catch {
        return undefined;
    }
}
/** The subreddit a page's token says its request is for, by name. */
export function subredditOfToken(token) {
    const payload = token?.split(".")[1];
    if (!payload)
        return undefined;
    try {
        return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).devvit?.subreddit?.name;
    }
    catch {
        return undefined;
    }
}
export const viewerClaims = (viewer) => base64Json({ u: viewer.user?.id ?? null, n: viewer.user?.name ?? null, p: viewer.post?.id ?? null, ...(viewer.comment ? { c: viewer.comment.id } : {}) });
export const parseViewerClaims = (world, encoded) => viewerFromClaims(world, JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")));
/** The headers Reddit adds to a request before the app's server sees it. Devvit builds `context` from them. */
/** The picture Reddit gives an account that hasn't chosen one. */
const DEFAULT_SNOOVATAR = "https://www.redditstatic.com/avatars/defaults/v2/avatar_default_1.png";
export function headersFor(world, who) {
    const headers = {
        // Where the person asking is, as their browser says. Here that's wherever this machine is.
        "devvit-accept-timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
        "devvit-app": world.appName,
        "devvit-version": world.appVersion,
        "devvit-installation": "emu-installation",
        "devvit-subreddit": who.subredditId,
        "devvit-subreddit-name": who.subredditName,
        "devvit-app-user": world.appUser.id,
        "devvit-context": tokenForIdentity(world, who),
    };
    // Which of these come with a request is as read from one on Reddit: a page's, from someone signed in who
    // moderates the subreddit. Nothing came saying they moderate it, or who wrote the post.
    if (who.userId) {
        headers["devvit-user"] = who.userId;
        if (who.username)
            headers["devvit-user-name"] = who.username;
        // Everyone has a picture as far as the server is told, if only the one Reddit gives by default.
        headers["devvit-user-snoovatar-url"] = who.snoovatar ?? DEFAULT_SNOOVATAR;
    }
    if (who.postId) {
        headers["devvit-post"] = who.postId;
        // The post's data as it is now, there whether or not the post has any. A page keeps the copy it was opened
        // with, as it does on Reddit.
        headers["devvit-post-data"] = asciiJson(who.postData ? { developerData: who.postData } : {});
    }
    // A menu item on a comment comes with it, as does a form that menu item opened. Devvit's bridge passes on what
    // Reddit sends it, and Devvit's Context reads the comment from here and from the token both.
    if (who.commentId)
        headers["devvit-comment"] = who.commentId;
    return headers;
}
export const contextHeaders = (world, viewer) => headersFor(world, identityOf(world, viewer));
/** Puts the context on a request, replacing any `devvit-*` header the sender set itself. */
export function applyContext(req, headers) {
    // Reddit's gateway reads the page's token to learn who's asking and doesn't hand it on: the app's server never
    // sees an Authorization header.
    // Nor does anything of the emulator's own, which a framework that reads the raw list would otherwise be handed.
    const dropped = (name) => name.startsWith("devvit-") || name.startsWith("x-emu-") || name === "authorization";
    for (const name of Object.keys(req.headers))
        if (dropped(name))
            delete req.headers[name];
    const raw = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
        if (!dropped(req.rawHeaders[i].toLowerCase()))
            raw.push(req.rawHeaders[i], req.rawHeaders[i + 1]);
    }
    for (const [name, value] of Object.entries(headers)) {
        req.headers[name] = value;
        raw.push(name, value);
    }
    // Frameworks such as Hono read the raw list, so both views of the headers have to agree.
    req.rawHeaders.length = 0;
    req.rawHeaders.push(...raw);
}
/**
 * What the host hands a post's page at launch, as the frame's name. Devvit's own page script turns this into
 * `devvit.context`, the entrypoint URLs and the view mode.
 */
export function bridgeContext(world, viewer, options) {
    const token = tokenFor(world, viewer);
    return {
        // Reddit's site, unless the shell is being one of its apps, which say which they are and their version.
        client: CLIENT[options.client ?? "SITE"],
        ...(options.client ? { nativeVersion: NATIVE_VERSION } : {}),
        signedRequestContext: token,
        webbitToken: token,
        postData: viewer.post ? { developerData: viewer.post.postData } : undefined,
        webViewContext: {
            appName: world.appName,
            appVersion: world.appVersion,
            postId: viewer.post?.id,
            subredditId: world.subreddit.id,
            subredditName: world.subreddit.name,
            userId: viewer.user?.id,
        },
        // Which side of each experiment the page is on, by the experiment's name: what `experimentVariant` answers.
        webViewClientData: { appConfig: { entrypoints: options.entrypoints }, featureConfig: { experiments: options.experiments ?? {} } },
        // An app that asks to act as its user is taken to have been let. One that doesn't has nothing to consent to,
        // which Reddit gives as "unknown".
        appPermissionState: { requestedScopes: options.asUserScopes, grantedScopes: options.asUserScopes, consentStatus: options.asUserScopes.length ? CONSENT_GRANTED : CONSENT_NOT_ASKED },
        shareParam: options.share !== undefined ? { userData: options.share } : undefined,
        // What a promoted post's page renders the ad by, for an app that's an ad.
        adPayload: options.ad && viewer.post?.adPayload ? { data: viewer.post.adPayload } : undefined,
        viewMode: IMMERSIVE_MODE[options.mode],
        startTime: Date.now(),
    };
}
/** Reads the metadata of the request Devvit is handling just now, from the SDK's own `context`. None outside a request. */
export const requestMetadataOf = (sdk) => () => {
    try {
        return sdk.context?.metadata;
    }
    catch {
        // `context` throws when read outside a request.
        return undefined;
    }
};
/**
 * The services whose answers are read here as Devvit reads what Reddit sends: every field there, and empty where
 * nothing was said. An app sees that in what it's handed, a conversation's `participant` with nobody in it for one.
 * The older services were each written out by hand to what Reddit answered, and are left as they are.
 */
const DECODED = new Set(["Widgets", "NewModmail", "PaymentsService"]);
/**
 * Sets `globalThis.devvit` up as Devvit's runtime does, with `services` standing in for the platform's plugins.
 * `services` is asked for each time, so the world behind it can be rebuilt.
 */
export function installPlatform(options) {
    const proxies = new Map();
    /** What a call of a decoded service answers, read as Devvit reads what Reddit sends. */
    const decoded = (definition, method, answer) => {
        const read = Object.values(definition.methods ?? {}).find((one) => one.name === method)?.responseType?.fromJSON;
        return typeof read === "function" ? read(answer) : answer;
    };
    const use = (definition) => {
        let proxy = proxies.get(definition.name);
        if (!proxy) {
            proxy = new Proxy({}, {
                get(_target, method) {
                    // Not a promise, whatever `await` thinks of an object that answers to everything.
                    if (typeof method !== "string" || method === "then")
                        return undefined;
                    const service = options.services()[definition.name];
                    const implementation = service?.[method];
                    // The SDK leaves the request's metadata off a few calls, `redis.hLen` for one. Reddit knows whose
                    // request it is all the same, so those calls are told here.
                    // Every call the app makes of the platform comes through here, and is noted to the run it's made in.
                    if (typeof implementation === "function") {
                        const answer = (request, metadata) => called(definition.name, method, request, () => implementation.call(service, request, metadata ?? options.metadata()));
                        // The metadata is read now, while the request it belongs to is still the one being handled.
                        const call = (request, metadata) => {
                            const wait = options.latency?.(definition.name) ?? 0;
                            if (!wait)
                                return answer(request, metadata);
                            const given = metadata ?? options.metadata();
                            return waitFor(wait).then(() => answer(request, given));
                        };
                        if (!DECODED.has(definition.name))
                            return call;
                        return async (request, metadata) => decoded(definition, method, await call(request, metadata));
                    }
                    return async (request) => called(definition.name, method, request, () => {
                        throw notEmulated(definition.name, method);
                    });
                },
            });
            proxies.set(definition.name, proxy);
        }
        return proxy;
    };
    const global = globalThis;
    global.devvit = {
        ...global.devvit,
        get appConfig() {
            return options.appConfig();
        },
        compute: { platform: "node" },
        get settings() {
            return options.settings();
        },
        config: {
            assets: {},
            webviewAssets: {},
            providedDefinitions: [],
            use,
            uses: () => true,
            provides() { },
            addPermissions() { },
            getPermissions: () => [{ asUserScopes: options.asUserScopes() }],
            export: () => ({ hostname: "", provides: [], uses: [], permissions: [] }),
        },
    };
}
/**
 * Catches the HTTP server the app makes with Devvit's `createServer`, and keeps it off the network: `listen` does
 * nothing, and the emulator hands it requests directly. That way the app's entry file runs as it is, with no port to
 * agree on and none left bound when the file is loaded again after an edit.
 */
export function captureAppServer(onServer, alsoTheApps = () => false) {
    // Reddit's runtime tells the server its port in WEBBIT_PORT, and an app may start its server only when that's
    // there, so a test that imports it doesn't. 3000 is what Devvit's `getServerPort` says without it.
    process.env.WEBBIT_PORT ??= "3000";
    const createServer = http.createServer;
    http.createServer = function (...args) {
        const server = Reflect.apply(createServer, this, args);
        // Only the app's server comes through Devvit's wrapper. Vite's and the emulator's own are left alone. In a
        // built bundle the wrapper is inside the bundle, with nothing of its own name left, so whoever loads one
        // says which calls are the bundle's.
        const stack = new Error().stack ?? "";
        if (!/@devvit[\\/]server[\\/]/.test(stack) && !alsoTheApps(stack))
            return server;
        server.listen = ((...listenArgs) => {
            const listening = listenArgs.find((arg) => typeof arg === "function");
            queueMicrotask(() => {
                server.emit("listening");
                listening?.();
            });
            return server;
        });
        server.address = () => ({ address: "127.0.0.1", family: "IPv4", port: 0 });
        server.close = ((done) => {
            done?.();
            return server;
        });
        onServer(server);
        return server;
    };
    // Modules that did `import { createServer } from "node:http"` see the replacement too.
    syncBuiltinESMExports();
}
/**
 * Has Vite's module runner take a name from a CommonJS package as a bundler does. Devvit bundles the app's server, and
 * a bundler hands `import { parse } from "regjsparser"` whatever `module.exports.parse` is. Node only finds the names
 * it can read off a CommonJS file without running it, and Vite checks the same, so a package written another way
 * (`module.exports = parser` at the end of a wrapper, say) loads on Reddit and failed here.
 */
export function importCommonJsAsBundled(runner) {
    const processImport = runner.processImport?.bind(runner);
    if (!processImport)
        return;
    runner.processImport = (exports, fetched, metadata) => {
        const whole = exports?.default;
        if (fetched?.type !== "commonjs" || !whole || (typeof whole !== "object" && typeof whole !== "function"))
            return processImport(exports, fetched, metadata);
        const missing = (metadata?.importedNames ?? []).filter((name) => !(name in exports) && name in whole);
        if (!missing.length)
            return processImport(exports, fetched, metadata);
        return processImport({ ...Object.fromEntries(missing.map((name) => [name, whole[name]])), ...exports }, fetched, metadata);
    };
}
export function starExportsFromTheStart(runner) {
    const evaluator = runner.evaluator;
    const run = evaluator?.runInlinedModule?.bind(evaluator);
    const modules = runner.evaluatedModules;
    if (!evaluator || !run || !modules?.getModuleByUrl)
        return;
    const moduleAt = (url) => modules.getModuleByUrl(url);
    /** What a module re-exports everything of, by the address it imports each from, in its order, from its code as Vite has it. */
    const starsOf = (code) => {
        const imported = new Map([...code.matchAll(/const (__vite_ssr_import_\d+__) = await __vite_ssr_import__\(("(?:[^"\\]|\\.)*")/g)].map(([, name, url]) => [name, JSON.parse(url)]));
        return [...code.matchAll(/__vite_ssr_exportAll__\((__vite_ssr_import_\d+__)\)/g)].map(([, name]) => imported.get(name)).filter((url) => url !== undefined);
    };
    /**
     * The code of each module re-exported, and of those it re-exports, fetched before a module runs: fetching runs
     * nothing, and Vite would fetch each when it came to it. Then a name can be followed through one that hasn't run.
     */
    const fetchStars = async (urls, importer, seen = new Set()) => {
        if (!runner.cachedModule)
            return;
        for (const url of urls) {
            if (seen.has(url))
                continue;
            seen.add(url);
            const one = await runner.cachedModule.call(runner, url, importer).catch(() => undefined);
            if (one?.meta?.code)
                await fetchStars(starsOf(one.meta.code), one.meta.file ?? one.meta.id, seen);
        }
    };
    // The modules being looked in, so that two that re-export each other don't look in each other for ever.
    const looking = new Set();
    const find = (sources, key) => {
        if (typeof key === "symbol" || key === "default" || key === "__esModule")
            return;
        for (const url of sources) {
            const one = moduleAt(url);
            if (!one || looking.has(url))
                continue;
            looking.add(url);
            try {
                if (one.exports) {
                    // Read, and not asked with `in`, so that one still running is looked in where its names come from too.
                    const value = one.exports[key];
                    if (value !== undefined || key in one.exports)
                        return { value };
                }
                else if (one.meta?.code) {
                    // Not run yet: its own names aren't there, but what it re-exports is, from where it comes.
                    const found = find(starsOf(one.meta.code), key);
                    if (found)
                        return found;
                }
            }
            finally {
                looking.delete(url);
            }
        }
    };
    evaluator.runInlinedModule = async (context, code, module) => {
        const exports = context?.__vite_ssr_exports__;
        const sources = starsOf(code);
        if (!exports || !sources.length)
            return run(context, code, module);
        await fetchStars(sources, module?.meta?.file ?? module?.id);
        // Only what's read. Nothing is listed, and `in` doesn't find it, since that's how Vite asks whether a name is
        // still to be copied in.
        Object.setPrototypeOf(exports, new Proxy(Object.create(null), { get: (_, key) => find(sources, key)?.value }));
        try {
            // Every name is its own by the module's end, which is put back as it was there: Vite seals it after.
            return await run(context, `${code}\n;Object.setPrototypeOf(__vite_ssr_exports__, null)`, module);
        }
        finally {
            if (Object.isExtensible(exports))
                Object.setPrototypeOf(exports, null);
        }
    };
}
/** The real `fetch`, for the emulator's own requests. */
export const nativeFetch = globalThis.fetch;
/**
 * The real `Request` and `Response`, as they were before the app's server ran, to tell one by. Hono's Node server puts
 * classes of its own in their place when it starts, and a real `fetch` still answers with a real `Response`, which
 * isn't one of Hono's. One of Hono's is a real one, so these hold for both.
 */
export const NativeRequest = globalThis.Request;
export const NativeResponse = globalThis.Response;
/**
 * Stands between the app's server and the network. `answer` may reply to a request itself, which is how fetching an
 * emulated upload works. Any other host that `devvit.json` doesn't allow gets a warning: here the request goes
 * through anyway, but on Reddit it would be refused, which is better learned now.
 */
/**
 * Marks what the app's own code is doing: handling a request, or running in a seed as someone. `fetch` is the whole
 * process's, the project's build tools included, and only the app's use of it is Reddit's to refuse.
 */
export const appWork = new AsyncLocalStorage();
/** The methods Reddit's documentation says a server's `fetch` may use, and HEAD, which it doesn't list and which works. */
const FETCH_METHODS = new Set(["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH", "HEAD"]);
/**
 * Where an app's server may fetch from without asking, as tried from an app on Reddit that had asked for nothing.
 * A name here covers the names under it: `en.wikipedia.org` answered as `wikipedia.org` did.
 *
 * The first list is Reddit's own, the "global fetch allowlist" in its documentation, as it stood in December 2026.
 * The documentation says an app has to ask for these too. Reddit answers without being asked.
 */
const OPEN_TO_ALL = [
    "example.com", "site.api.espn.com", "cdn.espn.com", "discord.com", "api.polygon.io", "api.massive.com", "polygon.io", "slack.com", "lichess.org",
    "api.telegram.org", "commentanalyzer.googleapis.com", "language.googleapis.com", "statsapi.mlb.com", "api.openai.com", "api.scryfall.com",
    "api.nasa.gov", "api.sportradar.us", "api.sportradar.com", "random.org", "generativelanguage.googleapis.com", "youtube.googleapis.com",
    "api.weather.gov", "wikipedia.org", "finance.yahoo.com", "api.twitter.com", "api.petfinder.com", "fonts.googleapis.com", "nytimes.com", "npr.org",
    "propublica.org", "pbs.org", "i.giphy.com", "chessboardjs.com",
];
/** Reddit's media hosts, where what an app uploads is kept. Not on the list, and open all the same. */
const REDDIT_MEDIA = ["redd.it", "redditmedia.com", "redditstatic.com"];
/** Reddit itself, which is closed to `fetch` whatever an app asks for, and refused in words of its own. The Reddit API is the way in. */
const REDDIT_ITSELF = new Set(["reddit.com", "www.reddit.com", "old.reddit.com", "api.reddit.com", "oauth.reddit.com", "sh.reddit.com"]);
const under = (host, names) => names.some((name) => host === name || host.endsWith(`.${name}`));
/** What in `sites` answers for `host`: what's named for it, or else for the nearest name it's under. */
export function siteFor(sites, host) {
    if (!sites)
        return undefined;
    const named = Object.keys(sites)
        .filter((name) => under(host, [name.toLowerCase()]))
        .sort((a, b) => b.length - a.length)[0];
    return named === undefined ? undefined : sites[named];
}
/** What a request sends, where it's text a person would read: a string, a form, or JSON or text in a `Request`. */
async function sentText(input, init) {
    const body = init?.body;
    if (typeof body === "string")
        return body;
    if (body instanceof URLSearchParams)
        return body.toString();
    if (body == null && input instanceof NativeRequest && input.body && /json|text|x-www-form-urlencoded/.test(input.headers.get("content-type") ?? ""))
        return input.clone().text();
    return undefined;
}
/**
 * Sends a request the app made with `fetch`, once `check` has let it through: to what `sites` has answer for its
 * site, or else on with `send`. It's noted on the run it's part of, with what it sent and how it came out, refused
 * included, so that what the app sent outside Reddit is in `emu.fetched()` and `emu.why` with the rest of what it did.
 */
export async function sendFetch(runs, sites, input, init, how) {
    const request = input instanceof NativeRequest ? input : undefined;
    const url = new URL(request ? request.url : String(input));
    const site = siteFor(sites, url.hostname.toLowerCase());
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const done = noteFetch(runs, { method, url: url.href, body: await sentText(input, init).catch(() => undefined), bySites: !!site });
    try {
        how.check?.();
        const response = await (site ? site(request && !init ? request : new Request(input, init)) : how.send());
        // What answers in a site's place is the config's, and is held to answering as a site would. What answers
        // otherwise is the real fetch, or whatever a test put in its place, which isn't the emulator's to judge.
        if (site && !(response instanceof NativeResponse))
            throw new Error(`devvit-emu: sites["${url.hostname}"] answered ${response === undefined ? "nothing" : typeof response}, where it has to answer the request with a Response, as the site would: \`new Response(null, { status: 204 })\`.`);
        done({ status: response.status });
        return response;
    }
    catch (error) {
        done({ failed: error instanceof Error ? error.message : String(error) });
        throw error;
    }
}
/**
 * Holds the app's `fetch` to Reddit's rules: only https, only the hosts devvit.json names, and not for longer than
 * Reddit waits. A request it wouldn't make fails here the same way, rather than working until the app is uploaded.
 */
export function watchServerFetch(rules) {
    const allowed = new Set(rules.domains.map((domain) => domain.toLowerCase()));
    const reported = new Set();
    /** Refuses in Reddit's own words, with a note of the emulator's after them on what to change. */
    const refuse = (key, reddit, note) => {
        const text = `${reddit} (devvit-emu: ${note})`;
        if (!reported.has(key))
            rules.report(text);
        reported.add(key);
        throw new Error(text);
    };
    /** Refuses what Reddit would, in its words, and notes what it would let through with a word to say. */
    const judge = (url, host, method) => {
        // Reddit asks whether the site is one the app may fetch from before it asks how. All of it is in its words.
        if (REDDIT_ITSELF.has(host))
            refuse(host, `2 UNKNOWN: HTTP request to domain: ${host} is not allowed`, "Reddit doesn't let an app fetch from reddit.com. The Reddit API in @devvit/web/server is the way to it.");
        const asked = rules.enabled !== false && allowed.has(host);
        const open = under(host, OPEN_TO_ALL);
        if (!asked && !open && !under(host, REDDIT_MEDIA)) {
            const note = rules.enabled === false ? `This app hasn't asked to make requests. devvit.json needs "permissions": { "http": { "domains": ["${host}"] } }.` : `"${host}" isn't in devvit.json's permissions.http.domains.`;
            refuse(host, `7 PERMISSION_DENIED: HTTP request to domain: ${host} is not allowed`, note);
        }
        if (open && !asked && !reported.has(`${host}:open`)) {
            reported.add(`${host}:open`);
            rules.note(`The server fetched from ${host} without devvit.json asking for it. That works: it's on Reddit's list of sites open to every app. Reddit's documentation asks for it in permissions.http.domains all the same.`);
        }
        if (url.protocol !== "https:")
            refuse(`${host}:insecure`, `2 UNKNOWN: Fetch access is only allowed for https URLs: ${url.href}`, "Reddit only lets an app fetch https addresses.");
        if (!FETCH_METHODS.has(method) && !reported.has(`${host}:${method}`)) {
            reported.add(`${host}:${method}`);
            rules.report(`The server sent a ${method} request to ${host}. Reddit's documentation lists GET, POST, PUT, DELETE, OPTIONS and PATCH as the methods fetch supports.`);
        }
    };
    /** Sends it to the site, for no longer than Reddit waits. */
    const sendWithin = async (input, init, host, request) => {
        if (!Number.isFinite(rules.seconds))
            return nativeFetch(input, init);
        const deadline = AbortSignal.timeout(rules.seconds * 1000);
        const own = init?.signal ?? request?.signal;
        try {
            return await nativeFetch(input, { ...init, signal: own ? AbortSignal.any([own, deadline]) : deadline });
        }
        catch (error) {
            if (!deadline.aborted)
                throw error;
            const text = `HTTP request to domain: ${host} timed out with error: context deadline exceeded. Reddit ends a fetch after ${rules.seconds} seconds.`;
            rules.report(text);
            throw new TypeError(text);
        }
    };
    globalThis.fetch = (async (input, init) => {
        if (!appWork.getStore())
            return nativeFetch(input, init);
        const request = input instanceof NativeRequest ? input : undefined;
        let url;
        try {
            url = new URL(request ? request.url : String(input));
        }
        catch {
            // Not a URL fetch can use either; let it say so.
            return nativeFetch(input, init);
        }
        const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
        const answered = rules.answer(url, method, () => request ?? new Request(input, init));
        if (answered)
            return answered;
        const host = url.hostname.toLowerCase();
        const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
        // Reddit refuses these two, and the emulator doesn't: a service on this machine can stand in for a real one
        // while an app is being written. With no devvit.json to go on, there's no telling what Reddit would allow.
        const unjudged = local || rules.enabled === undefined;
        return sendFetch(rules.runs, rules.sites(), input, init, {
            check: unjudged ? undefined : () => judge(url, host, method),
            send: () => (unjudged ? nativeFetch(input, init) : sendWithin(input, init, host, request)),
        });
    });
    // What's said once is said once more after everything has been emptied, the log it was said in included.
    return { forget: () => reported.clear() };
}
