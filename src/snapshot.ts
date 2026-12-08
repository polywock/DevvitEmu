import fs from "node:fs"
import { clock } from "./clock.ts"
import type { Job } from "./plugins/platform.ts"
import { loadReddit, redditState, type Reddit, type World } from "./world.ts"

/*
 * A snapshot is everything the emulated Reddit holds, in a file: every subreddit's posts, comments and people, Redis,
 * scheduled jobs, blob storage, the settings saved for the app, the activity log and the time. It's taken up again by
 * `devvit-emu --from <file>` or a test platform's `from`, as an app's new version finds Reddit as its old version
 * left it, and the app is sent `onAppUpgrade`. So an old version can be run, saved, and the new one tried on what it
 * left.
 *
 * It's JSON, so that it can be read, and diffed when it's kept in git: what the old version wrote is there to see, a
 * Redis key's shape included. JSON has no Map, Set, bytes or `undefined`, and the emulator holds all of them, and
 * holds one thing in two places, a moderator's log entry and the post it's about say. So a value JSON can't say is
 * written as an object with one key that says what it is: `{"$map": [[key, value], ...]}`, `{"$set": [...]}`,
 * `{"$bytes": "<base64>"}`, `{"$undefined": true}`, `{"$number": "NaN"}`, `{"$bigint": "1"}`, `{"$date": <ms>}`, and
 * `{"$ref": "/pointer"}` for the second place a thing is held, pointing at the first. An object of the app's own that
 * happens to look like one of those is written inside `{"$object": ...}`. A field that's `undefined` in an object is
 * left out.
 *
 * What it holds is the emulator's own state, as it holds it, and that changes. `SNAPSHOT_FORMAT` says which shape a
 * file is in, and `MIGRATIONS` takes a file from each format to the next, so that a file saved by any devvit-emu is
 * read by every later one. A field the emulator gains needs nothing: one a file doesn't have starts as it would in a
 * new Reddit. A field that's renamed, moved or means something else does.
 */

/** The shape a snapshot saved now is in. Raised by one, with a step in `MIGRATIONS`, whenever a shape a snapshot holds changes. */
export const SNAPSHOT_FORMAT = 1

/** What a snapshot is said to be, for whoever opens the file not knowing. */
const ABOUT = "Everything an emulated Reddit held, saved by devvit-emu to be taken up again with `devvit-emu --from <this file>`, or a test platform's `from`."

/**
 * How a snapshot of each format is made into one of the next: `MIGRATIONS[1]` takes a snapshot of format 1 and gives
 * back one of format 2, and so on, one after another to `SNAPSHOT_FORMAT`. Each works on the snapshot as it's read,
 * with Maps, Sets and Buffers in it, and is never taken out: a file saved long ago is read by going through every step.
 */
export const MIGRATIONS: Record<number, (snapshot: SnapshotHeld) => SnapshotHeld> = {}

/** A snapshot as it's read, of whatever format, before it's been brought up to this one. */
export type SnapshotHeld = { format: number } & Record<string, any>

/** A subreddit the app was installed on, as it was. */
export type SnapshotInstalled = {
	name: string
	/** What its settings were saved as, as a moderator saves them, but for secrets, which aren't kept. */
	settings: Record<string, unknown>
	world: Record<string, unknown>
	/** Every job there was, devvit.json's own cron tasks among them, and when the app last started one. */
	jobs: { jobs: Job[]; created: number[] }
	blob: { objects: Map<string, unknown>; uploads: Map<string, unknown> }
}

/** A snapshot of this format, as it's held in memory. */
export type Snapshot = {
	format: number
	about: string
	/** Which devvit-emu saved it, and on which Devvit, for the reader: neither is needed to read it. */
	savedBy: { devvitEmu: string; devvit: string | undefined }
	/** The app's name in devvit.json. */
	app: string
	/** The time by the emulator's clock when it was saved, as an ISO date and in milliseconds: the time it's taken up again at. */
	savedAt: string
	at: number
	/** The app's own settings, as saved, but for secrets. */
	settings: Record<string, unknown>
	/** Every subreddit's keys, by the subreddit's id, or `global`. */
	redis: Map<string, { data: Map<string, unknown>; expires: Map<string, number> }>
	installed: SnapshotInstalled[]
	/** The subreddits there were that the app wasn't installed on. */
	elsewhere: { name: string; world: Record<string, unknown> }[]
	/** What every subreddit shared: the ids given out, the activity log, the runs of the app's server, and the wikis. */
	reddit: ReturnType<typeof redditState>
}

/** This devvit-emu's version, from its own package.json, which is one up from both `src` and `dist`. */
export const DEVVIT_EMU_VERSION = (() => {
	try {
		return String(JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version)
	} catch {
		return "unknown"
	}
})()

// Writing and reading

const TAGS = new Set(["$map", "$set", "$bytes", "$ref", "$undefined", "$number", "$bigint", "$date", "$object"])
const step = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1")
const unstep = (part: string) => part.replace(/~1/g, "/").replace(/~0/g, "~")

