import type { RedditKit } from "./reddit-people.ts";
import type { Metadata } from "./redis.ts";
/**
 * The parts of the Reddit API moderators' tools are made of: the queues of things waiting on a moderator, who's
 * banned, muted or approved, removal reasons, the notes moderators keep about people, and the log of what they did.
 */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
export declare function createModeration({ world, postThing, commentThing, listing, target, placeNamed, holdHere, moderated }: RedditKit): {
    Moderation: Service;
    Users: Service;
    Subreddits: Service;
    ModNote: Service;
};
export {};
