import type { Limits } from "./limits.ts";
import type { Comment, JsonObject, Post, SubredditType, User } from "./world.ts";
/** Someone on the emulated Reddit. The first listed user is who the shell views as by default. */
export type EmuUserConfig = {
    name: string;
    /** Their `t2_…` id. Made from the name when left out. Set it when the app compares ids, like a creator check. */
    id?: string;
    moderator?: boolean;
    snoovatar?: string;
};
/**
 * Who a seed acts as: a user's name or id, `{ name, id }` for someone not in `users` (a made-up player, say), or
 * `null` for a logged-out visitor. An id in `{ name, id }` may come with or without its `t2_`.
 */
export type UserRef = string | {
    name: string;
    id?: string;
} | null;
/** A post: its id (with or without `t3_`), its label, its Reddit URL or permalink, or the post itself. */
export type PostRef = string | {
    id: string;
} | {
    url: string;
};
export type PostInfo = Readonly<Post> & {
    readonly url: string;
    readonly permalink: string;
};
export type NewPostInput = {
    title: string;
    /** The post's `postData`, as `reddit.submitCustomPost` takes it. */
    postData?: JsonObject;
    /** Defaults to the app's own account, as with `runAs: "APP"`. */
    author?: UserRef;
    /** Which `devvit.json` entrypoint the post opens. Defaults to `default`. */
    entry?: string;
    /** The inline height in pixels, as `styles.heightPixels`. Defaults to the entrypoint's height. */
    heightPixels?: number;
    /** A short name for the post, shown in the feed. `/?post=<label>` opens it. */
    label?: string;
    /** When it was posted, for a feed that isn't all "just now". */
    createdAt?: number | Date;
    nsfw?: boolean;
    spoiler?: boolean;
    /** Makes a plain text post rather than one of the app's. */
    text?: string;
};
export type NewCommentInput = {
    /** The post, or the comment being replied to (`t1_…`). */
    on: PostRef;
    text: string;
    author?: UserRef;
    createdAt?: number | Date;
};
/** A user, optionally looking at a post, that requests and code can run as. */
export type EmuActor = {
    readonly user: Readonly<User> | undefined;
    /** The post they're looking at, which is what `context.postId` and `context.postData` are for them. */
    readonly viewedPost: PostInfo | undefined;
    /** The same actor, looking at another post (or none). */
    viewing(post: PostRef | undefined): EmuActor;
    /** Someone else, looking at what this actor is looking at: `owner.viewing(post).as(player)`. */
    as(user: UserRef | undefined): EmuActor;
    /** Calls the app's server as this actor, as a page they have open would. */
    fetch(path: string, init?: RequestInit): Promise<Response>;
    /** `fetch` for a JSON GET. Throws unless the answer is 2xx. */
    get<T = unknown>(path: string): Promise<T>;
    /** `fetch` for a JSON POST. Throws unless the answer is 2xx. */
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    /**
     * `get` or `post` that answers either way, for a seed that would sooner count what failed than stop at it: a POST
     * of `body` when there is one, and a GET otherwise. `data` is the answer's JSON when it's 2xx and has any.
     */
    ask<T = unknown>(path: string, body?: unknown): Promise<{
        ok: boolean;
        status: number;
        data: T | undefined;
    }>;
    /**
     * Runs code with this actor as Devvit's `context`, so the app's own imports work in it: `redis`, `reddit`,
     * `context` from `@devvit/web/server`, or one of the app's route handlers called directly.
     */
    run<T>(fn: () => T | Promise<T>): Promise<T>;
};
/** What a seed gets: ways to fill the emulated subreddit before the shell shows it. */
export type Emu = {
    readonly appName: string;
    readonly subreddit: {
        readonly id: string;
        readonly name: string;
    };
    /** The listed users, in order. */
    readonly users: readonly Readonly<User>[];
    /** Acts as a user (the first listed one by default), optionally looking at a post. */
    as(user?: UserRef, post?: PostRef): EmuActor;
    /** Makes a post directly, without going through the app. */
    createPost(input: NewPostInput): PostInfo;
    addComment(input: NewCommentInput): Readonly<Comment>;
    /** Finds a post by id, label, URL or permalink. */
    post(ref: PostRef): PostInfo | undefined;
    /** Every post that hasn't been deleted, newest first. */
    posts(): PostInfo[];
    /** Names a post, so the feed shows what it is and `/?post=<label>` opens it. */
    label(post: PostRef, label: string): void;
    /**
     * Writes a page of a wiki, making it if it isn't there: this subreddit's, or with `subreddit` another's. The
     * app can read another subreddit's wiki and not change it, so this is how one comes to hold anything. An app
     * installed on many subreddits keeps what they share in one of them this way, and each reads it from there.
     */
    writeWiki(page: string, content: string, options?: {
        subreddit?: string;
        reason?: string;
    }): void;
    /** What a page of a wiki holds, or nothing if there's no such page. This subreddit's, or with `subreddit` another's. */
    wikiPage(page: string, options?: {
        subreddit?: string;
    }): string | undefined;
    /** Sends one of `devvit.json`'s triggers, like `onAppInstall`. */
    trigger(name: string): Promise<void>;
    /** Runs one of `devvit.json`'s scheduler tasks now. */
    runTask(name: string, data?: unknown): Promise<void>;
    /**
     * Moves the emulator's clock forward by this many milliseconds, then runs what came due on the way: jobs set
     * for a time that's now past, and cron tasks for each minute of their schedule that went by. `Date` follows it,
     * in the app's server and its pages, so keys expire and bans run out. Timers in the app don't jump.
     */
    advance(ms: number): Promise<void>;
    /** Prints a line in the terminal and the shell's activity log. */
    log(text: string): void;
    /** Every subreddit the app is installed on, the first being this `emu`'s own unless it came from `in`. */
    readonly subreddits: readonly {
        readonly id: string;
        readonly name: string;
    }[];
    /** The same, for another of the subreddits the app is installed on: everything it does, it does there. */
    in(subreddit: string): Emu;
    /** One of the config's `elsewhere`: a subreddit the app isn't installed on, to put posts, comments and wiki pages in. */
    elsewhere(subreddit: string): EmuElsewhere;
};
/**
 * A subreddit the app isn't installed on, for a seed to put things in. The app reads what's there, as it reads
 * anything on Reddit, and changes none of it. A post made here is a text post unless it says otherwise, and is
 * the first listed user's.
 */
