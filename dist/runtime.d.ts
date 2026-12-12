import { AsyncLocalStorage } from "node:async_hooks";
import http from "node:http";
import { type Runs } from "./runs.ts";
import type { Comment, Post, User, World } from "./world.ts";
/**
 * The seams Devvit itself uses, filled in by the emulator rather than Reddit:
 *
 * - On the server, the SDK reaches the platform through `globalThis.devvit.config.use(plugin)` and reads who a request
 *   is from off `devvit-*` request headers.
 * - In the page, the SDK reads `globalThis.devvit`, which Devvit's own script builds from a "bridge context" the host
 *   passes in the frame's name, and talks to the host with `postMessage`.
 *
 * So the app's real `@devvit/web` code runs untouched on both sides.
 */
/**
 * Who a request or a page belongs to: a user (or nobody, when logged out) looking at a post (or none). A menu item on a
 * comment, and a form it opens, are about that comment too.
 */
export type Viewer = {
    user: User | undefined;
    post: Post | undefined;
    comment?: Comment | undefined;
};
/**
 * Who a request is from and where, in the plain terms Reddit puts it in: ids and names. A `Viewer` is the usual way to
 * get one. Tests build them directly, to be someone or somewhere the world doesn't hold.
 */
export type Identity = {
    userId: string | undefined;
    username: string | undefined;
    snoovatar: string | undefined;
    /** The id Reddit gives every visitor, signed in or not. */
    loid: string | undefined;
    moderator: boolean;
    postId: string | undefined;
    postAuthorId: string | undefined;
    postData: unknown;
    /** The comment a menu item was chosen on, and a form it opened is about. */
    commentId?: string | undefined;
    subredditId: string;
    subredditName: string;
};
export declare const identityOf: (world: World, viewer: Viewer) => Identity;
export declare const tokenFor: (world: World, viewer: Viewer) => string;
export declare function viewerFromClaims(world: World, claims: {
    u?: string | null;
    n?: string | null;
    p?: string | null;
    c?: string | null;
} | undefined): Viewer;
export declare function viewerFromToken(world: World, token: string | undefined): Viewer | undefined;
/** The subreddit a page's token says its request is for, by name. */
export declare function subredditOfToken(token: string | undefined): string | undefined;
export declare const viewerClaims: (viewer: Viewer) => string;
export declare const parseViewerClaims: (world: World, encoded: string) => Viewer;
export declare function headersFor(world: World, who: Identity): Record<string, string>;
export declare const contextHeaders: (world: World, viewer: Viewer) => Record<string, string>;
/** Puts the context on a request, replacing any `devvit-*` header the sender set itself. */
export declare function applyContext(req: http.IncomingMessage, headers: Record<string, string>): void;
/**
 * What the host hands a post's page at launch, as the frame's name. Devvit's own page script turns this into
 * `devvit.context`, the entrypoint URLs and the view mode.
 */
export declare function bridgeContext(world: World, viewer: Viewer, options: {
    mode: "inline" | "expanded";
    entrypoints: Record<string, string>;
    asUserScopes: number[];
    share?: string | undefined;
    experiments?: Record<string, string> | undefined;
    ad?: boolean;
    client?: "ANDROID" | "IOS" | undefined;
}): object;
type Service = Record<string, unknown>;
/** Reads the metadata of the request Devvit is handling just now, from the SDK's own `context`. None outside a request. */
export declare const requestMetadataOf: (sdk: {
    context?: unknown;
}) => () => unknown;
/**
 * Sets `globalThis.devvit` up as Devvit's runtime does, with `services` standing in for the platform's plugins.
 * `services` is asked for each time, so the world behind it can be rebuilt.
 */
export declare function installPlatform(options: {
    services: () => Record<string, Service>;
    /** The metadata of the request being handled, for the calls the SDK makes without any. */
    metadata: () => unknown;
    /** devvit.json as Devvit reads it, the scopes the app may act as its user in, and its settings, each asked for as it's needed. */
    appConfig: () => unknown;
    asUserScopes: () => number[];
    settings: () => {
        app: unknown[];
        installation: unknown[];
    };
    /** How long a call of a service waits before it's answered, in milliseconds, as Reddit's would. None, if left out. */
    latency?: (service: string) => number;
}): void;
/**
 * Catches the HTTP server the app makes with Devvit's `createServer`, and keeps it off the network: `listen` does
 * nothing, and the emulator hands it requests directly. That way the app's entry file runs as it is, with no port to
 * agree on and none left bound when the file is loaded again after an edit.
 */
