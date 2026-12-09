export const REDDIT_LIMITS = {
    postData: 2_000,
    requestBody: 4_000_000,
    responseBody: Infinity,
    requestSeconds: 30,
    redisRequest: 5_000_000,
    redisStorage: 100_000_000,
    recurringJobs: 10,
    runJobsPerMinute: 60,
    commentSeconds: 5,
    settingValue: 2_000,
    mediaUpload: 20_000_000,
    fetchSeconds: 30,
    blobRequest: 30_000_000,
    blobPath: 900,
    blobStorage: 50_000_000_000,
};
/** What Reddit's documentation says an answer may be, which Reddit was found not to hold to. Going over it is said, once, and let through. */
export const DOCUMENTED = { responseBody: 10_000_000 };
// Each is a ceiling, and none is no ceiling, but for the one that's a wait, where none is no wait.
const NONE = { ...Object.fromEntries(Object.keys(REDDIT_LIMITS).map((key) => [key, Infinity])), commentSeconds: 0 };
/** The limits in force: Reddit's, with a config's changes over them, or none at all. */
export const resolveLimits = (configured) => (configured === false ? NONE : { ...REDDIT_LIMITS, ...configured });
/** How big something is once it's on the wire. */
export const byteSize = (value) => (value === undefined ? 0 : Buffer.byteLength(typeof value === "string" ? value : (JSON.stringify(value) ?? "")));
/** A size the way the documentation writes it: 2 KB, 4.2 MB. */
export const readable = (bytes) => {
    const [amount, unit] = bytes >= 1e9 ? [bytes / 1e9, "GB"] : bytes >= 1e6 ? [bytes / 1e6, "MB"] : bytes >= 1e3 ? [bytes / 1e3, "KB"] : [bytes, "bytes"];
    return `${Number(amount.toFixed(amount < 10 && unit !== "bytes" ? 1 : 0))} ${unit}`;
};
/** The error for something over one of Reddit's limits. `limit` names the config entry that would change it. */
export class LimitError extends Error {
    limit;
    constructor(limit, text) {
        // Reddit's own words where they're known, then a note of the emulator's, which the tests take off again.
        super(`${text} (devvit-emu: "limits.${limit}" in the emulator config changes this limit.)`);
        this.name = "LimitError";
        this.limit = limit;
    }
}
/** What Reddit adds to a post's data before it counts it. Measured: the same 47 bytes whatever the data. */
export const POST_DATA_OVERHEAD = 47;
/** Throws if `size` bytes of `what` is over `limit`. */
export function checkSize(limits, limit, size, what) {
    if (size > limits[limit])
        throw new LimitError(limit, `${what} is ${readable(size)}. Reddit's limit is ${readable(limits[limit])}.`);
}
