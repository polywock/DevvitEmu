/** An answer as text, with what JSON would lose kept: `undefined` apart from `null`, and bytes. */
export declare const shown: (value: unknown) => string;
/**
 * What something threw, on one line, which is what a case answers with when it's the refusal that's being asked about.
 * The records keep the first 400 characters. Reddit can put its reason after far more than that.
 */
export declare const refusal: (error: unknown, most?: number) => string;
/** The lines that say one case's answer. A long line doesn't always make it through Reddit's logs, so a long answer goes in pieces. */
export declare function answerLines(run: string, name: string, answer: string): string[];
/** What a terminal's output says, without its colours and spinners. */
export declare const plainText: (output: string) => string;
export type ProbeLine = {
    kind: string;
    data: Record<string, any>;
};
/** The probe's lines in a playtest's output: `kind` is what follows `@@PROBE`, "" for an answer, "-END" for a run's end. */
export declare const probeLines: (output: string) => ProbeLine[];
/** The answers of one run that have every piece there. Pieces come in any order, and may be said more than once. */
export declare function wholeAnswers(lines: ProbeLine[], run: string): Record<string, string>;
