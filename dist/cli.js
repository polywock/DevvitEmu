import { startEmulator } from "./emulator.js";
const HELP = `devvit-emu: a local Reddit for a Devvit Web app

Run it from the project (where devvit.json is):

  devvit-emu [options]

  --port <n>       The shell's port (default 5300, or "port" in the config). Pages are served from the next one.
  --open           Open the shell in a browser once it's up. The default when run from a terminal.
  --no-open        Don't.
  --env <file>     Another env file to load after .env.local and .env. Repeatable.
  --config <file>  The emulator config, when it isn't devvit-emu.config.ts at the root.
  --root <dir>     The project, when it isn't the current directory.
  -h, --help       This.
`;
export async function main(args) {
    const options = { open: !!process.stdout.isTTY, envFiles: [] };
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
        else
            throw new Error(`Unknown option ${arg}\n\n${HELP}`);
    }
    // One bad promise in the app's server shouldn't take the whole Reddit down with it.
    process.on("unhandledRejection", (reason) => console.error("\x1b[31memu\x1b[0m Unhandled rejection in the app's server:", reason));
    process.on("uncaughtException", (error) => console.error("\x1b[31memu\x1b[0m Uncaught error in the app's server:", error));
    try {
        const emulator = await startEmulator(options);
        const stop = () => void emulator.close().finally(() => process.exit(0));
        process.on("SIGINT", stop);
        process.on("SIGTERM", stop);
    }
    catch (error) {
        console.error(`\x1b[31memu\x1b[0m ${error.message}`);
        process.exit(1);
    }
}
