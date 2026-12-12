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
 * `settings.get`. A value comes from the emulator config's `settings`, else, where `env` says, from the environment
 * under the setting's name in capitals (`.env.local` and `.env` are loaded), else it's unset and the SDK applies the
 * declared default.
 */
export declare function createSettings(declared: {
    global: string[];
    subreddit: string[];
    selects?: string[];
}, configured: () => Record<string, unknown>, env: boolean): Service;
/** `by` is the run of the app's server that queued it, where one did: it's what the job's own run came of. */
export type Job = {
    id: string;
    name: string;
    data: unknown;
    cron: string | undefined;
    runAt: number | undefined;
    source: "config" | "app";
    by?: number | undefined;
};
/** Whether a five-field cron line fires in the minute of `date`. A leading seconds field is ignored. */
export declare function cronMatches(cron: string, date: Date): boolean;
/** Whether a cron line fires in the second `date` is in. One of five fields fires as its minute begins. */
export declare function cronFires(cron: string, date: Date): boolean;
/**
 * Runs `devvit.json`'s cron tasks on their schedule and the one-off jobs the app queues with `scheduler.runJob`.
 * `run` calls the task's endpoint, and is told which job it's for. With `timers` off nothing comes due by itself: a
 * job waits until it's cancelled, or the clock is moved to it.
 */
export declare function createScheduler(world: World, run: (name: string, data: unknown, job: Job) => Promise<unknown>, limits?: Limits, { timers }?: {
    timers?: boolean;
}): {
    plugin: Service;
    jobs: () => Job[];
    /** Settles once the runs under way now have ended. Not those that start meanwhile, which a job every second always would. */
    idle(): Promise<void>;
    /**
     * Registers `devvit.json`'s tasks that have a cron line, and starts the clock. A new version's are listed once,
     * under the same id as the version before's (the `upgraded` suite).
     */
    start(tasks: Record<string, {
        cron?: string;
        data?: unknown;
    }>, runCron: boolean): void;
    /**
     * When something here next comes due, no earlier than `now` and no later than `until`: a one-off job's time,
     * or a job already late, which is due `now`, or the start of a second after `cronsThrough` that a recurring
     * job's schedule has. Nothing, if nothing does. The clock is moved to each in turn, so that what runs at one time
     * sees that time, and what it starts for later runs later.
     */
    nextDue(now: number, cronsThrough: number, until: number): number | undefined;
    /**
     * Runs what's due now the clock is at `at`: one-off jobs set for then or before, in the order they were due,
     * and with `crons`, each recurring job whose schedule has the second `at` begins. Every one, however many
     * times the clock's move has it run: a job that goes every minute runs 1,440 times in a day's move, each
     * at its own time, which is what it would have done and is where running too often shows.
     */
    runDue(at: number, crons: boolean): Promise<void>;
    /** Sets the one-off jobs still to come by the clock as it is now, once it has stopped moving. */
    rearm(): void;
    /** The jobs there are, and when the app last started one, for the limit on how often. A copy of it is for `load`. */
    state: () => {
        jobs: Job[];
        created: number[];
    };
    /** Makes the scheduler hold a copy of what `state` gave, each one-off job set to run when its time comes. */
    load(state: {
        jobs: Job[];
        created: number[];
    }): void;
    clear(): void;
};
export type Scheduler = ReturnType<typeof createScheduler>;
/**
 * `@devvit/notifications`. Nothing is sent anywhere: each notification is kept, and the shell shows it in the inbox
 * of whoever it was for, with whether they'd opted in.
 */
/** What Reddit has let the app do with notifications, and who its owner is, by id. */
export type NotificationGates = {
    approved: () => boolean;
    granted: () => boolean;
    owner: () => string | undefined;
};
export declare function createNotifications(world: World, gates: NotificationGates): Service;
/**
 * `realtime.send`. Each message is kept on the world and announced, and it's the shell that hands it to whichever
 * pages are connected to its channel. In the log a busy channel gets a line every couple of seconds, not one a message.
 */
export declare function createRealtime(world: World): Service;
/**
 * Which side of an experiment whoever's asking is on, for the server's `experiments` (in @devvit/server since the
 * release after 0.15.6). Reddit decides the variant, and here `variants` does, which is already only the experiments
 * devvit.json names. Not asked of Reddit: what's here is Devvit's protos, which say there's no variant for somebody
 * who isn't signed in, and that exposure is only ever noted.
 */
export declare function createExperiments(world: World, variants: () => Record<string, string>): Service;
/**
 * Moves the clock on for every subreddit's scheduler, stopping at each time something comes due on the way, on any
 * of them, and running it there and then: one-off jobs, and recurring ones each time their schedule comes round. So
 * what one job leaves for another, or one subreddit for another, is there when the other runs, as it would be had
 * the time passed. `settled` waits for what a job's run sent to be answered, and `note` says what's worth saying.
 */
export declare function clockMover(d: {
    schedulers: () => Scheduler[];
    settled: () => Promise<void>;
    note: (text: string) => void;
}): (ms: number) => Promise<void>;
export {};
