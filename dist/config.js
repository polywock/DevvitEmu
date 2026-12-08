/** Types an emulator config. Put it in `devvit-emu.config.ts` at the project's root, as the default export. */
export function defineConfig(config) {
    return config;
}
/**
 * Types a base. Put it in `devvit-emu.base.ts` beside the config, as the default export, and spread it into both:
 * `defineConfig({ ...base, seed })` and `setupTestPlatform(vitest, { ...base })`. It's kept in git and read by tests, so
 * keep secrets out of it: the config reads them from the environment.
 */
export function defineBase(base) {
    return base;
}
