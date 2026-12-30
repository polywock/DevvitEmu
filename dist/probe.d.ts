/** What a case is handed: everything `@devvit/web/server` has, and two things of the probe's. */
export type ProbeGiven = typeof import("@devvit/web/server") & {
    /** A Redis key that's this case's own in this run, to put its keys under. */
    key: string;
    /** Waits some seconds. A case has 25 in all, since Reddit gives a request 30. */
    wait(seconds: number): Promise<void>;
};
/** A probe file's default export. */
export type Probe = {
    /** What `devvit.json` asks for, as an app's own would: `{ media: true }`. Redis and the Reddit API are asked for already. */
    permissions?: Record<string, unknown>;
    /** Anything else for the probe's `devvit.json`: `{ settings: { … } }`, say. */
    devvitJson?: Record<string, unknown>;
    /** The questions, by name. They run in order, one at a time, and what each gives back, or throws, is its answer. */
    cases: Record<string, (given: ProbeGiven) => unknown>;
};
export type ProbeOptions = {
    /** The probe file. */
    file: string;
    /** The project, when it isn't the current directory. */
    root?: string;
    /** Asks Reddit as well as the emulator. */
    reddit?: boolean;
    /** Uploads without asking first, for where there's nobody to ask. */
    yes?: boolean;
    /** The app to upload it as, over `DEVVIT_EMU_PROBE_APP`. */
    app?: string;
    /** The subreddit to run it on, over `DEVVIT_EMU_PROBE_SUBREDDIT`. */
    subreddit?: string;
    /** How long to wait for Reddit, in seconds. */
    timeout?: number;
};
export type ProbeAnswers = {
    emulator: Record<string, string>;
    reddit: Record<string, string> | undefined;
};
/** Runs a probe file, says what came back, and gives it. Nothing goes to Reddit unless `reddit` says so and it's agreed to. */
export declare function runProbe(options: ProbeOptions): Promise<ProbeAnswers>;
/** `devvit-emu probe …`, from the command line. */
export declare function probeMain(args: string[]): Promise<void>;
