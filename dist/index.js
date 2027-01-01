export { defineBase, defineConfig } from "./config.js";
export { defineDevOptions } from "./dev.js";
/**
 * The seed's API, for whatever a seed calls to import, so it needn't be handed down to every helper:
 *
 * ```ts
 * import { emu } from "devvit-emu"
 * export const asPlayer = (player, run) => emu.as(player).run(run)
 * ```
 *
 * It's the same `emu` the config's `seed(emu)` is given, and it's there for as long as devvit-emu is running the
 * project. With the app installed on several subreddits, it's the one for whichever is being acted in.
 */
export const emu = new Proxy({}, {
    get(_target, key) {
        // The emulator that's running may be another copy of this package than the one imported, so it leaves its
        // seed API where either can find it.
        const current = globalThis[Symbol.for("devvit-emu.seed")]?.();
        if (!current)
            throw new Error("`emu` from \"devvit-emu\" is the emulator's seed API. It's there while devvit-emu is running this project: in the config's seed, and in whatever the seed calls. Nothing is running it now.");
        const value = Reflect.get(current, key, current);
        return typeof value === "function" ? value.bind(current) : value;
    },
});
