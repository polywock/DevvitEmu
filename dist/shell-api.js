// What passes between the emulator and its shell, the page in the browser, written down once. The emulator's side
// (shell.ts) and the page's (ui/src) both read their types from here, so a change to one that the other hasn't kept
// up with fails the check. Types only, and nothing imported, so the page's build takes none of the emulator with it.
export {};
