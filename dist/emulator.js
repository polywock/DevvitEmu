var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import inspector from "node:inspector";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { createActing } from "./acting.js";
import { CONFIG_KEYS, refuseUnknownKeys } from "./config.js";
import { clock, pageClockScript } from "./clock.js";
import { ownOrigin, refusal } from "./guard.js";
import { complain, counted, describe, paint, readBody, readBytes, say, sendJson } from "./io.js";
import { byteSize, DOCUMENTED, readable, REDDIT_LIMITS, resolveLimits } from "./limits.js";
import { declaredExperiments, externalEndpointsRefused, installApp, ownerIn, refusedInstall, lookOf, readAppConfig, refund as refundOrder, secretSettings, seenBy, sell, settingFields, settingNames, settingsAsHeld, settingValuesIn, worldsElsewhere } from "./installation.js";
import { clockMover, MEDIA_HOST, settingEnvName } from "./plugins/platform.js";
import { takeAnswer, triggerBody, triggersOf } from "./triggers.js";
import { productIcon } from "./plugins/payments.js";
import { createRedis } from "./plugins/redis.js";
import { beginRun, during, endRun, explain, hearConsole, keysUsed, looping, outside, runNow } from "./runs.js";
import { applyContext, bridgeContext, captureAppServer, contextHeaders, importCommonJsAsBundled, starExportsFromTheStart, installPlatform, requestMetadataOf, appWork, nativeFetch, parseViewerClaims, subredditOfToken, viewerClaims, viewerFromToken, watchServerFetch, } from "./runtime.js";
import { seedApi } from "./seed.js";
import { createShell, devOptionsOf } from "./shell.js";
import { readSnapshot, takeUp, withoutSecrets, writeSnapshot } from "./snapshot.js";
import { newReddit, redditState, resetReddit, STYLES_HOST, World } from "./world.js";
import { REDDIT_LATENCY, serviceLatency, waitFor } from "./latency.js";
import { warnIfUntested } from "./tested.js";
export { devvitTested, TESTED_DEVVIT } from "./tested.js";
const CONFIG_NAMES = ["devvit-emu.config.ts", "devvit-emu.config.mts", "devvit-emu.config.js", "devvit-emu.config.mjs"];
/**
 * Where the app's server starts. The TypeScript three are the only ones Devvit's own build accepts, in its order. The
 * same places are tried in JavaScript after them, for a project that builds its server some other way.
 */
const SERVER_FOLDERS = ["src/api", "src/server", "src"];
const SERVER_ENTRIES = ["index.ts", "index.js", "index.mjs"].flatMap((name) => SERVER_FOLDERS.map((folder) => `${folder}/${name}`));
/**
 * What a post's page may load and run: the content security policy Reddit sends with one, as read from a page on
 * Reddit (probe/src/client/page-cases.js). The page's own domain, Reddit's media, Google's fonts, and no script that
 * isn't a file of the page's own: none written into the page, and no text made into code.
 *
 * Where Reddit names the app's own hosts there's `'self'` here, and the nonce is for what the emulator and Vite put
 * in a page while it's being worked on, which a built page doesn't have.
 */
const pagePolicy = (nonce) => [
    "default-src 'self'",
    "form-action 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    "style-src 'self' fonts.googleapis.com 'unsafe-inline'",
    "font-src 'self' *.redditmedia.com *.redditstatic.com fonts.gstatic.com data: blob:",
    "frame-ancestors 'self' *.reddit.com http://localhost:* https://localhost:* http://127.0.0.1:* https://127.0.0.1:*",
    "connect-src 'self' *.redditmedia.com *.redditstatic.com *.redd.it https://error-tracking.reddit.com blob:",
    "img-src 'self' *.redditmedia.com *.redditstatic.com *.redd.it data: blob:",
    "media-src 'self' *.redditmedia.com *.redditstatic.com *.redd.it data: blob:",
    "worker-src 'self' data: blob:",
    "frame-src 'self' *.reddit.com",
    "report-uri /__emu/csp",
].join("; ");
/** What each part of that policy is about, for saying what a page asked for. */
const PAGE_KINDS = { connect: "data (fetch, XHR or a socket)", img: "an image", media: "audio or video", font: "a font", style: "a stylesheet", script: "a script", frame: "a frame", worker: "a worker", object: "a plug-in", form: "somewhere to send a form" };
async function portIsFree(port) {
    for (const host of ["127.0.0.1", "::1"]) {
        const free = await new Promise((resolve) => {
            const probe = net.createServer();
            probe.once("error", (error) => resolve(error.code !== "EADDRINUSE"));
            probe.once("listening", () => probe.close(() => resolve(true)));
            probe.listen(port, host);
        });
        if (!free)
            return false;
    }
    return true;
}
/** The first port from `wanted` where it and the one after are both free: the shell takes one, the pages the next. */
async function freePortPair(wanted) {
    for (let port = wanted; port < wanted + 200; port += 2) {
        if ((await portIsFree(port)) && (await portIsFree(port + 1)))
            return port;
    }
    throw new Error(`No free pair of ports from ${wanted}`);
}
/** Whether a process is running, which a process can ask of any other. */
function running(pid) {
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        return error.code === "EPERM";
    }
}
/**
 * Where Vite keeps what it prepares of the project's dependencies, for this emulator alone while it runs. Two at once
 * on one project, as a project's tests start them, would each make the other's prepared dependencies out of date, and
 * its page answer 504. So each running emulator holds one with a lock file naming its process, the first that's free,
 * and the next to run takes it up again, prepared. A lock whose process has gone was left by one that was killed.
 */
