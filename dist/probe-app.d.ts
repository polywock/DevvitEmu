/** Which run of the cases a build is for, and which of them. An older build's lines in the log name another run. */
export type ProbeRun = {
    run: string;
    names: string[];
};
/** How long a case has. Reddit gives a request 30 seconds, and what a case came to has to be said inside them. */
export declare const CASE_SECONDS = 25;
type Cases = Record<string, (given: any) => unknown>;
export declare function serveProbe(devvit: any, probe: {
    cases: Cases;
}, { run, names }: ProbeRun): void;
export {};
