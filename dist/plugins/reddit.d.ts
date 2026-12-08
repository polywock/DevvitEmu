import { type Limits } from "../limits.ts";
import type { Metadata } from "./redis.ts";
import { type World } from "../world.ts";
type Service = Record<string, (req: any, metadata?: Metadata) => unknown>;
export declare function createReddit(world: World, limits?: Limits): {
    LinksAndComments: Service;
    Moderation: Service;
    Subreddits: Service;
    Users: Service;
    GraphQL: Service;
    UserActions: Service;
    Listings: Service;
    Flair: {
        [x: string]: (req: any, metadata?: Metadata) => Promise<unknown>;
    };
    PrivateMessages: {
        [x: string]: (req: any, metadata?: Metadata) => Promise<unknown>;
    };
    ModNote: {
        [x: string]: (req: any, metadata?: Metadata) => Promise<unknown>;
    };
    Wiki: {
        [x: string]: (req: any, metadata?: Metadata) => Promise<unknown>;
    };
    Widgets: {
        [x: string]: (req: any, metadata?: Metadata) => Promise<unknown>;
    };
    NewModmail: {
        [x: string]: (req: any, metadata?: Metadata) => Promise<unknown>;
    };
};
export declare const notEmulated: (service: string, method: string) => Error;
/** Rich text as it was sent, read if it came as text, or nothing if it can't be. */
export declare function richtextOf(richtext: unknown): unknown;
/** The plain text of Reddit's rich-text JSON, enough for the emulator's feed to show something readable. */
export declare function richtextToText(richtext: unknown): string;
export {};
