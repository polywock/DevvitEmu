import type { Comment, Post, User, World } from "../world.ts";
import type { Metadata } from "./redis.ts";
/**
 * The parts of the Reddit API that are about people rather than posts: flair, private messages, and what someone has
 * posted. `createReddit` hands this what it shares with the rest.
 */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
type Thing = {
    kind: string;
    data: object;
};
export type RedditKit = {
    world: World;
    /** A post as Reddit hands one over, from the subreddit it's on, this one unless it says. */
    postThing: (post: Post, at?: World) => object;
    /** The subreddit a call names, this one where it names none, or an error saying there's none by that name. */
    placeNamed: (named: unknown, metadata: Metadata) => World;
    /** Refuses a call that names a subreddit other than the request's own, in Reddit's words. */
    holdHere: (named: unknown, metadata: Metadata) => unknown;
    /** Refuses a subreddit the app isn't installed on, for what only its moderators may do or see. */
    moderated: (place: World) => World;
    /** A comment as Reddit hands one over, from the subreddit it's on, this one unless it says. */
    commentThing: (comment: Comment, at?: World) => object;
    userThing: (user: User) => object;
    listing: (things: Thing[]) => object;
    /** Who a request is made by: the viewer when the app asked to act as the user, else the app's own account. */
    actor: (metadata: Metadata, asUser: boolean) => User;
    /** The post or comment with an id, or an error saying there isn't one. */
    target: (id: string) => Post | Comment;
};
export declare function createPeople({ world, postThing, commentThing, listing, holdHere, moderated }: RedditKit): {
    Flair: Service;
    PrivateMessages: Service;
    Users: Service;
};
export {};
