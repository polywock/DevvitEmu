import type { Suite } from "./run.ts"

/**
 * Redis, case by case. Each case is a few commands through Devvit's own `redis` client, and what came back.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Redis = any
type Case = (redis: Redis, key: string) => unknown

const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index)
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const scored = (count: number) => range(count).map((index) => ({ member: `m${index}`, score: index }))
const fields = (count: number) => Object.fromEntries(range(count).map((index) => [`f${index}`, String(index)]))
const letters = ["a", "b", "c", "d"].map((member) => ({ member, score: 0 }))
const names = (members: { member: string }[]) => members.map((entry) => entry.member).join(",")

/** Follows a scan to its end. What it found, sorted, and how many pages it came in. */
const scanned = async (scan: (cursor: number) => Promise<any>) => {
	const found: string[] = []
	let cursor = 0
	let pages = 0
	do {
		const page = await scan(cursor)
		cursor = page.cursor
		pages++
		for (const entry of page.fieldValues ?? page.members) found.push(entry.field ?? entry.member)
	} while (cursor !== 0 && pages < 500)
	return { found, pages, finished: cursor === 0 }
}
const scannedAll = async (scan: (cursor: number) => Promise<any>) => {
	const { found, finished } = await scanned(scan)
	return { found: found.sort().join(","), finished }
}
const scannedCount = async (scan: (cursor: number) => Promise<any>) => {
	const { found, pages, finished } = await scanned(scan)
	return { found: new Set(found).size, inPages: pages > 1, finished }
}

/** What a transaction answered, or what `exec` said when it threw instead. */
const ran = async (tx: any): Promise<unknown> => {
	try {
		return await tx.exec()
	} catch (error) {
		return `exec threw: ${String((error as Error)?.message ?? error).split("\n")[0]}`
	}
}
/** A transaction of one command, on keys that hold a string, a hash and a sorted set. */
const alone = async (r: Redis, k: string, queue: (tx: any) => Promise<unknown>) => {
	await r.set(`${k}s`, "Hello World")
	await r.hSet(`${k}h`, { a: "1", b: "2" })
	await r.zAdd(`${k}z`, { member: "a", score: 1 }, { member: "b", score: 2 })
	const tx = await r.watch(`${k}s`)
	await tx.multi()
	await queue(tx)
	return ran(tx)
}

/** Which clock a time is on, since the number itself is never the same twice. */
const clock = (time: number, secondsFromNow: number): string => {
	const near = (expected: number, slack: number) => Math.abs(time - expected) <= slack
	if (near(Date.now() / 1000 + secondsFromNow, 30)) return "seconds since 1970"
	if (near(Date.now() + secondsFromNow * 1000, 30_000)) return "milliseconds since 1970"
	if (near(secondsFromNow, 30)) return "seconds from now"
	return `something else: ${time}`
}

