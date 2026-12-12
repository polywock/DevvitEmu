/**
 * The emulator's clock, which can be moved forward, so that what an app does a day or a week later can be seen now:
 * a cron task, a key that expires, a ban that runs out.
 *
 * Moving it shifts `Date` for the whole process, the app's server included, by putting a stand-in for `Date` in its
 * place the first time. Timers aren't shifted: a `setTimeout` in the app still takes as long as it says.
 */

const RealDate = Date
let offset = 0
let installed: DateConstructor | undefined

/**
 * Whether something else's `Date` is in place of the real one, or of this one: Vitest's fake timers, or the like.
 * Moving this clock wouldn't move it, and putting this one over it would take it from whatever put it there.
 */
const replaced = () => globalThis.Date !== (installed ?? RealDate)

function install(): void {
	if (installed || replaced()) return
	// One function, so that `Date.now` is the same thing each time it's asked for.
	const now = () => RealDate.now() + offset
	installed = globalThis.Date = new Proxy(RealDate, {
		// `new Date()` is now. With anything given, it's the date that was asked for. Either way it's made as
		// whatever was asked to be made, which is a class of the app's own where it has one that extends `Date`.
		construct: (target, args: unknown[], made) => Reflect.construct(target, args.length ? args : [now()], made),
		apply: () => new RealDate(now()).toString(),
		get: (target, key, receiver) => (key === "now" ? now : Reflect.get(target, key, receiver)),
	})
}

export const clock = {
	/** How far ahead of the real time the emulator is, in milliseconds. */
	get offset(): number {
		return offset
	},
	/** Moves the clock forward. It doesn't go back, short of `reset`. */
	advance(ms: number): void {
		if (!(ms > 0)) throw new Error("The clock only moves forward")
		if (replaced())
			throw new Error(
				"Date has been replaced by something else here, as Vitest's fake timers replace it (vi.useFakeTimers), so the emulator's clock can't move it, and nothing would come due. Move the clock with the platform's advance alone, and leave Date out of the fake timers: vi.useFakeTimers({ toFake: [...] }) without \"Date\", or vi.useRealTimers() first.",
			)
		install()
		offset += ms
	},
	reset(): void {
		offset = 0
	},
	/** Has it be `ms` ahead of the real time, as a copy of a platform that had got that far is. It may be behind. */
	set(ms: number): void {
		if (ms !== 0) install()
		offset = ms
	},
	/**
	 * Has it be `at` now, and go on from there, as taking up a snapshot does: it was that time when the snapshot was
	 * saved, so what was due an hour after is still an hour off, however long ago that was. It may be behind the real
	 * time.
	 */
	resume(at: number): void {
		install()
		offset = at - RealDate.now()
	},
}

/**
 * The same shift for a page, as script to run before anything else in it: the page's `Date` follows the emulator's
 * clock, which it's told of when it loads and again whenever it moves.
 */
const UNITS = { second: 1_000, minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000, month: 30 * 86_400_000, year: 365 * 86_400_000 }
type Unit = keyof typeof UNITS

/** A moment: milliseconds, a `Date`, or how long ago it was, as `"3 days ago"`. */
export type When = number | Date | `${number} ${Unit | `${Unit}s`} ago` | "now"

/** A moment as milliseconds, by the emulator's clock. `what` names it in what's said when it can't be read. */
export function whenOf(value: When, what = "A time"): number {
	if (value instanceof Date) return value.getTime()
	if (typeof value === "number") {
		if (!Number.isFinite(value)) throw new Error(`${what} is a time in milliseconds, a Date or "3 days ago": not ${value}`)
		return value
	}
	if (value === "now") return Date.now()
	const ago = /^\s*(\d+(?:\.\d+)?)\s*(second|minute|hour|day|week|month|year)s?\s+ago\s*$/i.exec(String(value))
	if (!ago) throw new Error(`${what} is a time in milliseconds, a Date or how long ago, like "3 days ago" or "20 minutes ago": not ${JSON.stringify(value)}`)
	return Date.now() - Number(ago[1]) * UNITS[ago[2]!.toLowerCase() as Unit]
}

export const pageClockScript = `
	var emuOffset = 0
	try { emuOffset = Number(JSON.parse(window.name).emuClock) || 0 } catch (e) {}
	var RealDate = Date
	var emuNow = function () { return RealDate.now() + emuOffset }
	window.Date = new Proxy(RealDate, {
		construct: function (target, args, made) { return Reflect.construct(target, args.length ? args : [emuNow()], made) },
		apply: function () { return new RealDate(emuNow()).toString() },
		get: function (target, key, receiver) { return key === "now" ? emuNow : Reflect.get(target, key, receiver) },
	})
	addEventListener("message", function (event) {
		if (event.data && event.data.type === "devvit-emu-clock") emuOffset = Number(event.data.offset) || 0
	})
`
