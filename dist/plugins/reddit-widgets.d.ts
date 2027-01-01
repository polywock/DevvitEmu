import type { RedditKit } from "./reddit-people.ts";
import type { Metadata } from "./redis.ts";
/**
 * The widgets in a subreddit's sidebar: `reddit.getWidgets`, `addWidget`, `updateWidget`, `reorderWidgets` and
 * `deleteWidget`. What's accepted, what's refused and in what words are as Reddit answered the `widgets` suite.
 */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
export declare function createWidgets({ world, holdHere }: RedditKit): {
    Widgets: Service;
};
export {};
