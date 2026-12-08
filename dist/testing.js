var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveLimits } from "./limits.js";
import { createBlob } from "./plugins/blob.js";
import { createMedia, createNotifications, createRealtime, createScheduler, createSettings } from "./plugins/platform.js";
import { createReddit } from "./plugins/reddit.js";
import { createRedis } from "./plugins/redis.js";
import { contextHeaders, headersFor, installPlatform, requestMetadataOf } from "./runtime.js";
import { newReddit, subredditIdFor, World } from "./world.js";
const SCOPES = { SUBMIT_POST: 1, SUBMIT_COMMENT: 2, SUBSCRIBE_TO_SUBREDDIT: 3 };
/**
 * `@devvit/blob` reaches its storage with `fetch`, so the newest platform's blob storage answers the requests made of
 * its bucket. Everything else goes to whatever `fetch` was there, and a test that replaces `fetch` replaces this too.
 */
let blobInUse;
function answerBlobWith(blob) {
    const first = !blobInUse;
    blobInUse = blob;
    if (!first)
        return;
    const passOn = globalThis.fetch;
    globalThis.fetch = ((input, init) => {
        const request = input instanceof Request ? input : undefined;
        let url;
        try {
            url = new URL(request ? request.url : String(input));
        }
        catch {
            // Not a URL: whatever fetch was there can say so.
        }
        const blob = blobInUse?.();
        return url && blob?.owns(url) ? blob.answer(request ?? new Request(input, init)) : passOn(input, init);
    });
}
export function createTestPlatform(devvit, options = {}) {
    const json = options.devvitJson;
    const appName = options.appName ?? json?.name ?? "test-app";
    const limits = resolveLimits(options.limits);
    const redis = createRedis(limits, { name: appName, global: () => options.globalRedis === true });
    const declared = { global: json?.settings?.global ?? {}, subreddit: json?.settings?.subreddit ?? {} };
    const metadata = requestMetadataOf(devvit);
    // What every subreddit shares: ids, the activity log, and the wikis, which one can read of another.
    const reddit = newReddit();
    const install = (subreddit) => {
        const world = new World({ appName, subreddit: subreddit.name, type: subreddit.type ?? options.subredditType, reddit });
        const scheduler = createScheduler(world, async () => { }, limits);
        const blob = createBlob(world, limits);
        const services = {
            ...createReddit(world, limits),
            RedisAPI: redis.plugin,
            MediaService: createMedia(world, limits),
            Settings: createSettings({ global: [...new Set([...Object.keys(declared.global), ...Object.keys(options.settings ?? {})])], subreddit: [...new Set([...Object.keys(declared.subreddit), ...Object.keys(subreddit.settings ?? {})])] }, () => ({ ...options.settings, ...subreddit.settings })),
            Scheduler: scheduler.plugin,
            Notifications: createNotifications(world),
            Realtime: createRealtime(world),
            BlobService: blob.service,
        };
        return { world, scheduler, blob, services, moderators: subreddit.moderators };
    };
    const installed = options.subreddits?.length ? options.subreddits.map((one) => (typeof one === "string" ? { name: one } : one)) : [{ name: options.subreddit ?? json?.dev?.subreddit ?? `${appName}_test` }];
    const places = new Map(installed.map((one) => [one.name.toLowerCase(), install(one)]));
    /** The subreddits there are that the app isn't installed on, which have nothing of the app's: only what's on them. */
    const elsewhere = new Map((options.elsewhere ?? []).map((one) => {
        const { name, type } = typeof one === "string" ? { name: one, type: undefined } : one;
        if (places.has(name.toLowerCase()))
            throw new Error(`devvit-emu: r/${name} is in both \`subreddits\` and \`elsewhere\`. The app is installed on a subreddit or it isn't.`);
        return [name.toLowerCase(), { world: new World({ appName, subreddit: name, type: type ?? "public", reddit, app: false }) }];
    }));
    /** The first, which is where anything is that isn't said to be somewhere else. */
    const home = places.values().next().value;
    const { world } = home;
    /** The installation on a subreddit, by name. One the app isn't installed on is stood in for by the first. */
    const placed = (name) => (name ? places.get(name.toLowerCase()) : undefined) ?? home;
    /** The installation a call is for: the subreddit Devvit's own context says the request is in. */
    const placeOfRequest = () => placed(metadata()?.["devvit-subreddit-name"]?.values[0]);
    answerBlobWith(() => placeOfRequest().blob);
    const entrypoints = Object.fromEntries(Object.entries(json?.post?.entrypoints ?? { default: { entry: "index.html" } }).map(([name, entry]) => [name, { name, height: "tall", inline: true, ...entry }]));
    // Every `asUser` scope is granted unless devvit.json says which ones the app has.
    const redditPermissions = typeof json?.permissions?.reddit === "object" ? json.permissions.reddit : undefined;
    const asUserScopes = redditPermissions?.asUser?.map((scope) => SCOPES[scope] ?? 0) ?? Object.values(SCOPES);
    const named = (fields) => Object.entries(fields).map(([name, field]) => ({ ...field, name }));
    installPlatform({
        services: () => placeOfRequest().services,
        metadata,
        appConfig: { schema: "v1", name: appName, json: json ?? { name: appName }, post: { dir: "dist/client", entrypoints }, permissions: { reddit: { enable: true, asUser: asUserScopes } } },
        asUserScopes,
        settings: { app: named(declared.global), installation: named(declared.subreddit) },
    });
    const addUsers = () => {
        for (const { world: one, moderators } of places.values()) {
            one.addUser({ name: appName, app: true, moderator: true });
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
    const defaultUser = (at = home) => [...at.world.users.values()].find((user) => user.listed);
    const resolveUser = (ref, at = home) => {
        if (ref === null)
            return undefined;
        if (ref === undefined)
            return defaultUser(at);
        if (typeof ref === "string")
            return at.world.userById(ref.startsWith("t2_") ? ref : undefined) ?? at.world.userNamed(ref);
        const id = ref.id ? at.world.userId(ref.id) : undefined;
        return (id ? at.world.userById(id) : at.world.userByName(ref.name)) ?? at.world.addUser({ name: ref.name, ...(id ? { id } : {}) });
    };
    const resolvePost = (ref, at = home) => {
        if (!ref)
            return undefined;
        const text = typeof ref === "string" ? ref : "id" in ref ? ref.id : ref.url;
        return at.world.findPost(/\/comments\/([a-z0-9]+)/i.exec(text)?.[1] ?? text);
    };
    // The live context: plain fields a test sets, and the real Devvit context rebuilt from them whenever they change.
    const startingContext = () => ({ userId: defaultUser()?.id ?? "", postId: "", postData: undefined, subredditName: world.subreddit.name, loid: undefined });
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
            const user = live.userId ? there.userById(live.userId) : undefined;
            // Goes through Devvit's own Context(), so an id it would refuse on Reddit is refused here.
            built = devvit.Context(headersFor(there, {
                userId: live.userId || undefined,
                username: live.userId ? (live.username ?? user?.name ?? live.userId.replace(/^t2_/, "")) : undefined,
                snoovatar: live.snoovatar ?? user?.snoovatar,
                loid: live.loid ?? undefined,
                moderator: user?.moderator ?? false,
                postId: live.postId || undefined,
                postAuthorId: there.post(live.postId)?.authorId,
                postData: live.postData,
                subredditId: liveSubreddit().id,
                subredditName: live.subredditName,
            }));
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
    /** Makes a post on a subreddit without going through the app. The app's account wrote it unless `author` says otherwise. */
    const createPostAt = (at, subreddit, input) => {
        const post = at.world.createPost({
            subredditName: subreddit.name,
            subredditId: subreddit.id,
            ...input,
            // The app's account where the app is, and the first user where it isn't.
            author: resolveUser(input.author === undefined && at.world.app ? at.world.appUser.id : input.author, at) ?? (at.world.app ? at.world.appUser : at.world.userNamed("someone")),
        });
        return Object.assign(Object.create(post), { url: `https://www.reddit.com${at.world.permalink(post)}`, permalink: at.world.permalink(post) });
    };
    /**
     * Puts someone on one of the moderators' lists on a subreddit, or takes them off it, as the app's own account
     * would. It's the same list the code under test writes with `muteUser` or `banUser` and reads back.
     */
    const standAt = (at, kind, ref, on, details = {}) => {
        const user = resolveUser(ref, at);
        if (!user)
            throw new Error(`devvit-emu: there's nobody to ${kind === "muted" ? "mute" : "ban"}. Name a user.`);
        at.world.setStanding(kind, user, on, at.world.appUser, details);
    };
    /** The four ways of it, for a subreddit: what `platform` has for the one `context` is in, and `in(name)` for another. */
    const standings = (at) => ({
        /** Mutes someone, as a moderator does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
        mute: (user, note) => standAt(at(), "muted", user, true, note ? { note } : {}),
        unmute: (user) => standAt(at(), "muted", user, false),
        /** Bans someone, as a moderator does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
        ban: (user, reason) => standAt(at(), "banned", user, true, reason ? { reason } : {}),
        unban: (user) => standAt(at(), "banned", user, false),
    });
    /** A user (the first by default, `null` for logged out), optionally looking at a post, to run code as, on a subreddit. */
    const actorAt = (at, user, post) => {
        const viewer = { user: resolveUser(user, at), post: resolvePost(post, at) };
        return {
            user: viewer.user,
            /** Runs `fn` with Devvit's `context` set for this user and post, whatever `platform.context` says. */
            run: (fn) => devvit.runWithContext(devvit.Context(contextHeaders(at.world, viewer)), fn),
        };
    };
    return {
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
        /** Empties Reddit and Redis, puts the users back, and returns `context` to the first user looking at nothing. */
        reset() {
            for (const place of places.values()) {
                place.world.reset();
                place.blob.clear();
                place.scheduler.clear();
            }
            for (const place of elsewhere.values())
                place.world.reset();
            redis.clear();
            addUsers();
            for (const key of Object.keys(live))
                delete live[key];
            Object.assign(live, startingContext());
            builtFrom = "";
        },
        /**
         * Makes a post without going through the app. The app's account wrote it unless `author` says otherwise, and
         * it's in the subreddit `context` is in unless it names another.
         */
        createPost: (input) => createPostAt(livePlace(), liveSubreddit(), input),
        ...standings(livePlace),
        /** A user (the first by default, `null` for logged out), optionally looking at a post, to run code as. */
        as: (user, post) => actorAt(home, user, post),
        /** The names of the subreddits the app is installed on, the first first. */
        subreddits: [...places.values()].map((place) => place.world.subreddit.name),
        /**
         * Another of the subreddits the app is installed on: its state, and the same ways to make a post there and
         * to run code as someone there. To have `run` be there, set `platform.context.subredditName`.
         */
        in(subreddit) {
            const there = places.get(subreddit.toLowerCase());
            if (!there)
                throw new Error(`in: the app isn't installed on r/${subreddit}. It's on ${[...places.values()].map((place) => `r/${place.world.subreddit.name}`).join(", ")}: add to \`subreddits\`.`);
            return {
                world: there.world,
                createPost: (input) => createPostAt(there, there.world.subreddit, input),
                ...standings(() => there),
                as: (user, post) => actorAt(there, user, post),
            };
        },
        /**
         * One of `elsewhere`: a subreddit the app isn't installed on. Its state, and a way to make a post there, which
         * is a text post by the first user unless it says otherwise.
         */
        elsewhere(subreddit) {
            const there = elsewhere.get(subreddit.toLowerCase());
            if (!there)
                throw new Error(`elsewhere: there's no r/${subreddit} for the app to read. Add it to \`elsewhere\`.`);
            return {
                world: there.world,
                createPost: (input) => createPostAt(there, there.world.subreddit, { kind: "self", ...input }),
            };
        },
    };
}
let setUp;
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
 * It finds the project's own `@devvit/web/server` and its `devvit.json`, makes the platform, empties it before each
 * test, and runs each test inside a request, so the app's code can be called directly and `context`, `redis` and
 * `reddit` are the real SDK's. A test reaches the platform with `import { platform } from "devvit-emu/testing"`.
 *
 * The runner is handed in, and not imported here, so that it's the project's own copy that's told.
 */
export async function setupTestPlatform(runner, options = {}) {
    if (!runner.aroundEach)
        throw new Error("setupTestPlatform needs a test runner with aroundEach, which Vitest has from 4.1. On an older one, make the platform with createTestPlatform and wrap each test in platform.run().");
    const { root: given, devvit: handed, ...rest } = options;
    const root = path.resolve(given ?? process.cwd());
    const devvit = handed ?? (await import(__rewriteRelativeImportExtension(pathToFileURL(createRequire(path.join(root, "package.json")).resolve("@devvit/web/server")).href)));
    const file = path.join(root, "devvit.json");
    const devvitJson = rest.devvitJson ?? (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined);
    const made = createTestPlatform(devvit, { ...rest, ...(devvitJson ? { devvitJson } : {}) });
    runner.beforeEach(() => made.reset());
    runner.aroundEach((runTest) => made.run(runTest));
    setUp = made;
    return made;
}
/** The platform `setupTestPlatform` made, for a test to import. */
export const platform = new Proxy({}, {
    get(_target, key) {
        if (!setUp)
            throw new Error("`platform` from \"devvit-emu/testing\" is the one setupTestPlatform makes, and it hasn't been called. Call it in a file the test runner's `setupFiles` names.");
        const value = Reflect.get(setUp, key, setUp);
        return typeof value === "function" ? value.bind(setUp) : value;
    },
});
