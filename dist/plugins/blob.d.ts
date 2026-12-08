import { type Limits } from "../limits.ts";
import type { World } from "../world.ts";
import type { Metadata } from "./redis.ts";
type Stored = {
    bytes: Buffer;
    type: string;
    etag: string;
    at: number;
    meta: Record<string, string>;
};
type Upload = {
    key: string;
    type: string;
    meta: Record<string, string>;
    parts: Map<number, {
        bytes: Buffer;
        etag: string;
    }>;
};
export declare function createBlob(world: World, limits?: Limits): {
    service: {
        GetConfig(_req: unknown, metadata?: Metadata): Promise<{
            bucket: string;
            region: string;
            pathPrefix: string;
            credentials: {
                accessKey: string;
                secretKey: string;
                sessionToken: string;
            };
        }>;
    };
    /** Whether an address is the emulated bucket's, in either of the two ways S3 writes one. */
    owns: (url: URL) => boolean;
    /** Answers one of the S3 client's requests. */
    answer(request: Request): Promise<Response>;
    /** Everything stored, for the shell: each object's path as the app wrote it, under its installation. */
    list: () => {
        key: string;
        installation: string;
        size: number;
        type: string;
        at: number;
    }[];
    /** Everything stored and every upload under way, as they're held. A copy of it is for `load`. */
    state: () => {
        objects: Map<string, Stored>;
        uploads: Map<string, Upload>;
    };
    /** Makes storage hold a copy of what `state` gave. */
    load(state: {
        objects: Map<string, Stored>;
        uploads: Map<string, Upload>;
    }): void;
    clear(): void;
};
export type Blob = ReturnType<typeof createBlob>;
export {};