export function ownViteCache(root) {
    const kept = path.join(root, "node_modules", ".vite");
    fs.mkdirSync(kept, { recursive: true });
    const mine = String(process.pid);
    for (let n = 1; n <= 100; n++) {
        const dir = path.join(kept, n === 1 ? "devvit-emu" : `devvit-emu-${n}`);
        const lock = `${dir}.lock`;
        try {
            fs.writeFileSync(lock, mine, { flag: "wx" });
        }
        catch (error) {
            if (error.code !== "EEXIST")
                throw error;
            let holder;
            try {
                holder = fs.readFileSync(lock, "utf8");
            }
            catch {
                // Let go of in the moment since.
                n--;
                continue;
            }
            // Empty in the moment between its holder making it and writing in it.
            if (!holder || running(Number(holder)))
                continue;
            // Left by an emulator that's gone. Two finding it at once each move it aside to look at it, and only one
            // can, and what it moved is put back if it wasn't what was gone after all.
            const aside = `${lock}.${mine}`;
            try {
                fs.renameSync(lock, aside);
            }
            catch {
                n--;
                continue;
            }
            const moved = fs.readFileSync(aside, "utf8");
            if (moved !== holder) {
                try {
                    fs.linkSync(aside, lock);
                }
                catch {
                    // Taken in the moment since, so it's held.
                }
            }
            fs.rmSync(aside, { force: true });
            n--;
            continue;
        }
        const release = () => {
            try {
                if (fs.readFileSync(lock, "utf8") === mine)
                    fs.rmSync(lock);
            }
            catch {
                // Already gone.
            }
            process.off("exit", release);
        };
        process.once("exit", release);
        return { dir, release };
    }
    throw new Error(`Every Vite cache from 1 to 100 in ${kept} is held by an emulator that's running.`);
}
export async function startEmulator(options = {}) {
    const root = path.resolve(options.root ?? process.cwd());
    const devvitJsonPath = options.devvitJson ? path.resolve(options.devvitJson) : path.join(root, "devvit.json");
    if (!fs.existsSync(devvitJsonPath))
        throw new Error(options.devvitJson ? `No ${devvitJsonPath}.` : `No devvit.json in ${root}. Run devvit-emu from a Devvit Web project.`);
    const devvitJson = JSON.parse(fs.readFileSync(devvitJsonPath, "utf8"));
    const appName = String(devvitJson.name ?? "app");
    /** The snapshot taken up in place of seeding, where there is one: from where devvit-emu was run, as a path typed there is. */
    const snapshotFile = options.from ? path.resolve(options.from) : undefined;
    if (snapshotFile && !fs.existsSync(snapshotFile))
        throw new Error(`No snapshot at ${snapshotFile}.`);
    // Env files, as the app's settings and keys come from them. A later file wins over an earlier one, so
    // `.env.local`, which is a machine's own and kept out of git, wins over `.env`. What the environment already
    // has wins over them all, as it does with every tool that reads these files.
    const fromFiles = {};
    for (const file of [".env", ".env.local", ...(options.envFiles ?? [])]) {
        const full = path.resolve(root, file);
        if (fs.existsSync(full))
            Object.assign(fromFiles, parseEnv(fs.readFileSync(full, "utf8")));
    }
    for (const [name, value] of Object.entries(fromFiles))
        if (!(name in process.env))
            process.env[name] = value;
    // Everything of Devvit's and Vite's comes from the project's own node_modules, so versions always match the app's.
    const projectRequire = createRequire(path.join(root, "package.json"));
    const importFromProject = async (specifier) => import(__rewriteRelativeImportExtension(pathToFileURL(projectRequire.resolve(specifier)).href));
    let devvitVersion;
    try {
        devvitVersion = String(projectRequire("@devvit/web/package.json").version);
    }
    catch {
        throw new Error(`Couldn't find @devvit/web in ${root}. Install the project's dependencies first (npm install).`);
    }
    warnIfUntested(devvitVersion);
    // A project that builds with something else has no Vite of its own, and gets the emulator's.
    const vite = await importFromProject("vite").catch(() => import("vite"));
    // devvit.json, as Devvit reads it: defaults filled in, permissions worked out.
    const read = await readAppConfig(devvitJson, root, importFromProject);
    if (read.problem)
        complain("Couldn't parse devvit.json with the project's Devvit; carrying on with it as written.", read.problem);
    const appConfig = read.appConfig;
    for (const domain of (appConfig.permissions?.http?.domains ?? [])) {
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain))
            complain(`devvit.json asks to fetch "${domain}". Reddit takes exact hostnames only: no wildcards, protocols or paths.`);
    }
    const entrypointConfigs = (appConfig.post?.entrypoints ?? {});
    const asUserScopes = (appConfig.permissions?.reddit?.asUser ?? []);
    /** Who's looking, as the app sees them: nobody, with `hideUserFromContext`. */
    const asSeen = seenBy(appConfig);
    /** The variants the emulator config gives, for the experiments devvit.json names. Reddit resolves no others. */
    let toldOfExperiments = false;
    const experimentsNow = () => {
        const given = declaredExperiments(appConfig, config.experiments ?? {});
        const undeclared = Object.keys(config.experiments ?? {}).filter((name) => !(name in given));
        if (undeclared.length && !toldOfExperiments) {
            toldOfExperiments = true;
            complain(`The emulator config gives a variant for ${undeclared.map((name) => `"${name}"`).join(", ")}, which devvit.json doesn't name under featureConfig.experiments. Reddit resolves only the experiments named there, so neither the page nor the server is given one for ${undeclared.length > 1 ? "them" : "it"}.`);
        }
        return given;
    };
    const triggers = (devvitJson.triggers ?? {});
    const forms = (devvitJson.forms ?? {});
    const tasks = (appConfig.scheduler?.tasks ?? {});
    /** What the app sells, and where it's told of an order, if devvit.json has `payments`. */
    const selling = appConfig.payments;
    const products = selling?.products ?? [];
    // Each product's picture, read from the app's assets folder as Devvit's CLI reads it, and said once if the CLI
    // would refuse it.
    const assetsFolder = String(appConfig.media?.dir ?? devvitJson.media?.dir ?? "assets");
    const iconOf = (sku) => {
        const product = products.find((one) => one.sku === sku);
        return product && productIcon(root, assetsFolder, product).file;
    };
    for (const product of products) {
        const { wrong } = productIcon(root, assetsFolder, product);
        if (wrong)
            complain(wrong);
    }
    const menuItems = (appConfig.menu?.items ?? []);
    // devvit.json's settings as lists, a group's fields included, which is how Devvit's runtime reads them.
    const settingsIn = (scope) => settingFields(appConfig, scope);
    /**
     * What's been set from the shell's settings form, over the emulator config and the environment. The app's own
     * settings are the same wherever it's installed. A subreddit's are its installation's (`saved`, below).
     */
    const savedForTheApp = new Map();
    const subredditSettings = new Set(settingNames(appConfig, "subreddit"));
    const savedWith = (name) => (subredditSettings.has(name) ? at().saved : savedForTheApp);
    const settingNow = (field) => savedWith(field.name).has(field.name) ? savedWith(field.name).get(field.name) : (at().settings?.[field.name] ?? config.settings?.[field.name] ?? (process.env[settingEnvName(field.name)] || undefined));
    /** Keeps a setting's value from the shell's form, or with `undefined` forgets the one kept. */
    const saveSetting = (name, value) => void (value === undefined ? savedWith(name).delete(name) : savedWith(name).set(name, value));
    // Where the pages are. A Vite project keeps their sources in src/client, as Devvit's plugin expects. One that
    // builds another way has only what its build puts in `post.dir`, and those are served as they are.
    const sourceDir = path.join(root, "src/client");
    const postDir = path.resolve(root, String(appConfig.post?.dir ?? devvitJson.post?.dir ?? "public"));
    const holdsEntry = (dir) => Object.values(entrypointConfigs).some((entry) => fs.existsSync(path.join(dir, entry.entry)));
    const clientRoot = [sourceDir, postDir].find(holdsEntry) ?? (fs.existsSync(sourceDir) ? sourceDir : root);
    const builtPages = clientRoot === postDir && clientRoot !== sourceDir;
    const publicDir = [path.join(root, "public"), path.join(clientRoot, "public")].find((dir) => dir !== clientRoot && fs.existsSync(dir));
    let config = {};
    /** By the subreddit's name in small letters. Made once the emulator config has loaded, since that names them. */
    const installations = new Map();
    /** The first of them: where anything happens that isn't said to happen somewhere else. */
    let home;
    /**
     * The subreddits there are that the app isn't installed on, by name in small letters. Each is only a world: the
     * app reads it and nothing of the app's runs there. It's kept as an installation so a seed can be `here` in it.
     */
    const elsewhere = new Map();
    /**
     * Which subreddit is being acted in. Whatever the emulator does, it does in one of them: answering a page's
     * request, sending a trigger, running a task, doing what the shell asked. Each of those begins with `here.run`,
     * and everything that follows from it, however long after, is in the same subreddit. With one subreddit, as
     * most projects have, that's always `home`.
     */
    const here = new AsyncLocalStorage();
    const at = () => here.getStore() ?? home;
    /** The installation on a subreddit, by its name however it's capitalised. With no name, the first. */
    const installed = (name) => (name ? installations.get(name.toLowerCase()) : home);
    /** Something that is, each time it's used, whatever `current` gives then. */
    const always = (current) => new Proxy({}, {
        get(_, key) {
            const target = current();
            const value = Reflect.get(target, key, target);
            return typeof value === "function" ? value.bind(target) : value;
        },
        set: (_, key, value) => Reflect.set(current(), key, value),
        has: (_, key) => Reflect.has(current(), key),
    });
    // The world, scheduler and blob storage of whichever subreddit is being acted in.
    const world = always(() => at().world);
    const scheduler = always(() => at().scheduler);
    const blob = always(() => at().blob);
    /** What every subreddit has in common: see `Reddit`. */
    const reddit = newReddit();
    // Reddit's limits until the emulator config has loaded and had its say. One object, so what's made before then
    // reads the config's too.
    const limits = { ...REDDIT_LIMITS };
    const redis = createRedis(limits, { name: appName, global: () => config.granted?.globalRedis === true, written: () => void (home && world.changed("redis")), used: (scope, read, wrote, parts) => keysUsed(reddit.runs, scopeNamed(scope), read, wrote, parts) });
    /** Whose keys a Redis scope is, as it's said: Redis keeps a subreddit's by its id. */
    const scopeNamed = (scope) => [...installations.values()].find((one) => one.world.subreddit.id === scope)?.world.subreddit.name ?? scope;
    hearConsole();
    let phase = "starting";
    /** How long the app waits for what it asks, which the shell may change while it runs. The seed never waits. */
    let latency = 0;
    const waiting = () => latency > 0 && phase === "ready";
    let bootError;
    let shellPort = 0;
    let webviewPort = 0;
    let internalPort = 0;
    const shellOrigin = () => `http://localhost:${shellPort}`;
    const webviewOrigin = () => `http://localhost:${webviewPort}`;
    // The app's server
    let appServer;
    let serverError;
    let serverLoading = Promise.resolve();
    /** The built bundle that's being loaded as the app's server, or has been: a server made from inside it is the app's. */
    let builtBundle;
    captureAppServer((server) => {
        appServer = server;
    }, (stack) => builtBundle !== undefined && stack.includes(builtBundle));
    const noViewer = { user: undefined, post: undefined };
    const defaultUser = () => [...world.users.values()].find((user) => user.listed);
    /** Who the config says is on this Reddit, or the two there are when it doesn't say. */
    const configuredUsers = () => (config.users?.length ? config.users : [{ name: "dev_mod", moderator: true }, { name: "dev_user" }]);
    // Reddit kept the same copy of an app's server going through half a minute with nothing asked of it, when that
    // was measured, and promises nothing: it ends one that holds too much, and starts another whenever it likes. An
    // app that counts on what its server holds in memory works there until it doesn't. So here what the server holds
    // is dropped as soon as it has been idle a moment, and the server loaded afresh, which finds such an app out at
    // once. `keepServerMemory` in the config leaves it be.
    const IDLE_BEFORE_FORGETTING = 2000;
    let working = 0;
    let remembers = false;
    let forgetting;
    const began = () => {
        working++;
        remembers = true;
        clearTimeout(forgetting);
    };
    const ended = () => {
        working = Math.max(working - 1, 0);
        if (working > 0 || config.keepServerMemory || !remembers)
            return;
        clearTimeout(forgetting);
        // This is called as a request's answer closes, which is still part of that request and its run. Loading the
        // server again is neither: what the app says and asks as its modules load isn't the last request's doing.
        forgetting = outside(() => handling.exit(() => setTimeout(() => {
            // Not in the middle of seeding, which is one piece of work however long it pauses.
            if (working > 0 || phase !== "ready")
                return;
            remembers = false;
            void loadServer();
        }, IDLE_BEFORE_FORGETTING)));
        forgetting.unref();
    };
    /** What's been said once and needn't be said again for the same thing. */
    const saidOnce = new Set();
    const once = (key, kind, text) => {
        if (saidOnce.has(key))
            return;
        saidOnce.add(key);
        world.record(kind, text);
    };
    /** An answer in Reddit's own words: plain text with a line's end, which is how its gateway says no. */
    const sendWords = (res, status, words) => {
        res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "content-length": Buffer.byteLength(`${words}\n`), "x-content-type-options": "nosniff" });
        res.end(`${words}\n`);
    };
    /**
     * Hands a request to the app's server as `viewer`, the way Reddit's gateway would. `from` is who's asking: a
     * post's page, or the platform itself with a trigger, a task, a menu item or a form. Reddit treats the two
     * differently, and what's measured of each is in test/fixtures/on-reddit.
     */
    const dispatch = async (req, res, viewer, from = "platform", run = beginRun(reddit.runs, { subreddit: world.subreddit.name, kind: "request", name: `${req.method} ${(req.url ?? "/").split("?")[0]}` })) => {
        // Over when the answer is, whatever answers. One that's kept is something for the shell to show.
        const place = world;
        res.once("close", () => {
            // An answer that never got out, to a request that was dropped say, isn't one.
            const kept = endRun(reddit.runs, run, res.writableFinished ? res.statusCode : 0);
            // A trigger, a task and the rest are in the log when they're answered, which says so. A page's request
            // has no line of its own: it's said when it's over if it did something or failed, and otherwise shows
            // the next time anything does. A page may ask every second, and the log isn't read again for each.
            if (kept && run.kind === "request" && (run.lines > 0 || run.ok === false))
                place.changed("log");
            // Kept quiet, a request that failed is the one whose lines are wanted.
            if (kept && run.kind === "request" && run.ok === false && reddit.runs.quiet)
                complain(explain(reddit.runs, run.id, 1));
        });
        await serverLoading;
        if (!appServer) {
            sendJson(res, 503, { error: "The app's server isn't running", detail: serverError ?? "It never called createServer()." });
            return;
        }
        const context = contextHeaders(world, asSeen(viewer));
        applyContext(req, context);
        const what = `${req.method} ${(req.url ?? "/").split("?")[0]}`;
        const sent = Number(req.headers["content-length"] ?? 0);
        if (from === "page" && sent > limits.requestBody) {
            world.record("error", `${what} was sent ${readable(sent)}, and was refused before it reached the app, in the words Reddit refuses one in. Reddit's documentation says ${readable(REDDIT_LIMITS.requestBody)} for a request. What Reddit does is give a request's body only so long to arrive: on a fast connection 12.8 MB got through, and a slower one gets less through. "limits.requestBody" in the emulator config changes what's refused here.`);
            req.resume();
            return sendWords(res, 400, "failed to read request body");
        }
        // The time a page's request takes to reach the app on Reddit and come back, waited at once.
        if (from === "page" && waiting())
            await waitFor(REDDIT_LATENCY.request * latency);
        const real = { writeHead: res.writeHead.bind(res), end: res.end.bind(res) };
        let over = false;
        if (from === "page") {
            // Reddit hands the page an answer only when the app has finished it, and says how long it is. So nothing
            // the app writes goes anywhere until it ends the answer: an answer sent a piece at a time, or one that
            // never ends, as for server-sent events, doesn't reach the page as it's written.
            const pieces = [];
            let firstAt = 0;
            let claimed = false;
            const sentYet = Object.getOwnPropertyDescriptor(http.OutgoingMessage.prototype, "headersSent").get;
            Object.defineProperty(res, "headersSent", { configurable: true, get: () => claimed || sentYet.call(res) });
            const keep = (chunk, encoding) => {
                if (chunk === undefined || chunk === null || typeof chunk === "function")
                    return;
                const piece = typeof chunk === "string" ? Buffer.from(chunk, typeof encoding === "string" ? encoding : "utf8") : Buffer.from(chunk);
                if (!piece.length)
                    return;
                firstAt ||= Date.now();
                pieces.push(piece);
            };
            const thenTell = (args) => {
                const done = args.find((arg) => typeof arg === "function");
                if (done)
                    process.nextTick(done);
            };
            res.writeHead = ((status, ...rest) => {
                if (over)
                    return res;
                res.statusCode = status;
                if (typeof rest[0] === "string")
                    res.statusMessage = rest.shift();
                const given = rest[0];
                if (Array.isArray(given)) {
                    // A list of names and values, flat or in pairs, where a name may come more than once.
                    const flat = (Array.isArray(given[0]) ? given.flat() : given);
                    const named = new Map();
                    for (let i = 0; i + 1 < flat.length; i += 2)
                        named.set(String(flat[i]).toLowerCase(), [...(named.get(String(flat[i]).toLowerCase()) ?? []), String(flat[i + 1])]);
                    for (const [name, values] of named)
                        res.setHeader(name, values.length > 1 ? values : values[0]);
                }
                else if (given) {
                    for (const [name, value] of Object.entries(given))
                        if (value !== undefined)
                            res.setHeader(name, value);
                }
                claimed = true;
                return res;
            });
            res.flushHeaders = () => void (claimed = true);
            res.write = ((...args) => {
                if (over)
                    return false;
                claimed = true;
                keep(args[0], args[1]);
                thenTell(args);
                return true;
            });
            res.end = ((...args) => {
                if (over || res.writableEnded)
                    return res;
                over = true;
                keep(args[0], args[1]);
                const body = Buffer.concat(pieces);
                const spread = firstAt ? Date.now() - firstAt : 0;
                if (pieces.length > 1 && spread > 1000) {
                    once(`pieces ${what}`, "info", `${what} wrote its answer a piece at a time, over ${(spread / 1000).toFixed(1)} seconds. Reddit hands the page an answer only when it's whole, so none of it reached the page until the end, here as there.`);
                }
                if (body.length > limits.responseBody) {
                    world.record("error", `${what} answered with ${readable(body.length)}, over the ${readable(limits.responseBody)} that "limits.responseBody" in the emulator config allows. The page got nothing.`);
                    res.destroy();
                    return res;
                }
                if (body.length > DOCUMENTED.responseBody) {
                    once(`answered ${what}`, "info", `${what} answered with ${readable(body.length)}. Reddit sent that much on when it was measured, but its documentation says ${readable(DOCUMENTED.responseBody)} for an answer. An app's server has 512 MB there for everything it holds, an answer it's building included.`);
                }
                res.removeHeader("transfer-encoding");
                const bodiless = req.method === "HEAD" || res.statusCode === 204 || res.statusCode === 304;
                if (!bodiless)
                    res.setHeader("content-length", body.length);
                // Node writes the headers itself on the way out, with the status and headers the app left.
                res.writeHead = real.writeHead;
                real.end(bodiless ? undefined : body, args.find((arg) => typeof arg === "function"));
                return res;
            });
        }
        // Reddit gives a request half a minute, then answers whoever asked with a 500 in these words. So does the
        // emulator, unless a debugger is attached: someone stopped at a breakpoint shouldn't lose the request to it.
        const slow = Number.isFinite(limits.requestSeconds)
            ? setTimeout(() => {
                const debugging = inspector.url() !== undefined;
                world.record("error", `${what} has taken more than ${limits.requestSeconds} seconds. ${debugging ? "Reddit would have ended it there. With a debugger attached, the emulator lets it finish." : "Reddit ends a request there and answers with a 500, and so did the emulator."}`);
                if (debugging || res.destroyed || res.writableEnded)
                    return;
                // The app's code runs on, and what it answers when it's done goes nowhere.
                over = true;
                if (Object.getOwnPropertyDescriptor(http.OutgoingMessage.prototype, "headersSent").get.call(res))
                    return void res.destroy();
                const words = "failed to call devvit application: rpc error: code = Code(36) desc = DEADLINE_EXCEEDED\n";
                for (const name of res.getHeaderNames())
                    res.removeHeader(name);
                real.writeHead(500, { "content-type": "text/plain; charset=utf-8", "content-length": Buffer.byteLength(words) });
                real.end(words);
                res.writeHead = (() => res);
                res.setHeader = (() => res);
                res.write = (() => false);
                res.end = (() => res);
            }, limits.requestSeconds * 1000)
            : undefined;
        slow?.unref();
        began();
        res.once("close", () => {
            clearTimeout(slow);
            ended();
        });
        // What Devvit makes of the request's headers, kept for the calls the SDK makes with none of it.
        const metadata = Object.fromEntries(Object.entries(context).map(([name, value]) => [name, { values: [value] }]));
        appWork.run(true, () => handling.run(metadata, () => during(reddit.runs, run, () => appServer.emit("request", req, res))));
    };
    /** A loopback server for the emulator's own calls into the app: seeds, triggers, menus, forms and scheduled tasks. */
    const internalKey = randomUUID();
    const internalServer = http.createServer((req, res) => {
        // It says who a request is from, so only the emulator may use it: nothing else knows the key.
        if (req.headers["x-emu-key"] !== internalKey)
            return sendJson(res, 403, { error: "This port is for devvit-emu's own calls" });
        delete req.headers["x-emu-key"];
        let viewer = noViewer;
        const claims = req.headers["x-emu-viewer"];
        const where = installed(String(req.headers["x-emu-subreddit"] ?? "")) ?? home;
        // The run this is, which whoever called began, so as to know which it is when it's answered.
        const run = reddit.runs.byId.get(Number(req.headers["x-emu-run"]));
        delete req.headers["x-emu-viewer"];
        delete req.headers["x-emu-subreddit"];
        delete req.headers["x-emu-run"];
        here.run(where, () => {
            try {
                if (typeof claims === "string")
                    viewer = parseViewerClaims(world, claims);
            }
            catch {
                // Fall through as nobody.
            }
            void dispatch(req, res, viewer, "platform", run);
        });
    });
    /** Calls the app's server, as a run of its own, and says which run. */
    const calling = (viewer, urlPath, init, as) => {
        const run = beginRun(reddit.runs, { subreddit: world.subreddit.name, kind: as.kind, name: as.name ?? `${init.method ?? "GET"} ${urlPath.split("?")[0]}`, cause: as.cause, cron: as.cron });
        const headers = new Headers(init.headers);
        headers.set("x-emu-run", String(run.id));
        headers.set("x-emu-viewer", viewerClaims(viewer));
        // The call leaves this process and comes back, so which subreddit it's in goes with it.
        headers.set("x-emu-subreddit", world.subreddit.name);
        headers.set("x-emu-key", internalKey);
        const answer = nativeFetch(`http://127.0.0.1:${internalPort}${urlPath}`, { ...init, headers });
        // A call that never arrived has no answer to end at.
        answer.catch(() => endRun(reddit.runs, run, 0));
        return { run, answer };
    };
    const callApp = (viewer, urlPath, init = {}, as = { kind: "request" }) => calling(viewer, urlPath, init, as).answer;
    /**
     * Calls one of the platform-only endpoints, the ones behind triggers, tasks, menu items, forms and settings, and
     * gives back what it answered. Devvit's own bridge to an app's server is particular about these answers: nothing
     * at all, or a JSON object that says its type and its length. Anything else it refuses, an answer with a status
     * other than 2xx included, and whatever the app said is lost. The refusals here are the bridge's own, word for
     * word, and `text` is the refusal when there is one.
     */
    const callInternal = async (viewer, endpoint, body, as) => {
        const { run, answer } = calling(viewer, endpoint, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body ?? {}) }, { ...as, name: as.name ?? endpoint });
        const response = await answer;
        const taken = takeAnswer(endpoint, { status: response.status, statusText: response.statusText, type: response.headers.get("content-type"), length: response.headers.get("content-length"), text: await response.text() });
        // Whether the bridge took the answer, which a 200 it couldn't read isn't.
        run.ok = taken.ok;
        // A trigger's and a task's failing is said where they're sent. The rest, kept quiet, are said here.
        if (!taken.ok && reddit.runs.quiet && as.kind !== "trigger" && as.kind !== "task")
            complain(`${taken.text.slice(0, 400)}${behind(run)}`);
        return { ...taken, run };
    };
    /**
     * What led to a run that went wrong, for the terminal, where what the app said as it failed has just been
     * printed: the runs behind it, a few of them. Nothing, where it came of none.
     */
    const behind = (run) => {
        // Kept quiet, what the app said as it failed hasn't been printed, so the run is said whatever it came of.
        if (!reddit.runs.quiet && run.cause === undefined && !run.read.some((key) => key.by.length))
            return "";
        return `\n${paint(2, explain(reddit.runs, run.id, 4).replace(/^/gm, "    "))}`;
    };
    // External endpoints
    //
    // `server.externalEndpoints` in devvit.json are the app's endpoints for callers outside Reddit. On Reddit they're
    // at `https://<app>-<subreddit id>-external.devvit.net/external/…`, one host to each installation. Here they're on
    // the shell's port, at `/r/<subreddit>/external/…`, or at `/external/…` for the first subreddit. Which callers an
    // endpoint takes is its `scopes`, as Devvit's schema and @devvit/external-endpoints describe them: "install", the
    // default, takes a callback URL the app made with `getCallbackUrl`, once, and runs in the context it was made in.
    // "global" takes a long-lived token the developer manages, in an `Authorization` header, and runs as the app's own
    // account on the installation. Nothing here was asked of Reddit: not how long a callback URL lasts, which here is
    // until it's used, nor what Reddit answers a caller it turns away, which here says why in the emulator's words.
    /** Headers that are about one connection and not about what's sent over it, which nothing passes on. */
    const BETWEEN_HOPS = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authorization", "proxy-authenticate", "host", "content-length"]);
    const externalEndpoints = Object.entries((devvitJson.server?.externalEndpoints ?? {})).map(([name, one]) => ({
        name,
        path: new URL(one.endpoint, "http://emu").pathname,
        scopes: one.scopes ?? ["install"],
    }));
    /** Callback URLs the app has made and nobody has used yet, by their token. */
    const callbacks = new Map();
    const externalUrl = (installation) => `${shellOrigin()}/r/${installation.world.subreddit.name}/external/`;
    /** What the app's own `external` plugin answers: where its endpoints are, for itself or for somebody outside to call. */
    const externalPlugin = (installation) => ({
        async GetCallbackUrl(req, metadata) {
            if (!config.granted?.externalEndpoints)
                throw externalEndpointsRefused();
            const endpoint = externalEndpoints.find((one) => one.name === req.entry);
            if (!endpoint)
                throw new Error(`devvit-emu: devvit.json has no external endpoint "${req.entry}" under server.externalEndpoints. It has ${externalEndpoints.map((one) => `"${one.name}"`).join(", ") || "none"}.`);
            if (!endpoint.scopes.includes("install"))
                throw new Error(`devvit-emu: the external endpoint "${endpoint.name}" takes only managed tokens. A callback URL needs "install" in its scopes.`);
            const token = `devvit_at_emu${randomUUID().replaceAll("-", "")}`;
            const viewer = viewerFromToken(installation.world, metadata?.["devvit-context"]?.values?.[0]) ?? { user: installation.world.appUser, post: undefined };
            callbacks.set(token, { endpoint: endpoint.name, installation, viewer });
            return { callbackUrl: `${externalUrl(installation).slice(0, -"/external/".length)}${endpoint.path}?externalToken=${token}` };
        },
        async GetExternalUrl(req) {
            if (!config.granted?.externalEndpoints)
                throw externalEndpointsRefused();
            if (req.appSlug !== appName)
                throw new Error(`devvit-emu: the only app here is ${appName}, and this asked for ${req.appSlug}.`);
            const there = [...installations.values()].find((one) => one.world.subreddit.id === req.locationId);
            if (!there)
                throw new Error(`devvit-emu: ${appName} isn't installed on ${req.locationId}. It's on ${[...installations.values()].map((one) => `r/${one.world.subreddit.name} (${one.world.subreddit.id})`).join(", ")}.`);
            return { externalUrl: externalUrl(there) };
        },
    });
    /**
     * A request from outside Reddit to one of the app's external endpoints, answered with what the app answered, as it
     * answered it. `subreddit` is which installation's, the first if none.
     */
    const callExternal = async (asked) => {
        const refuse = (status, error) => Response.json({ error: `devvit-emu: ${error}` }, { status });
        // What Reddit answers a caller then wasn't asked.
        if (!config.granted?.externalEndpoints)
            return refuse(403, `Reddit hasn't enabled external endpoints for ${appName}. If it has, say so in the config with "granted: { externalEndpoints: true }".`);
        const installation = installed(asked.subreddit);
        if (!installation)
            return refuse(404, `${appName} isn't installed on r/${asked.subreddit}.`);
        const url = new URL(asked.path, "http://emu");
        const endpoint = externalEndpoints.find((one) => one.path === url.pathname);
        if (!endpoint)
            return refuse(404, `devvit.json has no external endpoint at ${url.pathname}. It has ${externalEndpoints.map((one) => one.path).join(", ") || "none"}, under server.externalEndpoints.`);
        const token = url.searchParams.get("externalToken");
        let viewer;
        if (token) {
            const callback = callbacks.get(token);
            if (!callback || callback.endpoint !== endpoint.name || callback.installation !== installation)
                return refuse(401, `that callback URL isn't one the app made for ${endpoint.path} on r/${installation.world.subreddit.name}, or it's been used. Each is good once.`);
            callbacks.delete(token);
            url.searchParams.delete("externalToken");
            viewer = callback.viewer;
        }
        else {
            if (!endpoint.scopes.includes("global"))
                return refuse(401, `${endpoint.path} takes only callback URLs the app made with getCallbackUrl. Add "global" to its scopes in devvit.json for callers with a managed token.`);
            if (!/^bearer\s+\S/i.test(asked.headers.get("authorization") ?? ""))
                return refuse(401, `${endpoint.path} needs the app's token, as "Authorization: Bearer <token>". Any token is taken here.`);
            viewer = { user: installation.world.appUser, post: undefined };
        }
        // Whatever the caller sent goes on to the app: a webhook's signature is a header of its own. What's the
        // connection's and not the request's doesn't, nor the token, which Reddit reads and keeps.
        const headers = new Headers();
        for (const [name, value] of asked.headers)
            if (!BETWEEN_HOPS.has(name) && name !== "authorization")
                headers.set(name, value);
        const { run, answer } = here.run(installation, () => calling(viewer, `${url.pathname}${url.search}`, { method: asked.method, headers, ...(asked.body === undefined || asked.method === "GET" || asked.method === "HEAD" ? {} : { body: asked.body }) }, { kind: "external" }));
        const response = await answer;
        installation.world.record(response.ok ? "info" : "error", `External ${asked.method} ${url.pathname} → ${response.status}`, undefined, run);
        return response;
    };
    /** The shell's port hands a request for `/external/…` or `/r/<subreddit>/external/…` here. */
    const answerExternal = async (req, res, url) => {
        const [, subreddit, path] = /^(?:\/r\/([^/]+))?(\/external\/.*)$/.exec(url.pathname) ?? [];
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers))
            if (typeof value === "string")
                headers.set(name, value);
        const method = req.method ?? "GET";
        // The body as it came, byte for byte: a signature is made of the bytes.
        const response = await callExternal({ subreddit, path: `${path}${url.search}`, method, headers, body: method === "GET" || method === "HEAD" ? undefined : await readBytes(req) });
        const answered = Buffer.from(await response.arrayBuffer());
        const said = {};
        for (const [name, value] of response.headers)
            if (!BETWEEN_HOPS.has(name) && name !== "content-encoding")
                said[name] = value;
        res.writeHead(response.status, { "content-type": "application/octet-stream", ...said, "content-length": answered.length });
        res.end(answered);
    };
    // Payments
    //
    // A page asks to buy something, Reddit shows its sheet, and when the buyer agrees Reddit posts the order to the
    // app's `fulfillOrder`. This is as Reddit did it when somebody bought from the probe in a playtest (the `payments`
    // record): the order is paid when the app hears of it, the request is the buyer's and is for no post, an order
    // the app turns away or fails at is put back, and the page is told as little as Reddit told it. What's made of
    // the app's answer is `newPaymentsProcessor` in @devvit/build-pack: no answer at all is a yes, and so is
    // `success: true`. Anything else is a no, an empty `{}` included.
    const SUCCESS = 1;
    const FAILED = 2;
    const buy = async (viewer, asked) => {
        const order = { id: asked.id ?? randomUUID(), skus: asked.skus, metadata: asked.metadata ?? {} };
        // Why goes in the log. The page is told what Reddit tells it, which may be nothing: `errorMessage`.
        const failed = (why, errorMessage, orderId) => {
            world.record("error", `A purchase of ${asked.skus.join(", ") || "nothing"} didn't go through`, why);
            return { told: { status: FAILED, order, ...(errorMessage === undefined ? {} : { errorMessage }) }, ...(orderId ? { orderId } : {}) };
        };
        // What Reddit says to these wasn't asked, so the page is told why in the emulator's own words.
        const refused = (why) => failed(why, why);
        if (!selling)
            return refused('devvit-emu: this app sells nothing. Add "payments" to devvit.json, with its products and a fulfillOrder endpoint.');
        if (!viewer.user)
            return refused("Nobody is logged in to buy it. On Reddit a visitor is asked to log in first.");
        if (!asked.skus.length)
            return refused("No products in order");
        // Asked for two things at once, Reddit's sheet offered the first, sold it, and said nothing of the second.
        if (asked.skus.length > 1)
            world.record("error", `A page asked to buy ${asked.skus.join(", ")} at once, and Reddit sells only the first`, `Only ${asked.skus[0]} is in the order. Ask for one thing at a time.`);
        const product = products.find((one) => one.sku === asked.skus[0]);
        // Reddit's sheet says "Server error" to this, and the page hears only that the sheet was closed. That's the
        // shell's to do, which doesn't ask for what isn't sold. This is for whatever else does.
        if (!product)
            return refused(`devvit.json has no product with the sku "${asked.skus[0]}". It has ${products.map((one) => one.sku).join(", ") || "none"}.`);
        // The buyer's request, and for no post: the app isn't told where its page was.
        const { fulfillOrder } = selling.endpoints;
        const sold = await sell(at().world, product, viewer.user, order.metadata, (sent) => callInternal({ user: viewer.user, post: undefined }, fulfillOrder, sent, { kind: "payment" }));
        const made = sold.order;
        // An endpoint that fails leaves the page with no word of why.
        if (sold.failed)
            return failed(sold.failed, undefined, made.id);
        if (sold.delivered) {
            world.record("info", `u/${viewer.user.name} bought ${product.displayName} for ${product.price} gold`, { order: made.id, sku: product.sku, metadata: made.metadata });
            return { told: { status: SUCCESS, orderId: made.id, order }, orderId: made.id };
        }
        // The page is told the app's reason, and where it gave none, an empty one.
        return failed(sold.reason ?? `The app's ${fulfillOrder} answered without "success": true, which Reddit takes for a no. An order the app has delivered is answered with { "success": true }, or with nothing.`, sold.reason ?? "", made.id);
    };
    const purchase = async (...asked) => (await buy(...asked)).told;
    /** Gives the money back for an order, and tells the app, if it has somewhere to be told. */
    const refund = async (orderId) => {
        const refundOrderAt = selling?.endpoints.refundOrder;
        const told = await refundOrder(at().world, orderId, refundOrderAt ? (sent, buyer) => callInternal({ user: buyer, post: undefined }, refundOrderAt, sent, { kind: "payment" }) : undefined);
        world.record(told && !told.ok ? "error" : "info", `Order ${orderId} was refunded${told ? "" : ", and the app has no refundOrder endpoint to be told at"}`, told && !told.ok ? told.text : (told?.data ?? undefined));
    };
    // Triggers and scheduled tasks
    /** Triggers run one at a time, in the order things happened. */
    let triggerChain = Promise.resolve();
    /** Sends a trigger once those before it have been, and gives back what the app answered, or nothing if devvit.json has no endpoint for it. */
    const sendTrigger = (name, payload) => {
        const endpoint = triggers[name];
        if (!endpoint)
            return triggerChain.then(() => undefined);
        // What the app did, in a run of its server, is what this trigger came of: the post it made, the flair it set.
        const doing = runNow(reddit.runs);
        const cause = doing?.id;
        const stopped = looping(reddit.runs, cause, name);
        if (stopped) {
            world.record("error", `${name} isn't sent: the app keeps setting it off by answering it`, stopped, doing);
            complain(stopped.split("\n\n")[0]);
            return Promise.reject(new Error(stopped));
        }
        const send = async () => {
            try {
                const result = await callInternal(noViewer, endpoint, triggerBody(name, at().triggers.subredditV2(), payload()), { kind: "trigger", name, cause });
                world.record(result.ok ? "trigger" : "error", `${name} → ${result.status}`, result.data ?? result.text, result.run);
                if (!result.ok)
                    complain(`Trigger ${name}: ${result.text.slice(0, 400)}${behind(result.run)}`);
                return result;
            }
            catch (error) {
                world.record("error", `${name} failed`, describe(error));
                throw error;
            }
        };
        // Sending it is the emulator's own work, and no part of the run it came of.
        const sent = triggerChain.then(() => outside(send));
        triggerChain = sent.then(() => { }, () => { });
        return sent;
    };
    /** Waits for every trigger to be answered, and for those that sets off in turn, as a trigger's handler may. */
    const triggersAnswered = async () => {
        let last;
        do {
            last = triggerChain;
            await last;
        } while (last !== triggerChain);
    };
    /** Sends a trigger as what happened sets one off: whatever comes of it is in the log, and it's done when those before it are. */
    const fireTrigger = (name, payload) => {
        sendTrigger(name, payload).catch(() => { });
        return triggerChain;
    };
    /** Sends one of devvit.json's triggers by hand, about what's given, and answers with what the app answered. */
    const triggerByHand = async (name, about) => {
        if (!triggers[name])
            throw new Error(`devvit.json has no trigger ${name}. It has ${Object.keys(triggers).join(", ") || "none"}.`);
        // Worked out now, so that having nothing to send it about is said to whoever asked.
        const payload = at().triggers.handSent(name, about.by, about.post, about.comment);
        const result = (await sendTrigger(name, () => payload));
        if (!result.ok)
            throw new Error(`${name}: ${result.text}`);
        return result.data;
    };
    /** Runs a task now. `job` is the job that came due, where one did, which says who queued it and on what schedule. */
    const runTask = async (name, data, job) => {
        const task = tasks[name];
        // Reddit takes a job for any name, and only says there's no such task when the job comes due. In its words.
        if (!task)
            throw new Error(`Job ${name} not found (devvit-emu: devvit.json has no scheduler task by that name.)`);
        const result = await callInternal(noViewer, task.endpoint, { name, data: data ?? task.data }, { kind: "task", name, cause: job?.by, cron: job?.cron });
        world.record(result.ok ? "task" : "error", `Task ${name} → ${result.status}`, result.data ?? (result.text || undefined), result.run);
        if (!result.ok)
            complain(`Task ${name}: ${result.text.slice(0, 400)}${behind(result.run)}`);
        return result;
    };
    // The platform, as the app's server sees it
    /** Installs the app on a subreddit: makes the subreddit, and everything that's the installation's own. */
    const install = (subreddit) => {
        const made = new World({ appName, subreddit: subreddit.name, type: subreddit.type ?? config.subredditType, reddit, look: lookOf(subreddit, root, subreddit.name) });
        const installation = { world: made, saved: new Map(), settings: subreddit.settings, moderators: subreddit.moderators };
        // What follows from something happening in a subreddit happens in that subreddit: a trigger sent because a
        // post was made there goes to its installation, whoever made the post and from wherever.
        const emit = made.emit.bind(made);
        made.emit = (...args) => here.run(installation, () => emit(...args));
        Object.assign(installation, installApp(made, {
            appConfig,
            limits,
            redis,
            products,
            settings: {
                global: settingNames(appConfig, "global"),
                subreddit: [...subredditSettings],
                // The emulator config's, then this subreddit's own there, then what's been saved from the shell's form.
                configured: () => ({ ...config.settings, ...installation.settings, ...Object.fromEntries(savedForTheApp), ...Object.fromEntries(installation.saved) }),
                env: true,
            },
            runTask: (name, data, job) => here.run(installation, () => runTask(name, data, job)),
            experiments: experimentsNow,
            approved: () => config.approved === true,
            granted: () => config.granted ?? {},
            owner: () => ownerIn(made, configuredUsers()),
        }));
        installation.services.ExternalEndpoints = externalPlugin(installation);
        installations.set(subreddit.name.toLowerCase(), installation);
        home ??= installation;
        installation.triggers = triggersOf(made, appName, () => [...made.users.values()].find((user) => user.listed));
        installation.triggers.wire((name, payload) => void fireTrigger(name, payload));
        made.on("change", shell.changed);
        made.on("realtime", shell.realtime);
        return installation;
    };
    // Devvit's server isn't loaded yet. Once it is, this reads the metadata of the request it's handling.
    let requestMetadata = () => undefined;
    /**
     * The metadata of the request the app's server is handling, as the emulator sent it. A built bundle has a copy of
     * the SDK of its own inside it, whose `context` the project's copy can't read, so this is what's known of the
     * request there.
     */
    const handling = new AsyncLocalStorage();
    installPlatform({
        // The subreddit's own, for whichever one the app's code is running for.
        services: () => at().services,
        latency: (service) => (waiting() ? serviceLatency(service) * latency : 0),
        metadata: () => requestMetadata() ?? handling.getStore(),
        appConfig: () => appConfig,
        asUserScopes: () => asUserScopes,
        settings: () => ({ app: settingsAsHeld(appConfig, "global"), installation: settingsAsHeld(appConfig, "subreddit") }),
    });
    /** An emulated upload, by the file name in its address. */
    /** A picture by its name, whichever subreddit it was uploaded on: its address doesn't say. */
    const mediaNamed = (name) => {
        const id = name.replace(/\.[a-z0-9]+$/i, "");
        for (const { world: one } of installations.values())
            if (one.media.has(id))
                return one.media.get(id);
        return undefined;
    };
    const fetchRules = watchServerFetch({
        sites: () => config.sites,
        runs: reddit.runs,
        enabled: appConfig.permissions?.http?.enable,
        domains: (appConfig.permissions?.http?.domains ?? []),
        get seconds() {
            return limits.fetchSeconds;
        },
        // Reddit's media host doesn't have the pictures uploaded here, and its bucket not the objects; the emulator does.
        answer(url, method, request) {
            if (blob.owns(url))
                return blob.answer(request());
            const named = url.hostname === MEDIA_HOST ? url.pathname.slice(1) : url.hostname === STYLES_HOST ? /_(emu[0-9a-z]+\.\w+)$/.exec(url.pathname)?.[1] : undefined;
            const item = named ? mediaNamed(named) : undefined;
            if (!item?.bytes)
                return undefined;
            return new Response(method === "HEAD" ? null : new Uint8Array(item.bytes), { headers: { "content-type": item.contentType, "content-length": String(item.bytes.length) } });
        },
        report(text) {
            complain(text);
            world.record("error", text);
        },
        note: (text) => world.record("info", text),
    });
    // Vite: serves the post's pages with hot reload, and runs the app's server code
    const loaded = await vite.loadConfigFromFile({ command: "serve", mode: "development" }, undefined, root);
    const userConfig = (loaded?.config ?? {});
    // Devvit's own plugin only knows how to build, and refuses to serve.
    const userPlugins = (userConfig.plugins ?? []).flat(Infinity).filter((plugin) => plugin && plugin.name !== "devvit");
    const pageScriptPath = (() => {
        try {
            return projectRequire.resolve("@devvit/web-view-scripts/scripts/devvit.v1.min.js");
        }
        catch {
            return undefined;
        }
    })();
    if (!pageScriptPath)
        complain("Couldn't find @devvit/web-view-scripts in the project, so pages won't get a Devvit context.");
    const entrypointUrls = () => Object.fromEntries(Object.entries(entrypointConfigs).map(([name, entry]) => [name, `${webviewOrigin()}/${entry.entry.replace(/^\//, "")}`]));
    /** Works out who a page is for from what the shell (or a bare URL) asked for. */
    const viewerFor = (query) => {
        const wantedUser = query.get("user");
        // "none" is a logged-out visitor. Anyone unknown, or nobody named, is the default viewer.
        const user = wantedUser === "none" ? undefined : ((wantedUser ? (world.userById(wantedUser) ?? world.userByName(wantedUser)) : undefined) ?? defaultUser());
        return { user, post: world.findPost(query.get("post") ?? undefined) };
    };
    const bridgeFor = (query) => {
        const viewer = viewerFor(query);
        // A page opened on its own, outside the shell, still needs a post to be about.
        if (!viewer.post && query.get("standalone"))
            viewer.post = world.feed().find((post) => post.kind === "custom");
        const mode = query.get("mode") === "expanded" ? "expanded" : "inline";
        // A promoted post is shown as an ad only for an app that says it's one.
        const ad = appConfig.ad === true;
        if (viewer.post?.adPayload && !ad)
            once("not an ad", "error", `"${viewer.post.title}" is promoted, but devvit.json doesn't say "ad": true, so Reddit wouldn't show the app as an ad, and its page isn't given the ad's payload.`);
        // Which of Reddit's apps the shell is being, where it's being one: its pages are told so, as the apps tell theirs.
        const client = { android: "ANDROID", ios: "IOS" }[query.get("client")];
        const context = bridgeContext(world, asSeen(viewer), { mode, entrypoints: entrypointUrls(), asUserScopes, share: query.get("share") ?? undefined, experiments: experimentsNow(), ad, client });
        // Where the shell has pages fresh or stacked, as Reddit's apps do, a frame has a sessionStorage that isn't the
        // tab's, and this is its name: a new one for every loading of a page, so each starts empty.
        const emuSession = /^[\w-]{1,64}$/.test(query.get("session") ?? "") ? query.get("session") : undefined;
        return { viewer, context: { ...context, emuRun: world.runId, emuClock: clock.offset, emuSession } };
    };
    const serveMedia = (res, name) => {
        const item = mediaNamed(name);
        if (!item)
            return sendJson(res, 404, { error: "No such media" });
        if (!item.bytes) {
            res.writeHead(302, { location: item.source });
            return res.end();
        }
        res.writeHead(200, { "content-type": item.contentType, "cache-control": "public, max-age=3600" });
        res.end(item.bytes);
    };
    /**
     * Runs first in every page. Empties the page's storage when the emulated Reddit is a new one, then makes sure
     * there's a bridge context for Devvit's script to read: the shell passes one in the frame's name, and a page opened
     * by its bare URL asks the emulator for a default.
     */
    /** A subreddit's picture of the emulator's keeping, at its address on Reddit's styles host, query and all. */
    const STYLES_PICTURE = String.raw `https://styles\.redditmedia\.com/[^/"'\s]+/styles/[A-Za-z]+_(emu[0-9a-z]+\.[a-z0-9]+)(\?[^"'\s)]*)?`;
    const bootstrapScript = () => `(function () {
	${config.freshStorage === false
        ? ""
        : `try {
		if (localStorage.getItem("__devvit_emu_run") !== ${JSON.stringify(world.runId)}) {
			localStorage.clear()
			sessionStorage.clear()
			localStorage.setItem("__devvit_emu_run", ${JSON.stringify(world.runId)})
		}
	} catch (e) {}`}
	// Reddit's apps show a page in a web view of its own, where a new page starts with an empty sessionStorage. A
	// browser shares one among every frame in a tab. So where the shell does as the apps do, a frame keeps its own
	// under a name the shell gave it, which no other loading has.
	try {
		var session = JSON.parse(window.name || "{}").emuSession
		if (session) {
			var real = window.sessionStorage
			var mine = "__devvit_emu_session:" + session + ":"
			var names = function () {
				var found = []
				for (var i = 0; i < real.length; i++) if (real.key(i).indexOf(mine) === 0) found.push(real.key(i).slice(mine.length))
				return found
			}
			var storage = {
				getItem: function (key) { return real.getItem(mine + key) },
				setItem: function (key, value) { real.setItem(mine + key, String(value)) },
				removeItem: function (key) { real.removeItem(mine + key) },
				clear: function () { names().forEach(function (key) { real.removeItem(mine + key) }) },
				key: function (index) { var key = names()[index]; return key === undefined ? null : key },
			}
			var held = function (key) { return typeof key === "string" ? real.getItem(mine + key) : null }
			var ownSession = new Proxy(storage, {
				get: function (target, key) { return key === "length" ? names().length : key in target ? target[key] : held(key) === null ? undefined : held(key) },
				set: function (target, key, value) { real.setItem(mine + String(key), String(value)); return true },
				deleteProperty: function (target, key) { real.removeItem(mine + String(key)); return true },
				has: function (target, key) { return key in target || held(key) !== null },
				ownKeys: function () { return names() },
				getOwnPropertyDescriptor: function (target, key) { return held(key) === null ? undefined : { value: held(key), writable: true, enumerable: true, configurable: true } },
			})
			Object.defineProperty(window, "sessionStorage", { configurable: true, get: function () { return ownSession } })
		}
	} catch (e) {}
	// The page's clock follows the emulator's, for when that's been moved on.
	${pageClockScript}
	// Pictures uploaded here have addresses on Reddit's media host, which doesn't have them. Point the page at the
	// emulator's copy wherever it's about to load one: an element's src, a style, fetch, or markup added later.
	// A subreddit's own pictures are at addresses on Reddit's styles host, with a query: the same, by their id.
	var REAL = ${JSON.stringify(`https://${MEDIA_HOST}/emu`)}
	var LOCAL = "/__emu/media/emu"
	var STYLES = new RegExp(${JSON.stringify(STYLES_PICTURE)}, "g")
	var fix = function (value) {
		if (typeof value !== "string") return value
		if (value.indexOf(REAL) !== -1) value = value.split(REAL).join(LOCAL)
		return value.indexOf("styles.redditmedia.com") !== -1 ? value.replace(STYLES, "/__emu/media/$1") : value
	}
	var patchSetter = function (proto, name) {
		var found = Object.getOwnPropertyDescriptor(proto, name)
		if (!found || !found.set) return
		Object.defineProperty(proto, name, {
			configurable: true,
			enumerable: found.enumerable,
			get: found.get,
			set: function (value) {
				found.set.call(this, fix(value))
			},
		})
	}
	patchSetter(HTMLImageElement.prototype, "src")
	patchSetter(HTMLImageElement.prototype, "srcset")
	patchSetter(HTMLSourceElement.prototype, "src")
	patchSetter(HTMLSourceElement.prototype, "srcset")
	patchSetter(HTMLMediaElement.prototype, "src")
	patchSetter(HTMLVideoElement.prototype, "poster")
	patchSetter(CSSStyleDeclaration.prototype, "cssText")
	;["background", "backgroundImage", "maskImage", "webkitMaskImage", "borderImage", "borderImageSource", "listStyleImage", "content"].forEach(function (name) {
		patchSetter(CSSStyleDeclaration.prototype, name)
	})
	var setProperty = CSSStyleDeclaration.prototype.setProperty
	CSSStyleDeclaration.prototype.setProperty = function (name, value, priority) {
		return setProperty.call(this, name, fix(value), priority)
	}
	var setAttribute = Element.prototype.setAttribute
	Element.prototype.setAttribute = function (name, value) {
		return setAttribute.call(this, name, fix(value))
	}
	var realFetch = window.fetch
	window.fetch = function (input, init) {
		if (typeof input === "string" || input instanceof URL) return realFetch.call(this, fix(String(input)), init)
		if (input instanceof Request && input.url.indexOf(REAL) === 0) return realFetch.call(this, new Request(fix(input.url), input), init)
		return realFetch.call(this, input, init)
	}
	var open = XMLHttpRequest.prototype.open
	XMLHttpRequest.prototype.open = function (method, url) {
		arguments[1] = fix(String(url))
		return open.apply(this, arguments)
	}
	// Markup that arrives as a string (innerHTML and the like) skips all of the above.
	new MutationObserver(function (changes) {
		changes.forEach(function (change) {
			var nodes = change.type === "attributes" ? [change.target] : Array.prototype.slice.call(change.addedNodes)
			nodes.forEach(function (node) {
				if (node.nodeType !== 1) return
				;[node].concat(Array.prototype.slice.call(node.querySelectorAll("[src],[srcset],[poster],[style]"))).forEach(function (element) {
					;["src", "srcset", "poster", "style"].forEach(function (name) {
						var value = element.getAttribute(name)
						if (value && value.indexOf(REAL) !== -1) setAttribute.call(element, name, fix(value))
					})
				})
			})
		})
	}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcset", "poster", "style"] })
	// The project's own options and actions, from its config, for \`devvit-emu/dev\` in the page to read and hear. What
	// each is set to is the shell's to say: in the frame's name as the page loads, so that the first read is right, and
	// after that as it's changed. A page with no shell around it has what each starts as.
	;(function () {
		var OPTIONS = ${JSON.stringify(Object.fromEntries(devOptionsOf(config).map((one) => [one.name, one])))}
		var has = function (name) { return Object.prototype.hasOwnProperty.call(OPTIONS, name) }
		var chosen = {}
		try { chosen = JSON.parse(window.name).emuDevOptions || {} } catch (e) {}
		var read = function (name) {
			var one = OPTIONS[name]
			var value = chosen[name]
			var fits = one.type !== "select" ? typeof value === one.type : one.options.some(function (option) { return option.value === value })
			return fits ? value : one.defaultValue
		}
		var said = {}
		var known = function (name, action) {
			if (has(name) && (OPTIONS[name].type === "action") === action) return true
			var what = action ? "action" : "option"
			if (!said[what + name]) {
				var names = Object.keys(OPTIONS).filter(function (one) { return (OPTIONS[one].type === "action") === action })
				console.error("devvit-emu: there's no dev " + what + ' "' + name + '". ' + (names.length ? "The config's devOptions has " + names.join(", ") + "." : "The config's devOptions has none."))
			}
			said[what + name] = true
			return false
		}
		var listeners = { option: [], action: [] }
		var listen = function (kind, name, fn) {
			var one = { name: name, fn: fn }
			listeners[kind].push(one)
			if (kind === "action") tell()
			return function () {
				var at = listeners[kind].indexOf(one)
				if (at === -1) return
				listeners[kind].splice(at, 1)
				if (kind === "action") tell()
			}
		}
		// One of the app's own failing is the app's, and no reason the others shouldn't hear.
		var each = function (kind, name, value) {
			listeners[kind].slice().forEach(function (one) {
				if (one.name !== name) return
				try { one.fn(value) } catch (error) { reportError(error) }
			})
		}
		// Which actions something here is listening for, so the shell knows which buttons there's any use in pressing.
		// Said a moment later, once whatever is being drawn has finished coming and going.
		var told
		var telling = false
		var tell = function () {
			if (telling || window.parent === window) return
			telling = true
			setTimeout(function () {
				telling = false
				var names = listeners.action.map(function (one) { return one.name }).filter(function (name, at, all) { return all.indexOf(name) === at }).sort()
				if (told === names.join("\\n")) return
				told = names.join("\\n")
				parent.postMessage({ type: "devvit-emu-dev", listening: names }, "*")
			})
		}
		window[Symbol.for("devvit-emu.dev")] = {
			option: function (name) { return known(name, false) ? read(name) : undefined },
			onOption: function (name, fn) { return known(name, false) ? listen("option", name, fn) : function () {} },
			onAction: function (name, fn) { return known(name, true) ? listen("action", name, fn) : function () {} },
		}
		if (window.parent === window || !Object.keys(OPTIONS).length) return
		addEventListener("message", function (event) {
			var data = event.source === parent && event.data
			if (!data) return
			if (data.type === "devvit-emu-dev-action" && has(data.name)) each("action", data.name)
			if (data.type !== "devvit-emu-dev-options") return
			var names = Object.keys(OPTIONS).filter(function (name) { return OPTIONS[name].type !== "action" })
			var before = names.map(read)
			chosen = data.values || {}
			// In its name too, for when the page is loaded again where it is.
			try {
				var context = JSON.parse(window.name)
				context.emuDevOptions = chosen
				window.name = JSON.stringify(context)
			} catch (e) {}
			names.forEach(function (name, at) { if (read(name) !== before[at]) each("option", name, read(name)) })
		})
		// Said as soon as there's a page, and answered with what's chosen now: it may have changed while this loaded.
		tell()
	})()
	// In the feed a scroll is the feed's. A page can keep one, as it can on Reddit, and Reddit's review turns down an
	// app whose post does. Whether the feed moved is the shell's to see, so the page only says that a person scrolled
	// over it, and which way, while it's in the feed. Nothing is stopped or changed.
	if (window.parent !== window)
		(function () {
			var inline = true
			try {
				inline = JSON.parse(window.name).viewMode !== 2
			} catch (e) {}
			addEventListener("message", function (event) {
				var said = event.data && event.data.type === "devvit-message" && event.data.data
				if (said && said.immersiveModeEvent) inline = said.immersiveModeEvent.immersiveMode !== 2
			})
			var last = 0
			var say = function (down) {
				if (!inline || Date.now() - last < 250) return
				last = Date.now()
				parent.postMessage({ type: "devvit-emu-scrolled-over", down: down }, "*")
			}
			// A pinch to zoom comes as a wheel with Ctrl held, and isn't a scroll.
			addEventListener("wheel", function (event) {
				if (!event.ctrlKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) say(event.deltaY > 0)
			}, { capture: true, passive: true })
			var from
			addEventListener("touchstart", function (event) { from = event.touches[0] && event.touches[0].clientY }, { capture: true, passive: true })
			addEventListener("touchmove", function (event) {
				var y = event.touches[0] && event.touches[0].clientY
				if (from === undefined || y === undefined || Math.abs(y - from) < 5) return
				say(y < from)
				from = y
			}, { capture: true, passive: true })
		})()
	// The page's name is the context it loads with, and says the view it was loaded in. A page kept when it's expanded
	// is told its view has changed and keeps that in its name, so that loaded again where it is, as the dev server
	// does after a change, it starts in the view it's in. The shell can't rename it: a frame renamed from outside
	// keeps the name it had inside.
	if (window.parent !== window)
		addEventListener("message", function (event) {
			var said = event.source === parent && event.data && event.data.type === "devvit-message" && event.data.data
			if (!said || !said.immersiveModeEvent) return
			try {
				var context = JSON.parse(window.name)
				context.viewMode = said.immersiveModeEvent.immersiveMode
				window.name = JSON.stringify(context)
			} catch (e) {}
		})
	// Whether a field that's typed into has focus, and where it is, for the shell to bring a phone's keyboard up over
	// the page and keep the field in sight above it, where it's asked to.
	if (window.parent !== window)
		(function () {
			var UNTYPED = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i
			var typed = function (element) {
				if (!element || element.disabled || element.readOnly) return false
				if (element.isContentEditable || element.tagName === "TEXTAREA") return true
				return element.tagName === "INPUT" && !UNTYPED.test(element.type)
			}
			var was = false
			var tell = function () {
				var element = document.activeElement
				var on = document.hasFocus() && typed(element)
				if (!on && !was) return
				was = on
				var box = on ? element.getBoundingClientRect() : { top: 0, bottom: 0 }
				parent.postMessage({ type: "devvit-emu-typing", on: on, top: box.top, bottom: box.bottom }, "*")
			}
			// Asked a moment later, when focus has finished moving: from one field to the next is still typing.
			var soon = function () { setTimeout(tell) }
			addEventListener("focusin", soon, true)
			addEventListener("focusout", soon, true)
			addEventListener("blur", soon)
			// Made shorter by the keyboard, a phone's browser keeps the field being typed into in sight.
			addEventListener("resize", function () {
				if (was && typed(document.activeElement)) document.activeElement.scrollIntoView({ block: "nearest" })
			})
		})()
	// The shell names each frame with its context. A page in a tab of its own asks for one every time, as a tab keeps
	// its name from page to page and whatever is there was meant for another page, run or project.
	if (window.parent !== window) {
		try {
			if (${JSON.stringify([...installations.values()].map(({ world: one }) => one.runId))}.indexOf(JSON.parse(window.name).emuRun) !== -1) return
		} catch (e) {}
	}
	var query = new URLSearchParams(location.search)
	query.set("standalone", "1")
	var request = new XMLHttpRequest()
	request.open("GET", "/__emu/bridge?" + query, false)
	request.send()
	if (request.status === 200) window.name = request.responseText
})()`;
    /** Says, once for each kind of thing and place, what a page asked for that Reddit wouldn't have let it have. */
    const blockedSeen = new Set();
    const reportBlocked = (text) => {
        try {
            const report = JSON.parse(text)["csp-report"] ?? {};
            const asked = String(report["blocked-uri"] ?? "");
            const kind = String(report["effective-directive"] ?? report["violated-directive"] ?? "").split("-")[0] || "something";
            const from = /^[a-z][a-z0-9+.-]*:\/\//i.test(asked) ? new URL(asked).origin : asked;
            if (!from || blockedSeen.has(`${kind} ${from}`))
                return;
            blockedSeen.add(`${kind} ${from}`);
            const blocked = config.pagePolicy === false ? "On Reddit this is blocked" : "It was blocked, as it is on Reddit";
            // The two that aren't a load from somewhere: a script that isn't a file, and text run as code.
            if (asked === "inline")
                world.record("error", "A page has a script written into it.", `${blocked}: a post's page runs only scripts that are files of its own. Put it in a file and load that.`);
            else if (asked === "eval")
                world.record("error", "A page made text into code, with eval or new Function.", `${blocked}: a post's page can't. Something the page uses does this, perhaps only when it's built for development.`);
            else
                world.record("error", `A page asked ${from} for ${PAGE_KINDS[kind] ?? `something (${kind})`}.`, `${blocked}: a post's page loads from its own domain, Reddit's media and Google's fonts. Fetch it through the app's server, or ship it with the app.`);
        }
        catch {
            // Not a report the emulator can read; nothing to say about it.
        }
    };
    /** For the scripts Vite and its plugins write into a page while it's being worked on, which a built page has none of. */
    const pageNonce = randomUUID().replaceAll("-", "");
    const emuVitePlugin = {
        name: "devvit-emu",
        enforce: "pre",
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const refused = refusal(req, webviewPort, [shellPort, webviewPort]);
                if (refused)
                    return sendJson(res, 403, { error: refused });
                const url = new URL(req.url ?? "/", "http://emu");
                const { pathname } = url;
                // Reddit's own policy for a post's page, held to as Reddit holds to it. `pagePolicy: false` in the
                // config has the browser say what it would have blocked and block nothing.
                res.setHeader(config.pagePolicy === false ? "content-security-policy-report-only" : "content-security-policy", pagePolicy(pageNonce));
                // As Reddit serves a page and its files: a script or a stylesheet has to say that's what it is.
                res.setHeader("x-content-type-options", "nosniff");
                if (pathname === "/__emu/bootstrap.js") {
                    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
                    return res.end(bootstrapScript());
                }
                if (pathname === "/__emu/csp" && req.method === "POST") {
                    void readBody(req).then((text) => reportBlocked(text));
                    res.writeHead(204);
                    return res.end();
                }
                if (pathname === "/__emu/devvit.v1.min.js" && pageScriptPath) {
                    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" });
                    return res.end(fs.readFileSync(pageScriptPath));
                }
                if (pathname === "/__emu/bridge") {
                    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
                    return res.end(JSON.stringify(here.run(installed(url.searchParams.get("subreddit")) ?? home, () => bridgeFor(url.searchParams).context)));
                }
                if (pathname.startsWith("/__emu/media/"))
                    return serveMedia(res, pathname.slice("/__emu/media/".length));
                // The app's icon, which Reddit keeps beside its pages under this name, from devvit.json's
                // `marketingAssets.icon`. The share sheet asks for it, and does without where there's none.
                if (decodeURIComponent(pathname) === "/$devvit_icon.png") {
                    const icon = devvitJson.marketingAssets?.icon ? path.join(root, String(devvitJson.marketingAssets.icon)) : undefined;
                    if (!icon || !fs.existsSync(icon))
                        return sendJson(res, 404, { error: "devvit.json names no marketingAssets.icon, or it isn't there" });
                    res.writeHead(200, { "content-type": "image/png", "cache-control": "no-cache" });
                    return res.end(fs.readFileSync(icon));
                }
                if (pathname.startsWith("/api/")) {
                    const carried = req.headers.authorization;
                    const token = /^Bearer (.+)$/i.exec(carried ?? "")?.[1];
                    // The page's token says which subreddit it's on, and so which installation its request is for.
                    return here.run(installed(subredditOfToken(token)) ?? home, () => {
                        const viewer = viewerFromToken(world, token);
                        // Devvit's script in the page puts a token on every `fetch` the page makes to its own server, which
                        // is how Reddit knows who's asking, and Reddit refuses a request from a page that has none. Nothing
                        // but `fetch` gets one. A browser says when a request is the doing of a page here. Anything else, a
                        // terminal, an address typed into the browser or a link followed from elsewhere, is someone trying
                        // the app's server by hand, which Reddit has no way to do: that's let through as the first of the
                        // users.
                        const site = req.headers["sec-fetch-site"];
                        if (!viewer && (site === "same-origin" || site === "same-site")) {
                            const what = `${req.method} ${pathname}`;
                            once(`unsigned ${what} ${carried === undefined}`, "error", carried === undefined
                                ? `${what} came from the page with nothing to say who's asking, and was refused, as Reddit refuses it. Devvit puts that on every fetch() a page makes to its own server and on nothing else: not XMLHttpRequest (which is what axios uses unless told otherwise), not navigator.sendBeacon, EventSource, an <img> or a <form>. Ask with fetch(). For something sent as the page is left, fetch() with keepalive gets through.`
                                : `${what} came from the page with a token that isn't one of the emulator's, and was refused, as Reddit refuses one that isn't its own.`);
                            return sendWords(res, 401, carried === undefined ? "missing authorization header" : "invalid JWT token: rpc error: code = Unauthenticated desc = token validation failed with all available keys");
                        }
                        return void dispatch(req, res, viewer ?? { user: defaultUser(), post: undefined }, "page");
                    });
                }
                // On Reddit only the platform can reach these; a page asking for one gets nothing.
                if (pathname.startsWith("/internal/"))
                    return sendJson(res, 404, { error: "Only the platform calls /internal/ endpoints" });
                next();
            });
        },
        transformIndexHtml: {
            order: "pre",
            handler: (html) => ({
                // Vite marks every script in a page as one to let through, the page's own included. A script written
                // into the page wouldn't run on Reddit, so it's taken out here before Vite sees it, and said.
                html: config.pagePolicy === false
                    ? html
                    : html.replace(/<script\b(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi, (whole, attrs, body) => {
                        // Data kept in a script tag isn't a script, and Reddit lets it be.
                        if (!body.trim() || /type\s*=\s*["']?(application\/(ld\+)?json|importmap|text\/(plain|template))/i.test(attrs))
                            return whole;
                        reportBlocked(JSON.stringify({ "csp-report": { "blocked-uri": "inline", "effective-directive": "script-src-elem" } }));
                        return "<!-- devvit-emu: a script written into the page was here. Reddit doesn't run those. -->";
                    }),
                tags: [
                    // A file, as every script in a post's page has to be.
                    { tag: "script", injectTo: "head-prepend", attrs: { src: "/__emu/bootstrap.js" } },
                    ...(pageScriptPath ? [{ tag: "script", injectTo: "head-prepend", attrs: { src: "/__emu/devvit.v1.min.js", "data-client-version": devvitVersion } }] : []),
                ],
            }),
        },
    };
    // Vite's cache, unless the project's Vite config names one.
    const cache = userConfig.cacheDir ? undefined : ownViteCache(root);
    const viteServer = await vite.createServer({
        ...userConfig,
        configFile: false,
        root: clientRoot,
        publicDir: userConfig.publicDir ?? publicDir ?? false,
        envDir: userConfig.envDir ?? root,
        cacheDir: userConfig.cacheDir ?? cache.dir,
        mode: "development",
        appType: "mpa",
        // Vite marks what it and its plugins write into a page with this, so the page's policy lets those through.
        html: { ...userConfig.html, cspNonce: pageNonce },
        clearScreen: false,
        logLevel: userConfig.logLevel ?? "warn",
        // `noExternal: true` is how a project has its build bundle every package into one file for Devvit. Loading the
        // server, Vite would run every package through itself, and a CommonJS one fails there ("module is not
        // defined"). Node loads them, as for any other project. A list of packages is kept: those may need Vite.
        ssr: userConfig.ssr?.noExternal === true ? { ...userConfig.ssr, noExternal: undefined } : userConfig.ssr,
        plugins: [emuVitePlugin, ...userPlugins],
        server: {
            ...userConfig.server,
            host: "127.0.0.1",
            strictPort: true,
            open: false,
            proxy: undefined,
            // Only the emulator's own pages may read what this server answers.
            cors: { origin: (origin, allow) => allow(null, ownOrigin(origin, [shellPort, webviewPort])) },
        },
    }).catch((error) => {
        cache?.release();
        throw error;
    });
    const ssr = viteServer.environments?.ssr;
    const runner = vite.createServerModuleRunner && ssr ? vite.createServerModuleRunner(ssr, { hmr: false }) : undefined;
    if (runner) {
        importCommonJsAsBundled(runner);
        starExportsFromTheStart(runner);
    }
    const importModule = (file) => (runner ? runner.import(file) : viteServer.ssrLoadModule(file));
    const configFile = options.configFile ? path.resolve(root, options.configFile) : CONFIG_NAMES.map((name) => path.join(root, name)).find((file) => fs.existsSync(file));
    const loadConfig = async () => {
        if (!configFile)
            return;
        const module = await importModule(configFile);
        config = (module.default ?? module.config ?? {});
        refuseUnknownKeys(config, CONFIG_KEYS, `The config, ${path.relative(root, configFile)}`);
        Object.assign(limits, resolveLimits(config.limits));
    };
    /**
     * The server entry the config names: its `server`, or with `built` the bundle devvit.json says the project's build
     * makes, which is what's uploaded to Reddit.
     */
    const serverNamed = () => config.server ?? (config.built ? path.join(String(devvitJson.server?.dir ?? "dist/server"), String(devvitJson.server?.entry ?? "index.cjs")) : undefined);
    const serverEntry = () => {
        const candidates = serverNamed() ? [serverNamed()] : SERVER_ENTRIES;
        return candidates.map((file) => path.resolve(root, file)).find((file) => fs.existsSync(file));
    };
    /** How long a bundle that isn't there yet is waited for, which is as long as a build may take to write its first. */
    const BUILD_WAIT = 60_000;
    /** Whether a server entry is a built bundle, to be run as Reddit runs it, and not source for Vite to run. */
    const built = (entry) => entry.endsWith(".cjs");
    /** Loads the app's server entry afresh. The world is the emulator's, so it outlives the reload. */
    const loadServer = (reason) => {
        // One at a time: a second begun while the first was still loading would take the server out from under it,
        // and the first would say the app never made one.
        serverLoading = serverLoading.then(async () => {
            // A bundle is the project's build's to write, which may only just have been started beside the emulator.
            const named = serverNamed();
            const awaited = named && built(named) && !serverEntry() ? path.resolve(root, named) : undefined;
            if (awaited) {
                say(`Waiting for the project's build to write ${paint(2, path.relative(root, awaited))}`);
                for (let waited = 0; waited < BUILD_WAIT && !fs.existsSync(awaited); waited += 200)
                    await new Promise((resolve) => setTimeout(resolve, 200));
            }
            const entry = serverEntry();
            if (!entry) {
                serverError = named
                    ? `No server entry at ${named}, which is what ${config.server ? `"server" in the emulator config` : `devvit.json's "server"`} names.${awaited ? ` It's a bundle the project's build writes: run the build, or keep it running beside the emulator with "alongside".` : ""}`
                    : `No server entry found (looked for index.ts, index.js or index.mjs in ${SERVER_FOLDERS.join(", ")}). Set "server" in the emulator config.`;
                return;
            }
            appServer = undefined;
            serverError = undefined;
            try {
                if (built(entry)) {
                    // The bundle Devvit's build made, which is what Reddit runs: one CommonJS file with everything the
                    // server imports inside it. Node runs it as it is, afresh each time.
                    const requireBuilt = createRequire(entry);
                    // As Node knows the file, which is where it really is: a folder may be reached by another name.
                    builtBundle = requireBuilt.resolve(entry);
                    delete requireBuilt.cache[builtBundle];
                    requireBuilt(builtBundle);
                }
                else {
                    // Run every module again. Vite has already dropped its copy of the files that changed; the rest come from its cache.
                    if (runner)
                        runner.clearCache();
                    else
                        viteServer.moduleGraph.invalidateAll();
                    await importModule(entry);
                }
                if (reason)
                    await loadConfig();
                if (!appServer)
                    serverError = `${path.relative(root, entry)} loaded but never called createServer() from @devvit/web/server`;
                else if (reason)
                    say(`${paint(32, "↻")} server reloaded (${reason})`);
            }
            catch (error) {
                serverError = describe(error);
                complain(`The app's server failed to load:\n${serverError}`);
            }
            if (serverError)
                world.record("error", "The app's server failed to load", serverError);
            world.changed();
        });
        return serverLoading;
    };
    // The seed API
    const sdk = (await importFromProject("@devvit/web/server"));
    requestMetadata = requestMetadataOf(sdk);
    /** The subreddits the app isn't on that the config names, and any a seed names that nobody had: made as ones the app can read. */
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
    /** Every world there is: the subreddits the app is installed on, and the others. Everybody is on all of them. */
    const everyWorld = () => [...[...installations.values()].map((one) => one.world), ...[...elsewhere.values()].map((one) => one.world)];
    /** What anybody on Reddit can do, in whichever subreddit is being acted in: the shell's buttons, and a seed's `submit` and the rest. */
    const acting = createActing({ world, menuItems, forms, callInternal });
    const { emuAt } = seedApi({
        appName,
        reddit,
        menuItems,
        installations: () => [...installations.values()],
        installed: (name) => installations.get(name.toLowerCase()),
        elsewhere: elsewhereNamed,
        everyWorld,
        within: (at, fn) => here.run(at, fn),
        acting: () => acting,
        settled: triggersAnswered,
        fetch: (at, viewer, urlPath, init) => here.run(at, () => callApp(viewer, urlPath, init)),
        async runAs(at, viewer, fn) {
            began();
            try {
                return (await here.run(at, () => appWork.run(true, () => sdk.runWithContext(sdk.Context(contextHeaders(at.world, asSeen(viewer))), fn))));
            }
            finally {
                ended();
            }
        },
        async buy(at, viewer, sku, metadata) {
            const { told, orderId } = await here.run(at, () => buy(viewer, { skus: [sku], metadata }));
            return { delivered: told.status === SUCCESS, orderId, reason: told.errorMessage };
        },
        trigger: (at, name, about) => here.run(at, () => triggerByHand(name, about)),
        async runTask(at, name, data) {
            const result = await here.run(at, () => runTask(name, data));
            if (!result.ok)
                throw new Error(`Task ${name}: ${result.text}`);
            return result.data;
        },
        advance: (ms) => advanceClock(ms),
        external: (at, urlPath, init) => callExternal({ subreddit: at.world.subreddit.name, path: urlPath, ...init }),
        say,
    });
    /** The seed's `emu`, in whichever subreddit is being acted in. */
    const emu = emuAt(at);
    // The seed's API is there to be imported too, by whatever a seed calls: `import { emu } from "devvit-emu"`. The
    // package may be another copy of this code than the one that's running, so it's found through `globalThis`. It's
    // the `emu` of whichever subreddit is being acted in.
    const SEED = Symbol.for("devvit-emu.seed");
    globalThis[SEED] = () => {
        const there = at();
        return there === home ? emu : emuAt(() => there);
    };
    // Building the world
    const advanceClock = clockMover({
        schedulers: () => [...installations.values()].map((one) => one.scheduler),
        settled: triggersAnswered,
        note: (text) => world.record("info", text),
    });
    /** A text post with a few comments under it, for an app whose menu items need a post or a comment to be on. */
    const sampleThread = () => {
        const [first, second] = [...world.users.values()].filter((user) => user.listed);
        const asker = second ?? first ?? world.appUser;
        const answerer = first ?? asker;
        const post = world.createPost({
            title: "What's everyone working on this week?",
            kind: "self",
            body: "A sample post, here so the app's menu items have something to act on. Seed your own in devvit-emu.config.ts and this one goes.",
            author: asker,
        });
        const top = world.createComment({ postId: post.id, parentId: post.id, author: answerer, body: "A mod tool, as it happens." });
        const reply = world.createComment({ postId: post.id, parentId: top.id, author: asker, body: "Does it cope with long threads?" });
        world.createComment({ postId: post.id, parentId: reply.id, author: answerer, body: "That's what this thread is for." });
        world.createComment({ postId: post.id, parentId: post.id, author: asker, body: "Mostly reading the docs." });
    };
    const boot = async () => {
        phase = "seeding";
        bootError = undefined;
        const started = Date.now();
        // What Reddit won't install, nothing is seeded for.
        const refused = refusedInstall(appConfig, config.granted ?? {});
        if (refused) {
            phase = "error";
            bootError = refused;
            complain(`Reddit wouldn't install this app:\n${refused}`);
            for (const { world: one } of installations.values())
                one.changed();
            return;
        }
        if (snapshotFile)
            return resume(performance.now());
        try {
            const users = configuredUsers();
            for (const one of installations.values()) {
                here.run(one, () => {
                    world.addUser({ name: appName, app: true, moderator: true, ...(config.appUserId ? { id: config.appUserId } : {}) });
                    // The same people everywhere, as on Reddit. Who moderates is each subreddit's own business.
                    const moderates = (name) => one.moderators?.some((moderator) => moderator.toLowerCase() === name.toLowerCase());
                    for (const user of users)
                        world.addUser({ ...user, listed: true, ...(one.moderators ? { moderator: moderates(user.name) } : {}) });
                    scheduler.start(tasks, config.cron !== false);
                    for (const field of settingValuesIn([...settingsIn("global"), ...settingsIn("subreddit")])) {
                        const value = settingNow(field);
                        if (byteSize(value) > limits.settingValue) {
                            const text = `The setting "${field.name}" is ${readable(byteSize(value))}. Reddit's limit for a setting's value is ${readable(limits.settingValue)}.`;
                            complain(text);
                            world.record("error", text);
                        }
                    }
                });
            }
            // The same people are on the subreddits the app isn't on, and none of them moderates there.
            for (const one of elsewhere.values())
                for (const user of users)
                    one.world.addUser({ ...user, listed: true, moderator: false });
            await serverLoading;
            if (serverError)
                throw new Error(`The app's server didn't load, so nothing was seeded.\n${serverError}`);
            await config.beforeInstall?.(emu);
            await triggersAnswered();
            // Installed on each, the app is told so on each.
            if (config.installTrigger !== false)
                for (const one of installations.values())
                    await here.run(one, () => fireTrigger("onAppInstall", () => ({ installer: one.triggers.userV2(defaultUser()) })));
            await config.seed?.(emu);
            await triggersAnswered();
            // An app that makes no posts of its own, like a mod tool, still needs something on the subreddit to act on.
            if (!config.seed && !Object.keys(entrypointConfigs).length && world.posts.size === 0)
                sampleThread();
            phase = "ready";
            // Seeding is over, and what it left in the server's memory goes like anything else.
            began();
            ended();
            const filled = [...installations.values()].map(({ world: one }) => `r/${one.subreddit.name} (${counted(one.feed().length, "post")}, ${counted(one.comments.size, "comment")})`);
            say(`${paint(32, "✓")} ${filled.length > 1 ? filled.join(", ") : `r/${world.subreddit.name}`} ${filled.length > 1 ? "are" : "is"} ready${filled.length > 1 ? "" : `: ${counted(world.feed().length, "post")}, ${counted(world.comments.size, "comment")}`} (${Date.now() - started}ms)`);
        }
        catch (error) {
            phase = "error";
            bootError = describe(error);
            complain(`Seeding failed:\n${bootError}`);
        }
        for (const { world: one } of installations.values())
            one.changed();
    };
    /**
     * Takes up the snapshot in place of seeding: Reddit as the app's old version left it, at the time it was saved. The
     * config's users, `beforeInstall` and `seed` are for a Reddit that starts empty, and this one doesn't. The new
     * version's cron tasks are registered, and on each subreddit the app is sent `onAppUpgrade`, as Reddit sends it
     * when a new version is installed.
     */
    const resume = async (started) => {
        try {
            const snapshot = readSnapshot(fs.readFileSync(snapshotFile, "utf8"), snapshotFile);
            await serverLoading;
            if (serverError)
                throw new Error(`The app's server didn't load, so the snapshot wasn't taken up.\n${serverError}`);
            takeUp(snapshot, snapshotFile, {
                app: appName,
                reddit,
                redis,
                installed: [...installations.values()].map((one) => ({ name: one.world.subreddit.name, ...one })),
                elsewhere: (name) => elsewhereNamed(name).world,
            });
            const secrets = secretSettings(appConfig);
            for (const [name, value] of Object.entries(withoutSecrets(snapshot.settings, secrets)))
                savedForTheApp.set(name, value);
            for (const held of snapshot.installed) {
                const one = installed(held.name);
                for (const [name, value] of Object.entries(withoutSecrets(held.settings, secrets)))
                    one.saved.set(name, value);
                // Pages keep what they saved in the browser by which Reddit it was, and this is another one.
                one.world.runId = Date.now().toString(36);
                here.run(one, () => scheduler.start(tasks, config.cron !== false));
            }
            for (const one of elsewhere.values())
                one.world.runId = Date.now().toString(36);
            for (const one of installations.values())
                await here.run(one, () => fireTrigger("onAppUpgrade", () => one.triggers.upgraded(defaultUser())));
            await triggersAnswered();
            phase = "ready";
            began();
            ended();
            const filled = [...installations.values()].map(({ world: one }) => `r/${one.subreddit.name} (${counted(one.feed().length, "post")}, ${counted(one.comments.size, "comment")})`);
            const named = path.relative(process.cwd(), snapshotFile);
            say(`${paint(32, "✓")} ${filled.join(", ")} taken up from ${named.startsWith("..") ? snapshotFile : named}, saved ${new Date(snapshot.at).toLocaleString()} by devvit-emu ${snapshot.savedBy.devvitEmu}${triggers.onAppUpgrade ? ", and sent onAppUpgrade" : ""} (${Math.round(performance.now() - started)}ms)`);
        }
        catch (error) {
            phase = "error";
            bootError = describe(error);
            complain(`Taking up the snapshot failed:\n${bootError}`);
        }
        for (const { world: one } of installations.values())
            one.changed();
    };
    /** Everything this Reddit holds now, as the file it's saved in. What's still being sent to the app is waited for first. */
    const snapshotNow = async () => {
        await settingUp;
        await triggersAnswered();
        const secrets = secretSettings(appConfig);
        return writeSnapshot({
            app: appName,
            devvit: devvitVersion,
            at: Date.now(),
            settings: withoutSecrets(Object.fromEntries(savedForTheApp), secrets),
            redis: redis.state(),
            installed: [...installations.values()].map((one) => ({ name: one.world.subreddit.name, settings: withoutSecrets(Object.fromEntries(one.saved), secrets), world: one.world.state(), jobs: one.scheduler.state(), blob: one.blob.state() })),
            elsewhere: [...elsewhere.values()].map((one) => ({ name: one.world.subreddit.name, world: one.world.state() })),
            reddit: redditState(reddit),
        });
    };
    /** Empties Reddit and Redis and seeds again, as a fresh start would. The app's server keeps running. */
    /** Seeding and every reset, one after another: a reset in the middle of a seed would empty Reddit under it, and seed again beside it. */
    let settingUp = Promise.resolve();
    const reset = () => {
        const done = settingUp.then(startOver);
        // One that went wrong is its caller's to hear of, and doesn't stop the next.
        settingUp = done.catch(() => { });
        return done;
    };
    const startOver = async () => {
        await triggersAnswered();
        clock.reset();
        // What was said once is said again, now that the log it was said in is empty, and a callback URL made for
        // somebody who's gone is gone too.
        saidOnce.clear();
        blockedSeen.clear();
        fetchRules.forget();
        callbacks.clear();
        resetReddit(reddit);
        for (const one of installations.values()) {
            one.blob.clear();
            one.saved.clear();
            one.scheduler.clear();
        }
        redis.clear();
        savedForTheApp.clear();
        triggerChain = Promise.resolve();
        await boot();
    };
    // The shell: a small Reddit around the app. What it's made of is shell.ts's.
    const shell = createShell({
        appName,
        appConfig,
        redis,
        limits,
        menuItems,
        tasks,
        triggers,
        entrypointConfigs,
        saveSetting,
        settingFields: settingsIn,
        external: answerExternal,
        settingValuesIn,
        settingNow,
        webviewOrigin,
        entrypointUrls,
        defaultUser,
        bridgeFor,
        serveMedia,
        acting,
        callInternal,
        products,
        refunds: Boolean(selling?.endpoints.refundOrder),
        productIcon: iconOf,
        purchase,
        refund,
        runTask,
        handSent: (...args) => at().triggers.handSent(...args),
        fireTrigger,
        reset,
        advanceClock,
        latency: {
            get: () => latency,
            set: (chosen) => void (latency = chosen),
        },
        snapshot: snapshotNow,
        snapshotFile,
        within(subreddit, run) {
            const there = installed(subreddit);
            if (!there)
                throw new Error(`The app isn't installed on r/${subreddit}`);
            return here.run(there, run);
        },
        subreddits: () => [...installations.values()].map(({ world: one }) => ({ id: one.subreddit.id, name: one.subreddit.name })),
        findPost(ref) {
            // On the subreddit that's asked about first, and then on any.
            for (const one of [at(), ...installations.values()]) {
                const post = one.world.findPost(/\/comments\/([a-z0-9]+)/i.exec(ref)?.[1] ?? ref);
                if (post)
                    return one.world.permalink(post);
            }
            return undefined;
        },
        get world() {
            return world;
        },
        get scheduler() {
            return scheduler;
        },
        get blob() {
            return blob;
        },
        get config() {
            return config;
        },
        get phase() {
            return phase;
        },
        get bootError() {
            return bootError;
        },
        get serverError() {
            return serverError;
        },
        get shellPort() {
            return shellPort;
        },
        get webviewPort() {
            return webviewPort;
        },
    });
    // Start
    try {
        await loadConfig();
    }
    catch (error) {
        await viteServer.close();
        cache?.release();
        throw new Error(`Couldn't load ${path.relative(root, configFile ?? "")}:\n${describe(error)}`);
    }
    reddit.runs.quiet = options.quiet ?? config.quiet ?? false;
    // As the config starts it. The shell changes it from there, and a config loaded again with the server leaves it be.
    latency = config.latency ?? 0;
    // The subreddits the config names, or the one there's always been.
    const named = config.subreddits?.length ? config.subreddits.map((one) => (typeof one === "string" ? { name: one } : one)) : [{ name: config.subreddit ?? devvitJson.dev?.subreddit ?? `${appName}_dev` }];
    try {
        for (const one of named)
            install(one);
        for (const [name, one] of worldsElsewhere(config.elsewhere, (name) => installations.has(name.toLowerCase()), appName, reddit))
            elsewhere.set(name, { world: one });
        const listening = (server, port) => new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
        await listening(internalServer, 0);
        internalPort = internalServer.address().port;
        // A pair found free can be taken in the moment before it's listened on, by another emulator starting beside
        // this one, as a project's test files start theirs. Then it's the next free pair, as it would have been.
        let from = options.port ?? config.port ?? 5300;
        for (let tries = 1;; tries++) {
            shellPort = await freePortPair(from);
            webviewPort = shellPort + 1;
            try {
                await listening(shell.server, shellPort);
                await viteServer.listen(webviewPort);
                break;
            }
            catch (error) {
                if (shell.server.listening)
                    await new Promise((resolve) => shell.server.close(resolve));
                const taken = error.code === "EADDRINUSE" || !(await portIsFree(webviewPort));
                if (!taken || tries === 20)
                    throw error;
                from = shellPort + 2;
            }
        }
    }
    catch (error) {
        // What was opened on the way is closed, so whoever started it is told and isn't left waiting on a watcher.
        shell.close();
        internalServer.close();
        await viteServer.close();
        cache?.release();
        throw error;
    }
    void loadServer();
    // A built bundle is no part of what Vite watches. It's loaded again whenever the project's build writes it.
    const builtEntry = serverNamed() && built(serverNamed()) ? path.resolve(root, serverNamed()) : undefined;
    let written;
    const onceWritten = (entry) => {
        // A build may take a while to write a bundle of megabytes. It's loaded once it has stopped changing.
        const seen = fs.statSync(entry, { throwIfNoEntry: false });
        clearTimeout(written);
        written = setTimeout(() => {
            const now = fs.statSync(entry, { throwIfNoEntry: false });
            if (!now)
                return;
            if (now.mtimeMs !== seen?.mtimeMs || now.size !== seen.size)
                return onceWritten(entry);
            void loadServer(path.relative(root, entry));
        }, 200);
        written.unref();
    };
    if (builtEntry)
        fs.watchFile(builtEntry, { interval: 300 }, (now, before) => void (now.mtimeMs !== before.mtimeMs && onceWritten(builtEntry))).unref();
    // A change to anything the server imports loads the server again. The pages' own files are Vite's business.
    let reloadTimer;
    viteServer.watcher.on("all", (_event, file) => {
        const normalized = vite.normalizePath(file);
        const inServer = ssr ? ssr.moduleGraph.getModulesByFile(normalized)?.size : normalized.includes("/server/");
        if (!inServer)
            return;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => void loadServer(path.relative(root, file)), 80);
    });
    // The project's own helpers, for as long as the emulator runs.
    // Pages that come out of the project's own build need that build running, as `devvit playtest` would run it.
    const ownBuild = builtPages && typeof devvitJson.scripts?.dev === "string" ? [devvitJson.scripts.dev] : [];
    if (ownBuild.length)
        say(`The pages are this project's own build, so its dev script runs alongside: ${paint(2, ownBuild[0])}`);
    // With `built`, the server is the build's too, and the same script keeps it built.
    const serverBuild = config.built && !ownBuild.length && typeof devvitJson.scripts?.dev === "string" ? [devvitJson.scripts.dev] : [];
    if (serverBuild.length)
        say(`The server is this project's built bundle, so its dev script runs alongside: ${paint(2, serverBuild[0])}`);
    else if (config.built && !ownBuild.length)
        say(`The server is this project's built bundle, and devvit.json has no "dev" script to keep it built. Run the build beside the emulator, or name one in "alongside".`);
    const companions = [...ownBuild, ...serverBuild, ...(config.alongside ?? [])].map((command) => {
        // In a process group of its own, so that stopping it stops whatever it started too, and so that a script
        // which ends by killing its whole group (`kill 0`) doesn't take the emulator with it.
        const child = spawn(command, { cwd: root, shell: true, stdio: "inherit", detached: process.platform !== "win32" });
        child.on("error", (error) => complain(`Couldn't run "${command}"`, error.message));
        return child;
    });
    const stopCompanions = () => {
        for (const child of companions) {
            try {
                if (child.pid && process.platform !== "win32")
                    process.kill(-child.pid, "SIGTERM");
                else
                    child.kill();
            }
            catch {
                // It had already stopped.
            }
        }
    };
    process.once("exit", stopCompanions);
    const wanted = options.port ?? config.port ?? 5300;
    if (shellPort !== wanted)
        say(`Ports ${wanted} and ${wanted + 1} aren't both free, so the shell uses ${shellPort} and the pages ${webviewPort}`);
    say(`${paint(1, [...installations.values()].map(({ world: one }) => `r/${one.subreddit.name}`).join(", "))}  ${paint(4, shellOrigin())}   ${paint(2, `(pages on ${webviewOrigin()})`)}`);
    const booted = boot();
    settingUp = booted;
    if (options.open)
        spawn(process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open", [shellOrigin()], { stdio: "ignore", detached: true, shell: process.platform === "win32" }).unref();
    return {
        url: shellOrigin(),
        webviewUrl: webviewOrigin(),
        /** Settles once the first seeding has finished, whether or not it worked. */
        ready: booted.then(() => ({ phase, error: bootError })),
        emu,
        reset,
        /** Everything this Reddit holds, as a snapshot's file, once what's being sent to the app has been answered. */
        snapshot: snapshotNow,
        /** Saves a snapshot to a file, to be taken up again with `from`, or `--from`. */
        async save(file) {
            fs.writeFileSync(path.resolve(file), await snapshotNow());
        },
        async close() {
            stopCompanions();
            process.off("exit", stopCompanions);
            // Nothing loads the server again once it's closed, and the next emulator this process starts begins at now.
            clearTimeout(forgetting);
            clearTimeout(reloadTimer);
            clearTimeout(written);
            clock.reset();
            if (builtEntry)
                fs.unwatchFile(builtEntry);
            delete globalThis[SEED];
            for (const one of installations.values())
                one.scheduler.clear();
            shell.close();
            internalServer.close();
            await viteServer.close();
            cache?.release();
        },
    };
}
