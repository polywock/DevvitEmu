import { type Limits } from "../limits.ts";
/**
 * Devvit's Redis plugin, in memory. The app's own `@devvit/redis` client calls these with the same requests it sends
 * the real platform, so its option handling, compression and transactions all run unchanged.
 */
export type Metadata = Readonly<Record<string, {
    values: string[];
} | undefined>> | undefined;
/** A string is kept as text. `raw` is its bytes when they aren't valid UTF-8, as `bitfield` can leave them. */
type Value = {
    t: "string";
    v: string;
    raw?: Buffer;
} | {
    t: "hash";
    v: Map<string, string>;
} | {
    t: "zset";
    v: Map<string, number>;
};
export type RedisKeyInfo = {
    scope: string;
    key: string;
    type: string;
    size: number;
    expiresAt: number | undefined;
};
/** What a key holds, as the shell shows it and sets it: a string, a hash's fields, or a sorted set's members in order. */
export type RedisContents = string | Record<string, string> | {
    member: string;
    score: number;
}[];
/**
 * `used`, where it's given, is told the keys each command read and the ones it wrote, and in which scope: it's how
 * the emulator knows which run of the app's server read what another wrote. `parts` is the fields of a hash or the
 * members of a sorted set that the command named, where it named any: an app may keep everybody in one hash.
 */
export declare function createRedis(limits?: Limits, app?: {
    name: string;
    global: () => boolean;
    written?: () => void;
    used?: (scope: string, read: string[], wrote: string[], parts: string[] | undefined) => void;
}): {
    plugin: Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
    /** What every subreddit's keys hold, as they're held, and when each expires. A copy of it is for `load`. */
    state: () => Map<string, {
        data: Map<string, Value>;
        expires: Map<string, number>;
    }>;
    /** Makes Redis hold a copy of what `state` gave. Nothing is being watched or scanned in it yet. */
    load(state: Map<string, {
        data: Map<string, Value>;
        expires: Map<string, number>;
    }>): void;
    clear(): void;
    /** Every live key, for the shell's Redis view. */
    keys(): RedisKeyInfo[];
    /** One key's contents, for the shell's Redis view. */
    read(scope: string, key: string): unknown;
    /** Whether this app has `redis.global`, which Reddit gives very few. */
    global: () => boolean;
    /** One key, for the shell: its kind, what it holds, and when it goes. Nothing, if there's no such key. */
    look(scope: string, key: string): {
        type: string;
        expiresAt: number | undefined;
    } | undefined;
    /**
     * Makes a key hold `contents` and nothing else, whatever it held. It keeps the time it had left, as none of
     * the commands that write one field at a time would take that away. If Reddit would refuse what's written,
     * the key is left as it was.
     */
    replace(scope: string, key: string, contents: RedisContents): Promise<void>;
    remove(scope: string, key: string): Promise<void>;
    /** Has a key go at a time. Reddit has no way to take that back, short of setting a string again. */
    expireAt(scope: string, key: string, at: number): Promise<void>;
};
export type Redis = ReturnType<typeof createRedis>;
export {};
