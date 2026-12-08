import type { PostInfo, PostRef, UserRef } from "./config.ts";
import { type Limits } from "./limits.ts";
import { type Metadata } from "./plugins/redis.ts";
import { World, type JsonObject, type NewPost, type SubredditType, type User } from "./world.ts";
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
    runWithContext: (context: any, run: () => any) => Promise<any>;
    Context: (headers: Record<string, string>) => any;
    context?: unknown;
};
type DeclaredSetting = {
    type?: string;
    defaultValue?: unknown;
    [key: string]: unknown;
};
export type TestPlatformOptions = {
    appName?: string;
    subreddit?: string;
    /**
     * The subreddits the app is installed on, where it's more than one: each a name, or a name with who moderates it
     * and what settings are its own. Each has its own posts, moderators and settings, and code runs on whichever
     * `context.subredditName` says. The first is where it starts, and is `platform.world`.
     */
    subreddits?: (string | {
        name: string;
        moderators?: string[];
        settings?: Record<string, unknown>;
        type?: SubredditType;
    })[];
    /**
     * Who the subreddit lets in, which is what `subreddit.type` tells the code under test. Defaults to "private", as
     * the subreddit a playtest makes is. A test changes it for itself with `platform.world.subreddit.type`.
     */
    subredditType?: SubredditType;
    /**
     * Other subreddits there are, which the app isn't installed on: each a name, or a name and who it lets in
     * ("public" unless it says). The code under test reads them, as Reddit lets an app, and can't post or comment
     * there. `platform.elsewhere(name)` puts things in one.
     */
    elsewhere?: (string | {
        name: string;
        type?: SubredditType;
    })[];
    /** The first is who code runs as when it isn't told. */
    users?: {
        name: string;
        id?: string;
        moderator?: boolean;
    }[];
    /** App settings, by name. One left out is read from the environment under its name in capitals. */
    settings?: Record<string, unknown>;
    /** Reddit's limits, which the platform holds the code under test to. Give the ones to change, or `false` for none. */
    limits?: false | Partial<Limits>;
    /** Whether `redis.global` works. Reddit turns it on for very few apps, so it's refused unless this says the app is one. */
    globalRedis?: boolean;
    /** `devvit.json`, parsed, when the code under test depends on its entrypoints, settings or `asUser` permissions. */
    devvitJson?: {
        name?: string;
        post?: {
            entrypoints?: Record<string, {
                entry: string;
                height?: string | number;
            }>;
        };
        permissions?: {
            reddit?: boolean | {
                asUser?: string[];
            };
        };
        settings?: {
            global?: Record<string, DeclaredSetting>;
            subreddit?: Record<string, DeclaredSetting>;
        };
        dev?: {
            subreddit?: string;
        };
    };
};
/**
 * Who a `platform.run` is, and what they're looking at: the fields of Devvit's `context` a test may set. Change them
 * whenever; the code under test sees the change on its next read.
 */
