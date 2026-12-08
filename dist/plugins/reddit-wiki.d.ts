import type { RedditKit } from "./reddit-people.ts";
import type { Metadata } from "./redis.ts";
/**
 * The subreddit's wiki, where mod tools tend to keep their settings and notes. Reddit has two wikis, the original and
 * a newer one, each with pages of its own; a call says which it means, and gets the original if it doesn't.
 *
 * A call also says which subreddit's wiki it means, and it needn't be the one the app is installed on. An app can
 * read a page of another subreddit's wiki, which is how one installed on many subreddits keeps something in one
 * place for all of them, Reddit giving very few apps `redis.global`. It can change a wiki only where it moderates,
 * which is where it's installed. Another subreddit's wiki holds what the seed put in it (`emu.writeWiki`).
 *
 * Not asked of Reddit yet: what it answers an app that reads or writes another subreddit's wiki. Until it has been,
 * a page that isn't there is answered as one of this subreddit's is, and a write is refused with a 403.
 */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
export declare function createWiki({ world, userThing }: RedditKit): {
    Wiki: Service;
};
export {};
