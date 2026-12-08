// The small things every part of the emulator needs: saying something in the terminal, reading what a request sent,
// and answering one in JSON.

import type http from "node:http"
import { outside } from "./runs.ts"

// What devvit.json, the SDK and a request's body hold, none of which is typed where the emulator can read it.
export type Json = Record<string, any>

const tty = process.stdout.isTTY
export const paint = (code: number, text: string) => (tty ? `\x1b[${code}m${text}\x1b[0m` : text)
// What the emulator says is its own, and not the app's, whatever run of the app's server it's said during.
export const say = (text: string) => outside(() => console.log(`${paint(36, "emu")} ${text}`))
export const complain = (text: string, error?: unknown) => outside(() => console.error(`${paint(31, "emu")} ${text}`, error ?? ""))

/** "1 post", "2 posts": a count with its noun, for what the emulator says. */
export const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`

export const describe = (error: unknown) => (error instanceof Error ? (error.stack ?? error.message) : String(error))

/** What a request sent, as its bytes. */
export function readBytes(req: http.IncomingMessage): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = []
		req.on("data", (chunk: Buffer) => chunks.push(chunk))
		req.on("end", () => resolve(Buffer.concat(chunks)))
		req.on("error", reject)
	})
}

export const readBody = async (req: http.IncomingMessage): Promise<string> => (await readBytes(req)).toString("utf8")

export function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
	const text = JSON.stringify(body)
	res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
	res.end(text)
}
