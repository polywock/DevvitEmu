import type http from "node:http";
/**
 * Why a request isn't answered, or nothing if it is. `port` is the server asked; `ports` are every port whose pages
 * may ask it (the shell's and the pages' own).
 */
export declare function refusal(req: http.IncomingMessage, port: number, ports: number[]): string | undefined;
/** Whether a page at `origin` is one of the emulator's own, for the pages' server to tell Vite. */
export declare const ownOrigin: (origin: string | undefined, ports: number[]) => boolean;
