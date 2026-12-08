// Talking to the emulator.

import { toast } from "sonner"
import { about, viewerId } from "./store"
import type { ActionName, Actions, Bridge, LogLines, Run, RunWhole, State } from "./types"

/**
 * Does something in the emulator's Reddit, as whoever is viewing: one of the actions src/shell-api.ts lists, with
 * what it takes, answering what it gives. A refusal is said in a toast, and thrown.
 */
export async function act<Name extends ActionName>(type: Name, takes: Actions[Name]["takes"]): Promise<Actions[Name]["gives"]> {
	const response = await fetch(about("/__emu/act"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: viewerId(), type, ...takes }) })
	const body = await response.json().catch(() => ({}))
	if (!response.ok) {
		toast(body.error ?? `That failed (${response.status})`)
		throw new Error(body.error ?? String(response.status))
	}
	return body
}

/** Puts a line in the activity log. */
export const note = (kind: string, text: string, detail?: unknown): void => void act("log", { kind, text, detail }).catch(() => {})

/** The emulator's state now, or nothing while it's restarting. */
export async function fetchState(): Promise<State | undefined> {
	try {
		return await (await fetch(about("/__emu/state"))).json()
	} catch {
		return undefined
	}
}

/** The activity log by itself, which changes far more often than the rest. */
export async function fetchLog(): Promise<LogLines | undefined> {
	try {
		return await (await fetch(about("/__emu/log"))).json()
	} catch {
		return undefined
	}
}

/** One run of the app's server whole, with what the app said in it, or nothing if it's no longer kept. */
export async function fetchRun(id: number): Promise<Run | undefined> {
	try {
		return ((await (await fetch(about("/__emu/run", { id: String(id) }))).json()) as RunWhole).run
	} catch {
		return undefined
	}
}

/** What a page is to be loaded with: its address, and the context Reddit would hand it in the frame's name. */
export async function bridge(query: Record<string, string>, subreddit?: string): Promise<Bridge> {
	return (await fetch(about("/__emu/bridge", query, subreddit))).json()
}
