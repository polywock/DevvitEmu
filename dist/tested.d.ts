/**
 * The Devvit releases the emulator's own tests pass on: from the first, through every release of the last minor.
 * The emulator stands in for parts of Devvit that aren't public and change between releases, so outside this range
 * it may work or may not, and says so when it starts. `from` is also the floor of the `@devvit/web` peer dependency
 * in package.json, which is what stops an install on anything older. Raise the two together.
 */
export declare const TESTED_DEVVIT: {
    from: string;
    through: string;
};
/** Whether a Devvit version is one the emulator is tested with. Pre-releases count as the release they lead to. */
export declare function devvitTested(version: string): boolean;
/** Says that a project's Devvit isn't one the emulator is tested with, once a process, however many start on it. */
export declare function warnIfUntested(version: string | undefined): void;
