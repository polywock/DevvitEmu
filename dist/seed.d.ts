import type { Acting, MenuItem } from "./acting.ts";
import type { Emu, EmuActor, PostRef, ThingRef, UserRef } from "./config.ts";
import type { Viewer } from "./runtime.ts";
import type { ModmailConversation } from "./shell-api.ts";
import { type Comment, type Post, type Reddit, type User, type World } from "./world.ts";
/** A subreddit something is done in: one the app is installed on, or one it isn't. */
export type Where = {
    world: World;
};
/** The emulator, or a test platform: what the seed's API needs of whichever it's acting on. */
export type Stage<At extends Where> = {
    appName: string;
    reddit: Reddit;
    menuItems: MenuItem[];
    /** The subreddits the app is installed on, the first first. */
    installations(): At[];
    installed(name: string): At | undefined;
    /** One of the subreddits the app isn't on, made as one it can read if nobody had named it. */
    elsewhere(name: string): At;
    /** Every subreddit there is, installed on or not. Everybody is on all of them. */
    everyWorld(): World[];
    /** Runs `fn` in `at`, so that what it starts happens there. */
    within<T>(at: At, fn: () => T): T;
    /** What anybody can do in `at`. */
    acting(at: At): Acting;
    /** Waits for what's been sent to the app, by whatever was done, to be answered. */
    settled(): Promise<void>;
    /** Calls the app's server as `viewer`, as a page of theirs would. */
    fetch(at: At, viewer: Viewer, path: string, init: RequestInit): Promise<Response>;
    /** Runs code with `viewer` as Devvit's context. */
    runAs<T>(at: At, viewer: Viewer, fn: () => T | Promise<T>): Promise<T>;
    buy(at: At, viewer: Viewer, sku: string, metadata: Record<string, string> | undefined): Promise<{
        delivered: boolean;
        orderId: string | undefined;
        reason: string | undefined;
    }>;
    /** Sends one of devvit.json's triggers by hand, about what's given, and answers with what the app answered. Throws where Reddit wouldn't take that. */
    trigger(at: At, name: string, about: {
        by: User | undefined;
        post: Post | undefined;
        comment: Comment | undefined;
    }): Promise<unknown>;
    /** Runs one of devvit.json's tasks now, and answers with what the app answered. Throws where Reddit wouldn't take that. */
    runTask(at: At, name: string, data: unknown): Promise<unknown>;
    advance(ms: number): Promise<void>;
    /** A request from outside Reddit to one of the app's external endpoints. */
    external(at: At, path: string, init: {
        method: string;
        headers: Headers;
        body: string | undefined;
    }): Promise<Response>;
    /** Says something in the terminal. */
    say(text: string): void;
};
/** The subreddit's modmail, the newest first, every message in it oldest first, and who wrote each. */
export declare function modmailOf(world: World): ModmailConversation[];
/** The first listed user, who's anybody not named. */
export declare const defaultUserIn: (world: World) => User | undefined;
/** Who a ref names, in `world`. One named with an id nobody has is made. */
export declare function userIn(world: World, ref: UserRef | undefined): User | undefined;
/** A post by id, label, URL or permalink: in `world` first, and then on whichever subreddit it is. */
export declare function postIn(world: World, ref: PostRef | undefined): Post | undefined;
/** A post as `postIn` finds one, or a comment by its `t1_…` id, or the comment itself, wherever it is. */
export declare function thingIn(world: World, ref: ThingRef | undefined): Post | Comment | undefined;
/**
 * The seed's API over a stage. `emuAt` gives the `emu` of a subreddit: `here` says which, each time it's asked, so
 * one can follow wherever its caller is acting.
 */
export declare function seedApi<At extends Where>(stage: Stage<At>): {
    emuAt: (here: () => At) => Emu;
    actor: (at: At, viewer: Viewer) => EmuActor;
};
