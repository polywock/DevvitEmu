import type { EmuPerson, EmuUserConfig, Granted, NewCommentInput, NewPostInput, PostInfo, SubredditDress } from "./config.ts";
import type { Json } from "./io.ts";
import type { Limits } from "./limits.ts";
import { type Blob } from "./plugins/blob.ts";
import { orderSent } from "./plugins/payments.ts";
import { type Job, type Scheduler } from "./plugins/platform.ts";
import type { Redis } from "./plugins/redis.ts";
import type { Viewer } from "./runtime.ts";
import { World, type Comment, type Order, type Post, type Product, type Reddit, type SubredditLook, type SubredditType, type User } from "./world.ts";
/**
 * What a config says of how a subreddit is dressed, as the world keeps it: a picture in the project read into the
 * emulator, as Reddit keeps an upload, and an address kept as it is. What can't be is said, with what to change.
 */
export declare function lookOf(dress: SubredditDress, root: string, subreddit: string): SubredditLook;
/**
 * devvit.json as Devvit reads it, with defaults filled in and permissions worked out, by the project's own Devvit,
 * which `load` imports from. Where that can't read it, it's taken as written, and `problem` says why.
 */
export declare function readAppConfig(devvitJson: Json, root: string, load: (specifier: string) => Promise<any>): Promise<{
    appConfig: Json;
    problem?: string;
}>;
/**
 * devvit.json's settings in one scope as lists, a group's fields included, which is how Devvit's runtime reads them.
 * Every field has its name, whether it was read by Devvit, which gives it one, or is as written, where it's the key.
 */
export declare function settingFields(appConfig: Json | undefined, scope: "global" | "subreddit"): Json[];
/** The names of the settings devvit.json says are secret, in either scope, which a snapshot doesn't keep. */
export declare function secretSettings(appConfig: Json | undefined): Set<string>;
/**
 * devvit.json's settings in one scope as Devvit's runtime holds them on Reddit, which is what `settings.getAll` fills
 * in an unsaved setting's default from. Reddit's bridge hands them to `Devvit.addSettings` the older way
 * (`coerceSettingForClassic` in @devvit/build-pack): a select's one default becomes a list of one, and a multiSelect
 * is a select that takes several. So an unsaved select reads back as `["ban"]`, as a saved one does, and not `"ban"`.
 */
export declare function settingsAsHeld(appConfig: Json | undefined, scope: "global" | "subreddit"): Json[];
/** Every setting that holds a value: the fields inside groups, and not the groups themselves. */
export declare const settingValuesIn: (fields: Json[]) => Json[];
/** The names of the settings in a scope that hold a value. */
export declare const settingNames: (appConfig: Json | undefined, scope: "global" | "subreddit") => string[];
/**
 * How someone is seen by the app. With `hideUserFromContext` in devvit.json's permissions, nobody is anybody to it:
 * whoever's looking, a request's context is a logged-out visitor's. That's read from what Devvit's schema says of it,
 * and wasn't asked of Reddit.
 */
export declare function seenBy(appConfig: Json | undefined): (viewer: Viewer) => Viewer;
export declare const hidesUser: (appConfig: Json | undefined) => boolean;
/** What Reddit refuses to install for asking for something it hasn't been granted, in its words, or nothing. */
export declare function refusedInstall(appConfig: Json | undefined, granted: Granted): string | undefined;
/** As Reddit refused the probe's external endpoints, which it installed. */
export declare const externalEndpointsRefused: () => Error;
/** The id of the app's owner, who a prerelease's notifications reach: the user the config says, or else the first. */
export declare function ownerIn(world: World, users: readonly EmuUserConfig[]): string | undefined;
export type Installed = {
    scheduler: Scheduler;
    blob: Blob;
    /** The plugins the SDK reaches the platform through, each the subreddit's own. */
    services: Record<string, Record<string, unknown>>;
};
/**
 * Installs the app on the subreddit `world` is: its scheduler, its blob storage, and the plugins. Redis is the app's,
 * one for every subreddit, and keys itself by the request's. `settings` is what `settings.get` answers from, read on
 * every call. `runTask` is what a job coming due does.
 */
