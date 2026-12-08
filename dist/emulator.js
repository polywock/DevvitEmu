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
import { clock, pageClockScript } from "./clock.js";
import { ownOrigin, refusal } from "./guard.js";
import { complain, describe, paint, readBody, say, sendJson } from "./io.js";
import { byteSize, DOCUMENTED, readable, REDDIT_LIMITS, resolveLimits } from "./limits.js";
import { createBlob } from "./plugins/blob.js";
import { createMedia, createNotifications, createRealtime, createScheduler, createSettings, MEDIA_HOST, settingEnvName } from "./plugins/platform.js";
import { createReddit } from "./plugins/reddit.js";
import { createRedis } from "./plugins/redis.js";
import { applyContext, bridgeContext, captureAppServer, contextHeaders, installPlatform, requestMetadataOf, appWork, nativeFetch, parseViewerClaims, subredditOfToken, viewerClaims, viewerFromToken, watchServerFetch, } from "./runtime.js";
import { createShell } from "./shell.js";
import { newReddit, World } from "./world.js";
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
/**
 * The Devvit releases the emulator's own tests pass on: from the first, through every release of the last minor.
 * The emulator stands in for parts of Devvit that aren't public and change between releases, so outside this range
 * it may work or may not, and says so when it starts. `from` is also the floor of the `@devvit/web` peer dependency
 * in package.json, which is what stops an install on anything older. Raise the two together.
 */
