import { startEmulator } from "./emulator.js";
import { probeMain } from "./probe.js";
const HELP = `devvit-emu: a local Reddit for a Devvit Web app

Run it from the project (where devvit.json is):

  devvit-emu [options]

  --port <n>       The shell's port (default 5300, or "port" in the config). Pages are served from the next one.
  --open           Open the shell in a browser once it's up. The default when run from a terminal.
  --no-open        Don't.
  --env <file>     Another env file to load after .env and .env.local. Repeatable.
  --config <file>  The emulator config, when it isn't devvit-emu.config.ts at the root.
  --root <dir>     The project, when it isn't the current directory.
  --from <file>    Takes up a snapshot in place of seeding, and sends the app onAppUpgrade.
  --save <file>    Sets up, saves a snapshot to <file>, and stops. No browser is opened.
  -h, --help       This.

Or, to ask Reddit itself what a few calls come to:

  devvit-emu probe <file>   See devvit-emu probe --help.
`;
export async function main(args) {
    if (args[0] === "probe")
        return probeMain(args.slice(1));
    const options = { open: !!process.stdout.isTTY, envFiles: [] };
    let saveTo;
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        const value = () => {
            const next = args[++i];
            if (next === undefined)
                throw new Error(`${arg} needs a value`);
            return next;
        };
        if (arg === "-h" || arg === "--help")
            return void console.log(HELP);
        else if (arg === "--port")
            options.port = Number(value());
        else if (arg === "--open")
            options.open = true;
        else if (arg === "--no-open")
            options.open = false;
        else if (arg === "--env")
            options.envFiles.push(value());
        else if (arg === "--config")
            options.configFile = value();
        else if (arg === "--root")
            options.root = value();
        else if (arg === "--from")
            options.from = value();
        else if (arg === "--save")
            saveTo = value();
        else
            throw new Error(`Unknown option ${arg}\n\n${HELP}`);
    }
    // One bad promise in the app's server shouldn't take the whole Reddit down with it.
    process.on("unhandledRejection", (reason) => console.error("\x1b[31memu\x1b[0m Unhandled rejection in the app's server:", reason));
    process.on("uncaughtException", (error) => console.error("\x1b[31memu\x1b[0m Uncaught error in the app's server:", error));
    try {
        const emulator = await startEmulator(saveTo ? { ...options, open: false } : options);
        // Saving is all that's asked: once it's set up, as the seed or the snapshot and onAppUpgrade left it.
        if (saveTo) {
            const { phase, error } = await emulator.ready;
            if (phase === "error") {
                await emulator.close();
                throw new Error(`Nothing was saved, since it didn't set up:\n${error}`);
            }
            await emulator.save(saveTo);
            console.log(`\x1b[36memu\x1b[0m Saved to ${saveTo}`);
            await emulator.close();
            process.exit(0);
        }
        // Closing stops what was started beside the emulator, a build watcher say, which would otherwise outlive a
        // terminal that's closed. Asked a second time, while that's taking its time, it stops at once.
        let stopping = false;
        const stop = () => {
            if (stopping)
                process.exit(1);
            stopping = true;
            void emulator.close().finally(() => process.exit(0));
        };
        for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
            process.on(signal, stop);
    }
    catch (error) {
        console.error(`\x1b[31memu\x1b[0m ${error.message}`);
        process.exit(1);
    }
}
