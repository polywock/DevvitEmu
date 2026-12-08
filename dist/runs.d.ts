import type { Run, RunKind } from "./shell-api.ts";
export type { Run, RunKind };
/**
 * Every run that's kept, and for each Redis key the runs that last wrote it: by the field or member written, and
 * under "" the run that last wrote the key whole. A run of 0 is nobody: a seed, or the shell's own editor.
 */
export type Runs = {
    list: Run[];
    byId: Map<number, Run>;
    writers: Map<string, Map<string, number>>;
    last: {
        id: number;
    };
    /** Whether what the app writes to the console in a run is kept with the run and not written to the terminal too. */
    quiet: boolean;
};
export declare const newRuns: () => Runs;
export declare const clearRuns: (runs: Runs) => void;
/** The run that's going on now, if it's one of `runs`. */
export declare const runNow: (runs: Runs) => Run | undefined;
/** Runs `fn` as part of `run`. */
export declare const during: <T>(runs: Runs, run: Run, fn: () => T) => T;
/**
 * Runs `fn` as part of no run. A timer set while a run was going on fires as part of it, long after it's over, and
 * so does what's chained on a promise made then: whatever starts work of the emulator's own from one begins here.
 */
export declare const outside: <T>(fn: () => T) => T;
export declare function beginRun(runs: Runs, about: {
    subreddit: string;
    kind: RunKind;
    name: string;
    cause?: number | undefined;
    cron?: string | undefined;
}): Run;
/**
 * Ends a run with what the app answered. Says whether it's kept: a page's request that left nothing behind isn't,
 * since a page may ask how things stand every second.
 */
export declare function endRun(runs: Runs, run: Run, status: number): boolean;
/**
 * Notes the Redis keys a command read and the ones it wrote, to the run that's going on, and who wrote what, for
 * whichever run reads it next. `parts` is the fields or members the command named, where it was about some and not
 * the whole key. What's written by no run, a seed or the shell's own editor, has no run to be traced back to.
 */
export declare function keysUsed(runs: Runs, scope: string, read: string[], wrote: string[], parts?: string[]): void;
/**
 * Makes a call the app's code asked of the platform through the SDK, and notes it to the run that's going on: which
 * call, what it was about, and what it threw if it threw. Redis's are left out unless they fail, since what Redis
 * was asked is the keys a run read and wrote.
 */
export declare function called<T>(service: string, method: string, request: unknown, make: () => T): T;
/**
 * Keeps what's written to the console during a run with the run, and writes it to the terminal as ever, unless
 * the run's record is a quiet one. Once for the process: there's one console.
 */
export declare function hearConsole(): void;
export type RunFilter = {
    /** Runs that have to do with this: a name, an id, a Redis key, in what they're called, did, said, read or wrote. */
    about?: string | undefined;
    /** Runs that did something the activity log's line for has this in: `"banuser"`, `"posted"`. */
    did?: string | undefined;
    /** Only the runs Reddit wouldn't have taken the answer of, or only the ones it would. */
    failed?: boolean | undefined;
    /** Only runs begun at this time or after, in milliseconds. */
    since?: number | undefined;
    kind?: RunKind | undefined;
    name?: string | undefined;
    subreddit?: string | undefined;
};
/** Notes a line of the activity log to the run it's the doing of. */
export declare function didThis(run: Run, text: string): void;
/** The runs there are, oldest first, that `filter` lets through. */
export declare function runsThat(runs: Runs, filter?: RunFilter): Run[];
/** A run in a line: `#12 task handleQueue on r/pics → 200, 14 ms`. */
export declare const runLine: (run: Run) => string;
/**
 * Why a run happened, as text: the run, what the app said and did in it, and behind it the runs it came of. One run
 * comes of another in two ways. The other set it off, by doing what a trigger is sent for or by queueing its job.
 * Or the other wrote a Redis key this one read, which is how an app hands work from a trigger to a job, and from
 * one subreddit to another. The second is a likelihood and not a certainty: the key was read, and nothing says what
 * was made of it. A run that only read what an earlier run of the same thing wrote, a lock say, isn't followed.
 */
export declare const explain: (runs: Runs, id: number, most?: number) => string;
/**
 * Why, as text, of a run by its number, or of whatever's named: the last run that did something to it, which is
 * the one to ask about when the question is how it came to be as it is.
 */
export declare function why(runs: Runs, of: number | string): string;
