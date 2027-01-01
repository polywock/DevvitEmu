import http from "node:http";
import type { EmuConfig } from "./config.ts";
import type { Acting, MenuItem } from "./acting.ts";
import { type Json } from "./io.ts";
import { type Limits } from "./limits.ts";
import type { Blob } from "./plugins/blob.ts";
import type { Scheduler } from "./plugins/platform.ts";
import type { Redis } from "./plugins/redis.ts";
import type { Viewer } from "./runtime.ts";
import { type Run, type RunKind } from "./runs.ts";
import type { DevOption, OrderResult, Changed, Phase } from "./shell-api.ts";
import { type Comment, type Post, type Product, type User, type World } from "./world.ts";
import { type Latency } from "./latency.ts";
export type { Phase };
/** What the shell needs of the emulator it's the face of. */
export type ShellPlatform = {
    appName: string;
    appConfig: Json;
    redis: Redis;
    limits: Limits;
    menuItems: MenuItem[];
    tasks: Record<string, {
        endpoint: string;
        cron?: string;
        data?: unknown;
    }>;
    triggers: Record<string, string>;
    entrypointConfigs: Record<string, {
        entry: string;
        height?: string | number;
        styles?: {
            backgroundColor?: string;
            backgroundColorDark?: string;
        };
    }>;
    /** Keeps a setting's value from the shell's form, or with `undefined` forgets the one kept. */
    saveSetting(name: string, value: unknown): void;
    settingFields(scope: "global" | "subreddit"): Json[];
    /** Answers a request from outside Reddit to one of the app's external endpoints. */
    external(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void>;
    settingValuesIn(fields: Json[]): Json[];
    settingNow(field: Json): unknown;
    webviewOrigin(): string;
    entrypointUrls(): Record<string, string>;
    defaultUser(): User | undefined;
    bridgeFor(query: URLSearchParams): {
        viewer: Viewer;
        context: unknown;
    };
    serveMedia(res: http.ServerResponse, name: string): void;
    /** What anybody on Reddit can do, which the shell's buttons are. */
    acting: Acting;
    /** Calls one of the app's platform-only endpoints, as a run of the kind it says, and gives back the answer and the run. */
    callInternal(viewer: Viewer, endpoint: string, body: unknown, as: {
        kind: RunKind;
        name?: string;
        cause?: number | undefined;
    }): Promise<{
        ok: boolean;
        status: number;
        data: Json | undefined;
        text: string;
        run: Run;
    }>;
    /** What the app sells, whether it has somewhere to hear of a refund, and the buying and refunding themselves. */
    products: Product[];
    refunds: boolean;
    /** The file a product's picture is in, if it has one that's there. */
    productIcon(sku: string): string | undefined;
    purchase(viewer: Viewer, asked: {
        id?: string | undefined;
        skus: string[];
        metadata?: Record<string, string> | undefined;
    }): Promise<OrderResult>;
    refund(orderId: string): Promise<void>;
    runTask(name: string, data?: unknown): Promise<unknown>;
    handSent(name: string, by: User | undefined, post: Post | undefined, comment: Comment | undefined): Json;
    fireTrigger(name: string, payload: () => Json): Promise<void>;
    reset(): Promise<void>;
    advanceClock(ms: number): Promise<unknown>;
    /** How long the app waits for what it asks, to read and to change. */
    latency: {
        get(): Latency;
        set(latency: Latency): void;
    };
    /** Everything this Reddit holds, as a snapshot's file. */
    snapshot(): Promise<string>;
    /** The snapshot it was taken up from, where it was. */
    readonly snapshotFile: string | undefined;
    /** Runs something in one of the subreddits the app is installed on, by name. With no name, in the first. */
    within<T>(subreddit: string | null | undefined, run: () => T): T;
    /** Every subreddit the app is installed on, the first first. */
    subreddits(): {
        id: string;
        name: string;
    }[];
    /** The address of a post, by its id or the name the seed gave it, on whichever subreddit it's on. */
    findPost(ref: string): string | undefined;
    readonly world: World;
    readonly scheduler: Scheduler;
    readonly blob: Blob;
    readonly config: EmuConfig;
    readonly phase: Phase;
    readonly bootError: string | undefined;
    readonly serverError: string | undefined;
    readonly shellPort: number;
    readonly webviewPort: number;
};
/** The config's `devOptions`, in its order, each with what it starts as: a switch off, a menu on its first, and a text box empty. */
export declare const devOptionsOf: (config: EmuConfig) => DevOption[];
export declare function createShell(p: ShellPlatform): {
    server: http.Server<typeof http.IncomingMessage, typeof http.ServerResponse>;
    /** Does one of the actions, as the page asks for it: a seed's actors do what they do through here too. */
    act: (sent: Json) => Promise<unknown>;
    /** The subreddit's modmail, as the page is told it. */
    modmail: () => import("./shell-api.ts").ModmailConversation[];
    /** Tells every shell that's open what changed, for each to ask for that again and nothing else. */
    changed(changed: Changed[]): void;
    /** Realtime goes to every shell that's open, and each hands it to the pages it has connected to that channel. */
    realtime(channel: string, data: unknown): void;
    close(): void;
};
export type Shell = ReturnType<typeof createShell>;
