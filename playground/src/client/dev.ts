import { devOption, onDevAction, onDevOption } from "../../../src/dev.ts"

// The board's tools for whoever is working on it, turned on and off in the shell's General tab: see dev-options.ts.
// main.ts loads this only in development, so none of it is in a build.

const outline = (on = false) => document.documentElement.classList.toggle("dev-outlines", on)
outline(devOption("outlines"))
onDevOption("outlines", outline)

// Over `--accent`, which the board sets from the subreddit once it has loaded, so that either can come first.
const accent = (color = "") => (color ? document.body.style.setProperty("--accent", color) : document.body.style.removeProperty("--accent"))
accent(devOption("accent"))
onDevOption("accent", accent)

/** Has the board show a catch that never was, by whatever name the option has. */
export const pretend = (show: (name: string) => void) => onDevAction("pretendCatch", () => show(devOption("catchName") || "nobody"))