export type EmuElsewhere = Pick<Emu, "subreddit" | "createPost" | "addComment" | "post" | "posts" | "writeWiki" | "wikiPage">;
/** A subreddit the app is installed on. */
export type EmuSubredditConfig = {
    name: string;
    /** Which of `users` moderate this one, by name. Left out, it's whoever `users` says is a moderator. */
    moderators?: string[];
    /** This subreddit's own settings, by name, over `settings`. */
    settings?: Record<string, unknown>;
    /** Who this one lets in, over `subredditType`. */
    type?: SubredditType;
};
export type EmuConfig = {
    /** The subreddit's name. Defaults to `devvit.json`'s `dev.subreddit`. */
    subreddit?: string;
    /**
     * The subreddits the app is installed on, where it's more than one: each a name, or a name with what's its own.
     * The first is where the shell opens and where the seed's `emu` acts, and `emu.in(name)` acts in another. Each
     * has its own posts, moderators, settings, Redis keys and scheduled jobs, and is told `onAppInstall`. The app
     * has one server for all of them, and is told with every request which subreddit it's for.
     */
    subreddits?: (string | EmuSubredditConfig)[];
    /**
     * Who the subreddit lets in, which is what `subreddit.type` tells the app: "public", "restricted" and so on.
     * Defaults to "private", as the subreddit a playtest makes is. Say "public" when the app treats a subreddit
     * anyone can read differently, since that's what most of the ones it's installed on will be.
     */
    subredditType?: SubredditType;
    /**
     * Other subreddits there are on this Reddit, which the app isn't installed on: each a name, or a name and who it
     * lets in ("public" unless it says). The app can read them from wherever it is, as Reddit lets it: their posts
     * and comments by id, their listings, their wiki, and what they are. It can't post, comment or moderate there.
     * The seed fills one with `emu.elsewhere(name)`. A subreddit that's in neither list isn't there at all.
     */
    elsewhere?: (string | {
        name: string;
        type?: SubredditType;
    })[];
    /** Who's on this Reddit. The first is the default viewer. Defaults to one moderator and one other user. */
    users?: EmuUserConfig[];
    /**
     * App settings, by name. A setting left out is read from the environment under its name in capitals
     * (`openaiApiKey` is `OPENAI_API_KEY`); `.env.local` and `.env` are loaded before this file runs.
     */
    settings?: Record<string, unknown>;
    /**
     * The server's entry file. Defaults to Devvit's own lookup (`src/api/index.ts`, `src/server/index.ts`,
     * `src/index.ts`), then the same three places as `index.js` and `index.mjs`.
     */
    server?: string;
    /** The port for the shell. The post's pages are served from the next one. Defaults to 5300, or the next free ones. */
    port?: number;
    /** Whether `devvit.json`'s cron tasks fire on schedule. They can always be run by hand from the shell. Defaults to true. */
    cron?: boolean;
    /** Whether starting up sends `onAppInstall`, as installing the app on a subreddit does. Defaults to true. */
    installTrigger?: boolean;
    /**
     * Whether each run starts the pages with empty `localStorage`. The emulated Reddit starts empty every run, so by
     * default the pages' saved state does too.
     */
    freshStorage?: boolean;
    /**
     * Other commands to keep running beside the emulator, like a watcher that regenerates a file. Each runs in the
     * project's folder once the emulator is up, and is stopped when it stops.
     */
    alongside?: string[];
    /**
     * Reddit runs an app's server only for as long as each request takes, so whatever the server keeps in memory, a
     * variable at the top of a file or a cache in a `Map`, may be gone by the next request. The emulator forgets it
     * whenever the server has been idle for a couple of seconds, so code that leans on it shows up as broken here
     * too. `true` keeps the server's memory for the whole run.
     */
    keepServerMemory?: boolean;
    /**
     * Reddit sends a post's page with a policy on what it may load and run: nothing from other sites but Reddit's
     * media and Google's fonts, no script written into the page, and no text made into code. The emulator sends the
     * same and the browser holds the page to it. `false` has the browser only say what it would have blocked.
     */
    pagePolicy?: boolean;
    /**
     * Which variant of each experiment a page is given, by the experiment's name: `{ new_onboarding: "enabled" }`.
     * It's what `experimentVariant(name)` answers in the page. Only an experiment `devvit.json` names under
     * `featureConfig.experiments` is given, as on Reddit, where Reddit decides the variant and here this does. One
     * left out is in no variant, and `experimentVariant` answers nothing for it.
     */
    experiments?: Record<string, string>;
    /**
     * Whether `redis.global` works. Reddit turns global keys on for very few apps, and refuses them for every other,
     * so the emulator refuses them too unless this says the app is one of the few.
     */
    globalRedis?: boolean;
    /**
     * Reddit's limits, which the emulator holds the app to: the size of post data, of a request and its answer, of a
     * Redis command and of everything in Redis, and how many jobs an app may schedule. Give the ones to change, such
     * as `{ redisStorage: 5e9 }` for a published app's Redis, or `false` to drop them all.
     */
    limits?: false | Partial<Limits>;
    /** Fills the subreddit. Runs once the app's server is up, after `onAppInstall`, and again on "Reset". */
    seed?: (emu: Emu) => void | Promise<void>;
};
/** Types an emulator config. Put it in `devvit-emu.config.ts` at the project's root, as the default export. */
export declare function defineConfig(config: EmuConfig): EmuConfig;