const cases: Record<string, Case> = {
	// Strings
	"get, missing key": (r, k) => r.get(k),
	"set, its answer": (r, k) => r.set(k, "a"),
	"set, then get": async (r, k) => (await r.set(k, "a"), r.get(k)),
	"set nx, key exists": async (r, k) => (await r.set(k, "a"), [await r.set(k, "b", { nx: true }), await r.get(k)]),
	"set nx, key missing": async (r, k) => [await r.set(k, "b", { nx: true }), await r.get(k)],
	"set xx, key missing": async (r, k) => [await r.set(k, "b", { xx: true }), await r.get(k)],
	"set xx, key exists": async (r, k) => (await r.set(k, "a"), [await r.set(k, "b", { xx: true }), await r.get(k)]),
	"set, with an expiration": async (r, k) => (await r.set(k, "a", { expiration: new Date(Date.now() + 60_000) }), clock(await r.expireTime(k), 60)),
	"set, drops an earlier expiry": async (r, k) => (await r.set(k, "a", { expiration: new Date(Date.now() + 60_000) }), await r.set(k, "b"), r.expireTime(k)),
	"expireTime, no expiry": async (r, k) => (await r.set(k, "a"), r.expireTime(k)),
	"expireTime, missing key": (r, k) => r.expireTime(k),
	"expire, then expireTime": async (r, k) => (await r.set(k, "a"), await r.expire(k, 100), clock(await r.expireTime(k), 100)),
	"expireTime, to the second": async (r, k) => {
		await r.set(k, "a")
		await r.expire(k, 100)
		const time = await r.expireTime(k)
		return time === 100 || time === 99 ? "100 or 99" : time
	},
	"expire, missing key": async (r, k) => [await r.expire(k, 100), await r.exists(k)],
	"expire, then the key goes": async (r, k) => (await r.set(k, "a"), await r.expire(k, 1), await wait(2500), [await r.get(k), await r.exists(k)]),
	"incrBy, missing key": (r, k) => r.incrBy(k, 5),
	"incrBy, a number": async (r, k) => (await r.set(k, "5"), [await r.incrBy(k, -7), await r.get(k)]),
	"incrBy, text": async (r, k) => (await r.set(k, "abc"), r.incrBy(k, 1)),
	"incrBy, a decimal held": async (r, k) => (await r.set(k, "1.5"), r.incrBy(k, 1)),
	"incrBy, by a decimal": async (r, k) => (await r.set(k, "5"), r.incrBy(k, 1.5)),
	"incrBy, by a negative decimal": async (r, k) => (await r.set(k, "5"), r.incrBy(k, -1.5)),
	"del, several": async (r, k) => (await r.set(k, "a"), await r.set(`${k}2`, "b"), [await r.del(k, `${k}2`, `${k}3`), await r.get(k)]),
	"del, missing key": (r, k) => r.del(k),
	"type, of each": async (r, k) => (
		await r.set(`${k}s`, "a"), await r.hSet(`${k}h`, { f: "1" }), await r.zAdd(`${k}z`, { member: "m", score: 1 }),
		[await r.type(`${k}s`), await r.type(`${k}h`), await r.type(`${k}z`), await r.type(`${k}none`)]
	),
	rename: async (r, k) => (await r.set(k, "a"), [await r.rename(k, `${k}2`), await r.get(k), await r.get(`${k}2`)]),
	"rename, missing key": (r, k) => r.rename(k, `${k}2`),
	"rename, onto a key that exists": async (r, k) => (await r.set(k, "a"), await r.hSet(`${k}2`, { f: "1" }), [await r.rename(k, `${k}2`), await r.type(`${k}2`)]),
	"exists, several": async (r, k) => (await r.set(k, "a"), r.exists(k, k, `${k}none`)),
	getRange: async (r, k) => (await r.set(k, "Hello World"), [await r.getRange(k, 0, 4), await r.getRange(k, -5, -1), await r.getRange(k, 20, 30)]),
	"getRange, missing key": (r, k) => r.getRange(k, 0, 4),
	setRange: async (r, k) => (await r.set(k, "Hello World"), [await r.setRange(k, 6, "Redis"), await r.get(k)]),
	"setRange, past the end": async (r, k) => [await r.setRange(k, 3, "x"), await r.get(k)],
	"strLen, counts bytes": async (r, k) => (await r.set(k, "héllo"), [await r.strLen(k), await r.strLen(`${k}none`)]),
	"mSet, mGet": async (r, k) => (await r.mSet({ [`${k}a`]: "1", [`${k}b`]: "2" }), r.mGet([`${k}a`, `${k}none`, `${k}b`])),
	getBuffer: async (r, k) => (await r.set(k, "héllo"), r.getBuffer(k)),
	"getBuffer, missing key": (r, k) => r.getBuffer(k),
	"set, over a hash": async (r, k) => (await r.hSet(k, { f: "1" }), [await r.set(k, "a"), await r.type(k)]),

	// Hashes
	"hSet, counts new fields": async (r, k) => [await r.hSet(k, { a: "1", b: "2" }), await r.hSet(k, { a: "9", c: "3" })],
	"hGet, missing": async (r, k) => (await r.hSet(k, { a: "1" }), [await r.hGet(k, "zz"), await r.hGet(`${k}none`, "a")]),
	hMGet: async (r, k) => (await r.hSet(k, { a: "1", b: "2" }), r.hMGet(k, ["a", "zz", "b"])),
	"hMGet, missing key": (r, k) => r.hMGet(k, ["a", "b"]),
	hGetAll: async (r, k) => (await r.hSet(k, { a: "1", b: "2" }), r.hGetAll(k)),
	"hGetAll, missing key": (r, k) => r.hGetAll(k),
	hDel: async (r, k) => (await r.hSet(k, { a: "1", b: "2" }), [await r.hDel(k, ["a", "zz"]), await r.hLen(k)]),
	"hDel, the last field takes the key": async (r, k) => (await r.hSet(k, { a: "1" }), [await r.hDel(k, ["a"]), await r.exists(k), await r.type(k)]),
	hKeys: async (r, k) => (await r.hSet(k, { a: "1", b: "2" }), (await r.hKeys(k)).sort()),
	"hKeys, missing key": (r, k) => r.hKeys(k),
	hLen: async (r, k) => (await r.hSet(k, { a: "1", b: "2", c: "3" }), r.hLen(k)),
	"hLen, missing key": (r, k) => r.hLen(k),
	hIncrBy: async (r, k) => [await r.hIncrBy(k, "n", 5), await r.hIncrBy(k, "n", -2), await r.hGet(k, "n")],
	"hIncrBy, by a decimal": async (r, k) => (await r.hSet(k, { n: "5" }), r.hIncrBy(k, "n", 1.5)),
	"hIncrBy, text": async (r, k) => (await r.hSet(k, { n: "abc" }), r.hIncrBy(k, "n", 1)),
	hSetNX: async (r, k) => [await r.hSetNX(k, "a", "1"), await r.hSetNX(k, "a", "2"), await r.hGet(k, "a")],
	"hScan, to the end": async (r, k) => (await r.hSet(k, fields(25)), scannedAll((cursor) => r.hScan(k, cursor))),
	"hScan, matching": async (r, k) => (await r.hSet(k, fields(25)), scannedAll((cursor) => r.hScan(k, cursor, "f1*"))),
	"hScan, missing key": (r, k) => r.hScan(k, 0),
	"hScan, first page of 25": async (r, k) => (await r.hSet(k, fields(25)), (await r.hScan(k, 0)).fieldValues.length),
	"hScan, 600 fields": async (r, k) => (await r.hSet(k, fields(600)), scannedCount((cursor) => r.hScan(k, cursor))),
	"hScan, 600 fields by the hundred": async (r, k) => (await r.hSet(k, fields(600)), scannedCount((cursor) => r.hScan(k, cursor, undefined, 100))),

	// Sorted sets
	"zAdd, counts new members": async (r, k) => [await r.zAdd(k, { member: "a", score: 1 }, { member: "b", score: 2 }), await r.zAdd(k, { member: "a", score: 5 }, { member: "c", score: 3 })],
	"zCard, zScore, zRank": async (r, k) => (
		await r.zAdd(k, { member: "a", score: 1 }, { member: "b", score: 2 }),
		[await r.zCard(k), await r.zScore(k, "b"), await r.zScore(k, "zz"), await r.zRank(k, "b"), await r.zRank(k, "zz")]
	),
	"zScore, missing key": (r, k) => r.zScore(k, "a"),
	"zRank, missing key": (r, k) => r.zRank(k, "a"),
	"zCard, missing key": (r, k) => r.zCard(k),
	"zRange, by rank": async (r, k) => (await r.zAdd(k, ...scored(6)), [names(await r.zRange(k, 0, -1)), names(await r.zRange(k, 1, 3)), names(await r.zRange(k, -2, -1))]),
	"zRange, its members": async (r, k) => (await r.zAdd(k, { member: "a", score: 1.5 }, { member: "b", score: -2 }), r.zRange(k, 0, -1)),
	"zRange, by rank reversed": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 0, 2, { reverse: true, by: "rank" }))),
	"zRange, by score": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 2, 4, { by: "score" }))),
	"zRange, by score reversed, low to high": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 2, 4, { by: "score", reverse: true }))),
	"zRange, by score reversed, high to low": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 4, 2, { by: "score", reverse: true }))),
	"zRange, by score with a limit": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 0, 5, { by: "score", limit: { offset: 1, count: 2 } }))),
	"zRange, by score to infinity": async (r, k) => (await r.zAdd(k, ...scored(4)), names(await r.zRange(k, "-inf", "+inf", { by: "score" }))),
	"zRange, by score exclusive": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, "(1", "(4", { by: "score" }))),
	"zRange, by lex": async (r, k) => (await r.zAdd(k, ...letters), names(await r.zRange(k, "[b", "[c", { by: "lex" }))),
	"zRange, by lex open": async (r, k) => (await r.zAdd(k, ...letters), names(await r.zRange(k, "-", "+", { by: "lex" }))),
	"zRange, by lex exclusive": async (r, k) => (await r.zAdd(k, ...letters), names(await r.zRange(k, "(a", "(d", { by: "lex" }))),
	"zRange, by lex reversed": async (r, k) => (await r.zAdd(k, ...letters), names(await r.zRange(k, "[b", "[d", { by: "lex", reverse: true }))),
	"zRange, by lex reversed, high to low": async (r, k) => (await r.zAdd(k, ...letters), names(await r.zRange(k, "[d", "[b", { by: "lex", reverse: true }))),
	"zRange, by score reversed with a limit": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 0, 5, { by: "score", reverse: true, limit: { offset: 1, count: 2 } }))),
	"zRange, by rank with a limit": async (r, k) => (await r.zAdd(k, ...scored(6)), names(await r.zRange(k, 0, -1, { by: "rank", limit: { offset: 1, count: 2 } }))),
	"zRange, ties go by name": async (r, k) => (await r.zAdd(k, ...["d", "b", "a", "c"].map((member) => ({ member, score: 1 }))), names(await r.zRange(k, 0, -1))),
	"zRange, missing key": (r, k) => r.zRange(k, 0, -1),
	zRem: async (r, k) => (await r.zAdd(k, { member: "a", score: 1 }, { member: "b", score: 2 }), [await r.zRem(k, ["a", "zz"]), await r.zCard(k)]),
	"zRem, the last member takes the key": async (r, k) => (await r.zAdd(k, { member: "a", score: 1 }), [await r.zRem(k, ["a"]), await r.exists(k)]),
	zIncrBy: async (r, k) => [await r.zIncrBy(k, "a", 2.5), await r.zIncrBy(k, "a", -1), await r.zScore(k, "a")],
	zRemRangeByRank: async (r, k) => (await r.zAdd(k, ...scored(6)), [await r.zRemRangeByRank(k, 0, 1), names(await r.zRange(k, 0, -1))]),
	zRemRangeByScore: async (r, k) => (await r.zAdd(k, ...scored(6)), [await r.zRemRangeByScore(k, 2, 3), names(await r.zRange(k, 0, -1))]),
	zRemRangeByLex: async (r, k) => (await r.zAdd(k, ...letters), [await r.zRemRangeByLex(k, "[b", "[c"), names(await r.zRange(k, 0, -1))]),
	"zScan, to the end": async (r, k) => (await r.zAdd(k, ...scored(25)), scannedAll((cursor) => r.zScan(k, cursor))),
	"zScan, matching": async (r, k) => (await r.zAdd(k, ...scored(25)), scannedAll((cursor) => r.zScan(k, cursor, "m2*"))),
	"zScan, first page of 25": async (r, k) => (await r.zAdd(k, ...scored(25)), (await r.zScan(k, 0)).members.length),
	"zScan, 600 members": async (r, k) => (await r.zAdd(k, ...scored(600)), scannedCount((cursor) => r.zScan(k, cursor))),

	// A key of another kind
	"get, on a hash": async (r, k) => (await r.hSet(k, { a: "1" }), r.get(k)),
	"hGet, on a string": async (r, k) => (await r.set(k, "a"), r.hGet(k, "a")),
	"zAdd, on a string": async (r, k) => (await r.set(k, "a"), r.zAdd(k, { member: "m", score: 1 })),
	"incrBy, on a hash": async (r, k) => (await r.hSet(k, { a: "1" }), r.incrBy(k, 1)),
	"hLen, on a string": async (r, k) => (await r.set(k, "a"), r.hLen(k)),

	// Transactions
	transaction: async (r, k) => {
		const tx = await r.watch(k)
		await tx.multi()
		await tx.set(k, "1")
		await tx.incrBy(k, 4)
		await tx.hSet(`${k}h`, { a: "1" })
		await tx.get(k)
		return [await ran(tx), await r.get(k), await r.hGet(`${k}h`, "a")]
	},
	"transaction, each kind of answer": async (r, k) => {
		await r.set(`${k}s`, "Hello World")
		await r.hSet(`${k}h`, { a: "1", b: "2" })
		await r.zAdd(`${k}z`, { member: "a", score: 1 }, { member: "b", score: 2 })
		const tx = await r.watch(`${k}s`)
		await tx.multi()
		await tx.get(`${k}s`)
		await tx.strLen(`${k}s`)
		await tx.getRange(`${k}s`, 0, 4)
		await tx.mGet([`${k}s`])
		await tx.mSet({ [`${k}m`]: "1" })
		await tx.type(`${k}h`)
		await tx.incrBy(`${k}n`, 3)
		await tx.expire(`${k}n`, 100)
		await tx.expireTime(`${k}s`)
		await tx.setRange(`${k}s`, 6, "Redis")
		await tx.hSet(`${k}h`, { c: "3" })
		await tx.hGet(`${k}h`, "a")
		await tx.hMGet(`${k}h`, ["a", "b"])
		await tx.hGetAll(`${k}h`)
		await tx.hKeys(`${k}h`)
		await tx.hLen(`${k}h`)
		await tx.hIncrBy(`${k}h`, "n", 2)
		await tx.hSetNX(`${k}h`, "a", "9")
		await tx.hDel(`${k}h`, ["b", "zz"])
		await tx.zAdd(`${k}z`, { member: "c", score: 3 })
		await tx.zCard(`${k}z`)
		await tx.zScore(`${k}z`, "b")
		await tx.zRank(`${k}z`, "b")
		await tx.zRange(`${k}z`, 0, -1)
		await tx.zIncrBy(`${k}z`, "a", 1.5)
		await tx.zRem(`${k}z`, ["b", "zz"])
		await tx.zRemRangeByRank(`${k}z`, 0, 0)
		await tx.del(`${k}s`, `${k}none`)
		return ran(tx)
	},
	// What Redis answers with nothing, one to a transaction, since on Reddit one of them is enough to sink it.
	"transaction, get of a missing key": (r, k) => alone(r, k, (tx) => tx.get(`${k}none`)),
	"transaction, hGet of a missing field": (r, k) => alone(r, k, (tx) => tx.hGet(`${k}h`, "zz")),
	"transaction, hGet of a missing key": (r, k) => alone(r, k, (tx) => tx.hGet(`${k}none`, "a")),
	"transaction, zScore of a missing member": (r, k) => alone(r, k, (tx) => tx.zScore(`${k}z`, "zz")),
	"transaction, zRank of a missing member": (r, k) => alone(r, k, (tx) => tx.zRank(`${k}z`, "zz")),
	"transaction, mGet with a missing key": (r, k) => alone(r, k, (tx) => tx.mGet([`${k}s`, `${k}none`])),
	"transaction, hMGet with a missing field": (r, k) => alone(r, k, (tx) => tx.hMGet(`${k}h`, ["a", "zz"])),
	"transaction, hGetAll of a missing key": (r, k) => alone(r, k, (tx) => tx.hGetAll(`${k}none`)),
	"transaction, hKeys of a missing key": (r, k) => alone(r, k, (tx) => tx.hKeys(`${k}none`)),
	"transaction, zRange of a missing key": (r, k) => alone(r, k, (tx) => tx.zRange(`${k}none`, 0, -1)),
	"transaction, type of a missing key": (r, k) => alone(r, k, (tx) => tx.type(`${k}none`)),
	"transaction, expireTime of a missing key": (r, k) => alone(r, k, (tx) => tx.expireTime(`${k}none`)),
	"transaction, hScan and zScan": (r, k) => alone(r, k, async (tx) => (await tx.hScan(`${k}h`, 0), tx.zScan(`${k}z`, 0))),
	"transaction, nothing in it": (r, k) => alone(r, k, async () => {}),
	"transaction, an empty answer inside": async (r, k) => {
		const tx = await r.watch(k)
		await tx.multi()
		await tx.set(`${k}before`, "ran")
		await tx.get(`${k}none`)
		await tx.set(`${k}after`, "ran")
		return [await ran(tx), await r.get(`${k}before`), await r.get(`${k}after`)]
	},
	"transaction, a watched key changed": async (r, k) => {
		const tx = await r.watch(k)
		await r.set(k, "theirs")
		await tx.multi()
		await tx.set(k, "mine")
		return [await ran(tx), await r.get(k)]
	},
	"transaction, another key changed": async (r, k) => {
		const tx = await r.watch(k)
		await r.set(`${k}other`, "theirs")
		await tx.multi()
		await tx.set(k, "mine")
		return [await ran(tx), await r.get(k)]
	},
	"transaction, unwatched before it ran": async (r, k) => {
		const tx = await r.watch(k)
		await r.set(k, "theirs")
		await tx.unwatch()
		await tx.multi()
		await tx.set(k, "mine")
		return [await ran(tx), await r.get(k)]
	},
	"transaction, discarded": async (r, k) => {
		const tx = await r.watch(k)
		await tx.multi()
		await tx.set(k, "1")
		await tx.discard()
		return r.get(k)
	},
	"transaction, a command fails inside": async (r, k) => {
		await r.set(k, "abc")
		const tx = await r.watch(`${k}w`)
		await tx.multi()
		await tx.set(`${k}before`, "ran")
		await tx.incrBy(k, 1)
		await tx.set(`${k}after`, "ran")
		return [await ran(tx), await r.get(`${k}before`), await r.get(`${k}after`)]
	},
	"transaction, a wrong kind of key inside": async (r, k) => {
		await r.hSet(k, { a: "1" })
		const tx = await r.watch(`${k}w`)
		await tx.multi()
		await tx.get(k)
		await tx.set(`${k}after`, "ran")
		return [await ran(tx), await r.get(`${k}after`)]
	},
	"transaction, nothing written until it runs": async (r, k) => {
		const tx = await r.watch(k)
		await tx.multi()
		await tx.set(k, "1")
		const before = await r.get(k)
		await ran(tx)
		return [before, await r.get(k)]
	},
	"transaction, run without multi": async (r, k) => ran(await r.watch(k)),
	"transaction, run twice": async (r, k) => {
		const tx = await r.watch(k)
		await tx.multi()
		await tx.set(k, "1")
		return [await ran(tx), await ran(tx)]
	},

	// The app's global keys
	"global keys are apart": async (r, k) => (await r.set(k, "here"), await r.global.set(k, "everywhere"), [await r.get(k), await r.global.get(k)]),

	// Bitfields
	"bitfield, set get incrBy": (r, k) => r.bitfield(k, "set", "u8", 0, 200, "get", "u8", 0, "incrBy", "u8", 0, 100),
	"bitfield, overflow sat": (r, k) => r.bitfield(k, "overflow", "sat", "incrBy", "u8", 0, 300, "incrBy", "i8", 8, -300, "set", "u4", 16, 99),
	"bitfield, overflow fail": (r, k) => r.bitfield(k, "set", "u8", 0, 250, "overflow", "fail", "incrBy", "u8", 0, 10, "get", "u8", 0, "set", "u4", 8, 99, "get", "u4", 8),
	"bitfield, overflow wraps unless told": (r, k) => r.bitfield(k, "set", "u4", 0, 99, "get", "u4", 0, "incrBy", "i8", 8, 127, "incrBy", "i8", 8, 1),
	"bitfield, signed": (r, k) => r.bitfield(k, "set", "i8", 0, -5, "get", "i8", 0, "get", "u8", 0),
	"bitfield, offsets counted in fields": (r, k) => r.bitfield(k, "set", "u4", "#1", 9, "get", "u8", 0, "get", "u4", "#1", "get", "u4", 4),
	"bitfield, a missing key reads as zeros": async (r, k) => [await r.bitfield(k, "get", "u16", 0), await r.exists(k)],
	"bitfield, kept between calls": async (r, k) => (await r.bitfield(k, "set", "u8", 0, 200), [await r.bitfield(k, "get", "u8", 0), await r.strLen(k), await r.getBuffer(k)]),
	"bitfield, read as text": async (r, k) => (await r.bitfield(k, "set", "u8", 0, 72, "set", "u8", 8, 105), r.get(k)),
	"bitfield, bytes that aren't text": async (r, k) => (await r.bitfield(k, "set", "u8", 0, 200), r.get(k)),
	"bitfield, bytes that aren't text, in mGet": async (r, k) => (await r.bitfield(k, "set", "u8", 0, 200), r.mGet([k])),
	"bitfield, bytes that aren't text, in getRange": async (r, k) => (await r.bitfield(k, "set", "u8", 0, 72, "set", "u8", 8, 200), [await r.getRange(k, 0, 0), await r.strLen(k)]),
	"bitfield, over text": async (r, k) => (await r.set(k, "AB"), [await r.bitfield(k, "get", "u8", 0, "set", "u8", 8, 67), await r.get(k)]),
	"bitfield, 64 bits": (r, k) => r.bitfield(k, "set", "i64", 0, -1, "get", "i64", 0, "get", "u32", 0, "get", "u8", 60),
	"bitfield, u64 is refused": (r, k) => r.bitfield(k, "get", "u64", 0),
	"bitfield, on a hash": async (r, k) => (await r.hSet(k, { a: "1" }), r.bitfield(k, "get", "u8", 0)),
	"bitfield, keeps the expiry": async (r, k) => (await r.set(k, "a", { expiration: new Date(Date.now() + 60_000) }), await r.bitfield(k, "set", "u8", 0, 66), [await r.get(k), clock(await r.expireTime(k), 60)]),
}

/** Six cases at a time, each on keys of its own. */
export const redis: Suite = { subject: (sdk) => sdk.redis, cases, atOnce: 6 }
