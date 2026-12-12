import { type Phase } from "./shell.ts";
export { devvitTested, TESTED_DEVVIT } from "./tested.ts";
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
 * Where Vite keeps what it prepares of the project's dependencies, for this emulator alone while it runs. Two at once
 * on one project, as a project's tests start them, would each make the other's prepared dependencies out of date, and
 * its page answer 504. So each running emulator holds one with a lock file naming its process, the first that's free,
 * and the next to run takes it up again, prepared. A lock whose process has gone was left by one that was killed.
 */
export declare function ownViteCache(root: string): {
    dir: string;
    release: () => void;
};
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
