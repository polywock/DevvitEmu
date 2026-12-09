import type { LatencyFigures } from "./shell-api.ts";
/**
 * How long Reddit takes to answer, which the emulator waits as well, times the shell's Latency: 1 is Reddit's. Everything
 * local answers in well under a millisecond, which no app on Reddit sees: a route that makes forty Redis calls one
 * after another, or a page that asks its server for every little thing, is quick here and slow there.
 *
 * Each figure is the middle of what the probe found on Reddit, held to its record by probe.test.ts and
 * probe-page.test.ts: a page's request there and back (the `page` record, from the recorder's own connection), a
 * Redis command, a call to the Reddit API and reading a setting (the `timing` record).
 */
export declare const REDDIT_LATENCY: LatencyFigures;
export type { Latency } from "./shell-api.ts";
/** How long a call of one of the platform's services waits, in milliseconds, with Reddit's latency. */
export declare function serviceLatency(service: string): number;
export declare const waitFor: (ms: number) => Promise<void>;