export type LiveContext = {
    /** Who's signed in, as a `t2_…` id. `""` is a logged-out visitor. */
    userId: string;
    /** Their name. Left unset, it's that user's name, or the id without its prefix. `""` is a user who came without one. */
    username?: string | undefined;
    /** The post being looked at, or `""` for none. It doesn't have to be one the platform holds. */
    postId: string;
    postData: JsonObject | undefined;
    subredditName: string;
    /** Left unset, it follows `subredditName`. */
    subredditId?: string | undefined;
    /** The id Reddit gives every visitor. Unset by default, so a logged-out visitor is nobody at all. */
    loid: string | undefined | null;
    snoovatar?: string | undefined;
};
export declare function createTestPlatform(devvit: DevvitServer, options?: TestPlatformOptions): {
    /** A user (the first by default, `null` for logged out), optionally looking at a post, to run code as. */
    as: (user?: UserRef, post?: PostRef) => {
        user: User | undefined;
        /** Runs `fn` with Devvit's `context` set for this user and post, whatever `platform.context` says. */
        run: <T>(fn: () => T | Promise<T>) => Promise<T>;
    };
    /** The names of the subreddits the app is installed on, the first first. */
    subreddits: string[];
    /**
     * Another of the subreddits the app is installed on: its state, and the same ways to make a post there and
     * to run code as someone there. To have `run` be there, set `platform.context.subredditName`.
     */
    in(subreddit: string): {
        as: (user?: UserRef, post?: PostRef) => {
            user: User | undefined;
            /** Runs `fn` with Devvit's `context` set for this user and post, whatever `platform.context` says. */
            run: <T>(fn: () => T | Promise<T>) => Promise<T>;
        };
        /** Mutes someone, as a moderator does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
        mute: (user: UserRef, note?: string) => void;
        unmute: (user: UserRef) => void;
        /** Bans someone, as a moderator does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
        ban: (user: UserRef, reason?: string) => void;
        unban: (user: UserRef) => void;
        world: World;
        createPost: (input: Omit<NewPost, "author"> & {
            author?: UserRef;
        }) => PostInfo;
    };
    /**
     * One of `elsewhere`: a subreddit the app isn't installed on. Its state, and a way to make a post there, which
     * is a text post by the first user unless it says otherwise.
     */
    elsewhere(subreddit: string): {
        world: World;
        createPost: (input: Omit<NewPost, "author"> & {
            author?: UserRef;
        }) => PostInfo;
    };
    /** Mutes someone, as a moderator does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
    mute: (user: UserRef, note?: string) => void;
    unmute: (user: UserRef) => void;
    /** Bans someone, as a moderator does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
    ban: (user: UserRef, reason?: string) => void;
    unban: (user: UserRef) => void;
    /** Reddit's state: posts, comments, users. Read it to check what the code under test did, or change it directly. With several subreddits, it's the first one's. */
    world: World;
    redis: {
        plugin: Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
        clear(): void;
        keys(): import("./plugins/redis.ts").RedisKeyInfo[];
        read(scope: string, key: string): unknown;
        global: () => boolean;
        look(scope: string, key: string): {
            type: string;
            expiresAt: number | undefined;
        } | undefined;
        replace(scope: string, key: string, contents: import("./plugins/redis.ts").RedisContents): Promise<void>;
        remove(scope: string, key: string): Promise<void>;
        expireAt(scope: string, key: string, at: number): Promise<void>;
    };
    /** Who `run` is and what they're looking at. Set its fields at any point, including in the middle of a test. */
    context: LiveContext;
    /**
     * Runs `fn` with Devvit's `context` following `platform.context`. Wrap each test in it once, with Vitest's
     * `aroundEach((runTest) => platform.run(runTest))`, and hooks and tests alike can call the app's code directly.
     */
    run: <T>(fn: () => T | Promise<T>) => Promise<T>;
    /** Empties Reddit and Redis, puts the users back, and returns `context` to the first user looking at nothing. */
    reset(): void;
    /**
     * Makes a post without going through the app. The app's account wrote it unless `author` says otherwise, and
     * it's in the subreddit `context` is in unless it names another.
     */
    createPost: (input: Omit<NewPost, "author"> & {
        author?: UserRef;
    }) => PostInfo;
};
export type TestPlatform = ReturnType<typeof createTestPlatform>;
/** What `setupTestPlatform` needs of a test runner. Vitest's own module has both, from 4.1. */
export type TestRunner = {
    beforeEach(fn: () => unknown): unknown;
    aroundEach?(fn: (runTest: () => Promise<unknown>) => Promise<unknown>): unknown;
};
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
export declare function setupTestPlatform(runner: TestRunner, options?: TestPlatformOptions & {
    root?: string; /** The project's `@devvit/web/server`, when it isn't to be found from `root`. */
    devvit?: DevvitServer;
}): Promise<TestPlatform>;
/** The platform `setupTestPlatform` made, for a test to import. */
export declare const platform: TestPlatform;
export type { PostInfo, PostRef, UserRef } from "./config.ts";
export type { Limits } from "./limits.ts";
export type { Comment, JsonObject, Post, User, World } from "./world.ts";
