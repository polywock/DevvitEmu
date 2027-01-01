// The shell's side of the emulator: what the page in the browser (ui/, built into shell/) is served and told. How
// Reddit stands, as one snapshot, what can be done to it from the page, and the page's own files.
import { createHash } from "node:crypto";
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
import { modmailOf } from "./seed.js";
import { runsThat, why } from "./runs.js";
import { STYLES_HOST } from "./world.js";
import { REDDIT_LATENCY } from "./latency.js";
/** How much of the activity log the shell is given: the newest lines. */
const LOG_SHOWN = 150;
const RUNS_SHOWN = 150;
const QUIET_RUNS_SHOWN = 100;
/** What `redisCompressed` puts before a value it has packed: gzip, in base64. */
const PACKED = "__gz:b64__:";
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
    ".woff2": "font/woff2",
};
/** Which runs a request for them asks for, from its address: `?about=alice&failed=1&kind=task`. */
const filterOf = (query) => ({
    about: query.get("about") ?? undefined,
    did: query.get("did") ?? undefined,
    failed: query.has("failed") ? query.get("failed") !== "0" && query.get("failed") !== "false" : undefined,
    since: query.has("since") ? Number(query.get("since")) : undefined,
    kind: query.get("kind") ?? undefined,
    name: query.get("name") ?? undefined,
    subreddit: query.get("of") ?? undefined,
});
/** The config's `devOptions`, in its order, each with what it starts as: a switch off, a menu on its first, and a text box empty. */
export const devOptionsOf = (config) => Object.entries(config.devOptions ?? {}).map(([name, one]) => {
    const said = { name, label: one.label, helpText: one.helpText };
    if (one.type === "boolean")
        return { ...said, type: one.type, defaultValue: one.defaultValue ?? false };
    if (one.type === "select")
        return { ...said, type: one.type, options: one.options.map(({ label, value }) => ({ label, value })), defaultValue: one.defaultValue ?? one.options[0].value };
    if (one.type === "string")
        return { ...said, type: one.type, defaultValue: one.defaultValue ?? "" };
    return { ...said, type: one.type };
});
export function createShell(p) {
    const { appName, appConfig, redis, limits, products, refunds, productIcon, purchase, refund, menuItems, tasks, triggers, entrypointConfigs, saveSetting, settingFields, settingValuesIn, settingNow, webviewOrigin, entrypointUrls, defaultUser, bridgeFor, serveMedia, callInternal, runTask, handSent, fireTrigger, reset, advanceClock } = p;
    /**
     * The colour behind a post's page until it has loaded: what the app set with `setCustomPostStyles`, or else its
     * entrypoint's in devvit.json. Reddit takes `#RRGGBBAA`, which a page draws as it is; anything else isn't drawn. Each, light and dark, is
     * transparent unless it's given, as Devvit's types say.
     */
    const backgroundOf = (post) => {
        const own = entrypointConfigs[post.entry]?.styles;
        const colour = (given) => (typeof given === "string" && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(given) ? given : undefined);
        return { light: colour(post.styles?.backgroundColor ?? own?.backgroundColor), dark: colour(post.styles?.backgroundColorDark ?? own?.backgroundColorDark) };
    };
    /** Where the shell finds a product's picture, with when it last changed so that a new one is shown. */
    const iconAddress = (sku) => {
        const file = productIcon(sku);
        return file && `/__emu/product-icon/${encodeURIComponent(sku)}?${Math.round(fs.statSync(file).mtimeMs)}`;
    };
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
        const name = new RegExp(`^https?://${MEDIA_HOST.replace(/\./g, "\\.")}/(emu[0-9a-z]+(?:\\.[a-z0-9]+)?)$`, "i").exec(url)?.[1] ??
            // A subreddit's own picture, on Reddit's styles host, and maybe with a query.
            new RegExp(`^https?://${STYLES_HOST.replace(/\./g, "\\.")}/[^/]+/styles/[A-Za-z]+_(emu[0-9a-z]+\\.[a-z0-9]+)(?:\\?.*)?$`, "i").exec(url)?.[1];
        return name ? `/__emu/media/${name}` : url;
    };
    /** A post's or a comment's text as Reddit would draw it: from what it was written as, rich text or Markdown. */
    const drawn = (thing) => (thing.richtext !== undefined ? fromRichtext(thing.richtext, mediaAt) : fromMarkdown(thing.body));
    /** Everything the app has uploaded, newest first. */
    const mediaUploads = () => ({
        uploads: [...p.world.media.values()]
            // The subreddit's own icon and banner are kept as uploads are, and aren't the app's.
            .filter((item) => item.source !== "subreddit")
            .map((item) => {
            const name = `${item.id}.${EXTENSIONS[item.contentType] ?? "bin"}`;
            return { id: item.id, type: item.type, contentType: item.contentType, size: item.bytes?.length ?? 0, at: item.at, url: `https://${MEDIA_HOST}/${name}`, src: `/__emu/media/${name}` };
        })
            .reverse(),
    });
    const modmail = () => modmailOf(p.world);
    /** What the Moderation panel shows: the queue, the log, the lists, the moderators and their notes. */
    const moderating = () => {
        const world = p.world;
        const named = (id) => world.userById(id)?.name ?? id;
        return {
            queues: Object.fromEntries(["modqueue", "reports", "spam", "edited", "unmoderated"].map((queue) => [
                queue,
                [...world.posts.values(), ...world.comments.values()]
                    .filter((thing) => world.inQueue(queue, thing))
                    .sort((a, b) => b.createdAt - a.createdAt)
                    .map((thing) => thing.id),
            ])),
            log: world.modLog
                .slice(-LOG_SHOWN)
                .reverse()
                .map((entry) => {
                const post = entry.post ?? (entry.comment && world.post(entry.comment.postId));
                return {
                    id: entry.id,
                    at: entry.at,
                    action: entry.action,
                    moderator: entry.moderator.name,
                    target: entry.comment ? `u/${entry.comment.authorName}'s comment` : entry.post ? entry.post.title : entry.user ? `u/${entry.user.name}` : undefined,
                    permalink: post && !post.deleted ? world.permalink(post) : undefined,
                    details: entry.details,
                };
            }),
            lists: [...world.standings].flatMap(([list, people]) => [...people]
                // One that has run out isn't one.
                .filter(([id]) => world.standing(list, world.userById(id)))
                .map(([id, details]) => ({ list, userId: id, user: named(id), at: details.at, reason: details.reason, note: details.note, until: details.until, permissions: details.permissions }))).sort((a, b) => b.at - a.at),
            notes: [...world.modNotes].reverse().map((note) => ({ id: note.id, at: note.at, user: named(note.userId), by: named(note.operatorId), type: note.type, note: note.note, label: note.label })),
        };
    };
    /** The flair templates moderators have set up, for posts or for people. */
    const templates = (type) => [...p.world.flairTemplates.values()].filter((template) => template.type === type).map((template) => ({ id: template.id, text: template.text, modOnly: template.modOnly, backgroundColor: template.backgroundColor, textColor: template.textColor }));
    /** The title of the removal reason given for something, where there is one. */
    /** Who approved something, and when, while it stands approved. */
    const approvalOf = (thing) => ({ approvedBy: thing.approved && thing.approvedById ? p.world.userById(thing.approvedById)?.name : undefined, approvedAt: thing.approved ? thing.approvedAt : undefined });
    /**
     * What's been said of something for moderators to look at: each reason somebody reported it for, with how many
     * gave it, each moderator's report, and why AutoModerator is holding it, while it is.
     */
    const flagsOf = (thing) => {
        const counted = new Map();
        for (const reason of thing.reports)
            counted.set(reason, (counted.get(reason) ?? 0) + 1);
        return { userReports: [...counted].map(([reason, count]) => ({ reason, count })), modReports: [...(thing.modReports ?? [])], heldFor: thing.filtered ? (thing.heldFor ?? "") : undefined };
    };
    /** The moderator who removed something, where one did: not AutoModerator holding it, nor its author deleting it. */
    const removerOf = (thing) => (thing.removed && !thing.filtered && !thing.deleted && thing.removedById ? p.world.userById(thing.removedById)?.name : undefined);
    const reasonOf = (thing) => (thing.removalReason ? (p.world.removalReasonNamed(thing.removalReason)?.title ?? thing.removalReason) : undefined);
    /** Who has voted on a post or a comment, by id, and which way: its author, and whoever else has. */
    const votesOn = (thing) => {
        const on = {};
        const voters = [thing.authorId, ...[...p.world.votes.keys()].filter((key) => key.startsWith(`${thing.id} `)).map((key) => key.slice(thing.id.length + 1))];
        for (const id of voters) {
            const direction = p.world.voteOf(thing, id);
            if (direction)
                on[id] = direction;
        }
        return on;
    };
    const snapshot = () => ({
        phase: p.phase,
        error: p.bootError,
        serverError: p.serverError,
        runId: p.world.runId,
        app: { name: appName, version: p.world.appVersion },
        subreddit: { ...p.world.subreddit, subscribers: p.world.subscribers.size, icon: p.world.subreddit.icon && mediaAt(p.world.subreddit.icon), banner: p.world.subreddit.banner && mediaAt(p.world.subreddit.banner) },
        joined: [...p.world.subscribers],
        rules: p.world.rules.map((rule) => ({ name: rule.shortName, description: rule.description })),
        moderators: [p.world.appUser, ...[...p.world.users.values()].filter((user) => user.moderator && user.id !== p.world.appUser.id)].map((user) => user.name),
        moderatorPermissions: Object.fromEntries([...p.world.modPermissions].flatMap(([id, permissions]) => (p.world.userById(id) ? [[p.world.userById(id).name, permissions]] : []))),
        subreddits: p.subreddits(),
        webviewOrigin: webviewOrigin(),
        entrypoints: entrypointUrls(),
        users: [...p.world.users.values()].filter((user) => user.listed).map((user) => ({ id: user.id, name: user.name, moderator: user.moderator, createdAt: user.createdAt, profile: { ...user.profile }, snoovatar: user.snoovatar || undefined })),
        history: historyOf([...p.world.users.values()].filter((user) => user.listed)),
        // How far ahead of the real time the emulator's clock is.
        clock: clock.offset,
        latency: { now: p.latency.get(), figures: { ...REDDIT_LATENCY } },
        devOptions: devOptionsOf(p.config),
        takenUpFrom: p.snapshotFile && path.basename(p.snapshotFile),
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
        postFlair: templates("LINK_FLAIR"),
        userFlairTemplates: templates("USER_FLAIR"),
        widgets: p.world.widgets.map((widget) => ({ ...widget })),
        removalReasons: [...p.world.removalReasons.values()],
        subredditSettings: { ...p.world.settings },
        modmail: modmail(),
        moderation: moderating(),
        messages: p.world.messages,
        notifications: p.world.notifications,
        notificationOptIns: [...p.world.notificationOptIns],
        gameBadge: p.world.gameBadge && (p.world.gameBadge.expiresAt === undefined || p.world.gameBadge.expiresAt > Date.now()) ? { postId: p.world.gameBadge.post, expiresAt: p.world.gameBadge.expiresAt } : undefined,
        communityStatus: ((status) => status && { emojiName: status.emojiName, rich: status.richtext ? fromRichtext(status.richtext, mediaAt) : [], expiresAt: status.expiresAt })(p.world.statusNow()),
        appUser: p.world.appUser.name,
        posts: p.world.feed(true).map((post) => ({
            id: post.id,
            removed: post.removed,
            approved: post.approved,
            filtered: post.filtered,
            removedAt: post.removed ? post.removedAt : undefined,
            removalReason: reasonOf(post),
            removedBy: removerOf(post),
            ...flagsOf(post),
            ...approvalOf(post),
            ignoreReports: Boolean(post.ignoreReports),
            snoozedReports: post.snoozedReports ?? [],
            suggestedSort: post.suggestedSort,
            crowdControl: post.crowdControl,
            edited: post.edited,
            reports: [...post.reports, ...(post.modReports ?? []).map((one) => one.reason)],
            title: post.title,
            author: post.authorName,
            authorId: post.authorId,
            createdAt: post.createdAt,
            kind: post.kind,
            body: post.kind === "custom" ? richtextToText(post.body) : post.body,
            // A link can have a body too, drawn under it as Reddit does.
            rich: post.kind === "self" || (post.kind === "link" && post.body) ? drawn(post) : undefined,
            link: post.link,
            entry: post.entry,
            height: postHeight(post),
            background: backgroundOf(post),
            promoted: post.adPayload !== undefined,
            nsfw: post.nsfw,
            spoiler: post.spoiler,
            locked: post.locked,
            stickied: post.stickied,
            distinguished: post.distinguished,
            flair: post.flair,
            score: post.score,
            votes: votesOn(post),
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
            filtered: comment.filtered,
            removedAt: comment.removed ? comment.removedAt : undefined,
            removalReason: reasonOf(comment),
            removedBy: removerOf(comment),
            ...flagsOf(comment),
            ...approvalOf(comment),
            ignoreReports: Boolean(comment.ignoreReports),
            snoozedReports: comment.snoozedReports ?? [],
            edited: comment.edited,
            reports: [...comment.reports, ...(comment.modReports ?? []).map((one) => one.reason)],
            score: comment.score,
            votes: votesOn(comment),
        })),
        ...(products.length || p.world.orders.length
            ? {
                payments: {
                    products: products.map((product) => ({ sku: product.sku, displayName: product.displayName, description: product.description, price: product.price, accountingType: product.accountingType, icon: iconAddress(product.sku) })),
                    orders: [...p.world.orders].reverse().map((order) => ({
                        id: order.id,
                        status: order.status,
                        createdAt: order.createdAt,
                        updatedAt: order.updatedAt,
                        buyer: p.world.userById(order.buyerId)?.name ?? order.buyerId,
                        sku: order.products[0]?.sku ?? "",
                        displayName: order.products[0]?.displayName ?? "",
                        price: order.products[0]?.price ?? 0,
                        metadata: order.metadata,
                    })),
                    refunds,
                },
            }
            : {}),
        menu: menuItems.map((item, index) => ({ index, label: item.label, description: item.description, forUserType: item.forUserType, location: item.location })),
        tasks: Object.entries(tasks).map(([name, task]) => ({ name, cron: task.cron, endpoint: task.endpoint })),
        jobs: p.scheduler.jobs().filter((job) => job.source === "app").map((job) => ({ id: job.id, name: job.name, runAt: job.runAt, cron: job.cron })),
        triggers: Object.keys(triggers),
        blob: appConfig.permissions?.blob === true,
        media: appConfig.permissions?.media === true,
        // Whether devvit.json asks for realtime: a page that connects without it gets nothing, there or here.
        realtime: appConfig.permissions?.realtime !== false,
        linksLeave: appConfig.permissions?.canBypassLinkInterstitial === true ? true : Array.isArray(appConfig.permissions?.canBypassLinkInterstitial) ? appConfig.permissions.canBypassLinkInterstitial.map(String) : false,
        cron: p.config.cron !== false,
        log: p.world.log.slice(-LOG_SHOWN),
        runs: runsListed(),
    });
    /** The newest runs, as the activity log lists them: what each said is counted, and asked for when it's opened. */
    const runsListed = () => {
        // The newest, oldest first. The ones that left nothing in the log are counted apart and stop sooner, so a page
        // that asks its server something every second doesn't push everything else off the end.
        const shown = [];
        let quiet = 0;
        let others = 0;
        for (let i = p.world.runs.list.length - 1; i >= 0 && others < RUNS_SHOWN; i--) {
            const { said, did: _did, calls: _calls, read: _read, wrote: _wrote, unlisted: _unlisted, led: _led, ...run } = p.world.runs.list[i];
            if (run.took === undefined || run.ok === false || run.lines)
                others++;
            else if (++quiet > QUIET_RUNS_SHOWN)
                continue;
            shown.push({ ...run, said: said.length });
        }
        return shown.reverse();
    };
    /** What each of them has posted and commented, everywhere, newest first. */
    const historyOf = (users) => {
        const wanted = new Set(users.map((user) => user.id));
        const all = new Map();
        const add = (authorId, item) => {
            if (!wanted.has(authorId))
                return;
            const theirs = all.get(authorId) ?? [];
            theirs.push(item);
            all.set(authorId, theirs);
        };
        for (const place of p.world.places()) {
            for (const post of place.posts.values())
                if (!post.deleted)
                    add(post.authorId, { id: post.id, kind: "post", subreddit: post.subredditName, title: post.title, text: post.body, link: post.link, createdAt: post.createdAt, score: post.score, edited: post.edited, nsfw: post.nsfw, removed: post.removed });
            for (const comment of place.comments.values()) {
                const post = place.post(comment.postId);
                if (!comment.deleted)
                    add(comment.authorId, { id: comment.id, kind: "comment", subreddit: post?.subredditName ?? place.subreddit.name, title: post?.title ?? "", text: comment.body, link: undefined, createdAt: comment.createdAt, score: comment.score, edited: comment.edited, nsfw: Boolean(post?.nsfw), removed: comment.removed });
            }
        }
        return Object.fromEntries([...all].map(([id, items]) => [id, items.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50)]));
    };
    /**
     * Everything the page can ask to have done, by name, as shell-api.ts lists it: each is handed what was sent and
     * who's doing it. What was sent is typed as that says, but it came over the network, so each still makes sure of
     * what it reads.
     */
    const actions = {
        ...p.acting,
        async clock(sent) {
            // A century is as far as anybody means to go, and well short of where a date stops being one.
            if (!(Number(sent.advance) > 0) || Number(sent.advance) > 100 * 365 * 86_400_000)
                throw new Error("The clock moves forward, by up to a hundred years at a time");
            await advanceClock(Number(sent.advance));
            // How far on the clock is is part of how things stand, and what's in Redis follows the time: a key whose
            // time has come is gone. Neither is said by the line this leaves in the log, which is the log's alone.
            p.world.changed("state");
            p.world.changed("redis");
            return { clock: clock.offset };
        },
        latency(sent) {
            if (typeof sent.latency !== "number" || !(sent.latency >= 0 && sent.latency <= 10))
                throw new Error(`Latency is a share of Reddit's, from 0 for none to 10 for ten times as long: not ${JSON.stringify(sent.latency)}`);
            p.latency.set(sent.latency);
            p.world.changed("state");
            return { latency: p.latency.get() };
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
                    const checked = await callInternal({ user, post: undefined }, String(field.validationEndpoint), { value, isEditing: true }, { kind: "validation" });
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
        purchase: (sent, user) => purchase({ user, post: sent.postId ? p.world.post(sent.postId) : undefined }, { id: sent.id, skus: sent.skus ?? [], metadata: sent.metadata }),
        async refund(sent) {
            await refund(String(sent.orderId));
            return {};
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
            const [scope, key] = [ownScope(sent.scope), String(sent.key)];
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
            await redis.remove(ownScope(sent.scope), String(sent.key));
            return {};
        },
        async redisExpire(sent) {
            if (!Number.isFinite(Number(sent.expiresAt)))
                throw new Error("When the key is to go has to be a time, in milliseconds");
            await redis.expireAt(ownScope(sent.scope), String(sent.key), Number(sent.expiresAt));
            return {};
        },
    };
    /** One of the scopes the shell's Redis panel has: this subreddit's keys, or the ones every subreddit shares, where the app has those. */
    const ownScope = (asked) => {
        const scopes = [p.world.subreddit.id, ...(redis.global() ? ["global"] : [])];
        // "global" is let through to be refused in Reddit's own words where the app hasn't got it.
        if (!scopes.includes(String(asked)) && asked !== "global")
            throw new Error(`There are no Redis keys under "${String(asked)}" here. There are this subreddit's, "${p.world.subreddit.id}"${redis.global() ? ', and "global"' : ""}.`);
        return String(asked);
    };
    /** Does what was asked in a POST to /__emu/act: `type` names the action, `userId` who's doing it, the rest is what it takes. */
    const act = async (sent) => {
        // "none" is somebody logged out, and nobody named is whoever's first, as the page starts out viewing. An id
        // that isn't anybody's is a page that hasn't caught up, and isn't taken as somebody else.
        const user = sent.userId === "none" ? undefined : sent.userId ? p.world.userById(sent.userId) : defaultUser();
        if (sent.userId && sent.userId !== "none" && !user)
            throw new Error(`There's nobody with the id ${sent.userId} on r/${p.world.subreddit.name}. Choose who to view as again.`);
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
    /** This subreddit's wiki pages, for GET /__emu/wiki, by name. Another's are its own, and listed when it's the one asked about. */
    const wikiPages = () => {
        const { name } = p.world.subreddit;
        const pages = [...p.world.wikiOf(name)].map(([key, page]) => ({ subreddit: name, page: page.name, wiki: key.startsWith("v2:") ? 2 : 1, revisions: page.revisions.length, at: page.revisions.at(-1)?.at ?? 0 }));
        const order = (page) => `${page.page.toLowerCase()} ${page.wiki}`;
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
    /**
     * Every shell that's open, told what changed over a WebSocket of its own. Not a stream of events, which would take
     * one of the six connections a browser allows to a host for as long as the page is open: with a few shells open,
     * the next couldn't load, and a reload could wait on the page it's replacing to let go of one.
     */
    const eventClients = new Set();
    const tell = (message) => {
        const text = frame(TEXT, Buffer.from(JSON.stringify(message)));
        for (const client of eventClients)
            client.write(text);
    };
    // So that nothing between gives up on a quiet connection. The browser answers by itself.
    const pinging = setInterval(() => {
        for (const client of eventClients)
            client.write(frame(PING, Buffer.alloc(0)));
    }, 25_000);
    pinging.unref();
    const server = http.createServer(async (req, res) => {
        try {
            const refused = refusal(req, p.shellPort, [p.shellPort, p.webviewPort]);
            if (refused)
                return sendJson(res, 403, { error: refused });
            const url = new URL(req.url ?? "/", "http://emu");
            const { pathname } = url;
            // The app's endpoints for callers outside Reddit, which on Reddit have a host of their own.
            if (/^(\/r\/[^/]+)?\/external\//.test(pathname))
                return await p.external(req, res, url);
            if (pathname.startsWith("/__emu/")) {
                // Everything the page asks is about one subreddit: the one it names, or the first.
                const wanted = url.searchParams.get("subreddit");
                if (wanted && !p.subreddits().some((one) => one.name.toLowerCase() === wanted.toLowerCase()))
                    return sendJson(res, 404, { error: `The app isn't installed on r/${wanted}` });
                const answered = await p.within(wanted, async () => {
                    if (pathname === "/__emu/state")
                        return sendJson(res, 200, snapshot());
                    // Everything there is, to be taken up again: a download, named for the app and the time by its clock.
                    if (pathname === "/__emu/snapshot") {
                        const text = await p.snapshot();
                        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
                        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${appName}-${stamp}.json"`, "Cache-Control": "no-store" });
                        return res.end(text);
                    }
                    if (pathname === "/__emu/bridge") {
                        const { viewer, context } = bridgeFor(url.searchParams);
                        const entry = url.searchParams.get("entry") ?? viewer.post?.entry ?? "default";
                        const urls = entrypointUrls();
                        return sendJson(res, 200, { name: JSON.stringify(context), src: url.searchParams.get("src") ?? urls[entry] ?? urls.default, height: viewer.post ? postHeight(viewer.post) : 512, allow: p.config.frameAllow });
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
                        return sendJson(res, 200, { log: p.world.log.slice(-LOG_SHOWN), runs: runsListed() });
                    if (pathname === "/__emu/run")
                        return sendJson(res, 200, { run: p.world.runs.byId.get(Number(url.searchParams.get("id"))) });
                    if (pathname === "/__emu/runs")
                        return sendJson(res, 200, { runs: runsThat(p.world.runs, filterOf(url.searchParams)) });
                    if (pathname === "/__emu/why") {
                        res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
                        return void res.end(`${why(p.world.runs, url.searchParams.get("run") ? Number(url.searchParams.get("run")) : (url.searchParams.get("about") ?? ""))}\n`);
                    }
                    if (pathname === "/__emu/redis")
                        return sendJson(res, 200, redisKeys(url.searchParams));
                    if (pathname === "/__emu/redis/key")
                        return sendJson(res, 200, redisValue(url.searchParams.get("scope") ?? "", url.searchParams.get("key") ?? ""));
                    if (pathname.startsWith("/__emu/media/"))
                        return serveMedia(res, pathname.slice("/__emu/media/".length));
                    if (pathname.startsWith("/__emu/product-icon/")) {
                        const file = productIcon(decodeURIComponent(pathname.slice("/__emu/product-icon/".length)));
                        if (!file)
                            return sendJson(res, 404, { error: "No such picture" });
                        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
                        return void res.end(fs.readFileSync(file));
                    }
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
    // GET /__emu/events, asked to be a WebSocket, as the page asks for it. Held to who may ask, as everything is.
    server.on("upgrade", (req, socket) => {
        // Node stops listening for a socket's errors once it's handed over, and one nobody hears takes the process down.
        socket.on("error", () => { });
        const key = req.headers["sec-websocket-key"];
        const refused = refusal(req, p.shellPort, [p.shellPort, p.webviewPort]);
        if (refused || new URL(req.url ?? "/", "http://emu").pathname !== "/__emu/events" || req.headers.upgrade?.toLowerCase() !== "websocket" || typeof key !== "string") {
            socket.end(`HTTP/1.1 ${refused ? "403 Forbidden" : "400 Bad Request"}\r\nconnection: close\r\n\r\n`);
            return;
        }
        const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
        socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);
        eventClients.add(socket);
        const gone = () => eventClients.delete(socket);
        socket.on("close", gone);
        socket.on("error", gone);
        // What the page sends is only ever a ping, or that it's going: it says nothing else.
        readFrames(socket, (opcode, payload) => {
            if (opcode === CLOSE) {
                gone();
                socket.end(frame(CLOSE, payload.subarray(0, 2)));
            }
            else if (opcode === PING)
                socket.write(frame(PONG, payload));
        });
        // Everything, to begin with: whoever has just connected has none of it, or what it has is old.
        socket.write(frame(TEXT, Buffer.from(JSON.stringify({ changed: ["state", "log", "redis", "blob", "wiki", "media"] }))));
    });
    return {
        server,
        /** Does one of the actions, as the page asks for it: a seed's actors do what they do through here too. */
        act,
        /** The subreddit's modmail, as the page is told it. */
        modmail,
        /** Tells every shell that's open what changed, for each to ask for that again and nothing else. */
        changed(changed) {
            tell({ changed });
        },
        /** Realtime goes to every shell that's open, and each hands it to the pages it has connected to that channel. */
        realtime(channel, data) {
            tell({ realtime: { channel, data } });
        },
        close() {
            for (const client of eventClients)
                client.end(frame(CLOSE, Buffer.alloc(0)));
            // Something that changed a moment before closing is said a moment after, to nobody.
            eventClients.clear();
            clearInterval(pinging);
            server.close();
        },
    };
}
// The little of WebSockets the shell needs: frames from here, whole and unmasked, and from the page, masked as a
// browser masks them, read only for whether it's a ping or a goodbye.
const TEXT = 0x1;
const CLOSE = 0x8;
const PING = 0x9;
const PONG = 0xa;
/** One whole frame of `opcode`, as the server sends one. */
function frame(opcode, payload) {
    const length = payload.length;
    const head = length < 126 ? Buffer.from([0x80 | opcode, length]) : length < 65_536 ? Buffer.alloc(4) : Buffer.alloc(10);
    if (length >= 126) {
        head[0] = 0x80 | opcode;
        if (length < 65_536) {
            head[1] = 126;
            head.writeUInt16BE(length, 2);
        }
        else {
            head[1] = 127;
            head.writeBigUInt64BE(BigInt(length), 2);
        }
    }
    return Buffer.concat([head, payload]);
}
/** Reads the frames that come over `socket`, each whole and unmasked, however the bytes arrive. */
function readFrames(socket, each) {
    let held = Buffer.alloc(0);
    socket.on("data", (chunk) => {
        held = Buffer.concat([held, chunk]);
        // The page sends next to nothing this way. Something that sends a great deal isn't the page.
        if (held.length > 1 << 20)
            return void socket.destroy();
        for (;;) {
            if (held.length < 2)
                return;
            const opcode = held[0] & 0x0f;
            const masked = (held[1] & 0x80) !== 0;
            let length = held[1] & 0x7f;
            let at = 2;
            if (length === 126) {
                if (held.length < 4)
                    return;
                length = held.readUInt16BE(2);
                at = 4;
            }
            else if (length === 127) {
                if (held.length < 10)
                    return;
                length = Number(held.readBigUInt64BE(2));
                at = 10;
            }
            const mask = at;
            if (masked)
                at += 4;
            if (held.length < at + length)
                return;
            const payload = Buffer.from(held.subarray(at, at + length));
            if (masked)
                for (let i = 0; i < length; i++)
                    payload[i] ^= held[mask + (i & 3)];
            held = held.subarray(at + length);
            each(opcode, payload);
        }
    });
}
