/**
 * The emulator's clock, which can be moved forward, so that what an app does a day or a week later can be seen now:
 * a cron task, a key that expires, a ban that runs out.
 *
 * Moving it shifts `Date` for the whole process, the app's server included, by putting a stand-in for `Date` in its
 * place the first time. Timers aren't shifted: a `setTimeout` in the app still takes as long as it says.
 */
const RealDate = Date;
let offset = 0;
let installed = false;
function install() {
    if (installed)
        return;
    installed = true;
    globalThis.Date = new Proxy(RealDate, {
        // `new Date()` is now. With anything given, it's the date that was asked for.
        construct: (target, args) => (args.length ? Reflect.construct(target, args) : new target(target.now() + offset)),
        apply: (target) => new target(target.now() + offset).toString(),
        get: (target, key, receiver) => (key === "now" ? () => target.now() + offset : Reflect.get(target, key, receiver)),
    });
}
export const clock = {
    /** How far ahead of the real time the emulator is, in milliseconds. */
    get offset() {
        return offset;
    },
    /** Moves the clock forward. It doesn't go back, short of `reset`. */
    advance(ms) {
        if (!(ms > 0))
            throw new Error("The clock only moves forward");
        install();
        offset += ms;
    },
    reset() {
        offset = 0;
    },
};
/**
 * The same shift for a page, as script to run before anything else in it: the page's `Date` follows the emulator's
 * clock, which it's told of when it loads and again whenever it moves.
 */
export const pageClockScript = `
	var emuOffset = 0
	try { emuOffset = Number(JSON.parse(window.name).emuClock) || 0 } catch (e) {}
	var RealDate = Date
	window.Date = new Proxy(RealDate, {
		construct: function (target, args) { return args.length ? Reflect.construct(target, args) : new target(target.now() + emuOffset) },
		apply: function (target) { return new target(target.now() + emuOffset).toString() },
		get: function (target, key, receiver) { return key === "now" ? function () { return target.now() + emuOffset } : Reflect.get(target, key, receiver) },
	})
	addEventListener("message", function (event) {
		if (event.data && event.data.type === "devvit-emu-clock") emuOffset = Number(event.data.offset) || 0
	})
`;
