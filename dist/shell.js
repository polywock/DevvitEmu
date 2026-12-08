// The shell's side of the emulator: what the page in the browser (ui/, built into shell/) is served and told. How
// Reddit stands, as one snapshot, what can be done to it from the page, and the page's own files.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { clock } from "./clock.js";
import { refusal } from "./guard.js";
import { complain, describe, readBody, sendJson } from "./io.js";
import { byteSize, readable } from "./limits.js";
import { EXTENSIONS, MEDIA_HOST } from "./plugins/platform.js";
import { richtextToText } from "./plugins/reddit.js";
import { fromMarkdown, fromRichtext } from "./rich.js";
/** How much of the activity log the shell is given: the newest lines. */
const LOG_SHOWN = 150;
/** What `redisCompressed` puts before a value it has packed: gzip, in base64. */
const PACKED = "__gz:b64__:";
const MODERATION = ["remove", "spam", "approve", "lock", "unlock", "sticky", "unsticky"];
// The shell's files sit beside `src` and the compiled `dist`, so this finds them from either.
const SHELL_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../shell");
/** Inline post heights in pixels. `short` is an estimate; the other two are Reddit's. */
const HEIGHTS = { short: 160, regular: 320, tall: 512 };
const STYLE_HEIGHTS = { 1: 320, 2: 512 };
const CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
};
export function createShell(p) {
    const { appName, appConfig, redis, limits, menuItems, tasks, triggers, forms, entrypointConfigs, saveSetting, settingFields, settingValuesIn, settingNow, webviewOrigin, entrypointUrls, defaultUser, bridgeFor, serveMedia, callInternal, runTask, handSent, fireTrigger, reset, advanceClock } = p;
    const postHeight = (post) => {
        if (post.styles?.heightPixels)
            return post.styles.heightPixels;
        if (post.styles?.height && STYLE_HEIGHTS[post.styles.height])
            return STYLE_HEIGHTS[post.styles.height];
        const height = entrypointConfigs[post.entry]?.height ?? entrypointConfigs.default?.height ?? "tall";
        return typeof height === "number" ? height : (HEIGHTS[height] ?? 512);
    };
    /** How things stand, for GET /__emu/state. */
    /**
     * Where the shell finds something the app uploaded, by the address the app was given for it. That address is on
     * Reddit's media host, which doesn't have it. The emulator does.
     */
    const mediaAt = (url) => {
        const name = new RegExp(`^https?://${MEDIA_HOST.replace(/\./g, "\\.")}/(emu[0-9a-z]+(?:\\.[a-z0-9]+)?)$`, "i").exec(url)?.[1];
        return name ? `/__emu/media/${name}` : url;
    };
    /** A post's or a comment's text as Reddit would draw it: from what it was written as, rich text or Markdown. */
    const drawn = (thing) => (thing.richtext !== undefined ? fromRichtext(thing.richtext, mediaAt) : fromMarkdown(thing.body));
    /** Everything the app has uploaded, newest first. */
    const mediaUploads = () => ({
        uploads: [...p.world.media.values()]
            .map((item) => {
            const name = `${item.id}.${EXTENSIONS[item.contentType] ?? "bin"}`;
            return { id: item.id, type: item.type, contentType: item.contentType, size: item.bytes?.length ?? 0, at: item.at, url: `https://${MEDIA_HOST}/${name}`, src: `/__emu/media/${name}` };
        })
            .reverse(),
    });
    const snapshot = () => ({
        phase: p.phase,
        error: p.bootError,
        serverError: p.serverError,
        runId: p.world.runId,
        app: { name: appName, version: p.world.appVersion },
        subreddit: { ...p.world.subreddit, subscribers: p.world.subscribers.size },
        subreddits: p.subreddits(),
        webviewOrigin: webviewOrigin(),
        entrypoints: entrypointUrls(),
        users: [...p.world.users.values()].filter((user) => user.listed).map((user) => ({ id: user.id, name: user.name, moderator: user.moderator })),
        // How far ahead of the real time the emulator's clock is.
        clock: clock.offset,
        // The settings devvit.json declares, each with what it's set to. A secret says only whether it's set.
        settings: ["subreddit", "global"].flatMap((scope) => {
            const describe = (field, group) => field.type === "group"
                ? field.fields.flatMap((child) => describe(child, field.label))
                : [{ scope, group, name: field.name, type: field.type, label: field.label ?? field.name, helpText: field.helpText, placeholder: field.placeholder, options: field.options, isSecret: !!field.isSecret, defaultValue: field.defaultValue, value: field.isSecret ? undefined : settingNow(field), isSet: settingNow(field) !== undefined }];
            return settingFields(scope).flatMap((field) => describe(field));
        }),
        // Who's banned just now, by id.
        banned: [...p.world.users.values()].filter((user) => p.world.standing("banned", user)).map((user) => user.id),
        muted: [...p.world.users.values()].filter((user) => p.world.standing("muted", user)).map((user) => user.id),
        // Flair by user id, and every private message, for the shell to show whoever is looking what's theirs.
        userFlair: Object.fromEntries(p.world.userFlair),
        messages: p.world.messages,
        appUser: p.world.appUser.name,
        posts: p.world.feed(true).map((post) => ({
            id: post.id,
            removed: post.removed,
            approved: post.approved,
            reports: post.reports,
            title: post.title,
            author: post.authorName,
            authorId: post.authorId,
            createdAt: post.createdAt,
            kind: post.kind,
            body: post.kind === "custom" ? richtextToText(post.body) : post.body,
            rich: post.kind === "self" ? drawn(post) : undefined,
            link: post.link,
            entry: post.entry,
            height: postHeight(post),
            label: post.label,
            nsfw: post.nsfw,
            spoiler: post.spoiler,
            locked: post.locked,
            stickied: post.stickied,
            distinguished: post.distinguished,
            flair: post.flair,
            score: post.score,
            permalink: p.world.permalink(post),
            postData: post.postData,
            comments: p.world.commentsOf(post.id).length,
        })),
        comments: [...p.world.comments.values()]
            .filter((comment) => !comment.deleted)
            .map((comment) => ({
            id: comment.id,
            postId: comment.postId,
            parentId: comment.parentId,
            author: comment.authorName,
            authorId: comment.authorId,
            body: comment.body,
            rich: drawn(comment),
            createdAt: comment.createdAt,
            distinguished: comment.distinguished,
            stickied: comment.stickied,
            locked: comment.locked,
            removed: comment.removed,
            approved: comment.approved,
            reports: comment.reports,
            score: comment.score,
        })),
        menu: menuItems.map((item, index) => ({ index, label: item.label, description: item.description, forUserType: item.forUserType, location: item.location })),
        tasks: Object.entries(tasks).map(([name, task]) => ({ name, cron: task.cron, endpoint: task.endpoint })),
        jobs: p.scheduler.jobs().filter((job) => job.source === "app").map((job) => ({ id: job.id, name: job.name, runAt: job.runAt, cron: job.cron })),
        triggers: Object.keys(triggers),
        blob: appConfig.permissions?.blob === true,
        media: appConfig.permissions?.media === true,
        // Whether devvit.json asks for realtime: a page that connects without it gets nothing, there or here.
        realtime: appConfig.permissions?.realtime !== false,
        cron: p.config.cron !== false,
        log: p.world.log.slice(-LOG_SHOWN),
    });
    const thingNamed = (id) => {
        const found = String(id).startsWith("t1_") ? p.world.comment(String(id)) : p.world.post(String(id));
        if (!found || found.deleted)
            throw new Error(`There's no post or comment ${id}`);
        return found;
    };
    const moderator = (user) => {
        if (!user?.moderator)
            throw new Error("Only a moderator can do that");
        return user;
    };
    const setBanned = (targetUserId, banned, by, reason) => {
        const target = p.world.userById(targetUserId);
        if (!target)
            throw new Error("No such user");
        p.world.setStanding("banned", target, banned, moderator(by), { reason: String(reason || "Banned from the shell") });
        return {};
    };
    /**
     * Everything the page can ask to have done, by name, as shell-api.ts lists it: each is handed what was sent and
     * who's doing it. What was sent is typed as that says, but it came over the network, so each still makes sure of
     * what it reads.
     */
    const actions = {
        comment(sent, user) {
            if (!user)
                throw new Error("Log in to comment");
            if (p.world.standing("banned", user))
                throw new Error(`u/${user.name} is banned from r/${p.world.subreddit.name}`);
            const parent = String(sent.parentId);
            const postId = (parent.startsWith("t1_") ? p.world.comment(parent)?.postId : parent);
            if (!postId || !p.world.post(postId))
                throw new Error("No such post");
            return { id: p.world.createComment({ postId, parentId: parent, author: user, body: String(sent.text) }).id };
        },
        deletePost(sent) {
            const post = p.world.post(sent.postId);
            if (post)
                p.world.deletePost(post);
            return {};
        },
        deleteComment(sent) {
            const comment = p.world.comment(sent.commentId);
            if (comment)
                p.world.deleteComment(comment);
            return {};
        },
        report(sent, user) {
            if (!user)
                throw new Error("Log in to report");
            p.world.report(thingNamed(sent.targetId), String(sent.reason || "No reason given"));
            return {};
        },
        moderate(sent, user) {
            const by = moderator(user);
            const kind = String(sent.kind);
            if (!MODERATION.includes(kind))
                throw new Error(`"${kind}" isn't something a moderator does here`);
            p.world.moderate(kind, thingNamed(sent.targetId), by);
            return {};
        },
        mark(sent, user) {
            const post = p.world.post(sent.postId);
            if (!post)
                throw new Error("No such post");
            if (!user || !(user.moderator || user.id === post.authorId))
                throw new Error("Only the author or a moderator can do that");
            p.world.mark(post, sent.what === "spoiler" ? "spoiler" : "nsfw", !!sent.value, user);
            return {};
        },
        async clock(sent) {
            if (sent.reset) {
                clock.reset();
                p.world.record("info", `The clock is back to the real time.`);
            }
            else
                await advanceClock(Number(sent.advance));
            // How far on the clock is is part of how things stand, and what's in Redis follows the time: a key whose
            // time has come is gone. Neither is said by the line this leaves in the log, which is the log's alone.
            p.world.changed("state");
            p.world.changed("redis");
            return { clock: clock.offset };
        },
        async settings(sent, user) {
            // What a moderator sets for the installation, and what the developer sets for the app, from one form.
            const all = settingValuesIn([...settingFields("global"), ...settingFields("subreddit")]);
            const subreddit = new Set(settingValuesIn(settingFields("subreddit")).map((field) => field.name));
            const errors = {};
            const accepted = new Map();
            for (const [name, given] of Object.entries((sent.values ?? {}))) {
                const field = all.find((found) => found.name === name);
                if (!field)
                    continue;
                if (subreddit.has(name) && !user?.moderator)
                    throw new Error("Only a moderator can change the subreddit's settings");
                // As Reddit keeps them: a number as a number, a choice as the list of what's chosen.
                const value = field.type === "number" ? (given === "" || given === undefined ? undefined : Number(given)) : field.type === "boolean" ? !!given : field.type === "select" || field.type === "multiSelect" ? [given ?? []].flat().map(String) : String(given ?? "");
                if (byteSize(value) > limits.settingValue) {
                    errors[name] = `This is ${readable(byteSize(value))}. Reddit's limit for a setting's value is ${readable(limits.settingValue)}.`;
                    continue;
                }
                if (field.validationEndpoint) {
                    const checked = await callInternal({ user, post: undefined }, String(field.validationEndpoint), { value, isEditing: true });
                    if (!checked.ok)
                        errors[name] = `The app's check answered ${checked.status}`;
                    else if (checked.data?.success === false)
                        errors[name] = String(checked.data.error ?? "The app refused this value");
                    if (errors[name])
                        continue;
                }
                accepted.set(name, value);
            }
            if (Object.keys(errors).length)
                return { ok: false, errors };
            for (const [name, value] of accepted)
                saveSetting(name, value);
            p.world.record("info", `Settings saved: ${[...accepted.keys()].join(", ") || "nothing changed"}`);
            return { ok: true };
        },
        ban: (sent, user) => setBanned(sent.targetUserId, true, user, sent.reason),
        unban: (sent, user) => setBanned(sent.targetUserId, false, user),
        mute(sent, user) {
            const target = p.world.userById(sent.targetUserId);
            if (!target)
                throw new Error("No such user");
            p.world.setStanding("muted", target, true, moderator(user), { note: String(sent.note || "Muted from the shell") });
            return {};
        },
        unmute(sent, user) {
            const target = p.world.userById(sent.targetUserId);
            if (!target)
                throw new Error("No such user");
            p.world.setStanding("muted", target, false, moderator(user));
            return {};
        },
        flair(sent, user) {
            const target = p.world.userById(sent.targetUserId);
            if (!target)
                throw new Error("No such user");
            const text = String(sent.text ?? "").trim();
            // Reddit's limit for a flair's text. Nothing in it takes the flair away.
            if (text.length > 64)
                throw new Error("A flair's text is 64 characters at most");
            // The colours a flair has, which an app may have given it, are kept when its text is changed.
            const had = p.world.userFlair.get(target.id);
            p.world.setUserFlair(target, text ? { cssClass: "", templateId: "", backgroundColor: "transparent", textColor: "dark", ...had, text } : undefined, moderator(user));
            return {};
        },
        automod(sent) {
            p.world.filter(thingNamed(sent.targetId), String(sent.reason || "Held back by AutoModerator"));
            return {};
        },
        async menu(sent, user) {
            const item = menuItems[Number(sent.index)];
            if (!item)
                throw new Error("No such menu item");
            const post = sent.location === "post" ? p.world.post(sent.targetId) : sent.location === "comment" ? p.world.post(p.world.comment(sent.targetId)?.postId) : undefined;
            const result = await callInternal({ user, post }, item.endpoint, { location: sent.location, targetId: sent.targetId });
            p.world.record(result.ok ? "menu" : "error", `Menu "${item.label}" → ${result.status}`, result.data ?? (result.text || undefined));
            return { ok: result.ok, status: result.status, ui: result.data ?? {} };
        },
        async form(sent, user) {
            const endpoint = forms[String(sent.name)];
            if (!endpoint)
                throw new Error(`devvit.json has no form named "${sent.name}"`);
            const result = await callInternal({ user, post: p.world.post(sent.postId) }, endpoint, sent.values ?? {});
            p.world.record(result.ok ? "form" : "error", `Form "${sent.name}" → ${result.status}`, result.data ?? (result.text || undefined));
            return { ok: result.ok, status: result.status, ui: result.data ?? {} };
        },
        async task(sent) {
            await runTask(String(sent.name));
            return {};
        },
        async trigger(sent, user) {
            const name = String(sent.name);
            // Worked out now, so that having nothing to send it about is an answer and not a line in the log.
            const payload = handSent(name, user, p.world.post(sent.postId), p.world.comment(sent.commentId));
            await fireTrigger(name, () => payload);
            return {};
        },
        reset() {
            void reset();
            return {};
        },
        log(sent) {
            p.world.record((sent.kind ?? "info"), String(sent.text), sent.detail);
            return {};
        },
        async redisSet(sent) {
            const [scope, key] = [String(sent.scope), String(sent.key)];
            if (!key)
                throw new Error("A key needs a name");
            // What `redisCompressed` had packed is packed again, by its own rule: when that comes out shorter.
            const was = redis.read(scope, key);
            const repack = (text, before) => {
                if (typeof before !== "string" || !before.startsWith(PACKED))
                    return text;
                const packed = `${PACKED}${gzipSync(text).toString("base64")}`;
                return packed.length < text.length ? packed : text;
            };
            const contents = sent.contents;
            const kept = typeof contents === "string"
                ? repack(contents, was)
                : Array.isArray(contents)
                    ? contents
                    : Object.fromEntries(Object.entries(contents).map(([field, text]) => [field, repack(String(text), was && typeof was === "object" && !Array.isArray(was) ? was[field] : undefined)]));
            await redis.replace(scope, key, kept);
            return {};
        },
        async redisDelete(sent) {
            await redis.remove(String(sent.scope), String(sent.key));
            return {};
        },
        wikiWrite(sent, user) {
            const of = String(sent.subreddit || p.world.subreddit.name);
            const name = String(sent.page ?? "").trim();
            if (!name)
                throw new Error("A wiki page needs a name");
            const key = `${sent.wiki === 2 ? "v2" : "v1"}:${name.toLowerCase()}`;
            const write = () => void p.world.editWiki(key, p.world.wikiOf(of).get(key)?.name ?? name, String(sent.content ?? ""), String(sent.reason || "Edited from the shell"), user ?? p.world.appUser, of);
            // On a subreddit the app is installed on, it's that subreddit's own doing, and goes in its own log.
            if (p.subreddits().some((one) => one.name.toLowerCase() === of.toLowerCase()))
                p.within(of, write);
            else
                write();
            return {};
        },
        async redisExpire(sent) {
            if (!Number.isFinite(Number(sent.expiresAt)))
                throw new Error("When the key is to go has to be a time, in milliseconds");
            await redis.expireAt(String(sent.scope), String(sent.key), Number(sent.expiresAt));
            return {};
        },
    };
    /** Does what was asked in a POST to /__emu/act: `type` names the action, `userId` who's doing it, the rest is what it takes. */
    const act = async (sent) => {
        const user = sent.userId === "none" ? undefined : (p.world.userById(sent.userId) ?? defaultUser());
        if (!Object.hasOwn(actions, sent.type))
            throw new Error(`Unknown action "${sent.type}"`);
        return actions[sent.type](sent, user);
    };
    /** One Redis key, for GET /__emu/redis/key. */
    const redisValue = (scope, key) => {
        const found = redis.look(scope, key);
        if (!found)
            return { found: false };
        const value = redis.read(scope, key);
        // Values written through `redisCompressed` are gzip in base64; show what they hold.
        const unpack = (text) => {
            if (!text.startsWith(PACKED))
                return text;
            try {
                return gunzipSync(Buffer.from(text.slice(PACKED.length), "base64")).toString("utf8");
            }
            catch {
                return text;
            }
        };
        const contents = typeof value === "string" ? unpack(value) : Array.isArray(value) ? value : Object.fromEntries(Object.entries(value).map(([field, text]) => [field, unpack(text)]));
        return { found: true, ...found, contents };
    };
    /** Every wiki page there is, for GET /__emu/wiki: this subreddit's first, then the others' by name. */
    const wikiPages = () => {
        const named = new Map(p.subreddits().map((one) => [one.name.toLowerCase(), one.name]));
        const own = p.world.subreddit.name.toLowerCase();
        const pages = [...p.world.wikis].flatMap(([subreddit, wiki]) => [...wiki].map(([key, page]) => ({ subreddit: named.get(subreddit) ?? subreddit, page: page.name, wiki: key.startsWith("v2:") ? 2 : 1, revisions: page.revisions.length, at: page.revisions.at(-1)?.at ?? 0 })));
        const order = (page) => `${page.subreddit.toLowerCase() === own ? "0" : "1"} ${page.subreddit.toLowerCase()} ${page.page.toLowerCase()} ${page.wiki}`;
        return { pages: pages.sort((a, b) => (order(a) < order(b) ? -1 : 1)) };
    };
    /** One wiki page, for GET /__emu/wiki/page. */
    const wikiPage = (query) => {
        const page = p.world.wikiOf(query.get("of") || p.world.subreddit.name).get(`${query.get("wiki") === "2" ? "v2" : "v1"}:${(query.get("page") ?? "").toLowerCase()}`);
        const newest = page?.revisions.at(-1);
        if (!page || !newest)
            return { found: false };
        const revisions = page.revisions.map((revision) => ({ id: revision.id, at: revision.at, by: p.world.userById(revision.authorId)?.name ?? appName, reason: revision.reason }));
        return { found: true, content: newest.content, revisions: revisions.reverse() };
    };
    /** A page of the Redis keys, for GET /__emu/redis. */
    const redisKeys = (query) => {
        // This subreddit's keys, and the ones every subreddit shares. Another subreddit's are its own business.
        const others = new Set(p.subreddits().map((one) => one.id).filter((id) => id !== p.world.subreddit.id));
        const all = redis.keys().filter((entry) => !others.has(entry.scope));
        const match = (query.get("match") ?? "").toLowerCase();
        const matching = match ? all.filter((entry) => entry.key.toLowerCase().includes(match)) : all;
        const offset = Math.max(0, Math.floor(Number(query.get("offset"))) || 0);
        const limit = Math.min(1000, Math.max(1, Math.floor(Number(query.get("limit"))) || 200));
        return { keys: matching.slice(offset, offset + limit), matching: matching.length, total: all.length, scopes: [p.world.subreddit.id, ...(redis.global() ? ["global"] : [])] };
    };
    const eventClients = new Set();
    setInterval(() => {
        for (const client of eventClients)
            client.write(": ping\n\n");
    }, 25_000).unref();
    const server = http.createServer(async (req, res) => {
        try {
            const refused = refusal(req, p.shellPort, [p.shellPort, p.webviewPort]);
            if (refused)
                return sendJson(res, 403, { error: refused });
            const url = new URL(req.url ?? "/", "http://emu");
            const { pathname } = url;
            if (pathname.startsWith("/__emu/")) {
                // Everything the page asks is about one subreddit: the one it names, or the first.
                const wanted = url.searchParams.get("subreddit");
                if (wanted && !p.subreddits().some((one) => one.name.toLowerCase() === wanted.toLowerCase()))
                    return sendJson(res, 404, { error: `The app isn't installed on r/${wanted}` });
                const answered = await p.within(wanted, async () => {
                    if (pathname === "/__emu/state")
                        return sendJson(res, 200, snapshot());
                    if (pathname === "/__emu/events") {
                        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
                        // Everything, to begin with: whoever has just connected has none of it, or what it has is old.
                        res.write(`data: ${JSON.stringify({ changed: ["state", "log", "redis", "blob", "wiki", "media"] })}\n\n`);
                        eventClients.add(res);
                        req.on("close", () => eventClients.delete(res));
                        return;
                    }
                    if (pathname === "/__emu/bridge") {
                        const { viewer, context } = bridgeFor(url.searchParams);
                        const entry = url.searchParams.get("entry") ?? viewer.post?.entry ?? "default";
                        const urls = entrypointUrls();
                        return sendJson(res, 200, { name: JSON.stringify(context), src: url.searchParams.get("src") ?? urls[entry] ?? urls.default, height: viewer.post ? postHeight(viewer.post) : 512 });
                    }
                    if (pathname === "/__emu/act" && req.method === "POST") {
                        try {
                            return sendJson(res, 200, await act(JSON.parse((await readBody(req)) || "{}")));
                        }
                        catch (error) {
                            return sendJson(res, 400, { error: error.message });
                        }
                    }
                    if (pathname === "/__emu/wiki")
                        return sendJson(res, 200, wikiPages());
                    if (pathname === "/__emu/wiki/page")
                        return sendJson(res, 200, wikiPage(url.searchParams));
                    if (pathname === "/__emu/find")
                        return sendJson(res, 200, { permalink: p.findPost(url.searchParams.get("post") ?? "") });
                    if (pathname === "/__emu/blob")
                        return sendJson(res, 200, { objects: p.blob.list() });
                    if (pathname === "/__emu/media")
                        return sendJson(res, 200, mediaUploads());
                    if (pathname === "/__emu/log")
                        return sendJson(res, 200, { log: p.world.log.slice(-LOG_SHOWN) });
                    if (pathname === "/__emu/redis")
                        return sendJson(res, 200, redisKeys(url.searchParams));
                    if (pathname === "/__emu/redis/key")
                        return sendJson(res, 200, redisValue(url.searchParams.get("scope") ?? "", url.searchParams.get("key") ?? ""));
                    if (pathname.startsWith("/__emu/media/"))
                        return serveMedia(res, pathname.slice("/__emu/media/".length));
                    return false;
                });
                if (answered !== false)
                    return;
            }
            // Everything else is the shell itself, as ui/ built it, read fresh each time so it can be built again while running.
            const asset = pathname.startsWith("/__emu/") ? pathname.slice("/__emu/".length) : "index.html";
            const file = path.join(SHELL_DIR, path.normalize(asset));
            if (!file.startsWith(SHELL_DIR) || !fs.existsSync(file))
                return sendJson(res, 404, { error: "Not found" });
            res.writeHead(200, { "content-type": CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
            res.end(fs.readFileSync(file));
        }
        catch (error) {
            complain("The shell hit an error", error);
            if (!res.headersSent)
                sendJson(res, 500, { error: describe(error) });
        }
    });
    return {
        server,
        /** Tells every shell that's open what changed, for each to ask for that again and nothing else. */
        changed(changed) {
            for (const client of eventClients)
                client.write(`data: ${JSON.stringify({ changed })}\n\n`);
        },
        /** Realtime goes to every shell that's open, and each hands it to the pages it has connected to that channel. */
        realtime(channel, data) {
            for (const client of eventClients)
                client.write(`event: realtime\ndata: ${JSON.stringify({ channel, data })}\n\n`);
        },
        close() {
            for (const client of eventClients)
                client.end();
            server.close();
        },
    };
}
