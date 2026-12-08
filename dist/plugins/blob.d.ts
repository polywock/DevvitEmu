import { type Limits } from "../limits.ts";
import type { World } from "../world.ts";
import type { Metadata } from "./redis.ts";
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
    clear(): void;
};
export type Blob = ReturnType<typeof createBlob>;
