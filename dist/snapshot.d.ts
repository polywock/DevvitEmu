import type { Job } from "./plugins/platform.ts";
import { redditState, type Reddit, type World } from "./world.ts";
/** The shape a snapshot saved now is in. Raised by one, with a step in `MIGRATIONS`, whenever a shape a snapshot holds changes. */
export declare const SNAPSHOT_FORMAT = 1;
/**
 * How a snapshot of each format is made into one of the next: `MIGRATIONS[1]` takes a snapshot of format 1 and gives
 * back one of format 2, and so on, one after another to `SNAPSHOT_FORMAT`. Each works on the snapshot as it's read,
 * with Maps, Sets and Buffers in it, and is never taken out: a file saved long ago is read by going through every step.
 */
export declare const MIGRATIONS: Record<number, (snapshot: SnapshotHeld) => SnapshotHeld>;
/** A snapshot as it's read, of whatever format, before it's been brought up to this one. */
export type SnapshotHeld = {
    format: number;
} & Record<string, any>;
/** A subreddit the app was installed on, as it was. */
export type SnapshotInstalled = {
    name: string;
    /** What its settings were saved as, as a moderator saves them, but for secrets, which aren't kept. */
    settings: Record<string, unknown>;
    world: Record<string, unknown>;
    /** Every job there was, devvit.json's own cron tasks among them, and when the app last started one. */
    jobs: {
        jobs: Job[];
        created: number[];
    };
    blob: {
        objects: Map<string, unknown>;
        uploads: Map<string, unknown>;
    };
};
/** A snapshot of this format, as it's held in memory. */
export type Snapshot = {
    format: number;
    about: string;
    /** Which devvit-emu saved it, and on which Devvit, for the reader: neither is needed to read it. */
    savedBy: {
        devvitEmu: string;
        devvit: string | undefined;
    };
    /** The app's name in devvit.json. */
    app: string;
    /** The time by the emulator's clock when it was saved, as an ISO date and in milliseconds: the time it's taken up again at. */
    savedAt: string;
    at: number;
    /** The app's own settings, as saved, but for secrets. */
    settings: Record<string, unknown>;
    /** Every subreddit's keys, by the subreddit's id, or `global`. */
    redis: Map<string, {
        data: Map<string, unknown>;
        expires: Map<string, number>;
    }>;
    installed: SnapshotInstalled[];
    /** The subreddits there were that the app wasn't installed on. */
    elsewhere: {
        name: string;
        world: Record<string, unknown>;
    }[];
    /** What every subreddit shared: the ids given out, the activity log, the runs of the app's server, and the wikis. */
    reddit: ReturnType<typeof redditState>;
};
/** This devvit-emu's version, from its own package.json, which is one up from both `src` and `dist`. */
export declare const DEVVIT_EMU_VERSION: string;
/** Something as JSON can hold it, as the comment at the top says: each thing held twice written once, and pointed to after. */
export declare function encode(root: unknown): unknown;
/** What `encode` wrote, as it was: each thing that was held in two places is one thing again, held in both. */
export declare function decode(root: unknown): unknown;
/** The snapshot, as the file it's saved in. */
export declare function writeSnapshot(parts: Omit<Snapshot, "format" | "about" | "savedBy" | "savedAt"> & {
    devvit: string | undefined;
}): string;
/**
 * A snapshot read from its file, and brought up to this devvit-emu's format through every step of `MIGRATIONS` it
 * needs. `migrations` and `format` are for the tests, which try the stepping with steps of their own.
 */
export declare function readSnapshot(text: string, file: string, migrations?: Record<number, (snapshot: SnapshotHeld) => SnapshotHeld>, format?: number): Snapshot;
/** What a snapshot is taken up by: the emulator, or a test platform. */
export type Taker = {
    app: string;
    reddit: Reddit;
    redis: {
        load(state: Snapshot["redis"]): void;
    };
    /** The subreddits the app is installed on here, each by its name. */
    installed: {
        name: string;
        world: World;
        scheduler: {
            load(state: {
                jobs: Job[];
                created: number[];
            }): void;
        };
        blob: {
            load(state: any): void;
        };
    }[];
    /** A subreddit the app isn't on, made if there isn't one. */
    elsewhere(name: string): World;
};
/**
 * Makes Reddit hold what the snapshot held, at the time it was saved. The subreddits the app is installed on have to
 * be the same ones, since each is set up from the config. devvit.json's own cron tasks aren't taken up, since they're
 * the new version's to say: whoever takes it up registers its own. What the app started is kept, task names it no
 * longer has among them, which fail when they come due, as on Reddit. Settings are left to whoever takes it up, who
 * knows where it keeps them.
 */
export declare function takeUp(snapshot: Snapshot, file: string, here: Taker): void;
/** The version after this one: its last number one more, as Reddit numbers each upload, or `.1` after one that ends otherwise. */
export declare const nextVersion: (version: string) => string;
/** Settings as a snapshot keeps them: those saved, but for the secrets devvit.json names, which stay out of a file. */
export declare const withoutSecrets: (saved: Record<string, unknown>, secrets: Set<string>) => Record<string, unknown>;
