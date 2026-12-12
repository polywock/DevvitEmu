import http from "node:http";
import { type MenuItem } from "./acting.ts";
import { type Emu, type EmuUserConfig, type Granted, type SubredditDress, type UserRef } from "./config.ts";
import { type Installed } from "./installation.ts";
import { type Limits } from "./limits.ts";
import type { orderSent } from "./plugins/payments.ts";
import { type Metadata } from "./plugins/redis.ts";
import { type Sites } from "./runtime.ts";
import { triggersOf } from "./triggers.ts";
import { World, type JsonObject, type Product, type SubredditType } from "./world.ts";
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
    subreddits?: (string | ({
        name: string;
        moderators?: string[];
        settings?: Record<string, unknown>;
        type?: SubredditType;
    } & SubredditDress))[];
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
    /** The first is who code runs as when it isn't told. Each as the emulator config has them, profile and all. */
    users?: EmuUserConfig[];
    /** The `t2_…` id of the app's own account, for code that checks it's running as itself. Made from the app's name unless given. */
    appUserId?: string;
    /**
     * App settings, by name. One left out is unset, and the SDK gives its default. A test changes them for itself
     * with `platform.settings`, and `reset()` puts them back.
     */
    settings?: Record<string, unknown>;
    /**
     * `true` reads a setting that isn't given from the environment, under its name in capitals (`openaiApiKey` is
     * `OPENAI_API_KEY`), as the emulator does. Off unless asked, so that what a test finds doesn't hang on the shell
     * it's run from.
     */
    env?: boolean;
    /**
     * Which variant of each experiment the server's `experiments.experimentVariant` answers, by name:
     * `{ new_onboarding: "enabled" }`. Only for the experiments `devvit.json` names under `featureConfig.experiments`,
     * and only to somebody signed in. A test changes them for itself with `platform.experiments`.
     */
    experiments?: Record<string, string>;
    /** Reddit's limits, which the platform holds the code under test to. Give the ones to change, or `false` for none. */
    limits?: false | Partial<Limits>;
    /**
     * What answers the code under test in place of a site it fetches from, by the site's name: `{ "discord.com": () =>
     * new Response(null, { status: 204 }) }`. A name covers the names under it. What's sent while the platform has
     * the app's server running, to these or anywhere else, is in `platform.fetched()`.
     */
    sites?: Sites;
    /**
     * Whether this version of the app has passed Reddit's review. Until it has, its notifications reach only its owner,
     * and it can't badge a post in the games drawer. Defaults to `false`.
     */
    approved?: boolean;
    /** What Reddit has let the app have, which asking for in devvit.json isn't enough for. Each defaults to `false`. */
    granted?: Granted;
    /**
     * Keeps what the app's `server` writes to the console, in a trigger or a task it's sent, out of the test's output.
     * It's kept with the run, in `platform.runs()`, and printed for one that fails.
     */
    quiet?: boolean;
    /**
     * A snapshot to start from: a file the emulator or a test platform saved, with `--save`, "Save snapshot" in the
     * shell, or `platform.save`. Reddit is as it was then, the time included, where it would otherwise start empty,
     * and `reset()` puts it back. `setupTestPlatform` sends the app `onAppUpgrade` on each subreddit, in place of
     * `beforeInstall` and `onAppInstall`, as Reddit does when a new version is installed. With `createTestPlatform`,
     * send it yourself: `await platform.trigger("onAppUpgrade")`.
     */
    from?: string;
    /**
     * `devvit.json`, when the code under test depends on its entrypoints, settings, products or permissions. As
     * written, anything it doesn't say is allowed. `setupTestPlatform` hands over Devvit's own reading of it, where
     * what wasn't asked for is refused, as on Reddit.
     */
    devvitJson?: {
        schema?: string;
        name?: string;
        post?: {
            entrypoints?: Record<string, {
                entry: string;
                height?: string | number;
            }>;
        };
        permissions?: {
            reddit?: boolean | {
                enable?: boolean;
                asUser?: (string | number)[];
            };
            hideUserFromContext?: boolean;
            redis?: boolean;
            media?: boolean;
            realtime?: boolean;
            blob?: boolean;
        };
        settings?: {
            global?: Record<string, DeclaredSetting>;
            subreddit?: Record<string, DeclaredSetting>;
        };
        payments?: {
            products?: Product[];
            productsFile?: string;
            endpoints?: {
                fulfillOrder?: string;
                refundOrder?: string;
            };
        };
        triggers?: Record<string, string>;
        scheduler?: {
            tasks?: Record<string, string | {
                endpoint: string;
                cron?: string;
                data?: unknown;
            }>;
        };
        dev?: {
            subreddit?: string;
        };
        featureConfig?: {
            experiments?: string[];
        };
        menu?: {
            items?: MenuItem[];
        };
        forms?: Record<string, string>;
        server?: {
            externalEndpoints?: Record<string, {
                endpoint: string;
                scopes?: string[];
            }>;
        };
        /** devvit.json as written, where this is Devvit's reading of it. */
        json?: {
            triggers?: Record<string, string>;
            forms?: Record<string, string>;
            server?: {
                externalEndpoints?: Record<string, {
                    endpoint: string;
                    scopes?: string[];
                }>;
            };
        };
    };
    /**
     * The app's server, which the platform sends triggers, tasks and orders to, at the endpoints `devvit.json` names,
     * as Reddit does: a Hono app, or anything with `fetch`, or a Node request listener, such as an Express app.
     * Without one, nothing is sent, and a test calls the app's handlers itself.
     */
    server?: AppServer;
};
/**
 * The app's server, as a test hands it over: something that answers a `Request` with a `Response`, as a Hono app's
 * `fetch` does, or a Node request listener, as an Express app is.
 */