/** Something as JSON can hold it, as the comment at the top says: each thing held twice written once, and pointed to after. */
export function encode(root: unknown): unknown {
	const seen = new Map<object, string>()
	const walk = (value: unknown, at: string): unknown => {
		if (value === undefined) return { $undefined: true }
		if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0) ? value : { $number: String(Object.is(value, -0) ? "-0" : value) }
		if (typeof value === "bigint") return { $bigint: String(value) }
		if (value === null || typeof value === "string" || typeof value === "boolean") return value
		if (typeof value !== "object") throw new Error(`A snapshot can't hold a ${typeof value}, as ${at || "the whole"} is`)
		if (ArrayBuffer.isView(value)) return { $bytes: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64") }
		if (value instanceof Date) return { $date: walk(value.getTime(), `${at}/$date`) }
		const first = seen.get(value)
		if (first !== undefined) return { $ref: first }
		seen.set(value, at)
		if (Array.isArray(value)) return value.map((item, index) => walk(item, `${at}/${index}`))
		if (value instanceof Map) return { $map: [...value].map(([key, item], index) => [walk(key, `${at}/$map/${index}/0`), walk(item, `${at}/$map/${index}/1`)]) }
		if (value instanceof Set) return { $set: [...value].map((item, index) => walk(item, `${at}/$set/${index}`)) }
		const entries = Object.entries(value).filter(([, item]) => item !== undefined)
		// One of the app's own that would be read as one of these is kept apart from them.
		const wrapped = entries.length === 1 && TAGS.has(entries[0]![0])
		const inside = wrapped ? `${at}/$object` : at
		const object = Object.fromEntries(entries.map(([key, item]) => [key, walk(item, `${inside}/${step(key)}`)]))
		return wrapped ? { $object: object } : object
	}
	return walk(root, "")
}

/** What `encode` wrote, as it was: each thing that was held in two places is one thing again, held in both. */
export function decode(root: unknown): unknown {
	const made = new Map<object, unknown>()
	const at = (pointer: string): unknown => {
		let node: any = root
		for (const part of pointer.split("/").slice(1)) {
			if (node === null || typeof node !== "object" || !Object.hasOwn(node, unstep(part))) throw new Error(`It points to ${pointer}, where there's nothing`)
			node = node[unstep(part)]
		}
		return walk(node)
	}
	const fill = (into: Record<string, unknown>, from: Record<string, unknown>) => {
		// Defined, and not set, so that a key of the app's named `__proto__` is a key like any other.
		for (const key of Object.keys(from)) Object.defineProperty(into, key, { value: walk(from[key]), enumerable: true, writable: true, configurable: true })
	}
	const walk = (node: unknown): unknown => {
		if (node === null || typeof node !== "object") return node
		if (made.has(node)) return made.get(node)
		if (Array.isArray(node)) {
			const list: unknown[] = []
			made.set(node, list)
			for (const item of node) list.push(walk(item))
			return list
		}
		const keys = Object.keys(node)
		const tag = keys.length === 1 && TAGS.has(keys[0]!) ? keys[0]! : undefined
		const inner = tag ? (node as Record<string, any>)[tag] : undefined
		switch (tag) {
			case "$undefined":
				return undefined
			case "$number":
				return Number(inner)
			case "$bigint":
				return BigInt(inner)
			case "$date":
				return new Date(walk(inner) as number)
			case "$bytes":
				return Buffer.from(String(inner), "base64")
			case "$ref":
				return at(String(inner))
			case "$map": {
				const map = new Map()
				made.set(node, map)
				for (const [key, item] of inner) map.set(walk(key), walk(item))
				return map
			}
			case "$set": {
				const set = new Set()
				made.set(node, set)
				for (const item of inner) set.add(walk(item))
				return set
			}
			case "$object": {
				const object = {}
				made.set(node, object)
				fill(object, inner)
				return object
			}
		}
		const object = {}
		made.set(node, object)
		fill(object, node as Record<string, unknown>)
		return object
	}
	return walk(root)
}

/** The snapshot, as the file it's saved in. */
export function writeSnapshot(parts: Omit<Snapshot, "format" | "about" | "savedBy" | "savedAt"> & { devvit: string | undefined }): string {
	const { devvit, at, ...rest } = parts
	// In the order that reads best: what it is, then the app's settings and keys, which a migration is most often about.
	const snapshot: Snapshot = { format: SNAPSHOT_FORMAT, about: ABOUT, savedBy: { devvitEmu: DEVVIT_EMU_VERSION, devvit }, app: rest.app, savedAt: new Date(at).toISOString(), at, settings: rest.settings, redis: rest.redis, installed: rest.installed, elsewhere: rest.elsewhere, reddit: rest.reddit }
	return `${pretty(encode(snapshot))}\n`
}

