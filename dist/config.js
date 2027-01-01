/** Types an emulator config. Put it in `devvit-emu.config.ts` at the project's root, as the default export. */
export function defineConfig(config) {
    refuseUnknownKeys(config, CONFIG_KEYS, "The config");
    return config;
}
/**
 * Types a base. Put it in `devvit-emu.base.ts` beside the config, as the default export, and spread it into both:
 * `defineConfig({ ...base, seed })` and `setupTestPlatform(vitest, { ...base })`. It's kept in git and read by tests, so
 * keep secrets out of it: the config reads them from the environment.
 */
export function defineBase(base) {
    const theEmulators = Object.keys(base ?? {}).filter((key) => CONFIG_KEYS.includes(key) && !BASE_KEYS.includes(key));
    if (theEmulators.length)
        throw new Error(`The base: ${theEmulators.map((key) => `\`${key}\``).join(", ")} ${theEmulators.length > 1 ? "are" : "is"} the emulator's alone, and the tests take the base too. Put ${theEmulators.length > 1 ? "them" : "it"} in the config, after \`...base\`.`);
    refuseUnknownKeys(base, BASE_KEYS, "The base");
    return base;
}
/**
 * Every key of `T`, written out, for checking at run time what TypeScript checks only in a typed file. A list that
 * leaves a key out doesn't compile, and says which.
 */
export const everyKey = () => (keys) => keys;
export const CONFIG_KEYS = everyKey()(["subreddit", "subreddits", "subredditType", "elsewhere", "users", "settings", "server", "port", "cron", "installTrigger", "freshStorage", "alongside", "built", "quiet", "keepServerMemory", "pagePolicy", "frameAllow", "devOptions", "latency", "experiments", "approved", "granted", "sites", "limits", "beforeInstall", "seed", "appUserId"]);
export const BASE_KEYS = everyKey()(["subreddit", "subreddits", "subredditType", "elsewhere", "users", "settings", "experiments", "limits", "approved", "granted", "sites", "appUserId"]);
export const GRANTED_KEYS = everyKey()(["notifications", "blob", "externalEndpoints", "globalRedis"]);
export const USER_KEYS = everyKey()(["name", "id", "moderator", "owner", "snoovatar", "createdAt", "linkKarma", "commentKarma", "displayName", "about", "nsfw", "socialLinks", "verifiedEmail", "premium", "admin", "suspended", "shadowbanned", "deleted"]);
export const LIMIT_KEYS = everyKey()(["postData", "requestBody", "responseBody", "requestSeconds", "redisRequest", "redisStorage", "recurringJobs", "runJobsPerMinute", "commentSeconds", "settingValue", "mediaUpload", "fetchSeconds", "blobRequest", "blobPath", "blobStorage"]);
/** Where a key that's been somewhere else is now, said in place of the list of what's known. */
const MOVED = {
    ...Object.fromEntries(GRANTED_KEYS.map((key) => [key, `What Reddit has let the app have is under \`granted\`: \`granted: { ${key}: true }\`.`])),
    config: "The tests take what Reddit is like itself: write it in a base and spread it, `{ ...base, beforeInstall, seed }`. See \"A base for the shell and the tests\" in the skill's config.md.",
};
/**
 * Refuses a key nothing reads, which would otherwise do nothing at all: a misspelling, or one that's moved since the
 * config was written. `what` says whose keys they are. Checks `granted`, `users` and `limits` inside it too.
 */
export function refuseUnknownKeys(given, known, what) {
    if (!given || typeof given !== "object")
        return;
    const held = given;
    const unknown = Object.keys(held).filter((key) => !known.includes(key));
    if (unknown.length) {
        const said = unknown.map((key) => `\`${key}\``).join(", ");
        const configs = known === CONFIG_KEYS ? [] : unknown.filter((key) => CONFIG_KEYS.includes(key) && !MOVED[key]);
        const moved = [...unknown.map((key) => MOVED[key]).filter(Boolean), ...(configs.length ? [`${configs.map((key) => `\`${key}\``).join(", ")} ${configs.length > 1 ? "are" : "is"} the emulator config's, and nothing here reads ${configs.length > 1 ? "them" : "it"}.`] : [])];
        const are = unknown.length > 1 ? "aren't" : "isn't";
        throw new Error(`${what}: ${said} ${are} read there, so ${unknown.length > 1 ? "they'd" : "it would"} do nothing. ${moved.length ? moved.join(" ") : `What's read there is ${known.join(", ")}.`}`);
    }
    if (known.includes("devOptions"))
        refuseBadDevOptions(held.devOptions, `${what}, in \`devOptions\``);
    if (known.includes("granted"))
        refuseUnknownKeys(held.granted, GRANTED_KEYS, `${what}, in \`granted\``);
    if (known.includes("limits") && held.limits !== false)
        refuseUnknownKeys(held.limits, LIMIT_KEYS, `${what}, in \`limits\``);
    if (known.includes("users") && Array.isArray(held.users))
        for (const user of held.users)
            refuseUnknownKeys(user, USER_KEYS, `${what}, user ${JSON.stringify(user?.name)}`);
}
const DEV_OPTION_KEYS = {
    boolean: ["type", "label", "helpText", "defaultValue"],
    select: ["type", "label", "helpText", "options", "defaultValue"],
    string: ["type", "label", "helpText", "defaultValue"],
    action: ["type", "label", "helpText"],
};
/** Refuses an option the shell couldn't draw, or that would start as something it can't be. */
function refuseBadDevOptions(given, what) {
    for (const [name, one] of Object.entries((given ?? {}))) {
        const named = `${what}, \`${name}\``;
        const keys = DEV_OPTION_KEYS[one?.type];
        if (!one || !keys)
            throw new Error(`${named}: its \`type\` is ${JSON.stringify(one?.type)}, and it can be ${Object.keys(DEV_OPTION_KEYS).map((type) => `"${type}"`).join(", ")}.`);
        refuseUnknownKeys(one, keys, named);
        if (typeof one.label !== "string" || !one.label)
            throw new Error(`${named}: it needs a \`label\`, which is what the shell calls it.`);
        if (one.type === "boolean" && one.defaultValue !== undefined && typeof one.defaultValue !== "boolean")
            throw new Error(`${named}: its \`defaultValue\` is ${JSON.stringify(one.defaultValue)}, and a boolean's is \`true\` or \`false\`.`);
        if (one.type === "string" && one.defaultValue !== undefined && typeof one.defaultValue !== "string")
            throw new Error(`${named}: its \`defaultValue\` is ${JSON.stringify(one.defaultValue)}, and a string's is text.`);
        if (one.type !== "select")
            continue;
        const values = Array.isArray(one.options) ? one.options.map((option) => option?.value) : [];
        if (!values.length || values.some((value) => typeof value !== "string"))
            throw new Error(`${named}: a select needs \`options\`, each \`{ label, value }\`, with a string for its value.`);
        if (new Set(values).size !== values.length)
            throw new Error(`${named}: two of its \`options\` have the same \`value\`.`);
        if (one.defaultValue !== undefined && !values.includes(one.defaultValue))
            throw new Error(`${named}: its \`defaultValue\` is ${JSON.stringify(one.defaultValue)}, which isn't one of its options: ${values.join(", ")}.`);
    }
}