export type AppServer = {
    fetch(request: Request): Response | Promise<Response>;
} | ((req: http.IncomingMessage, res: http.ServerResponse) => unknown);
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
    /** The comment a menu item was chosen on, and a form it opened is about, as a `t1_…` id. Unset for none. */
    commentId?: string | undefined;
    subredditName: string;
    /** Left unset, it follows `subredditName`. */
    subredditId?: string | undefined;
    /** The id Reddit gives every visitor. Unset by default, so a logged-out visitor is nobody at all. */
    loid: string | undefined | null;
    snoovatar?: string | undefined;
};
export declare function createTestPlatform(devvit: DevvitServer, options?: TestPlatformOptions): Omit<Emu, "redis" | "run" | "settings" | "reset" | "world" | "ban" | "unban" | "mute" | "unmute" | "purchase" | "refund" | "in" | "elsewhere" | "experiments" | "context" | "settled" | "clone" | "snapshot" | "save"> & {
    /**
     * Waits for the triggers sent so far, by what the code under test did, and the jobs that came due, to be
     * answered, and throws if one wasn't answered as Reddit takes an answer. `setupTestPlatform` waits at the end
     * of every test.
     */
    settled: () => Promise<void>;
    /**
     * Another of the subreddits the app is installed on: everything the platform has for the one `context` is in,
     * done there, with its state and its own settings. To have `run` be there, set `platform.context.subredditName`.
     */
    in(subreddit: string): Emu & {
        /**
         * Has someone buy one of devvit.json's products: the first user unless `by` says who. `fulfill` is the app's
         * handler for `fulfillOrder`, and what it answers delivers the order or turns it back, as on Reddit.
         */
        purchase: (sku: string, options?: Parameters<(at: Installed & {
            world: World;
            triggers: ReturnType<typeof triggersOf>;
            moderators: string[] | undefined;
            settings: Record<string, unknown>;
            startingSettings: Record<string, unknown> | undefined;
        }, sku: string, options?: {
            by?: UserRef;
            metadata?: Record<string, string>;
            fulfill?: (order: ReturnType<typeof orderSent>) => unknown;
        }) => Promise<{
            delivered: boolean;
            orderId: string;
            reason: string | undefined;
            order: {
                id: string;
                status: import("./world.ts").OrderStatus;
                createdAt: string;
                updatedAt: string;
                products: {
                    images?: {
                        icon: string;
                    } | undefined;
                    sku: string;
                    price: number;
                    displayName: string;
                    accountingType: string;
                    description: string;
                    metadata: {
                        [x: string]: string;
                    };
                }[];
                metadata: Record<string, string>;
            };
        }>>[2]) => Promise<{
            delivered: boolean;
            orderId: string;
            reason: string | undefined;
            order: {
                id: string;
                status: import("./world.ts").OrderStatus;
                createdAt: string;
                updatedAt: string;
                products: {
                    images?: {
                        icon: string;
                    } | undefined;
                    sku: string;
                    price: number;
                    displayName: string;
                    accountingType: string;
                    description: string;
                    metadata: {
                        [x: string]: string;
                    };
                }[];
                metadata: Record<string, string>;
            };
        }>;
        /** Gives the money back for an order, running the app's handler for `refundOrder` if it's handed one. */
        refund: (orderId: string, refund?: Parameters<(at: Installed & {
            world: World;
            triggers: ReturnType<typeof triggersOf>;
            moderators: string[] | undefined;
            settings: Record<string, unknown>;
            startingSettings: Record<string, unknown> | undefined;
        }, orderId: string, refund?: (order: ReturnType<typeof orderSent>) => unknown) => Promise<void>>[2]) => Promise<void>;
        /** Mutes someone, as the app's account does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
        mute: (user: UserRef, note?: string) => void;
        unmute: (user: UserRef) => void;
        /** Bans someone, as the app's account does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
        ban: (user: UserRef, reason?: string) => void;
        unban: (user: UserRef) => void;
        world: World;
        /** This subreddit's own settings, which win over `platform.settings`. Change them as `platform.settings` is changed. */
        settings: Record<string, unknown>;
    };
    /** One of `elsewhere`, or another subreddit the app isn't installed on: its state, and a way to put things in it. */
    elsewhere(subreddit: string): {
        world: World;
        post: (ref: import("./config.ts").PostRef) => import("./config.ts").PostInfo | undefined;
        subreddit: {
            readonly id: string;
            readonly name: string;
        };
        posts: () => import("./config.ts").PostInfo[];
        createPost: (input: import("./config.ts").NewPostInput) => import("./config.ts").PostInfo;
        addComment: (input: import("./config.ts").NewCommentInput) => Readonly<import("./world.ts").Comment>;
        writeWiki: (page: string, content: string, options?: {
            subreddit?: string;
            reason?: string;
        }) => void;
        wikiPage: (page: string, options?: {
            subreddit?: string;
        }) => string | undefined;
    };
    /**
     * A platform of its own, holding a copy of everything this one holds now: every subreddit's posts, comments and
     * people, Redis, blob storage, settings, scheduled jobs, `context` and the time. It's made with the same options,
     * the app's `server` included, and from then on the two don't touch: a test may change its copy however it
     * likes, and run beside another doing the same, so long as neither moves the clock, which the process has one
     * of. What's still being sent to the server isn't in it: `settled` first.
     */
    clone<T extends object>(this: T): T;
    /**
     * Has someone buy one of devvit.json's products: the first user unless `by` says who. `fulfill` is the app's
     * handler for `fulfillOrder`, and what it answers delivers the order or turns it back, as on Reddit.
     */
    purchase: (sku: string, options?: Parameters<(at: Installed & {
        world: World;
        triggers: ReturnType<typeof triggersOf>;
        moderators: string[] | undefined;
        settings: Record<string, unknown>;
        startingSettings: Record<string, unknown> | undefined;
    }, sku: string, options?: {
        by?: UserRef;
        metadata?: Record<string, string>;
        fulfill?: (order: ReturnType<typeof orderSent>) => unknown;
    }) => Promise<{
        delivered: boolean;
        orderId: string;
        reason: string | undefined;
        order: {
            id: string;
            status: import("./world.ts").OrderStatus;
            createdAt: string;
            updatedAt: string;
            products: {
                images?: {
                    icon: string;
                } | undefined;
                sku: string;
                price: number;
                displayName: string;
                accountingType: string;
                description: string;
                metadata: {
                    [x: string]: string;
                };
            }[];
            metadata: Record<string, string>;
        };
    }>>[2]) => Promise<{
        delivered: boolean;
        orderId: string;
        reason: string | undefined;
        order: {
            id: string;
            status: import("./world.ts").OrderStatus;
            createdAt: string;
            updatedAt: string;
            products: {
                images?: {
                    icon: string;
                } | undefined;
                sku: string;
                price: number;
                displayName: string;
                accountingType: string;
                description: string;
                metadata: {
                    [x: string]: string;
                };
            }[];
            metadata: Record<string, string>;
        };
    }>;
    /** Gives the money back for an order, running the app's handler for `refundOrder` if it's handed one. */
    refund: (orderId: string, refund?: Parameters<(at: Installed & {
        world: World;
        triggers: ReturnType<typeof triggersOf>;
        moderators: string[] | undefined;
        settings: Record<string, unknown>;
        startingSettings: Record<string, unknown> | undefined;
    }, orderId: string, refund?: (order: ReturnType<typeof orderSent>) => unknown) => Promise<void>>[2]) => Promise<void>;
    /** Mutes someone, as the app's account does: `reddit.getMutedUsers` lists them, and `world.standing("muted", user)` says so. */
    mute: (user: UserRef, note?: string) => void;
    unmute: (user: UserRef) => void;
    /** Bans someone, as the app's account does: they can't post or comment, and `reddit.getBannedUsers` lists them. */
    ban: (user: UserRef, reason?: string) => void;
    unban: (user: UserRef) => void;
    /** Reddit's state: posts, comments, users. Read it to check what the code under test did, or change it directly. With several subreddits, it's the first one's. */
    world: World;
    redis: {
        plugin: Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
        state: () => Map<string, {
            data: Map<string, {
                t: "string";
                v: string;
                raw?: Buffer;
            } | {
                t: "hash";
                v: Map<string, string>;
            } | {
                t: "zset";
                v: Map<string, number>;
            }>;
            expires: Map<string, number>;
        }>;
        load(state: Map<string, {
            data: Map<string, {
                t: "string";
                v: string;
                raw?: Buffer;
            } | {
                t: "hash";
                v: Map<string, string>;
            } | {
                t: "zset";
                v: Map<string, number>;
            }>;
            expires: Map<string, number>;
        }>): void;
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
    /**
     * App settings, by name, as `settings.get` reads them: change, add or delete one at any point in a test, and the
     * code under test reads the new value on its next call. One deleted is unset again, or read from the environment with `env`. A
     * subreddit's own settings, which win over these, are `platform.in(name).settings`.
     */
    settings: Record<string, unknown>;
    /**
     * The variant of each experiment, by name, as the server's `experiments.experimentVariant` answers it for the
     * experiments devvit.json names. Change it at any point in a test. `reset()` puts it back.
     */
    experiments: Record<string, string>;
    /**
     * Empties Reddit and Redis, puts the users and settings back, returns `context` to the first user looking at
     * nothing, and puts the clock back. Made `from` a snapshot, it takes the snapshot up again.
     */
    reset(): void;
    /**
     * Everything the platform holds, as a snapshot's file, once what's been sent to the server is answered: every
     * subreddit's posts, comments and people, Redis, blob storage, scheduled jobs, the settings a test changed (but
     * for secrets), and the time. `from` takes it up again, here or in the emulator.
     */
    snapshot: () => Promise<string>;
    /** Saves `snapshot()` to a file. */
    save(file: string): Promise<void>;
};
export type TestPlatform = ReturnType<typeof createTestPlatform>;
/** What `setupTestPlatform` needs of a test runner. Vitest's own module has both, from 4.1. */
export type TestRunner = {
    beforeEach?(fn: () => unknown): unknown;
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
 * It finds the project's own `@devvit/web/server` and its `devvit.json`, makes the platform, starts it as the emulator
 * starts (`beforeInstall`, then `onAppInstall` where there's a `server` to send it to, then `seed`), and runs each
 * test in a copy of its own, inside a request, so the app's code can be called directly
 * and `context`, `redis` and `reddit` are the real SDK's. Each test starts from what the seed left, and none sees
 * another's, so tests may run side by side. A test reaches its copy with `import { platform } from "devvit-emu/testing"`.
 *
 * The runner is handed in, and not imported here, so that it's the project's own copy that's told.
 */
export declare function setupTestPlatform(runner: TestRunner, options?: TestPlatformOptions & {
    /** The project. Defaults to where the tests are run from. */
    root?: string;
    /** The project's `@devvit/web/server`, when it isn't to be found from `root`. */
    devvit?: DevvitServer;
    /**
     * What was there before the app, made once, before the app is sent `onAppInstall`: flair templates, wiki pages,
     * what one subreddit keeps for the others. As the emulator config's `beforeInstall`, which can be handed here.
     */
    beforeInstall?: (platform: TestPlatform) => unknown;
    /**
     * What every test starts from, made once, inside a request as the first user: posts, people, what's in Redis,
     * through the app's own code if it likes. Each test has a copy of what it left. The emulator config's `seed` can
     * be handed here, to run the tests on the world the shell shows.
     */
    seed?: (platform: TestPlatform) => unknown;
    /**
     * The app's server entry, imported: `entry: () => import("../src/server/index")`. The server it starts with
     * Devvit's \`createServer\` is caught, as the emulator catches it, and binds no port: it's what triggers, tasks
     * and orders are sent to. For an entry that starts its server as it's imported, as Reddit's templates do, with
     * nothing exported to hand over as \`server\`. Imported here, in the test runner's own way, TypeScript and all.
     */
    entry?: () => Promise<unknown>;
}): Promise<TestPlatform>;
/**
 * The platform `setupTestPlatform` made, for a test to import: while a test runs, that test's own copy, and outside
 * any test, the one every test starts from.
 */
export declare const platform: TestPlatform;
/**
 * `platform.context`, for a test to import: who the code under test is and what it's looking at, in whichever test is
 * running. Each test has a context of its own, so one kept from `platform.context` as a file loads is the starting
 * platform's, which no test runs in. This one is never out of step: setting, deleting, reading and spreading it are
 * all done to the running test's.
 */
export declare const context: LiveContext;
export type { Emu, EmuActor, EmuAnswer, EmuElsewhere, EmuPerson, EmuUser, EmuUserConfig, ModmailInput, NewCommentInput, NewPostInput, PostInfo, SubredditDress, PostRef, UserChanges, UserRef, When } from "./config.ts";
export type { Limits } from "./limits.ts";
export type { Comment, FlairTemplate, JsonObject, NewFlairTemplate, Post, User, UserProfile, World } from "./world.ts";
