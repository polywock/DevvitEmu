import { defineDevOptions } from "../src/dev.ts"

/** What's in General for whoever is working on the board: each kind of option there is, with a use for it. */
export const devOptions = defineDevOptions({
	outlines: { type: "boolean", label: "Outline boxes", helpText: "Draws a line around everything on the board, to see what's pushing what." },
	accent: {
		type: "select",
		label: "Accent",
		helpText: "The board's colour, over the subreddit's own.",
		options: [
			{ label: "Subreddit's", value: "" },
			{ label: "Orange", value: "#ff4500" },
			{ label: "Violet", value: "#7c3aed" },
			{ label: "Teal", value: "#0d9488" },
		],
	},
	catchName: { type: "string", label: "Pretend name", helpText: "Who the next pretend catch is.", defaultValue: "a_very_long_username" },
	pretendCatch: { type: "action", label: "Pretend catch", helpText: "Puts somebody at the top of the board's list, on the page alone. Nothing is kept." },
})

declare module "../src/dev.ts" {
	interface Register {
		devOptions: typeof devOptions
	}
}