/** JSON as it reads best: what fits on a line is on one, as a Redis hash's field and value are, and the rest is laid out with tabs. */
function pretty(node: unknown, indent = ""): string {
	const flat = JSON.stringify(node)
	if (node === null || typeof node !== "object" || indent.length * 4 + flat.length <= 120) return flat
	const inner = `${indent}\t`
	if (Array.isArray(node)) return `[\n${node.map((item) => inner + pretty(item, inner)).join(",\n")}\n${indent}]`
	return `{\n${Object.entries(node).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${pretty(item, inner)}`).join(",\n")}\n${indent}}`
}

/**
 * A snapshot read from its file, and brought up to this devvit-emu's format through every step of `MIGRATIONS` it
 * needs. `migrations` and `format` are for the tests, which try the stepping with steps of their own.
 */
export function readSnapshot(text: string, file: string, migrations = MIGRATIONS, format = SNAPSHOT_FORMAT): Snapshot {
	let parsed: any
	try {
		parsed = JSON.parse(text)
	} catch (error) {
		throw new Error(`${file} isn't a snapshot: it isn't JSON (${(error as Error).message}). Save one with the shell's "Save snapshot", GET /__emu/snapshot, or devvit-emu --save.`)
	}
	const was = parsed?.format
	if (!Number.isInteger(was) || was < 1 || typeof parsed?.app !== "string") throw new Error(`${file} isn't a snapshot devvit-emu saved: it has no format and app. Save one with the shell's "Save snapshot", GET /__emu/snapshot, or devvit-emu --save.`)
	if (was > format) throw new Error(`${file} was saved by devvit-emu ${parsed.savedBy?.devvitEmu ?? "of a later version"}, in a snapshot format this one (${DEVVIT_EMU_VERSION}) doesn't know: ${was}, where it reads up to ${format}. Update devvit-emu.`)
	let held = decode(parsed) as SnapshotHeld
	for (let from = was; from < format; from++) {
		const next = migrations[from]
		if (!next) throw new Error(`devvit-emu has no way to bring a snapshot of format ${from} up to ${from + 1}. This is a bug in devvit-emu: every format has a step to the next.`)
		held = { ...next(held), format: from + 1 }
	}
	return held as Snapshot
}

// Taking one up

/** What a snapshot is taken up by: the emulator, or a test platform. */
export type Taker = {
	app: string
	reddit: Reddit
	redis: { load(state: Snapshot["redis"]): void }
	/** The subreddits the app is installed on here, each by its name. */
	installed: { name: string; world: World; scheduler: { load(state: { jobs: Job[]; created: number[] }): void }; blob: { load(state: any): void } }[]
	/** A subreddit the app isn't on, made if there isn't one. */
	elsewhere(name: string): World
}

/**
 * Makes Reddit hold what the snapshot held, at the time it was saved. The subreddits the app is installed on have to
 * be the same ones, since each is set up from the config. devvit.json's own cron tasks aren't taken up, since they're
 * the new version's to say: whoever takes it up registers its own. What the app started is kept, task names it no
 * longer has among them, which fail when they come due, as on Reddit. Settings are left to whoever takes it up, who
 * knows where it keeps them.
 */
export function takeUp(snapshot: Snapshot, file: string, here: Taker): void {
	if (snapshot.app !== here.app) throw new Error(`${file} is a snapshot of ${snapshot.app}, and this is ${here.app}. A snapshot is taken up by the app that saved it.`)
	const names = (list: { name: string }[]) => list.map((one) => one.name.toLowerCase()).sort()
	const theirs = names(snapshot.installed)
	const ours = names(here.installed)
	if (theirs.join() !== ours.join()) {
		const list = (all: string[]) => all.map((name) => `r/${name}`).join(", ")
		throw new Error(`${file} has the app installed on ${list(theirs)}, and here it's installed on ${list(ours)}. Name the same subreddits in the config's subreddits: a snapshot is taken up where it was saved.`)
	}
	clock.resume(snapshot.at)
	// Whether what the app says in a run is kept out of the terminal is this side's to say, and not the snapshot's.
	const { quiet } = here.reddit.runs
	loadReddit(here.reddit, snapshot.reddit)
	here.reddit.runs.quiet = quiet
	// It's a new version that takes it up, as each upload is on Reddit.
	here.reddit.version = nextVersion(here.reddit.version)
	for (const held of snapshot.installed) {
		const place = here.installed.find((one) => one.name.toLowerCase() === held.name.toLowerCase())!
		place.world.load(held.world)
		place.scheduler.load({ jobs: held.jobs.jobs.filter((job) => job.source !== "config"), created: held.jobs.created })
		place.blob.load(held.blob)
	}
	for (const held of snapshot.elsewhere) here.elsewhere(held.name).load(held.world)
	here.redis.load(snapshot.redis as any)
}

/** The version after this one: its last number one more, as Reddit numbers each upload, or `.1` after one that ends otherwise. */
export const nextVersion = (version: string): string => (/\.\d+$/.test(version) ? version.replace(/\d+$/, (last) => String(Number(last) + 1)) : `${version}.1`)

/** Settings as a snapshot keeps them: those saved, but for the secrets devvit.json names, which stay out of a file. */
export const withoutSecrets = (saved: Record<string, unknown>, secrets: Set<string>): Record<string, unknown> => Object.fromEntries(Object.entries(saved).filter(([name]) => !secrets.has(name)))
