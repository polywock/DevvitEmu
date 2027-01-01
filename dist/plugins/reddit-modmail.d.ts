import type { RedditKit } from "./reddit-people.ts";
import type { Metadata } from "./redis.ts";
/**
 * Modmail: `reddit.modMail`. A subreddit's conversations with whoever writes to it, and its moderators' among
 * themselves. What's answered, what's refused and in what words are as Reddit answered the `modmail` suite, which
 * asked about conversations an app starts and ones among moderators. A conversation with somebody who isn't a
 * moderator took somebody, and wasn't asked: muting, approving and banning them from one follow what Reddit's own
 * documentation says of them.
 */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
export declare function createModmail({ world, holdHere }: RedditKit): {
    NewModmail: Service;
};
export {};
