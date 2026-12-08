import { type Limits } from "../limits.ts";
import type { Metadata } from "./redis.ts";
import type { World } from "../world.ts";
/** The smaller Devvit plugins: media, settings, the scheduler, notifications and realtime. */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
export declare const EXTENSIONS: Record<string, string>;
/** Where Reddit hosts uploaded media. Emulated uploads get addresses here too. */
export declare const MEDIA_HOST = "i.redd.it";
/**
 * `media.upload`. Reddit copies the file to its own host and hands back that address. This keeps the bytes in memory
 * and hands back an address on the same host, since apps check for it. The emulator answers requests for it itself:
 * the server's `fetch` is intercepted in-process, and the pages' by a service worker.
 */
export declare function createMedia(world: World, limits?: Limits): Service;
/** A setting's name as an environment variable: `openaiApiKey` is `OPENAI_API_KEY`. */
export declare const settingEnvName: (name: string) => string;
/**
 * `settings.get`. A value comes from the emulator config's `settings`, else from the environment under the setting's
 * name in capitals (`.env.local` and `.env` are loaded), else it's unset and the SDK applies the declared default.
 */
export declare function createSettings(declared: {
    global: string[];
    subreddit: string[];
}, configured: () => Record<string, unknown>): Service;
export type Job = {
    id: string;
    name: string;
    data: unknown;
    cron: string | undefined;
    runAt: number | undefined;
    source: "config" | "app";
};
/** Whether a five-field cron line fires in the minute of `date`. A leading seconds field is ignored. */
export declare function cronMatches(cron: string, date: Date): boolean;
/**
 * Runs `devvit.json`'s cron tasks on their schedule and the one-off jobs the app queues with `scheduler.runJob`.
 * `run` calls the task's endpoint.
 */
export declare function createScheduler(world: World, run: (name: string, data: unknown) => Promise<void>, limits?: Limits): {
    plugin: Service;
    jobs: () => Job[];
    /** Registers `devvit.json`'s tasks that have a cron line, and starts the clock. */
    start(tasks: Record<string, {
        cron?: string;
        data?: unknown;
    }>, runCron: boolean): void;
    /**
     * Catches up after the clock has jumped from one time to another: one-off jobs that came due run now, in the
     * order they were due, and each cron task runs for every minute of its schedule that went by. A task that
     * would have run more than `most` times runs that many, and the log says how many it was spared.
     */
    moved(from: number, to: number, most?: number): Promise<void>;
    clear(): void;
};
export type Scheduler = ReturnType<typeof createScheduler>;
/** `@devvit/notifications`. Nothing is sent anywhere: each notification lands in the shell's activity log. */
export declare function createNotifications(world: World): Service;
/**
 * `realtime.send`. Each message is kept on the world and announced, and it's the shell that hands it to whichever
 * pages are connected to its channel. In the log a busy channel gets a line every couple of seconds, not one a message.
 */
export declare function createRealtime(world: World): Service;
export {};
