import http from "node:http";
import type { EmuConfig } from "./config.ts";
import { type Json } from "./io.ts";
import { type Limits } from "./limits.ts";
import type { Blob } from "./plugins/blob.ts";
import type { Scheduler } from "./plugins/platform.ts";
import type { Redis } from "./plugins/redis.ts";
import type { Viewer } from "./runtime.ts";
import type { Changed, Phase } from "./shell-api.ts";
import type { Comment, Post, User, World } from "./world.ts";
export type { Phase };
/** What the shell needs of the emulator it's the face of. */
export type ShellPlatform = {
    appName: string;
    appConfig: Json;
    redis: Redis;
    limits: Limits;
    menuItems: {
        label: string;
        description: string;
        forUserType: string;
        location: string[];
        endpoint: string;
    }[];
    tasks: Record<string, {
        endpoint: string;
        cron?: string;
        data?: unknown;
    }>;
    triggers: Record<string, string>;
    forms: Record<string, string>;
    entrypointConfigs: Record<string, {
        entry: string;
        height?: string | number;
    }>;
    /** Keeps a setting's value from the shell's form, or with `undefined` forgets the one kept. */
    saveSetting(name: string, value: unknown): void;
    settingFields(scope: "global" | "subreddit"): Json[];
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
    callInternal(viewer: Viewer, endpoint: string, body: unknown): Promise<{
        ok: boolean;
        status: number;
        data: Json | undefined;
        text: string;
    }>;
    runTask(name: string, data?: unknown): Promise<unknown>;
    handSent(name: string, by: User | undefined, post: Post | undefined, comment: Comment | undefined): Json;
    fireTrigger(name: string, payload: () => Json): Promise<void>;
    reset(): Promise<void>;
    advanceClock(ms: number): Promise<unknown>;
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
export declare function createShell(p: ShellPlatform): {
    server: http.Server<typeof http.IncomingMessage, typeof http.ServerResponse>;
    /** Tells every shell that's open what changed, for each to ask for that again and nothing else. */
    changed(changed: Changed[]): void;
    /** Realtime goes to every shell that's open, and each hands it to the pages it has connected to that channel. */
    realtime(channel: string, data: unknown): void;
    close(): void;
};
export type Shell = ReturnType<typeof createShell>;
