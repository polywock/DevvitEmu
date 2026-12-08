import type http from "node:http";
export type Json = Record<string, any>;
export declare const paint: (code: number, text: string) => string;
export declare const say: (text: string) => void;
export declare const complain: (text: string, error?: unknown) => void;
/** "1 post", "2 posts": a count with its noun, for what the emulator says. */
export declare const counted: (count: number, noun: string) => string;
export declare const describe: (error: unknown) => string;
/** What a request sent, as its bytes. */
export declare function readBytes(req: http.IncomingMessage): Promise<Buffer>;
export declare const readBody: (req: http.IncomingMessage) => Promise<string>;
export declare function sendJson(res: http.ServerResponse, status: number, body: unknown): void;
