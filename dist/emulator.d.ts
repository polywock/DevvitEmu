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
    /** The project's `devvit.json`, when it's to be tried with another: what `--config` is to Devvit's own CLI. */
    devvitJson?: string;
    /** Keeps what the app writes to the console out of the terminal, over the config's `quiet`. It's printed for a run that fails. */
    quiet?: boolean;
    /**
     * A snapshot to take up in place of seeding: Reddit as it was when the snapshot was saved, the time included, and
     * the app sent `onAppUpgrade`, as a new version of it is. Reset takes it up again, read afresh from the file.
     */
    from?: string;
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
    emu: import("./config.ts").Emu;
    reset: () => Promise<void>;
    /** Everything this Reddit holds, as a snapshot's file, once what's being sent to the app has been answered. */
    snapshot: () => Promise<string>;
    /** Saves a snapshot to a file, to be taken up again with `from`, or `--from`. */
    save(file: string): Promise<void>;
    close(): Promise<void>;
}>;
export type Emulator = Awaited<ReturnType<typeof startEmulator>>;
