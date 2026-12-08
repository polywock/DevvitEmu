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
    postThing: (post: Post) => object;
    commentThing: (comment: Comment) => object;
    userThing: (user: User) => object;
    listing: (things: Thing[]) => object;
    /** Who a request is made by: the viewer when the app asked to act as the user, else the app's own account. */
    actor: (metadata: Metadata, asUser: boolean) => User;
    /** The post or comment with an id, or an error saying there isn't one. */
    target: (id: string) => Post | Comment;
};
export declare function createPeople({ world, postThing, commentThing, listing }: RedditKit): {
    Flair: Service;
    PrivateMessages: Service;
    Users: Service;
};
export {};