export declare function captureAppServer(onServer: (server: http.Server) => void, alsoTheApps?: (stack: string) => boolean): void;
/**
 * Has Vite's module runner take a name from a CommonJS package as a bundler does. Devvit bundles the app's server, and
 * a bundler hands `import { parse } from "regjsparser"` whatever `module.exports.parse` is. Node only finds the names
 * it can read off a CommonJS file without running it, and Vite checks the same, so a package written another way
 * (`module.exports = parser` at the end of a wrapper, say) loads on Reddit and failed here.
 */
export declare function importCommonJsAsBundled(runner: {
    processImport?: (exports: any, fetched: any, metadata: any) => any;
}): void;
/**
 * Has `export * from` in the app's source give every name it re-exports from the start, as Node's own modules do,
 * and so the bundle Reddit runs. Vite's runner copies the names in only when the module's body reaches that line. So
 * where modules import each other in a circle through an index that re-exports them all, one that reads a name from
 * the index as it loads, before the index has got to it, reads `undefined` here and the value on Reddit. While a module
 * with `export *` runs, a name it hasn't copied in yet is looked for where it comes from, which is what Node would
 * find. One that's still nowhere stays `undefined`, where Node would throw.
 */
type RunnerModule = {
    exports?: any;
    meta?: {
        code?: string;
        file?: string | null;
        id?: string;
    };
};
export declare function starExportsFromTheStart(runner: {
    evaluator?: {
        runInlinedModule?: (context: any, code: string, module: any) => Promise<any>;
    };
    evaluatedModules?: {
        getModuleByUrl?: (url: string) => RunnerModule | undefined;
    };
    cachedModule?: (url: string, importer?: string) => Promise<RunnerModule>;
}): void;
/** The real `fetch`, for the emulator's own requests. */
export declare const nativeFetch: typeof fetch;
/**
 * The real `Request` and `Response`, as they were before the app's server ran, to tell one by. Hono's Node server puts
 * classes of its own in their place when it starts, and a real `fetch` still answers with a real `Response`, which
 * isn't one of Hono's. One of Hono's is a real one, so these hold for both.
 */
export declare const NativeRequest: typeof import("undici-types").Request;
export declare const NativeResponse: typeof import("undici-types").Response;
/**
 * Stands between the app's server and the network. `answer` may reply to a request itself, which is how fetching an
 * emulated upload works. Any other host that `devvit.json` doesn't allow gets a warning: here the request goes
 * through anyway, but on Reddit it would be refused, which is better learned now.
 */
/**
 * Marks what the app's own code is doing: handling a request, or running in a seed as someone. `fetch` is the whole
 * process's, the project's build tools included, and only the app's use of it is Reddit's to refuse.
 */
export declare const appWork: AsyncLocalStorage<true>;
/**
 * What answers the app's server in place of a site it fetches from, by the site's name: the config's `sites`. A name
 * covers the names under it, so `discord.com` answers for `ptb.discord.com` too, and the nearest named answers.
 */
export type Sites = Record<string, (request: Request) => Response | Promise<Response>>;
/** What in `sites` answers for `host`: what's named for it, or else for the nearest name it's under. */
export declare function siteFor(sites: Sites | undefined, host: string): Sites[string] | undefined;
/**
 * Sends a request the app made with `fetch`, once `check` has let it through: to what `sites` has answer for its
 * site, or else on with `send`. It's noted on the run it's part of, with what it sent and how it came out, refused
 * included, so that what the app sent outside Reddit is in `emu.fetched()` and `emu.why` with the rest of what it did.
 */
export declare function sendFetch(runs: Runs, sites: Sites | undefined, input: Parameters<typeof fetch>[0], init: RequestInit | undefined, how: {
    check?: () => void;
    send: () => Promise<Response>;
}): Promise<Response>;
export type FetchRules = {
    /** The config's `sites`: what answers in place of a site, once Reddit's rules have let the request through. */
    sites: () => Sites | undefined;
    /** The runs a request is noted on. */
    runs: Runs;
    /** Whether devvit.json asks to make requests at all, and of which hosts. Left unset when devvit.json couldn't be read. */
    enabled: boolean | undefined;
    domains: string[];
    /** Seconds a request may take. */
    seconds: number;
    /** Says something worth knowing that isn't a refusal. */
    note: (text: string) => void;
    /** Answers a request itself, as for media and blob storage, which the emulator holds. `request` is the request in full. */
    answer: (url: URL, method: string, request: () => Request) => Response | Promise<Response> | undefined;
    /** Told of each thing Reddit would have refused or cut short, once per host. */
    report: (text: string) => void;
};
/**
 * Holds the app's `fetch` to Reddit's rules: only https, only the hosts devvit.json names, and not for longer than
 * Reddit waits. A request it wouldn't make fails here the same way, rather than working until the app is uploaded.
 */
export declare function watchServerFetch(rules: FetchRules): {
    forget(): void;
};
export {};
