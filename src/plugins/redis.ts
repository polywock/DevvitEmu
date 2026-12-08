import { randomUUID } from "node:crypto"
import { byteSize, LimitError, readable, REDDIT_LIMITS, type Limits } from "../limits.ts"
import { fillInto } from "../world.ts"

/**
 * Devvit's Redis plugin, in memory. The app's own `@devvit/redis` client calls these with the same requests it sends
 * the real platform, so its option handling, compression and transactions all run unchanged.
 */

export type Metadata = Readonly<Record<string, { values: string[] } | undefined>> | undefined

/** A string is kept as text. `raw` is its bytes when they aren't valid UTF-8, as `bitfield` can leave them. */
type Value = { t: "string"; v: string; raw?: Buffer } | { t: "hash"; v: Map<string, string> } | { t: "zset"; v: Map<string, number> }
type TxResult = Record<string, unknown>
type Request = Record<string, any>

const NIL = Symbol("nil")
const WRONG_TYPE = "WRONGTYPE Operation against a key holding the wrong kind of value"
/** What Reddit says when a string it has to hand back isn't text. `getBuffer` is how to read one. */
const NOT_TEXT = "13 INTERNAL: grpc: error while marshaling: string field contains invalid UTF-8"

/**
 * Something Redis itself refused, in Redis's words. Reddit passes it on with a status in front, and words it
 * differently again when it happened inside a transaction, so the wording is left to whoever hands it to the app.
 */
class Refusal extends Error {}
const GLOBAL_SCOPE = 1

/** Where a scan has got to: the names it set out to hand over, and how many it has. */
type Scan = { key: string; names: readonly string[]; from: number }

class Store {
	readonly data = new Map<string, Value>()
	readonly expires = new Map<string, number>()
	readonly #versions = new Map<string, number>()
	readonly #scans = new Map<number, Scan>()
	#lastScan = 0
	/** Called whenever anything kept here changes, for the shell's view of it to keep up. */
	written: (() => void) | undefined
	/** Told each key a command looks at, and whether it changed it, while somebody's keeping note. */
	noted: ((key: string, wrote: boolean) => void) | undefined

	/** Whose keys these are: a subreddit's name, or "global". */
	readonly scope: string

	constructor(scope = "") {
		this.scope = scope
	}

	/** The value at a key, dropping it first if it has expired. */
	live(key: string): Value | undefined {
		const expiry = this.expires.get(key)
		if (expiry !== undefined && Date.now() >= expiry) {
			// A key running out is nobody's doing, whoever happens to be looking when it's found out.
			const noted = this.noted
			this.noted = undefined
			this.remove(key)
			this.noted = noted
		}
		this.noted?.(key, false)
		return this.data.get(key)
	}

	/** Counts writes to a key, which is how a transaction knows a key it watched has changed. */
	version(key: string): number {
		this.live(key)
		return this.#versions.get(key) ?? 0
	}

	touch(key: string): void {
		this.#versions.set(key, (this.#versions.get(key) ?? 0) + 1)
		this.noted?.(key, true)
		this.written?.()
	}

	remove(key: string): boolean {
		this.expires.delete(key)
		if (!this.data.delete(key)) return false
		this.touch(key)
		return true
	}

	string(key: string): string | undefined {
		const value = this.live(key)
		if (value && value.t !== "string") throw new Refusal(WRONG_TYPE)
		return value?.v
	}

	setString(key: string, text: string): void {
		const value = this.live(key)
		if (value && value.t !== "string") throw new Refusal(WRONG_TYPE)
		this.data.set(key, { t: "string", v: text })
		this.touch(key)
	}

	/** A string as text, for the commands that answer with one. Reddit can't send bytes that aren't text that way. */
	text(key: string): string | undefined {
		const value = this.live(key)
		if (value?.t === "string" && value.raw) throw new Error(NOT_TEXT)
		return this.string(key)
	}

	/** A string's bytes, which is what Redis holds. */
	raw(key: string): Buffer | undefined {
		const value = this.live(key)
		if (value && value.t !== "string") throw new Refusal(WRONG_TYPE)
		return value && (value.raw ?? Buffer.from(value.v, "utf8"))
	}

	setRaw(key: string, bytes: Buffer): void {
		const value = this.live(key)
		if (value && value.t !== "string") throw new Refusal(WRONG_TYPE)
		const text = bytes.toString("utf8")
		// Text that says the same thing as the bytes is all that's kept. Otherwise the bytes are kept beside it.
		this.data.set(key, Buffer.from(text, "utf8").equals(bytes) ? { t: "string", v: text } : { t: "string", v: text, raw: Buffer.from(bytes) })
		this.touch(key)
	}

	hash(key: string, create: true): Map<string, string>
	hash(key: string, create?: false): Map<string, string> | undefined
	hash(key: string, create = false): Map<string, string> | undefined {
		const value = this.live(key)
		if (value && value.t !== "hash") throw new Refusal(WRONG_TYPE)
		if (value || !create) return value?.v
		const fresh = new Map<string, string>()
		this.data.set(key, { t: "hash", v: fresh })
		return fresh
	}