export const TESTED_DEVVIT = { from: "0.14.0", through: "0.15" };
/** Whether a Devvit version is one the emulator is tested with. Pre-releases count as the release they lead to. */
export function devvitTested(version) {
    const parts = (text) => text.split("-")[0].split(".").map(Number);
    const compare = (a, b) => a.map((part, index) => part - (b[index] ?? 0)).find((difference) => difference !== 0) ?? 0;
    const through = parts(TESTED_DEVVIT.through);
    return compare(parts(version), parts(TESTED_DEVVIT.from)) >= 0 && compare(parts(version).slice(0, through.length), through) <= 0;
}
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
export async function startEmulator(options = {}) {
    const root = path.resolve(options.root ?? process.cwd());
    const devvitJsonPath = path.join(root, "devvit.json");
    if (!fs.existsSync(devvitJsonPath))
        throw new Error(`No devvit.json in ${root}. Run devvit-emu from a Devvit Web project.`);
    const devvitJson = JSON.parse(fs.readFileSync(devvitJsonPath, "utf8"));
    const appName = String(devvitJson.name ?? "app");
    // Env files, as the app's settings and keys come from them. A later file wins over an earlier one.
    for (const file of [".env.local", ".env", ...(options.envFiles ?? [])]) {
        const full = path.resolve(root, file);
        if (fs.existsSync(full))
            Object.assign(process.env, parseEnv(fs.readFileSync(full, "utf8")));
    }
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
    if (!devvitTested(devvitVersion)) {
        complain(`This project has Devvit ${devvitVersion}. devvit-emu is tested with ${TESTED_DEVVIT.from} through ${TESTED_DEVVIT.through}.x, so some of it may not work here. If something doesn't, check for a newer devvit-emu.`);
    }
    // A project that builds with something else has no Vite of its own, and gets the emulator's.
    const vite = await importFromProject("vite").catch(() => import("vite"));
    // devvit.json, as Devvit reads it: defaults filled in, permissions worked out.
    let appConfig;
    try {
        appConfig = (await importFromProject("@devvit/shared-types/schemas/config-file.v1.js")).parseAppConfigJson(devvitJson);
    }
    catch (error) {
        complain("Couldn't parse devvit.json with the project's Devvit; carrying on with it as written.", error.message);
        appConfig = { schema: "v1", name: appName, json: devvitJson, ...devvitJson, permissions: { reddit: { asUser: [] } } };
    }
    for (const domain of (appConfig.permissions?.http?.domains ?? [])) {
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain))
            complain(`devvit.json asks to fetch "${domain}". Reddit takes exact hostnames only: no wildcards, protocols or paths.`);
    }
    const entrypointConfigs = (appConfig.post?.entrypoints ?? {});
    const asUserScopes = (appConfig.permissions?.reddit?.asUser ?? []);
    /**
     * With `hideUserFromContext` in devvit.json's permissions, nobody is anybody to the app: whoever's looking, a
     * request's context is a logged-out visitor's. That's read from what Devvit's schema says of it, and wasn't asked
     * of Reddit.
     */
    const hidesUser = appConfig.permissions?.hideUserFromContext === true;
    const asSeen = (viewer) => (hidesUser && viewer.user ? { ...viewer, user: undefined } : viewer);
    /** The variants the emulator config gives, for the experiments devvit.json names. Reddit resolves no others. */
    let toldOfExperiments = false;
    const experimentsNow = () => {
        const declared = new Set((appConfig.featureConfig?.experiments ?? []));
        const undeclared = Object.keys(config.experiments ?? {}).filter((name) => !declared.has(name));
        if (undeclared.length && !toldOfExperiments) {
            toldOfExperiments = true;
            complain(`The emulator config gives a variant for ${undeclared.map((name) => `"${name}"`).join(", ")}, which devvit.json doesn't name under featureConfig.experiments. Reddit resolves only the experiments named there, so the page is given none for ${undeclared.length > 1 ? "them" : "it"}.`);
        }
        return Object.fromEntries(Object.entries(config.experiments ?? {}).filter(([name]) => declared.has(name)));
    };
    const triggers = (devvitJson.triggers ?? {});
    const forms = (devvitJson.forms ?? {});
    const tasks = (appConfig.scheduler?.tasks ?? {});
    const menuItems = (appConfig.menu?.items ?? []);
    // devvit.json's settings as lists, a group's fields included, which is how Devvit's runtime reads them.
    const settingList = (fields) => Object.values(fields ?? {}).map((field) => (field.type === "group" ? { ...field, fields: settingList(field.fields) } : field));
    const settingFields = (scope) => settingList(appConfig.settings?.[scope]);
    /** Every setting that holds a value: the fields inside groups, and not the groups themselves. */
    const settingValuesIn = (fields) => fields.flatMap((field) => (field.type === "group" ? settingValuesIn(field.fields) : [field]));
    /**
     * What's been set from the shell's settings form, over the emulator config and the environment. The app's own
     * settings are the same wherever it's installed. A subreddit's are its installation's (`saved`, below).
     */
    const savedForTheApp = new Map();
    const subredditSettings = new Set(settingValuesIn(settingFields("subreddit")).map((field) => field.name));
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
    const redis = createRedis(limits, { name: appName, global: () => config.globalRedis === true, written: () => void (home && world.changed("redis")) });
    let phase = "starting";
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
    captureAppServer((server) => {
        appServer = server;
    });
    const noViewer = { user: undefined, post: undefined };
    const defaultUser = () => [...world.users.values()].find((user) => user.listed);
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
        forgetting = setTimeout(() => {
            // Not in the middle of seeding, which is one piece of work however long it pauses.
            if (working > 0 || phase !== "ready")
                return;
            remembers = false;
            void loadServer();
        }, IDLE_BEFORE_FORGETTING);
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
    const dispatch = async (req, res, viewer, from = "platform") => {
        await serverLoading;
        if (!appServer) {
            sendJson(res, 503, { error: "The app's server isn't running", detail: serverError ?? "It never called createServer()." });
            return;
        }
        applyContext(req, contextHeaders(world, asSeen(viewer)));
        const what = `${req.method} ${(req.url ?? "/").split("?")[0]}`;
        const sent = Number(req.headers["content-length"] ?? 0);
        if (from === "page" && sent > limits.requestBody) {
            world.record("error", `${what} was sent ${readable(sent)}, and was refused before it reached the app, in the words Reddit refuses one in. Reddit's documentation says ${readable(REDDIT_LIMITS.requestBody)} for a request. What Reddit does is give a request's body only so long to arrive: on a fast connection 12.8 MB got through, and a slower one gets less through. "limits.requestBody" in the emulator config changes what's refused here.`);
            req.resume();
            return sendWords(res, 400, "failed to read request body");
        }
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
        appWork.run(true, () => appServer.emit("request", req, res));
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
        delete req.headers["x-emu-viewer"];
        delete req.headers["x-emu-subreddit"];
        here.run(where, () => {
            try {
                if (typeof claims === "string")
                    viewer = parseViewerClaims(world, claims);
            }
            catch {
                // Fall through as nobody.
            }
            void dispatch(req, res, viewer);
        });
    });
    const callApp = (viewer, urlPath, init = {}) => {
        const headers = new Headers(init.headers);
        headers.set("x-emu-viewer", viewerClaims(viewer));
        // The call leaves this process and comes back, so which subreddit it's in goes with it.
        headers.set("x-emu-subreddit", world.subreddit.name);
        headers.set("x-emu-key", internalKey);
        return nativeFetch(`http://127.0.0.1:${internalPort}${urlPath}`, { ...init, headers });
    };
    /**
     * Calls one of the platform-only endpoints, the ones behind triggers, tasks, menu items, forms and settings, and
     * gives back what it answered. Devvit's own bridge to an app's server is particular about these answers: nothing
     * at all, or a JSON object that says its type and its length. Anything else it refuses, an answer with a status
     * other than 2xx included, and whatever the app said is lost. The refusals here are the bridge's own, word for
     * word, and `text` is the refusal when there is one.
     */
    const callInternal = async (viewer, endpoint, body) => {
        const response = await callApp(viewer, endpoint, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body ?? {}) });
        const text = await response.text();
        const brief = text.length > 256 ? `${text.slice(0, 256)}…` : text;
        const length = response.headers.get("content-length");
        const type = response.headers.get("content-type");
        let data;
        let refused;
        if (response.status === 404)
            refused = `HTTP status 404: ensure the server handles the \`${endpoint}\` endpoint${text ? `; body: ${brief}` : ""}`;
        else if (!response.ok)
            refused = `HTTP status ${response.status}: ${response.statusText}${text ? `; body: ${brief}` : ""}`;
        else if (text) {
            // A server that writes its headers before its body leaves the length off, unless it's told to say it.
            if (!Number(length))
                refused = `Content-Length header "${length}" but greater than zero required for nonempty response`;
            else if (!type?.includes("application/json"))
                refused = `Content-Type header "${type}" but only "application/json" is supported`;
            else {
                try {
                    data = JSON.parse(text);
                }
                catch {
                    refused = `an unparsable JSON body: ${brief}`;
                }
                if (!refused && (!data || typeof data !== "object" || Array.isArray(data)))
                    refused = `an unrecognized JSON body instead of an object \`{}\`: ${brief}`;
            }
        }
        if (!refused)
            return { ok: true, status: response.status, data, text };
        return { ok: false, status: response.status, data: undefined, text: `Failed to POST to Node.js server endpoint ${endpoint}; server responded with ${refused}` };
    };
    // Triggers and scheduled tasks
    // What a trigger carries. Each of these is as Reddit sent it to an app on Reddit, field for field
    // (test/cases/triggers.ts): the tests hold what's sent here to that.
    const userV2 = (user) => user && {
        id: user.id,
        name: user.name,
        isGold: false,
        snoovatarImage: user.snoovatar ?? "",
        url: `https://www.reddit.com/user/${user.name}`,
        spam: false,
        banned: false,
        suspended: false,
        karma: 0,
        iconImage: "",
        description: "",
        // Reddit's numbers for whose account it is: 1 a person's, 3 an app's.
        accountType: user.app ? 3 : 1,
        flair: world.userFlair.has(user.id) ? { userId: user.id, subredditId: world.subreddit.id, ...world.userFlair.get(user.id) } : undefined,
    };
    const subredditV2 = () => ({
        id: world.subreddit.id,
        name: world.subreddit.name,
        title: world.subreddit.name,
        description: "",
        nsfw: false,
        // Private, which is what the subreddit a playtest makes is. A public one is 5.
        type: 4,
        spam: false,
        quarantined: false,
        topics: ["Unclassified"],
        rating: 0,
        subscribersCount: world.subscribers.size,
        permalink: `/r/${world.subreddit.name}`,
    });
    /**
     * A post's flair as a trigger gives it: every part there, and empty where there's none. The colour of the text is
     * given only with a colour behind it, so the "dark" the SDK sends with every flair doesn't show by itself.
     */
    const flairV2 = (flair) => ({
        text: flair?.text ?? "",
        cssClass: flair?.cssClass ?? "",
        templateId: flair?.templateId ?? "",
        backgroundColor: flair?.backgroundColor ?? "",
        textColor: flair?.backgroundColor ? flair.textColor : "",
    });
    const postV2 = (post) => ({
        id: post.id,
        title: post.title,
        selftext: post.body,
        nsfw: post.nsfw,
        authorId: post.authorId,
        crowdControlLevel: 0,
        numReports: post.reports.length,
        isGallery: false,
        isMeta: false,
        createdAt: post.createdAt,
        isApproved: post.approved,
        isArchived: false,
        // Reddit's numbers: 4 for a moderator's mark, 1 for an admin's, 0 for none.
        distinguished: post.distinguished === "admin" ? 1 : post.distinguished ? 4 : 0,
        ignoreReports: false,
        // A post of an app's own kind is a text post as far as a trigger is concerned.
        isSelf: post.kind !== "link",
        linkFlair: flairV2(post.flair),
        isVideo: false,
        isLocked: post.locked,
        isSpoiler: post.spoiler,
        subredditId: world.subreddit.id,
        upvotes: post.score,
        downvotes: 0,
        url: post.link ?? world.permalink(post),
        isSticky: post.stickied,
        // Removed by a moderator, as Reddit uses the word here, whether or not as spam.
        spam: post.spam || post.removed,
        deleted: post.deleted,
        languageCode: "en",
        updatedAt: 0,
        media: { type: "" },
        gildings: 0,
        score: post.score,
        numComments: world.commentsOf(post.id).length,
        thumbnail: "",
        crosspostParentId: "",
        permalink: world.permalink(post),
        isPoll: false,
        isPromoted: false,
        isMultiMedia: false,
        type: post.kind === "link" ? "link" : "text",
        unlisted: false,
        galleryImages: [],
        isImage: false,
        mediaUrls: [],
        isClubContent: false,
    });
    const commentV2 = (comment) => ({
        id: comment.id,
        parentId: comment.parentId,
        body: comment.body,
        author: comment.authorId,
        numReports: comment.reports.length,
        collapsedBecauseCrowdControl: false,
        spam: comment.spam || comment.removed,
        deleted: comment.deleted,
        createdAt: comment.createdAt,
        upvotes: comment.score,
        downvotes: 0,
        languageCode: "",
        // Reddit sends -1 here even for a comment that has been edited.
        lastModifiedAt: -1,
        gilded: false,
        score: comment.score,
        // Not the address a comment has elsewhere, with the post's title in it. A trigger's has the word "comment".
        permalink: `/r/${world.subreddit.name}/comments/${comment.postId.slice(3)}/comment/${comment.id.slice(3)}/`,
        hasMedia: false,
        postId: comment.postId,
        subredditId: world.subreddit.id,
        elementTypes: ["text"],
        mediaUrls: [],
    });
    /** Triggers run one at a time, in the order things happened. */
    let triggerChain = Promise.resolve();
    const fireTrigger = (name, payload) => {
        const endpoint = triggers[name];
        if (!endpoint)
            return triggerChain;
        const run = async () => {
            try {
                const result = await callInternal(noViewer, endpoint, { type: name.replace(/^on/, ""), subreddit: subredditV2(), ...payload() });
                world.record(result.ok ? "trigger" : "error", `${name} → ${result.status}`, result.data ?? result.text);
                if (!result.ok)
                    complain(`Trigger ${name}: ${result.text.slice(0, 400)}`);
            }
            catch (error) {
                world.record("error", `${name} failed`, describe(error));
            }
        };
        triggerChain = triggerChain.then(run);
        return triggerChain;
    };
    /** Who took something down, and why, as Reddit numbers them. The why has only ever come as "unknown". */
    const BY_ITS_AUTHOR = 1;
    const BY_A_MODERATOR = 3;
    const REASON_NOT_GIVEN = 4;
    const wireTriggers = () => {
        world.on("post:created", (post) => {
            const payload = () => ({ post: postV2(post), author: userV2(world.userById(post.authorId)) });
            void fireTrigger("onPostSubmit", payload);
            void fireTrigger("onPostCreate", payload);
        });
        world.on("post:deleted", (post) => {
            void fireTrigger("onPostDelete", () => ({ postId: post.id, author: userV2(world.userById(post.authorId)), createdAt: new Date(post.createdAt), deletedAt: new Date(), source: BY_ITS_AUTHOR, reason: REASON_NOT_GIVEN }));
        });
        world.on("comment:created", (comment) => {
            const post = world.post(comment.postId);
            const payload = () => ({ comment: commentV2(comment), author: userV2(world.userById(comment.authorId)), post: post && postV2(post) });
            void fireTrigger("onCommentSubmit", payload);
            void fireTrigger("onCommentCreate", payload);
        });
        world.on("comment:deleted", (comment) => {
            void fireTrigger("onCommentDelete", () => ({ commentId: comment.id, postId: comment.postId, parentId: comment.parentId, author: userV2(world.userById(comment.authorId)), createdAt: new Date(comment.createdAt), deletedAt: new Date(), source: BY_ITS_AUTHOR, reason: REASON_NOT_GIVEN }));
        });
        world.on("comment:created", (comment) => {
            // An app naming itself doesn't count.
            const mentions = comment.authorId === world.appUser.id ? undefined : mentionsIn(comment.body);
            if (mentions)
                void fireTrigger("onMentionInCommentCreate", () => ({ ...events.comment(comment), mentions }));
        });
        // Reddit leaves `previousBody` empty at present, and says not to lean on it.
        world.on("post:edited", (post) => void fireTrigger("onPostUpdate", () => ({ ...events.post(post), previousBody: "" })));
        world.on("comment:edited", (comment) => void fireTrigger("onCommentUpdate", () => ({ ...events.comment(comment), previousBody: "" })));
        world.on("post:marked", (post, what, by) => {
            // The author here is whoever changed it, which needn't be who posted it.
            if (what === "nsfw")
                void fireTrigger("onPostNsfwUpdate", () => ({ post: postV2(post), author: userV2(by), isNsfw: post.nsfw }));
            else
                void fireTrigger("onPostSpoilerUpdate", () => ({ post: postV2(post), author: userV2(by), isSpoiler: post.spoiler }));
        });
        // A report doesn't say who made it.
        world.on("post:reported", (post, reason) => void fireTrigger("onPostReport", () => ({ post: postV2(post), reason })));
        world.on("comment:reported", (comment, reason) => void fireTrigger("onCommentReport", () => ({ comment: commentV2(comment), reason })));
        world.on("moderated", (done) => {
            void fireTrigger("onModAction", () => events.moderation(done));
            // Reddit sends this one twice over, the same both times.
            if (done.action === "sticky")
                void fireTrigger("onModAction", () => events.moderation(done));
            // A removal is also a deletion as far as the delete triggers go, made by a moderator rather than the author.
            const spam = done.action.startsWith("spam");
            if (done.post && (spam || done.action === "removelink")) {
                const post = done.post;
                void fireTrigger("onPostDelete", () => ({ postId: post.id, author: userV2(world.userById(post.authorId)), createdAt: new Date(post.createdAt), deletedAt: new Date(), source: BY_A_MODERATOR, reason: REASON_NOT_GIVEN }));
            }
            if (done.comment && (spam || done.action === "removecomment")) {
                const comment = done.comment;
                void fireTrigger("onCommentDelete", () => ({ commentId: comment.id, postId: comment.postId, parentId: comment.parentId, author: userV2(world.userById(comment.authorId)), createdAt: new Date(comment.createdAt), deletedAt: new Date(), source: BY_A_MODERATOR, reason: REASON_NOT_GIVEN }));
            }
        });
        // The author here is whoever changed the flair, and the flair is on the post, where no flair at all means cleared.
        world.on("post:flaired", (post, by) => void fireTrigger("onPostFlairUpdate", () => ({ post: postV2(post), author: userV2(by) })));
        // The author here is a name, where everywhere else it's a user.
        world.on("post:filtered", (post, reason) => void fireTrigger("onAutomoderatorFilterPost", () => ({ post: postV2(post), removedAt: new Date(), reason, author: post.authorName })));
        world.on("comment:filtered", (comment, reason) => void fireTrigger("onAutomoderatorFilterComment", () => ({ comment: commentV2(comment), removedAt: new Date(), reason, author: comment.authorName })));
    };
    /** The parts several events share, each a snapshot of how things are when it's sent. */
    const events = {
        post: (post) => ({ post: postV2(post), author: userV2(world.userById(post.authorId)) }),
        comment: (comment) => {
            const post = world.post(comment.postId);
            return { comment: commentV2(comment), author: userV2(world.userById(comment.authorId)), post: post && postV2(post) };
        },
        moderation: (done) => {
            const target = done.comment ?? done.post;
            return {
                action: done.action,
                actionedAt: new Date(),
                moderator: userV2(done.moderator),
                targetUser: userV2(done.user ?? (target && world.userById(target.authorId))),
                targetPost: done.post && postV2(done.post),
                // What a comment is made of is left out here, where the comment's own triggers say it.
                targetComment: done.comment && { ...commentV2(done.comment), elementTypes: [] },
            };
        },
    };
    /** The app's own username where a comment calls on it, with whatever follows on that line as its arguments. */
    const mentionsIn = (body) => {
        const items = [...body.matchAll(new RegExp(`(?:^|[^\\w/])/?u/${appName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])([^\\n]*)`, "gi"))].map((match) => {
            const raw = (match[1] ?? "").trim();
            return { user: userV2(world.appUser), params: { raw, args: raw ? raw.split(/\s+/) : [] } };
        });
        return items.length ? { items } : undefined;
    };
    /**
     * What a trigger sent by hand carries: the event Reddit would send, about the post or comment given, or the newest
     * there is. For the triggers nothing in the emulator sets off yet, and for trying a handler without the lead-up.
     */
    const handSent = (name, by, post, comment) => {
        const about = name.replace(/^on/, "");
        const needPost = () => post ?? world.feed(true)[0] ?? fail(`There's no post to send ${name} about`);
        const needComment = () => comment ?? [...world.comments.values()].filter((found) => !found.deleted && (!post || found.postId === post.id)).at(-1) ?? fail(`There's no comment to send ${name} about`);
        const fail = (text) => {
            throw new Error(text);
        };
        switch (about) {
            case "AppInstall":
            case "AppUpgrade":
                return { installer: userV2(by ?? defaultUser()) };
            case "PostSubmit":
            case "PostCreate":
            case "PostFlairUpdate":
                return events.post(needPost());
            case "PostUpdate":
                return { ...events.post(needPost()), previousBody: "" };
            case "PostNsfwUpdate":
                return { ...events.post(needPost()), isNsfw: needPost().nsfw };
            case "PostSpoilerUpdate":
                return { ...events.post(needPost()), isSpoiler: needPost().spoiler };
            case "PostReport":
                return { post: postV2(needPost()), reason: "Sent by hand from devvit-emu" };
            case "PostDelete": {
                const gone = needPost();
                return { postId: gone.id, author: userV2(world.userById(gone.authorId)), createdAt: new Date(gone.createdAt), deletedAt: new Date(), source: 1, reason: 0 };
            }
            case "CommentSubmit":
            case "CommentCreate":
                return events.comment(needComment());
            case "CommentUpdate":
                return { ...events.comment(needComment()), previousBody: "" };
            case "CommentReport":
                return { comment: commentV2(needComment()), reason: "Sent by hand from devvit-emu" };
            case "CommentDelete": {
                const gone = needComment();
                return { commentId: gone.id, postId: gone.postId, parentId: gone.parentId, author: userV2(world.userById(gone.authorId)), createdAt: new Date(gone.createdAt), deletedAt: new Date(), source: 1, reason: 0 };
            }
            case "MentionInCommentCreate":
                return { ...events.comment(needComment()), mentions: mentionsIn(needComment().body) ?? { items: [{ user: userV2(world.appUser), params: { raw: "", args: [] } }] } };
            case "ModAction":
                return events.moderation({ action: "approvelink", moderator: by ?? world.appUser, post: needPost() });
            case "AutomoderatorFilterPost":
                return { post: postV2(needPost()), removedAt: new Date(), reason: "Sent by hand from devvit-emu", author: needPost().authorName };
            case "AutomoderatorFilterComment":
                return { comment: commentV2(needComment()), removedAt: new Date(), reason: "Sent by hand from devvit-emu", author: needComment().authorName };
            case "ModMail":
                // Modmail itself isn't emulated, so this is the notice of a message with nothing behind it to fetch.
                return {
                    messageAuthor: userV2(by ?? defaultUser()),
                    createdAt: new Date(),
                    messageAuthorType: "participant_user",
                    conversationState: "new",
                    conversationType: "sr_user",
                    isAutoGenerated: false,
                    conversationSubreddit: subredditV2(),
                    conversationId: "ModmailConversation_emu1",
                    messageId: "ModmailMessage_emu1",
                };
            default:
                return {};
        }
    };
    const runTask = async (name, data) => {
        const task = tasks[name];
        // Reddit takes a job for any name, and only says there's no such task when the job comes due. In its words.
        if (!task)
            throw new Error(`Job ${name} not found (devvit-emu: devvit.json has no scheduler task by that name.)`);
        const result = await callInternal(noViewer, task.endpoint, { name, data: data ?? task.data });
        world.record(result.ok ? "task" : "error", `Task ${name} → ${result.status}`, result.data ?? (result.text || undefined));
    };
    // The platform, as the app's server sees it
    /** Installs the app on a subreddit: makes the subreddit, and everything that's the installation's own. */
    const install = (subreddit) => {
        const made = new World({ appName, subreddit: subreddit.name, type: subreddit.type ?? config.subredditType, reddit });
        const installation = { world: made, saved: new Map(), settings: subreddit.settings, moderators: subreddit.moderators };
        // What follows from something happening in a subreddit happens in that subreddit: a trigger sent because a
        // post was made there goes to its installation, whoever made the post and from wherever.
        const emit = made.emit.bind(made);
        made.emit = (...args) => here.run(installation, () => emit(...args));
        installation.scheduler = createScheduler(made, (name, data) => here.run(installation, () => runTask(name, data)), limits);
        installation.blob = createBlob(made, limits);
        // What devvit.json asks for is all Reddit gives an app. Devvit works that out itself, so this reads its answer.
        const granted = (appConfig.permissions ?? {});
        installation.services = {
            ...Object.fromEntries(Object.entries(createReddit(made, limits)).map(([name, service]) => [name, permitted(service, granted.reddit?.enable, "reddit", "the Reddit API")])),
            RedisAPI: permitted(redis.plugin, granted.redis, "redis", "Redis"),
            MediaService: permitted(createMedia(made, limits), granted.media, "media", "media uploads"),
            Settings: createSettings({ global: settingValuesIn(settingFields("global")).map((field) => field.name), subreddit: [...subredditSettings] }, 
            // The emulator config's, then this subreddit's own there, then what's been saved from the shell's form.
            () => ({ ...config.settings, ...installation.settings, ...Object.fromEntries(savedForTheApp), ...Object.fromEntries(installation.saved) })),
            Scheduler: installation.scheduler.plugin,
            Notifications: createNotifications(made),
            Realtime: permitted(createRealtime(made), granted.realtime, "realtime", "realtime"),
            BlobService: permitted(installation.blob.service, granted.blob, "blob", "blob storage"),
        };
        installations.set(subreddit.name.toLowerCase(), installation);
        home ??= installation;
        here.run(installation, wireTriggers);
        made.on("change", shell.changed);
        made.on("realtime", shell.realtime);
        return installation;
    };
    /**
     * A plugin as the app gets it: itself if devvit.json asks for it, and otherwise something that refuses every
     * call and says what to add. Only a plain `false` refuses, which is what Devvit gives a permission that wasn't
     * asked for; if devvit.json couldn't be read there's nothing to go on, and everything is allowed.
     */
    const permitted = (service, allowed, permission, name) => {
        if (allowed !== false)
            return service;
        let told = false;
        return new Proxy(service, {
            get: (target, method) => {
                if (typeof method !== "string" || typeof target[method] !== "function")
                    return target[method];
                return async () => {
                    const text = `This app uses ${name} without asking for it. Add "${permission}": true under "permissions" in devvit.json, or Reddit won't provide it.`;
                    if (!told)
                        world.record("error", text);
                    told = true;
                    throw new Error(`devvit-emu: ${text}`);
                };
            },
        });
    };
    // Devvit's server isn't loaded yet. Once it is, this reads the metadata of the request it's handling.
    let requestMetadata = () => undefined;
    installPlatform({
        // The subreddit's own, for whichever one the app's code is running for.
        services: () => at().services,
        metadata: () => requestMetadata(),
        appConfig,
        asUserScopes,
        settings: { app: settingFields("global"), installation: settingFields("subreddit") },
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
    watchServerFetch({
        enabled: appConfig.permissions?.http?.enable,
        domains: (appConfig.permissions?.http?.domains ?? []),
        get seconds() {
            return limits.fetchSeconds;
        },
        // Reddit's media host doesn't have the pictures uploaded here, and its bucket not the objects; the emulator does.
        answer(url, method, request) {
            if (blob.owns(url))
                return blob.answer(request());
            const item = url.hostname === MEDIA_HOST ? mediaNamed(url.pathname.slice(1)) : undefined;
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
        const context = bridgeContext(world, asSeen(viewer), { mode, entrypoints: entrypointUrls(), asUserScopes, share: query.get("share") ?? undefined, experiments: experimentsNow() });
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
	var REAL = ${JSON.stringify(`https://${MEDIA_HOST}/emu`)}
	var LOCAL = "/__emu/media/emu"
	var fix = function (value) {
		return typeof value === "string" && value.indexOf(REAL) !== -1 ? value.split(REAL).join(LOCAL) : value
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
    const viteServer = await vite.createServer({
        ...userConfig,
        configFile: false,
        root: clientRoot,
        publicDir: userConfig.publicDir ?? publicDir ?? false,
        envDir: userConfig.envDir ?? root,
        mode: "development",
        appType: "mpa",
        // Vite marks what it and its plugins write into a page with this, so the page's policy lets those through.
        html: { ...userConfig.html, cspNonce: pageNonce },
        clearScreen: false,
        logLevel: userConfig.logLevel ?? "warn",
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
    });
    const ssr = viteServer.environments?.ssr;
    const runner = vite.createServerModuleRunner && ssr ? vite.createServerModuleRunner(ssr, { hmr: false }) : undefined;
    const importModule = (file) => (runner ? runner.import(file) : viteServer.ssrLoadModule(file));
    const configFile = options.configFile ? path.resolve(root, options.configFile) : CONFIG_NAMES.map((name) => path.join(root, name)).find((file) => fs.existsSync(file));
    const loadConfig = async () => {
        if (!configFile)
            return;
        const module = await importModule(configFile);
        config = (module.default ?? module.config ?? {});
        Object.assign(limits, resolveLimits(config.limits));
    };
    const serverEntry = () => {
        const candidates = config.server ? [config.server] : SERVER_ENTRIES;
        return candidates.map((file) => path.resolve(root, file)).find((file) => fs.existsSync(file));
    };
    /** Loads the app's server entry afresh. The world is the emulator's, so it outlives the reload. */
    const loadServer = (reason) => {
        serverLoading = (async () => {
            const entry = serverEntry();
            if (!entry) {
                serverError = config.server
                    ? `No server entry at ${config.server}, which is what "server" in the emulator config names.`
                    : `No server entry found (looked for index.ts, index.js or index.mjs in ${SERVER_FOLDERS.join(", ")}). Set "server" in the emulator config.`;
                return;
            }
            appServer = undefined;
            serverError = undefined;
            try {
                // Run every module again. Vite has already dropped its copy of the files that changed; the rest come from its cache.
                if (runner)
                    runner.clearCache();
                else
                    viteServer.moduleGraph.invalidateAll();
                await importModule(entry);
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
        })();
        return serverLoading;
    };
    // The seed API
    const sdk = (await importFromProject("@devvit/web/server"));
    requestMetadata = requestMetadataOf(sdk);
    const resolveUser = (ref) => {
        if (ref === null)
            return undefined;
        if (ref === undefined)
            return defaultUser();
        if (typeof ref === "string")
            return world.userById(ref.startsWith("t2_") ? ref : undefined) ?? world.userNamed(ref);
        // An id may come without its `t2_`, which is how an app's own data tends to keep one.
        const id = ref.id ? world.userId(ref.id) : undefined;
        return (id ? world.userById(id) : world.userByName(ref.name)) ?? world.addUser({ name: ref.name, ...(id ? { id } : {}) });
    };
    const resolvePost = (ref) => {
        if (!ref)
            return undefined;
        const text = typeof ref === "string" ? ref : "id" in ref ? ref.id : ref.url;
        return world.findPost(/\/comments\/([a-z0-9]+)/i.exec(text)?.[1] ?? text);
    };
    const postInfo = (post) => Object.assign(Object.create(post), { url: `https://www.reddit.com${world.permalink(post)}`, permalink: world.permalink(post) });
    /** Someone to act as, in the subreddit this is asked for in, wherever what they're given to do is then called from. */
    const actor = (viewer, where = at()) => {
        const fetchAs = (urlPath, init) => here.run(where, () => callApp(viewer, urlPath, init));
        const json = async (urlPath, init) => {
            const response = await fetchAs(urlPath, init);
            const text = await response.text();
            if (!response.ok)
                throw new Error(`${init.method} ${urlPath} as ${viewer.user?.name ?? "nobody"} answered ${response.status}: ${text.slice(0, 500)}`);
            return (text ? JSON.parse(text) : undefined);
        };
        return {
            user: viewer.user,
            viewedPost: viewer.post && postInfo(viewer.post),
            viewing: (post) => here.run(where, () => actor({ user: viewer.user, post: resolvePost(post) }, where)),
            as: (user) => here.run(where, () => actor({ user: resolveUser(user), post: viewer.post }, where)),
            fetch: fetchAs,
            get: (urlPath) => json(urlPath, { method: "GET" }),
            post: (urlPath, body) => json(urlPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }),
            async ask(urlPath, body) {
                const response = await fetchAs(urlPath, body === undefined ? { method: "GET" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
                const text = await response.text();
                let data;
                try {
                    data = response.ok && text ? JSON.parse(text) : undefined;
                }
                catch {
                    // An answer that isn't JSON has no data to give.
                }
                return { ok: response.ok, status: response.status, data };
            },
            run: (async (fn) => {
                began();
                try {
                    return await here.run(where, () => appWork.run(true, () => sdk.runWithContext(sdk.Context(contextHeaders(world, asSeen(viewer))), fn)));
                }
                finally {
                    ended();
                }
            }),
        };
    };
    /** Who says something in a subreddit when nobody is named: the app's account where it's installed, and the first user where it isn't. */
    const itsOwnVoice = () => (world.app ? world.appUser : (defaultUser() ?? world.userNamed("someone")));
    const emu = {
        appName,
        get subreddit() {
            return world.subreddit;
        },
        get users() {
            return [...world.users.values()].filter((user) => user.listed);
        },
        as: (user, post) => actor({ user: resolveUser(user), post: resolvePost(post) }),
        createPost(input) {
            const { author, text, heightPixels, createdAt, label, ...rest } = input;
            return postInfo(world.createPost({
                ...rest,
                author: author === undefined ? itsOwnVoice() : (resolveUser(author) ?? itsOwnVoice()),
                ...(text !== undefined ? { kind: "self", body: text } : {}),
                ...(heightPixels ? { styles: { heightPixels } } : {}),
                ...(createdAt !== undefined ? { createdAt: Number(createdAt) } : {}),
                label,
            }));
        },
        addComment(input) {
            const onComment = typeof input.on === "string" && input.on.startsWith("t1_") ? world.comment(input.on) : undefined;
            const post = onComment ? world.post(onComment.postId) : resolvePost(input.on);
            if (!post)
                throw new Error(`addComment: no post or comment matches ${JSON.stringify(input.on)}`);
            return world.createComment({
                postId: post.id,
                parentId: (onComment?.id ?? post.id),
                // A comment is from the default viewer unless it says otherwise; `null` isn't anybody, so the app's account.
                author: resolveUser(input.author) ?? itsOwnVoice(),
                body: input.text,
                ...(input.createdAt !== undefined ? { createdAt: Number(input.createdAt) } : {}),
            });
        },
        post: (ref) => {
            const post = resolvePost(ref);
            return post && postInfo(post);
        },
        posts: () => world.feed().map(postInfo),
        label(ref, label) {
            const post = resolvePost(ref);
            if (!post)
                throw new Error(`label: no post matches ${JSON.stringify(ref)}`);
            post.label = label;
            world.changed();
        },
        writeWiki(page, content, options = {}) {
            world.editWiki(`v1:${page.toLowerCase()}`, page, content, options.reason ?? "", itsOwnVoice(), options.subreddit ?? world.subreddit.name);
        },
        wikiPage: (page, options = {}) => world.wikiOf(options.subreddit ?? world.subreddit.name).get(`v1:${page.toLowerCase()}`)?.revisions.at(-1)?.content,
        trigger: (name) => fireTrigger(name, () => ({ installer: userV2(defaultUser()) })),
        advance: (ms) => advanceClock(ms),
        runTask,
        log(text) {
            say(text);
            world.record("info", text);
        },
        get subreddits() {
            return [...installations.values()].map(({ world: one }) => one.subreddit);
        },
        elsewhere: (name) => elsewhereFor(name),
        in(name) {
            const there = name ? installed(name) : undefined;
            if (!there)
                throw new Error(`in: the app isn't installed on r/${name}. It's on ${[...installations.values()].map(({ world: one }) => `r/${one.subreddit.name}`).join(", ")}: add to \`subreddits\` in the emulator config.`);
            // The same, with everything it does done there.
            return new Proxy(emu, {
                get(target, key) {
                    const value = here.run(there, () => Reflect.get(target, key, target));
                    return typeof value === "function" ? (...args) => here.run(there, () => value.apply(target, args)) : value;
                },
            });
        },
    };
    const elsewhereFor = (name) => {
        const there = elsewhere.get(String(name).toLowerCase());
        if (!there)
            throw new Error(`elsewhere: there's no r/${name} for the app to read. Add it to \`elsewhere\` in the emulator config${installed(name) ? ", or use `emu.in`, since the app is installed on it" : ""}.`);
        const the = (key) => {
            const value = emu[key];
            return (typeof value === "function" ? (...args) => here.run(there, () => value.apply(emu, args)) : here.run(there, () => emu[key]));
        };
        return {
            subreddit: there.world.subreddit,
            // The app's own kind of post is only where the app is.
            createPost: (input) => here.run(there, () => emu.createPost({ text: "", ...input })),
            addComment: the("addComment"),
            post: the("post"),
            posts: the("posts"),
            writeWiki: the("writeWiki"),
            wikiPage: the("wikiPage"),
        };
    };
    // The seed's API is there to be imported too, by whatever a seed calls: `import { emu } from "devvit-emu"`. The
    // package may be another copy of this code than the one that's running, so it's found through `globalThis`. It's
    // the `emu` of whichever subreddit is being acted in.
    const SEED = Symbol.for("devvit-emu.seed");
    globalThis[SEED] = () => (at() === home ? emu : emu.in(at().world.subreddit.name));
    // Building the world
    /** Moves the clock on and lets the scheduler catch up, then says what time it has become. */
    const advanceClock = async (ms) => {
        const from = Date.now();
        clock.advance(ms);
        for (const one of installations.values())
            await one.scheduler.moved(from, Date.now());
        await triggerChain;
        world.record("info", `The clock moved on. It's now ${new Date().toLocaleString()}.`);
    };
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
        try {
            const users = config.users?.length ? config.users : [{ name: "dev_mod", moderator: true }, { name: "dev_user" }];
            for (const one of installations.values()) {
                here.run(one, () => {
                    world.addUser({ name: appName, app: true, moderator: true });
                    // The same people everywhere, as on Reddit. Who moderates is each subreddit's own business.
                    const moderates = (name) => one.moderators?.some((moderator) => moderator.toLowerCase() === name.toLowerCase());
                    for (const user of users)
                        world.addUser({ ...user, listed: true, ...(one.moderators ? { moderator: moderates(user.name) } : {}) });
                    scheduler.start(tasks, config.cron !== false);
                    for (const field of settingValuesIn([...settingFields("global"), ...settingFields("subreddit")])) {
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
            // Installed on each, the app is told so on each.
            if (config.installTrigger !== false)
                for (const one of installations.values())
                    await here.run(one, () => fireTrigger("onAppInstall", () => ({ installer: userV2(defaultUser()) })));
            await config.seed?.(emu);
            await triggerChain;
            // An app that makes no posts of its own, like a mod tool, still needs something on the subreddit to act on.
            if (!config.seed && !Object.keys(entrypointConfigs).length && world.posts.size === 0)
                sampleThread();
            phase = "ready";
            // Seeding is over, and what it left in the server's memory goes like anything else.
            began();
            ended();
            const filled = [...installations.values()].map(({ world: one }) => `r/${one.subreddit.name} (${one.feed().length} posts, ${one.comments.size} comments)`);
            say(`${paint(32, "✓")} ${filled.length > 1 ? filled.join(", ") : `r/${world.subreddit.name}`} ${filled.length > 1 ? "are" : "is"} ready${filled.length > 1 ? "" : `: ${world.feed().length} posts, ${world.comments.size} comments`} (${Date.now() - started}ms)`);
        }
        catch (error) {
            phase = "error";
            bootError = describe(error);
            complain(`Seeding failed:\n${bootError}`);
        }
        for (const { world: one } of installations.values())
            one.changed();
    };
    /** Empties Reddit and Redis and seeds again, as a fresh start would. The app's server keeps running. */
    const reset = async () => {
        await triggerChain;
        clock.reset();
        for (const one of installations.values()) {
            one.world.reset();
            one.blob.clear();
            one.saved.clear();
            one.scheduler.clear();
        }
        for (const one of elsewhere.values())
            one.world.reset();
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
        forms,
        entrypointConfigs,
        saveSetting,
        settingFields,
        settingValuesIn,
        settingNow,
        webviewOrigin,
        entrypointUrls,
        defaultUser,
        bridgeFor,
        serveMedia,
        callInternal,
        runTask,
        handSent,
        fireTrigger,
        reset,
        advanceClock,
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
        throw new Error(`Couldn't load ${path.relative(root, configFile ?? "")}:\n${describe(error)}`);
    }
    // The subreddits the config names, or the one there's always been.
    const named = config.subreddits?.length ? config.subreddits.map((one) => (typeof one === "string" ? { name: one } : one)) : [{ name: config.subreddit ?? devvitJson.dev?.subreddit ?? `${appName}_dev` }];
    for (const one of named)
        install(one);
    for (const one of config.elsewhere ?? []) {
        const { name, type } = typeof one === "string" ? { name: one, type: undefined } : one;
        if (installations.has(name.toLowerCase()))
            throw new Error(`devvit-emu: r/${name} is in both \`subreddits\` and \`elsewhere\`. The app is installed on a subreddit or it isn't.`);
        // Public unless it's said: it's somebody else's subreddit, and most of those are.
        elsewhere.set(name.toLowerCase(), { world: new World({ appName, subreddit: name, type: type ?? "public", reddit, app: false }) });
    }
    shellPort = await freePortPair(options.port ?? config.port ?? 5300);
    webviewPort = shellPort + 1;
    await new Promise((resolve) => internalServer.listen(0, "127.0.0.1", resolve));
    internalPort = internalServer.address().port;
    await new Promise((resolve) => shell.server.listen(shellPort, "127.0.0.1", resolve));
    await viteServer.listen(webviewPort);
    void loadServer();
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
    const companions = [...ownBuild, ...(config.alongside ?? [])].map((command) => {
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
    if (options.open)
        spawn(process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open", [shellOrigin()], { stdio: "ignore", detached: true, shell: process.platform === "win32" }).unref();
    return {
        url: shellOrigin(),
        webviewUrl: webviewOrigin(),
        /** Settles once the first seeding has finished, whether or not it worked. */
        ready: booted.then(() => ({ phase, error: bootError })),
        emu,
        reset,
        async close() {
            stopCompanions();
            delete globalThis[SEED];
            for (const one of installations.values())
                one.scheduler.clear();
            shell.close();
            internalServer.close();
            await viteServer.close();
        },
    };
}
