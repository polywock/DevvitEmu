import type http from "node:http";
export type Json = Record<string, any>;
export declare const paint: (code: number, text: string) => string;
export declare const say: (text: string) => void;
export declare const complain: (text: string, error?: unknown) => void;
export declare const describe: (error: unknown) => string;
export declare function readBody(req: http.IncomingMessage): Promise<string>;
export declare function sendJson(res: http.ServerResponse, status: number, body: unknown): void;