export declare function installApp(world: World, app: {
    appConfig: Json | undefined;
    limits: Limits;
    redis: Redis;
    products: Product[];
    /** `env`: a setting that isn't configured is read from the environment. */
    settings: {
        global: string[];
        subreddit: string[];
        configured: () => Record<string, unknown>;
        env: boolean;
    };
    runTask: (name: string, data: unknown, job: Job) => Promise<unknown>;
    /** Whether a job runs by itself when its time comes. Not in tests, where nothing comes due. */
    timers?: boolean;
    /** Which variant of each experiment the app is given, by name, before what devvit.json doesn't name is left out. */
    experiments: () => Record<string, string>;
    /** Whether Reddit has approved this version of the app. */
    approved: () => boolean;
    /** What Reddit has let the app have, apart from approving it. */
    granted: () => Granted;
    /** The id of the app's owner. */
    owner: () => string | undefined;
}): Installed;
/**
 * Someone by name or `t2_…` id, to look at and change: what `emu.user` and `platform.user` give. Everybody is on
 * every subreddit, each of which keeps its own copy of them, so a change is made on each. One nobody has met is made,
 * unlisted.
 */
export declare function personOn(worlds: World[], ref: string, facts: Facts): EmuPerson;
/** Makes posts and comments that were already there, as `createFacts` does. */
export type Facts = {
    createPost(input: NewPostInput): PostInfo;
    addComment(input: NewCommentInput): Comment;
};
/** A post, with where it is on Reddit. */
export declare const postInfoOf: (world: World, post: Post) => PostInfo;
/**
 * Posts and comments that were already there when a seed or a test says so, on any subreddit: made quietly, so no
 * trigger is sent, and held to nothing Reddit asks of somebody posting now, save that what's said makes sense. The
 * emulator and the test platform each say where things are.
 */
export declare function createFacts(where: {
    /** The subreddit by name, made as one the app can read and isn't on if there's none. Left out, the one being acted in. */
    world(name: string | undefined): World;
    /** The post or comment `on` names, wherever it is. */
    thing(ref: unknown): Post | Comment | undefined;
    /** Who a user ref is, anywhere, or `undefined` for whoever's the default. */
    user(ref: unknown): User | undefined;
    /** Who writes a comment that doesn't say. */
    commenter(): User | undefined;
}): Facts;
/** The variants given for the experiments devvit.json names under `featureConfig.experiments`. Reddit resolves no others. */
export declare function declaredExperiments(appConfig: Json | undefined, given: Record<string, string>): Record<string, string>;
/**
 * The subreddits there are that the app isn't installed on, by name in small letters. Each is only a world: the app
 * reads it, and nothing of the app's runs there. Public unless it's said, since it's somebody else's, and most are.
 */
export declare function worldsElsewhere(listed: (string | {
    name: string;
    type?: SubredditType | undefined;
})[] | undefined, installed: (name: string) => boolean, appName: string, reddit: Reddit): Map<string, World>;
/** What the app answered when it was told of an order: whether it answered at all as Reddit takes an answer, and what it said. */
export type Told = {
    ok: boolean;
    data: unknown;
    text: string;
};
/**
 * Sells one product to `buyer`, as Reddit did when somebody bought from the probe in a playtest (the `payments`
 * record): the order is paid when the app hears of it, and `tell` is the app hearing, at its `fulfillOrder`. What's
 * made of its answer is `newPaymentsProcessor` in @devvit/build-pack: no answer at all is a yes, and so is
 * `success: true`. Anything else is a no, an empty `{}` included, and the order is put back. `failed` is the bridge's
 * refusal, when the app's answer couldn't be taken at all.
 */
export declare function sell(world: World, product: Product, buyer: User, metadata: Record<string, string>, tell: (order: ReturnType<typeof orderSent>) => Promise<Told>): Promise<{
    order: Order;
    delivered: boolean;
    reason: string | undefined;
    failed: string | undefined;
}>;
/** Gives the money back for an order, and tells the app with `tell`, if it has somewhere to be told. */
export declare function refund(world: World, orderId: string, tell?: (order: ReturnType<typeof orderSent>, buyer: User | undefined) => Promise<Told | undefined>): Promise<Told | undefined>;