	zset(key: string, create: true): Map<string, number>
	zset(key: string, create?: false): Map<string, number> | undefined
	zset(key: string, create = false): Map<string, number> | undefined {
		const value = this.live(key)
		if (value && value.t !== "zset") throw new Refusal(WRONG_TYPE)
		if (value || !create) return value?.v
		const fresh = new Map<string, number>()
		this.data.set(key, { t: "zset", v: fresh })
		return fresh
	}

	/**
	 * One page of a scan over a key's `names`, and the cursor that asks for the next (0 once there's no more). A scan
	 * works through the names that were there when it began, so whatever stays for the whole of it turns up once,
	 * however the key changes meanwhile. `count` is how many names a page holds: Redis's own default is 10.
	 */
	scan(key: string, cursor: number, count: unknown, names: () => string[]): { cursor: number; page: string[] } {
		const size = Math.max(1, Math.floor(Number(count)) || 10)
		const at: Scan | undefined = cursor ? this.#scans.get(cursor) : { key, names: names(), from: 0 }
		// A cursor nobody handed out, or one for another key: there's nothing it could continue.
		if (!at || at.key !== key) return { cursor: 0, page: [] }
		const to = at.from + size
		const page = at.names.slice(at.from, to)
		if (to >= at.names.length) return { cursor: 0, page }
		const next = ++this.#lastScan
		this.#scans.set(next, { ...at, from: to })
		// Scans that are never finished would otherwise pile up.
		if (this.#scans.size > 1000) this.#scans.delete(this.#scans.keys().next().value!)
		return { cursor: next, page }
	}

	/** Roughly what the store holds, in bytes: every key, and every value, field and member under it. */
	bytes(): number {
		let total = 0
		for (const [key, value] of this.data) {
			total += Buffer.byteLength(key)
			if (value.t === "string") total += value.raw?.length ?? Buffer.byteLength(value.v)
			else if (value.t === "hash") for (const [field, text] of value.v) total += Buffer.byteLength(field) + Buffer.byteLength(text)
			else for (const member of value.v.keys()) total += Buffer.byteLength(member) + 8
		}
		return total
	}

	/** Redis has no empty hashes or sorted sets: the key goes with its last member. */
	prune(key: string): void {
		const value = this.data.get(key)
		if (value && value.t !== "string" && value.v.size === 0) {
			this.data.delete(key)
			this.expires.delete(key)
		}
	}
}

const integer = (text: string | undefined, refusal = "value is not an integer or out of range"): number => {
	const n = text === undefined ? 0 : Number(text)
	if (!Number.isInteger(n) || (text !== undefined && text.trim() === "")) throw new Refusal(refusal)
	return n
}

// Bitfields: numbers of any width up to 64 bits, packed into a string at any bit, most significant bit first.

type Bitfield = { signed: boolean; width: number; at: number }
const OVERFLOW_WRAP = 1
const OVERFLOW_SAT = 2
const OVERFLOW_FAIL = 3

const wholeNumber = (text: unknown): bigint => {
	try {
		return BigInt(String(text))
	} catch {
		throw new Refusal("value is not an integer or out of range")
	}
}

/** Reads an encoding like `u8` or `i16`, and an offset in bits, or in fields of that width when it starts with `#`. */
const bitfieldAt = (encoding: unknown, offset: unknown): Bitfield => {
	const match = /^([iu])(\d+)$/.exec(String(encoding))
	const width = Number(match?.[2])
	const signed = match?.[1] === "i"
	// Redis answers with 64-bit signed numbers, so an unsigned field can't be the whole 64.
	if (!match || width < 1 || width > (signed ? 64 : 63)) throw new Refusal("Invalid bitfield type. Use something like i16 u8. Note that u64 is not supported but i64 is.")
	const text = String(offset)
	const counted = text.startsWith("#")
	const at = Number(counted ? text.slice(1) : text) * (counted ? width : 1)
	if (!/^#?\d+$/.test(text) || !Number.isSafeInteger(at)) throw new Refusal("bit offset is not an integer or out of range")
	return { signed, width, at }
}

/** The number in a field. Bits past the end of the string are zeros. */
const readBits = (bytes: Buffer, { signed, width, at }: Bitfield): bigint => {
	let value = 0n
	for (let bit = at; bit < at + width; bit++) value = (value << 1n) | BigInt(((bytes[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1)
	return signed && value >= 1n << BigInt(width - 1) ? value - (1n << BigInt(width)) : value
}

/** The string with a number put in a field, grown with zeros if the field reaches past its end. */
const writeBits = (bytes: Buffer, { width, at }: Bitfield, value: bigint): Buffer => {
	const next = Buffer.alloc(Math.max(bytes.length, Math.ceil((at + width) / 8)))
	bytes.copy(next)
	const encoded = BigInt.asUintN(width, value)
	for (let index = 0; index < width; index++) {
		const bit = at + index
		const mask = 1 << (7 - (bit & 7))
		if ((encoded >> BigInt(width - index - 1)) & 1n) next[bit >> 3]! |= mask
		else next[bit >> 3]! &= ~mask
	}
	return next
}

/** A number made to fit a field, by the overflow rule in force. Nothing, when the rule is to fail. */
const fitBits = (value: bigint, { signed, width }: Bitfield, overflow: number): bigint | undefined => {
	const least = signed ? -(1n << BigInt(width - 1)) : 0n
	const most = signed ? (1n << BigInt(width - 1)) - 1n : (1n << BigInt(width)) - 1n
	if (value >= least && value <= most) return value
	if (overflow === OVERFLOW_FAIL) return undefined
	if (overflow === OVERFLOW_SAT) return value < least ? least : most
	return signed ? BigInt.asIntN(width, value) : BigInt.asUintN(width, value)
}

/** Members in Redis order: by score, then by name. */
const ordered = (zset: Map<string, number>): [string, number][] =>
	[...zset.entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))

const scoreBound = (text: string | number): { value: number; exclusive: boolean } => {
	const raw = String(text)
	const exclusive = raw.startsWith("(")
	const body = exclusive ? raw.slice(1) : raw
	const value = body === "+inf" || body === "inf" ? Infinity : body === "-inf" ? -Infinity : Number(body)
	if (Number.isNaN(value)) throw new Refusal("min or max is not a float")
	return { value, exclusive }
}

/** Whether a score is in a range. Reddit takes the range low to high even when it's read in reverse, unlike Redis. */
const inScore = (score: number, min: string | number, max: string | number): boolean => {
	const lo = scoreBound(min)
	const hi = scoreBound(max)
	return (lo.exclusive ? score > lo.value : score >= lo.value) && (hi.exclusive ? score < hi.value : score <= hi.value)
}

const inLex = (member: string, min: string, max: string): boolean => {
	const above = min === "-" ? true : min.startsWith("(") ? member > min.slice(1) : member >= min.replace(/^\[/, "")
	const below = max === "+" ? true : max.startsWith("(") ? member < max.slice(1) : member <= max.replace(/^\[/, "")
	return above && below
}

const rankSlice = <T>(items: T[], start: number, stop: number): T[] => {
	const length = items.length
	const from = start < 0 ? Math.max(0, length + start) : start
	const to = stop < 0 ? length + stop : Math.min(stop, length - 1)
	return from > to ? [] : items.slice(from, to + 1)
}

const glob = (pattern: string | undefined): ((text: string) => boolean) => {
	if (!pattern || pattern === "*") return () => true
	const source = pattern.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")
	const regex = new RegExp(`^${source}$`, "s")
	return (text) => regex.test(text)
}

const members = (pairs: [string, number][]) => pairs.map(([member, score]) => ({ member, score }))
const keyOf = (req: Request): string => (typeof req.key === "string" ? req.key : (req.key?.key ?? ""))

type Command = {
	/** Runs against a store. `NIL` stands for Redis's nil reply. */
	run(store: Store, req: Request): unknown
	/** Turns a result into one entry of a transaction's reply. */
	tx(result: any): TxResult
	/** What a nil reply is when the caller didn't ask for it to throw. */
	nil?: unknown
}

const num = (result: { value: number }): TxResult => ({ num: result.value })
const str = (result: { value: string }): TxResult => ({ str: result.value })
const ok = (): TxResult => ({ str: "OK" })
/** What a transaction on Reddit says of the commands it has no answer for, some of which do answer outside one. */
const nothing = (): TxResult => ({ nil: 0 })

const commands: Record<string, Command> = {
	Get: {
		run: (store, req) => {
			const value = store.text(req.key)
			return value === undefined ? NIL : { value }
		},
		tx: str,
		nil: { value: "" },
	},
	GetBytes: {
		run: (store, req) => {
			const value = store.raw(req.key)
			return value === undefined ? NIL : { value: new Uint8Array(value) }
		},
		tx: (result) => ({ str: Buffer.from(result.value).toString("utf8") }),
		nil: { value: new Uint8Array() },
	},
	Set: {
		run: (store, req) => {
			if (req.nx && req.xx) throw new Error("invalid Set: nx and xx cannot both be true")
			// Reddit holds to `nx`, and takes no notice of `xx`: the key is set whether it was there or not.
			if (req.nx && store.live(req.key) !== undefined) return { value: "" }
			store.data.delete(req.key)
			store.setString(req.key, String(req.value))
			// As in Redis, a plain SET drops any time-to-live the key had.
			store.expires.delete(req.key)
			if (req.expiration > 0) store.expires.set(req.key, Date.now() + req.expiration * 1000)
			return { value: "OK" }
		},
		tx: str,
	},
	Exists: {
		run: (store, req) => ({ existingKeys: (req.keys as string[]).filter((key) => store.live(key) !== undefined).length }),
		tx: (result) => ({ num: result.existingKeys }),
	},
	Del: {
		run: (store, req) => {
			let removed = 0
			for (const key of req.keys as string[]) if (store.live(key) !== undefined && store.remove(key)) removed++
			return { value: removed }
		},
		tx: num,
	},
	Type: {
		run: (store, req) => ({ value: store.live(req.key)?.t ?? "none" }),
		tx: str,
	},
	Rename: {
		run: (store, req) => {
			const value = store.live(req.key)
			if (!value) throw new Refusal("no such key")
			const expiry = store.expires.get(req.key)
			store.remove(req.key)
			store.data.set(req.newKey, value)
			if (expiry === undefined) store.expires.delete(req.newKey)
			else store.expires.set(req.newKey, expiry)
			store.touch(req.newKey)
			return { result: "OK" }
		},
		tx: ok,
	},
	IncrBy: {
		run: (store, req) => {
			// The amount travels as a whole number, so a decimal loses what's after the point.
			const value = integer(store.string(req.key)) + Math.trunc(Number(req.value))
			store.setString(req.key, String(value))
			return { value }
		},
		tx: num,
	},
	GetRange: {
		run: (store, req) => {
			const bytes = store.raw(req.key) ?? Buffer.alloc(0)
			return { value: Buffer.from(rankSlice([...bytes], req.start, req.end)).toString("utf8") }
		},
		tx: str,
	},
	SetRange: {
		run: (store, req) => {
			const current = store.raw(req.key) ?? Buffer.alloc(0)
			const patch = Buffer.from(String(req.value), "utf8")
			const next = Buffer.alloc(Math.max(current.length, req.offset + patch.length))
			current.copy(next)
			patch.copy(next, req.offset)
			store.setRaw(req.key, next)
			return { value: next.length }
		},
		tx: num,
	},
	Strlen: {
		run: (store, req) => ({ value: store.raw(req.key)?.length ?? 0 }),
		tx: num,
	},
	Bitfield: {
		run: (store, req) => {
			let bytes = store.raw(req.key) ?? Buffer.alloc(0)
			let overflow = OVERFLOW_WRAP
			let changed = false
			const results: number[] = []
			for (const step of (req.commands ?? []) as Request[]) {
				if (step.overflow) {
					overflow = step.overflow.behavior
					continue
				}
				const asked = step.get ?? step.set ?? step.incrBy
				if (!asked) continue
				const field = bitfieldAt(asked.encoding, asked.offset)
				const held = readBits(bytes, field)
				if (step.get) {
					results.push(Number(held))
					continue
				}
				// Whatever doesn't fit wraps round, sticks at the end of the range, or isn't written at all.
				const next = fitBits(step.set ? wholeNumber(step.set.value) : held + wholeNumber(step.incrBy.increment), field, overflow)
				// `set` answers with what was there, `incrBy` with what is there now. One that was refused answers 0 on
				// Reddit, where Redis itself answers nothing.
				results.push(next === undefined ? 0 : Number(step.set ? held : next))
				if (next === undefined) continue
				bytes = writeBits(bytes, field, next)
				changed = true
			}
			// Reading a key that isn't there doesn't make it.
			if (changed) store.setRaw(req.key, bytes)
			return { results }
		},
		// The SDK's transactions have no bitfield, so this is never asked for.
		tx: nothing,
	},
	Expire: {
		run: (store, req) => {
			if (store.live(req.key) !== undefined) {
				store.expires.set(req.key, Date.now() + req.seconds * 1000)
				// Not a write, as a transaction watching the key counts them, but a change the shell shows.
				store.written?.()
			}
			return {}
		},
		tx: nothing,
	},
	ExpireTime: {
		run: (store, req) => {
			if (store.live(req.key) === undefined) return { value: -2 }
			const expiry = store.expires.get(req.key)
			// On Reddit this is the seconds the key has left, as Redis's TTL counts them, and not the time it goes.
			return { value: expiry === undefined ? -1 : Math.round((expiry - Date.now()) / 1000) }
		},
		tx: num,
	},
	MGet: {
		run: (store, req) => ({
			values: (req.keys as string[]).map((key) => {
				const value = store.live(key)
				if (value?.t === "string" && value.raw) throw new Error(NOT_TEXT)
				return value?.t === "string" ? value.v : ""
			}),
		}),
		tx: (result) => ({ values: result }),
	},
	MSet: {
		run: (store, req) => {
			for (const { key, value } of req.kv as { key: string; value: string }[]) {
				store.data.delete(key)
				store.expires.delete(key)
				store.setString(key, String(value))
			}
			return {}
		},
		tx: nothing,
	},

	// Hashes
	HGet: {
		run: (store, req) => {
			const value = store.hash(req.key)?.get(req.field)
			return value === undefined ? NIL : { value }
		},
		tx: str,
		nil: { value: "" },
	},
	HMGet: {
		run: (store, req) => {
			const hash = store.hash(req.key)
			return { values: (req.fields as string[]).map((field) => hash?.get(field) ?? "") }
		},
		tx: (result) => ({ values: result }),
	},
	HSet: {
		run: (store, req) => {
			const fields = req.fv as { field: string; value: string }[]
			if (!fields.length) return { value: 0 }
			const hash = store.hash(req.key, true)
			let added = 0
			for (const { field, value } of fields) {
				if (!hash.has(field)) added++
				hash.set(field, String(value))
			}
			store.touch(req.key)
			return { value: added }
		},
		tx: num,
	},
	HSetNX: {
		run: (store, req) => {
			const hash = store.hash(req.key, true)
			if (hash.has(req.field)) return { success: 0 }
			hash.set(req.field, String(req.value))
			store.touch(req.key)
			return { success: 1 }
		},
		tx: (result) => ({ num: result.success }),
	},
	HGetAll: {
		run: (store, req) => ({ fieldValues: Object.fromEntries(store.hash(req.key) ?? []) }),
		tx: nothing,
	},
	HDel: {
		run: (store, req) => {
			const hash = store.hash(req.key)
			let removed = 0
			for (const field of req.fields as string[]) if (hash?.delete(field)) removed++
			if (removed) store.touch(req.key)
			store.prune(req.key)
			return { value: removed }
		},
		tx: num,
	},
	HScan: {
		run: (store, req) => {
			const matches = glob(req.pattern)
			const hash = store.hash(req.key)
			const { cursor, page } = store.scan(req.key, Number(req.cursor) || 0, req.count, () => [...(hash?.keys() ?? [])])
			// As in Redis, the pattern thins each page out, and a field deleted since the scan began is left out.
			const fieldValues = page.filter((field) => matches(field) && hash?.has(field)).map((field) => ({ field, value: hash!.get(field)! }))
			return { cursor, fieldValues }
		},
		tx: nothing,
	},
	HKeys: {
		run: (store, req) => ({ keys: [...(store.hash(req.key)?.keys() ?? [])] }),
		tx: nothing,
	},
	HIncrBy: {
		run: (store, req) => {
			const hash = store.hash(req.key, true)
			const value = integer(hash.get(req.field), "hash value is not an integer") + Math.trunc(Number(req.value))
			hash.set(req.field, String(value))
			store.touch(req.key)
			return { value }
		},
		tx: num,
	},
	HLen: {
		run: (store, req) => ({ value: store.hash(req.key)?.size ?? 0 }),
		tx: num,
	},

	// Sorted sets
	ZAdd: {
		run: (store, req) => {
			const entries = req.members as { member: string; score: number }[]
			if (!entries.length) return { value: 0 }
			const zset = store.zset(req.key, true)
			let added = 0
			for (const { member, score } of entries) {
				if (!zset.has(member)) added++
				zset.set(member, Number(score))
			}
			store.touch(req.key)
			return { value: added }
		},
		tx: num,
	},
	ZCard: {
		run: (store, req) => ({ value: store.zset(req.key)?.size ?? 0 }),
		tx: num,
	},
	ZRange: {
		run: (store, req) => {
			const zset = store.zset(keyOf(req))
			if (!zset) return { members: [] }
			let list = ordered(zset)
			// On Reddit a range by name comes back in order whether or not `reverse` is asked for.
			if (req.rev && !req.byLex) list = list.reverse()
			if (req.byScore) list = list.filter(([, score]) => inScore(score, req.start, req.stop))
			else if (req.byLex) list = list.filter(([member]) => inLex(member, req.start, req.stop))
			else return { members: members(rankSlice(list, Number(req.start), Number(req.stop))) }
			// The client asks for at most 1000 of a score or name range unless told otherwise, as the platform does.
			const offset = Math.max(0, Number(req.offset) || 0)
			const count = Number(req.count) || 0
			return { members: members(count > 0 ? list.slice(offset, offset + count) : list.slice(offset)) }
		},
		tx: (result) => ({ members: result }),
	},
	ZRem: {
		run: (store, req) => {
			const key = keyOf(req)
			const zset = store.zset(key)
			let removed = 0
			for (const member of req.members as string[]) if (zset?.delete(member)) removed++
			if (removed) store.touch(key)
			store.prune(key)
			return { value: removed }
		},
		tx: num,
	},
	ZRemRangeByLex: {
		run: (store, req) => removeWhere(store, keyOf(req), (list) => list.filter(([member]) => inLex(member, req.min, req.max))),
		tx: num,
	},
	ZRemRangeByRank: {
		run: (store, req) => removeWhere(store, keyOf(req), (list) => rankSlice(list, Number(req.start), Number(req.stop))),
		tx: num,
	},
	ZRemRangeByScore: {
		run: (store, req) => removeWhere(store, keyOf(req), (list) => list.filter(([, score]) => inScore(score, req.min, req.max))),
		tx: num,
	},
	ZScore: {
		run: (store, req) => {
			const value = store.zset(keyOf(req))?.get(req.member)
			return value === undefined ? NIL : { value }
		},
		tx: (result) => ({ dbl: result.value }),
		nil: { value: 0 },
	},
	ZRank: {
		run: (store, req) => {
			const zset = store.zset(keyOf(req))
			const index = zset ? ordered(zset).findIndex(([member]) => member === req.member) : -1
			return index < 0 ? NIL : { value: index }
		},
		tx: num,
		nil: { value: -1 },
	},
	ZIncrBy: {
		run: (store, req) => {
			const zset = store.zset(req.key, true)
			const value = (zset.get(req.member) ?? 0) + Number(req.value)
			zset.set(req.member, value)
			store.touch(req.key)
			return { value }
		},
		tx: (result) => ({ dbl: result.value }),
	},
	ZScan: {
		run: (store, req) => {
			const matches = glob(req.pattern)
			const zset = store.zset(req.key)
			const { cursor, page } = store.scan(req.key, Number(req.cursor) || 0, req.count, () => (zset ? ordered(zset).map(([member]) => member) : []))
			// As in Redis, the pattern thins each page out, and a member removed since the scan began is left out.
			const found = page.filter((member) => matches(member) && zset?.has(member)).map((member): [string, number] => [member, zset!.get(member)!])
			return { cursor, members: members(found) }
		},
		tx: nothing,
	},
}

function removeWhere(store: Store, key: string, pick: (list: [string, number][]) => [string, number][]): { value: number } {
	const zset = store.zset(key)
	if (!zset) return { value: 0 }
	const doomed = pick(ordered(zset))
	for (const [member] of doomed) zset.delete(member)
	if (doomed.length) store.touch(key)
	store.prune(key)
	return { value: doomed.length }
}

/**
 * How big a command is as it's sent to Reddit, which is what the limit is on. For a `set` that's the key, the value
 * and ten bytes of wrapping, as measured there. The rest are reckoned from their JSON, which is close.
 */
const sent = (name: string, req: Request): number => (name === "Set" ? Buffer.byteLength(String(req.key)) + Buffer.byteLength(String(req.value)) + 10 : byteSize(req))

/** Runs a command asked for by itself, and words what Redis refused the way Reddit hands it to an app. */
const asked = <T>(run: () => T): T => {
	try {
		return run()
	} catch (error) {
		throw error instanceof Refusal ? new Error(`2 UNKNOWN: ${error.message}`) : error
	}
}

type Transaction = { store: Store; watched: Map<string, number>; multi: boolean; queue: (() => TxResult)[]; openedAt: number }

/** The commands that can make a store bigger, which are the ones refused once it's full. */
const GROWS = new Set(["Set", "MSet", "SetRange", "Bitfield", "IncrBy", "HSet", "HSetNX", "HIncrBy", "ZAdd", "ZIncrBy"])
/** How long Reddit keeps a transaction from `watch()`. Measured: one left four seconds ran, one left six was gone. */
const TRANSACTION_SECONDS = 5

export type RedisKeyInfo = { scope: string; key: string; type: string; size: number; expiresAt: number | undefined }
/** What a key holds, as the shell shows it and sets it: a string, a hash's fields, or a sorted set's members in order. */
export type RedisContents = string | Record<string, string> | { member: string; score: number }[]

/**
 * `used`, where it's given, is told the keys each command read and the ones it wrote, and in which scope: it's how
 * the emulator knows which run of the app's server read what another wrote. `parts` is the fields of a hash or the
 * members of a sorted set that the command named, where it named any: an app may keep everybody in one hash.
 */
export function createRedis(limits: Limits = REDDIT_LIMITS, app: { name: string; global: () => boolean; written?: () => void; used?: (scope: string, read: string[], wrote: string[], parts: string[] | undefined) => void } = { name: "app", global: () => true }) {
	const stores = new Map<string, Store>()
	const transactions = new Map<string, Transaction>()
	// A store is only measured now and then, since measuring walks all of it: after enough has been written to
	// matter, and before every write while it's full.
	const sinceMeasured = new Map<Store, number>()
	const full = new Set<Store>()

	/** Holds a command to the size limits before it runs. */
	const admit = (name: string, held: Store, req: Request): void => {
		if (!Number.isFinite(limits.redisRequest) && !Number.isFinite(limits.redisStorage)) return
		const size = sent(name, req)
		// Reddit's words for a command that's too big to send. The limit is the same for every kind of command.
		if (size > limits.redisRequest) throw new LimitError("redisRequest", `2 UNKNOWN: app ${app.name} exceeded max request size limit on method:/devvit.plugin.redis.RedisAPI/${name}`)
		if (!GROWS.has(name)) return
		const written = (sinceMeasured.get(held) ?? 0) + size
		if (full.has(held) || written > limits.redisStorage / 20) {
			sinceMeasured.set(held, 0)
			const stored = held.bytes()
			if (stored > limits.redisStorage) {
				full.add(held)
				throw new LimitError("redisStorage", `Redis holds ${readable(stored)}. Reddit allows an installation ${readable(limits.redisStorage)} until its app is published, and refuses writes past it.`)
			}
			full.delete(held)
		} else sinceMeasured.set(held, written)
	}

	const store = (name: string): Store => {
		let found = stores.get(name)
		if (!found) {
			stores.set(name, (found = new Store(name)))
			found.written = app.written
		}
		return found
	}
	/** Each subreddit an app is installed in has its own keys; `redis.global` is shared by all of them. */
	const storeFor = (scope: unknown, metadata: Metadata): Store => {
		if (scope !== GLOBAL_SCOPE) return store(metadata?.["devvit-subreddit"]?.values[0] ?? "installation")
		// Reddit turns global keys on for very few apps, and answers every other app's use of them with this.
		if (!app.global()) throw new Error('9 FAILED_PRECONDITION: global redis is not supported on this app (devvit-emu: Reddit gives very few apps redis.global. If it has given it to this one, say so in the config with "granted: { globalRedis: true }".)')
		return store("global")
	}

	/**
	 * A transaction by its id. Reddit keeps one for five seconds from `watch()`, used or not, and after that it's
	 * as gone as one that has been run or discarded. Its words for that differ by who's asking: a command queued on
	 * the transaction is told one thing, and `multi()`, `exec()` and the rest another. One that has been run was
	 * once told something else again, and since December 2026 is told the same.
	 */
	const transaction = (id: unknown, asking: "a command" | "the transaction" = "the transaction"): Transaction => {
		const key = String((id as { id?: string } | undefined)?.id ?? "")
		const tx = transactions.get(key)
		if (tx && Date.now() - tx.openedAt > TRANSACTION_SECONDS * 1000) transactions.delete(key)
		if (!tx || !transactions.has(key)) throw new Error(asking === "a command" ? "13 INTERNAL: transaction not found" : "5 NOT_FOUND: transaction not found")
		return tx
	}

	/** The fields of a hash or the members of a sorted set that a command names, if it names any. */
	const partsOf = (req: Request): string[] | undefined => {
		const named: unknown = req.field ?? req.member ?? req.fields ?? req.members ?? req.fv
		if (named === undefined) return undefined
		const parts = [named].flat().map((one: any) => (typeof one === "string" ? one : (one?.field ?? one?.member)))
		return parts.length && parts.every((one) => typeof one === "string") ? parts : undefined
	}
	/** Runs a command, keeping note of the keys it reads and the ones it writes. Nothing in one waits, so no other's keys get in. */
	const noting = <T>(held: Store, req: Request, run: () => T): T => {
		if (!app.used) return run()
		const read = new Set<string>()
		const wrote = new Set<string>()
		held.noted = (key, changed) => void (changed ? wrote : read).add(key)
		try {
			return run()
		} finally {
			held.noted = undefined
			for (const key of wrote) read.delete(key)
			if (read.size || wrote.size) app.used(held.scope, [...read], [...wrote], read.size + wrote.size === 1 ? partsOf(req) : undefined)
		}
	}

	const plugin: Record<string, (req: any, metadata?: Metadata) => Promise<unknown>> = {
		async Watch(req, metadata) {
			if (req.transactionId) {
				const tx = transaction(req.transactionId)
				for (const key of req.keys as string[]) tx.watched.set(key, tx.store.version(key))
				return req.transactionId
			}
			const id = randomUUID()
			const txStore = storeFor(req.scope, metadata)
			// One that was never run or discarded is forgotten once Reddit would have given up on it.
			const now = Date.now()
			for (const [key, tx] of transactions) if (now - tx.openedAt > TRANSACTION_SECONDS * 1000) transactions.delete(key)
			transactions.set(id, {
				store: txStore,
				watched: new Map((req.keys as string[]).map((key) => [key, txStore.version(key)])),
				multi: false,
				queue: [],
				openedAt: now,
			})
			return { id }
		},
		async Multi(req) {
			const tx = transaction(req)
			if (tx.multi) throw new Error("2 UNKNOWN: MULTI calls can not be nested")
			tx.multi = true
			return {}
		},
		async Exec(req) {
			const tx = transaction(req)
			transactions.delete(req.id)
			// One that was never begun with multi() is answered with nothing, and no complaint.
			if (!tx.multi) return { response: [] }
			// A watched key that changed stops all of it. Redis says so with an empty reply; Reddit makes it an error.
			for (const [key, version] of tx.watched) if (tx.store.version(key) !== version) throw new Error("2 UNKNOWN: redis: transaction failed")
			// Nothing here awaits, so no other request can run between the queued commands. Every one of them runs:
			// a command that fails doesn't stop the ones after it or undo the ones before, as in Redis. But Reddit
			// then throws the whole answer away and reports the first that it couldn't pass on.
			let failed: string | undefined
			let broke: unknown
			const response = tx.queue.map((run, index) => {
				try {
					return run()
				} catch (error) {
					// Whatever a command threw, the ones after it still run, and it's said once they have.
					if (!(error instanceof Refusal)) {
						broke ??= error
						return nothing()
					}
					failed ??= `2 UNKNOWN: unable to transform result of command ${index + 1} of ${tx.queue.length} in transaction: ${error.message}`
					return nothing()
				}
			})
			if (broke) throw broke
			if (failed) throw new Error(failed)
			return { response }
		},
		async Discard(req) {
			transactions.delete(req.id)
			return {}
		},
		async Unwatch(req) {
			transaction(req).watched.clear()
			return {}
		},
	}

	for (const [name, command] of Object.entries(commands)) {
		plugin[name] = async (req, metadata) => {
			const txId = req.transactionId ?? (typeof req.key === "object" ? req.key?.transactionId : undefined)
			if (txId) {
				const tx = transaction(txId, "a command")
				admit(name, tx.store, req)
				if (tx.multi) {
					tx.queue.push(() => {
						const result = noting(tx.store, req, () => command.run(tx.store, req))
						// A command with nothing to answer, like a get of a key that isn't there, is one Reddit can't
						// pass on from inside a transaction. It counts as having failed.
						if (result === NIL) throw new Refusal("valkey nil message")
						return command.tx(result)
					})
					return {}
				}
				const result = noting(tx.store, req, () => asked(() => command.run(tx.store, req)))
				return result === NIL ? command.nil : result
			}
			const held = storeFor(req.scope ?? (typeof req.key === "object" ? req.key?.scope : undefined), metadata)
			admit(name, held, req)
			const result = noting(held, req, () => asked(() => command.run(held, req)))
			if (result !== NIL) return result
			if (metadata?.["throw-redis-nil"]?.values[0] === "true") throw new Error("redis: nil")
			return command.nil
		}
	}

	/**
	 * Runs one of the plugin's commands on a store by its name, for the shell. It's the same command the app's own
	 * call would run, with Reddit's limits and its words for what's refused.
	 */
	const run = (scope: string, name: string, req: Record<string, unknown>): Promise<unknown> => {
		if (scope === "global") return plugin[name]!({ ...req, scope: GLOBAL_SCOPE })
		return plugin[name]!(req, { "devvit-subreddit": { values: [scope] } } as Metadata)
	}

	return {
		plugin,
		/** What every subreddit's keys hold, as they're held, and when each expires. A copy of it is for `load`. */
		state: () => new Map([...stores].map(([scope, held]) => [scope, { data: held.data, expires: held.expires }])),
		/** Makes Redis hold a copy of what `state` gave. Nothing is being watched or scanned in it yet. */
		load(state: Map<string, { data: Map<string, Value>; expires: Map<string, number> }>): void {
			this.clear()
			for (const [scope, { data, expires }] of state) {
				const held = store(scope)
				// A copy of bytes is a Uint8Array, which has to be a Buffer again to be used as one.
				for (const [key, value] of data) held.data.set(key, value.t === "string" && value.raw ? { ...value, raw: Buffer.from(value.raw.buffer, value.raw.byteOffset, value.raw.length) } : value)
				fillInto(held.expires, expires)
			}
		},
		clear(): void {
			stores.clear()
			transactions.clear()
			sinceMeasured.clear()
			full.clear()
			app.written?.()
		},
		/** Every live key, for the shell's Redis view. */
		keys(): RedisKeyInfo[] {
			const out: RedisKeyInfo[] = []
			for (const [scope, held] of stores) {
				for (const key of [...held.data.keys()]) {
					const value = held.live(key)
					if (!value) continue
					out.push({
						scope,
						key,
						type: value.t,
						size: value.t === "string" ? value.v.length : value.v.size,
						expiresAt: held.expires.get(key),
					})
				}
			}
			return out.sort((a, b) => (a.scope + a.key < b.scope + b.key ? -1 : 1))
		},
		/** One key's contents, for the shell's Redis view. */
		read(scope: string, key: string): unknown {
			const value = stores.get(scope)?.live(key)
			if (!value) return undefined
			if (value.t === "string") return value.v
			if (value.t === "hash") return Object.fromEntries(value.v)
			return members(ordered(value.v))
		},
		/** Whether this app has `redis.global`, which Reddit gives very few. */
		global: () => app.global(),
		/** One key, for the shell: its kind, what it holds, and when it goes. Nothing, if there's no such key. */
		look(scope: string, key: string): { type: string; expiresAt: number | undefined } | undefined {
			const held = stores.get(scope)
			const value = held?.live(key)
			return value && { type: value.t, expiresAt: held!.expires.get(key) }
		},

		// What the shell does to a key. Each goes through the plugin's own commands, so what Reddit would refuse the
		// app is refused here too, in the same words.

		/**
		 * Makes a key hold `contents` and nothing else, whatever it held. It keeps the time it had left, as none of
		 * the commands that write one field at a time would take that away. If Reddit would refuse what's written,
		 * the key is left as it was.
		 */
		async replace(scope: string, key: string, contents: RedisContents): Promise<void> {
			const held = store(scope)
			const before = held.live(key)
			const expiry = held.expires.get(key)
			try {
				await run(scope, "Del", { keys: [key] })
				if (typeof contents === "string") await run(scope, "Set", { key, value: contents, expiration: 0 })
				else if (Array.isArray(contents)) await run(scope, "ZAdd", { key, members: contents.map(({ member, score }) => ({ member: String(member), score: Number(score) })) })
				else await run(scope, "HSet", { key, fv: Object.entries(contents).map(([field, value]) => ({ field, value: String(value) })) })
				if (expiry !== undefined && held.live(key)) held.expires.set(key, expiry)
			} catch (error) {
				if (before) {
					held.data.set(key, before)
					if (expiry !== undefined) held.expires.set(key, expiry)
					held.touch(key)
				}
				throw error
			}
		},
		async remove(scope: string, key: string): Promise<void> {
			await run(scope, "Del", { keys: [key] })
		},
		/** Has a key go at a time. Reddit has no way to take that back, short of setting a string again. */
		async expireAt(scope: string, key: string, at: number): Promise<void> {
			await run(scope, "Expire", { key, seconds: Math.max(0, (at - Date.now()) / 1000) })
		},
	}
}

export type Redis = ReturnType<typeof createRedis>
