import type http from "node:http"

/**
 * Who the emulator answers. Its servers listen on this machine only, but that alone doesn't keep other people's pages
 * out: any website can have a browser ask `http://localhost:…` for something, and a domain can be pointed at
 * 127.0.0.1. The emulator holds the app's whole state, and its settings may be real keys read from `.env`, so each
 * request has to have been made of the emulator by name, by one of its own pages or by something that isn't a
 * browser page at all (curl, a test).
 */

const LOCAL_NAMES = ["localhost", "127.0.0.1", "[::1]"]

const local = (port: number): string[] => LOCAL_NAMES.map((name) => `${name}:${port}`)

/**
 * Why a request isn't answered, or nothing if it is. `port` is the server asked; `ports` are every port whose pages
 * may ask it (the shell's and the pages' own).
 */
export function refusal(req: http.IncomingMessage, port: number, ports: number[]): string | undefined {
	// A domain pointed at 127.0.0.1 gets its requests here, and still names itself in Host.
	const host = (req.headers.host ?? "").toLowerCase()
	if (!local(port).includes(host)) return `devvit-emu answers as localhost only, and this asked for ${host || "no host at all"}`
	// A page says where it is on anything it sends cross-origin, and on every POST.
	const origin = req.headers.origin
	if (origin !== undefined && !ports.some((allowed) => local(allowed).some((name) => origin === `http://${name}`))) {
		return `devvit-emu doesn't answer pages on ${origin}`
	}
	// And a browser says so itself where the page doesn't, as for an image or a script tag. Following a link here is fine.
	if (req.headers["sec-fetch-site"] === "cross-site" && req.headers["sec-fetch-mode"] !== "navigate") {
		return "devvit-emu doesn't answer requests made by other sites"
	}
	return undefined
}

/** Whether a page at `origin` is one of the emulator's own, for the pages' server to tell Vite. */
export const ownOrigin = (origin: string | undefined, ports: number[]): boolean =>
	origin === undefined || ports.some((port) => local(port).some((name) => origin === `http://${name}`))
