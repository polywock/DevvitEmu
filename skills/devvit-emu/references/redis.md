# Redis, as Reddit answers it

Reddit's Redis is Valkey behind a service of Reddit's own, which changes some answers. Everything here was recorded
from an app on Reddit, in December 2026 with Devvit 0.15.6: 141 cases, to which the emulator's tests hold its Redis
word for word.

## Transactions

This is where Reddit is furthest from Redis, and where code written from Redis's documentation goes wrong.

**A transaction that lost throws.** When a watched key changed before `exec()`, Redis answers with nothing. Reddit
throws `2 UNKNOWN: redis: transaction failed`, which skips a retry that waits for an empty answer.

```ts
/** Runs a transaction. `undefined` means a watched key changed, and the whole thing should be tried again. */
async function committed(tx: { exec(): Promise<unknown[]> }): Promise<unknown[] | undefined> {
	try {
		return await tx.exec()
	} catch (error) {
		if (String(error).includes("transaction failed")) return undefined
		throw error
	}
}
```

**A command with nothing to answer sinks `exec()`.** A `get` or `hGet` of something that isn't there, or a `zScore`
or `zRank` of a missing member, makes `exec()` throw
`2 UNKNOWN: unable to transform result of command 2 of 3 in transaction: valkey nil message`. So does a command that
fails, like `incrBy` on text or a command on the wrong kind of key. Either way the other commands in the transaction
were carried out, the ones after it included. Nothing is rolled back.

**Don't read through a transaction.** Inside one, `hGetAll`, `hKeys`, `hScan`, `zScan`, `mSet` and `expire` all
answer `null`, and `mGet` and `hMGet` answer `""` for what's missing, where outside a transaction they answer `null`.
Read with the ordinary client after `watch()` and before `multi()`, and only write inside.

**The rest.** `exec()` without `multi()` answers `[]`. A second `exec()` throws
`5 NOT_FOUND: transaction not found`, as one that ran out of time does. Nothing queued is written until `exec()`. `unwatch()` lets a transaction run
though its key changed.

## Strings

- **`expireTime(key)` is how many seconds the key has left**, as Redis's `TTL` counts them, not the time it goes. `-1`
  for a key with no expiry, `-2` for a key that isn't there.
- **`set` with `xx` sets the key whether it was there or not.** `nx` does what it says.
- **`incrBy` and `hIncrBy` take whole numbers.** A decimal loses what's after the point: by 1.5 adds 1, by -1.5
  takes 1 away.
- **Bytes that aren't text can't be read as text.** After `bitfield` has left bytes that aren't UTF-8, `get` and
  `mGet` throw `13 INTERNAL: grpc: error while marshaling: string field contains invalid UTF-8`. `getBuffer` reads
  them.
- `strLen`, `getRange` and `setRange` count bytes, not characters. A plain `set` drops any expiry the key had.

## Sorted sets

- **A range by score is given low to high even with `reverse`.** `zRange(key, 2, 4, { by: "score", reverse: true })`
  answers from 4 down to 2. Given as 4 then 2, the way Redis takes it, it answers nothing.
- **A range by name ignores `reverse`.** `{ by: "lex", reverse: true }` answers in ascending order.
- `limit` goes only with `by: "score"` or `by: "lex"`. The SDK throws otherwise.
- Members with the same score come in order of name. The key goes when its last member does, as a hash's does.

## Scans

Reddit hands a small hash or sorted set over in one page, whatever `count` says, and pages a large one: 25 entries
came whole, 600 came in pages. The emulator always pages, `count` at a time and 10 by default, so that code which
never follows the cursor fails here before it has the data to fail there.

## Errors

What Redis refuses arrives worded as `2 UNKNOWN:` and Redis's message:

```
2 UNKNOWN: WRONGTYPE Operation against a key holding the wrong kind of value
2 UNKNOWN: value is not an integer or out of range
2 UNKNOWN: hash value is not an integer
2 UNKNOWN: no such key
```

## `bitfield`

Works as Redis's does: `get`, `set` and `incrBy` on fields up to `i64` and `u63`, offsets in bits or, with `#`, in
fields, and `overflow` of `wrap`, `sat` or `fail`. A write that `fail` refused answers `0`, where Redis answers
nothing. Reading a key that isn't there answers zeros and doesn't make it.

## `redis.global`

Reddit turns global keys on for very few apps. For the rest, `redis.global` throws
`9 FAILED_PRECONDITION: global redis is not supported on this app`, here too. An app that has them says so with
`granted: { globalRedis: true }`, and then the keys are shared by every subreddit the app is on.
