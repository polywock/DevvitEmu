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
};
/**
 * The same shift for a page, as script to run before anything else in it: the page's `Date` follows the emulator's
 * clock, which it's told of when it loads and again whenever it moves.
 */
export declare const pageClockScript = "\n\tvar emuOffset = 0\n\ttry { emuOffset = Number(JSON.parse(window.name).emuClock) || 0 } catch (e) {}\n\tvar RealDate = Date\n\twindow.Date = new Proxy(RealDate, {\n\t\tconstruct: function (target, args) { return args.length ? Reflect.construct(target, args) : new target(target.now() + emuOffset) },\n\t\tapply: function (target) { return new target(target.now() + emuOffset).toString() },\n\t\tget: function (target, key, receiver) { return key === \"now\" ? function () { return target.now() + emuOffset } : Reflect.get(target, key, receiver) },\n\t})\n\taddEventListener(\"message\", function (event) {\n\t\tif (event.data && event.data.type === \"devvit-emu-clock\") emuOffset = Number(event.data.offset) || 0\n\t})\n";
