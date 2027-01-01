// `devvit-emu/dev`: the page's side of the config's `devOptions`, which the shell's General tab shows. It runs in the
// app's page, so nothing here is Node's. The emulator leaves what answers it in the page, before the app's own script
// runs (`bootstrapScript` in emulator.ts). Anywhere else, on Reddit or in a test, there's no such thing, and every one
// of these does nothing.
/**
 * Types a project's `devOptions`, keeping their names and values, so that `Register` can have the page's calls held
 * to them.
 */
export const defineDevOptions = (options) => options;
const inPage = () => globalThis[Symbol.for("devvit-emu.dev")];
const nothing = () => { };
/** What one of the project's options is set to now. Nothing, anywhere but in the emulator. */
export function devOption(name) {
    return inPage()?.option(name);
}
/** Hears each time an option is changed, until what's given back is called. */
export function onDevOption(name, listen) {
    return inPage()?.onOption(name, listen) ?? nothing;
}
/**
 * Does something when an action's button is pressed, until what's given back is called. Everything listening for an
 * action does it, in every page there is, and while nothing is, its button can't be pressed.
 */
export function onDevAction(name, act) {
    return inPage()?.onAction(name, act) ?? nothing;
}
