import type { Emu } from "./config.ts";
import { type Phase } from "./shell.ts";
export type StartOptions = {
    /** The Devvit project. Defaults to the current directory. */
    root?: string;
    /** The shell's port, over the config's. */
    port?: number;
    /** Whether to open the shell in a browser once it's up. */
    open?: boolean;
    /** The emulator config file, when it isn't `devvit-emu.config.*` at the root. */
    configFile?: string;
    /** More env files to load after `.env.local` and `.env`, each winning over the ones before it. */
    envFiles?: string[];
};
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
export declare function startEmulator(options?: StartOptions): Promise<{
    url: string;
    webviewUrl: string;
    /** Settles once the first seeding has finished, whether or not it worked. */
    ready: Promise<{
        phase: Phase;
        error: string | undefined;
    }>;
    emu: Emu;
    reset: () => Promise<void>;
    close(): Promise<void>;
}>;
export type Emulator = Awaited<ReturnType<typeof startEmulator>>;
