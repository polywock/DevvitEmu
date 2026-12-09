/**
 * The emulator's clock, which can be moved forward, so that what an app does a day or a week later can be seen now:
 * a cron task, a key that expires, a ban that runs out.
 *
 * Moving it shifts `Date` for the whole process, the app's server included, by putting a stand-in for `Date` in its
 * place the first time. Timers aren't shifted: a `setTimeout` in the app still takes as long as it says.
 */
export declare const clock: {
    /** How far ahead of the real time the emulator is, in milliseconds. */
    readonly offset: number;
    /** Moves the clock forward. It doesn't go back, short of `reset`. */
    advance(ms: number): void;
    reset(): void;
    /** Has it be `ms` ahead of the real time, as a copy of a platform that had got that far is. It may be behind. */
    set(ms: number): void;
    /**
     * Has it be `at` now, and go on from there, as taking up a snapshot does: it was that time when the snapshot was
     * saved, so what was due an hour after is still an hour off, however long ago that was. It may be behind the real
     * time.
     */
    resume(at: number): void;
};
/**
 * The same shift for a page, as script to run before anything else in it: the page's `Date` follows the emulator's
 * clock, which it's told of when it loads and again whenever it moves.
 */
declare const UNITS: {
    second: number;
    minute: number;
    hour: number;
    day: number;
    week: number;
    month: number;
    year: number;
};
type Unit = keyof typeof UNITS;
/** A moment: milliseconds, a `Date`, or how long ago it was, as `"3 days ago"`. */
export type When = number | Date | `${number} ${Unit | `${Unit}s`} ago` | "now";
/** A moment as milliseconds, by the emulator's clock. `what` names it in what's said when it can't be read. */
export declare function whenOf(value: When, what?: string): number;
export declare const pageClockScript = "\n\tvar emuOffset = 0\n\ttry { emuOffset = Number(JSON.parse(window.name).emuClock) || 0 } catch (e) {}\n\tvar RealDate = Date\n\tvar emuNow = function () { return RealDate.now() + emuOffset }\n\twindow.Date = new Proxy(RealDate, {\n\t\tconstruct: function (target, args, made) { return Reflect.construct(target, args.length ? args : [emuNow()], made) },\n\t\tapply: function () { return new RealDate(emuNow()).toString() },\n\t\tget: function (target, key, receiver) { return key === \"now\" ? emuNow : Reflect.get(target, key, receiver) },\n\t})\n\taddEventListener(\"message\", function (event) {\n\t\tif (event.data && event.data.type === \"devvit-emu-clock\") emuOffset = Number(event.data.offset) || 0\n\t})\n";
export {};
