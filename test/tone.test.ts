import assert from "node:assert/strict"
import { test } from "node:test"
import { subredditTones } from "../ui/src/lib/tone.ts"

/**
 * The colours the shell gives a subreddit's page, held to what Reddit's own page was sent for a subreddit set to
 * Base #4F46E5, Key #46D160 and Pinned #F5A623: its `--color-*` values, light and dark, for the page and for a
 * pinned post, each under the name the shell's stylesheet has for it.
 */
const colors = { baseColor: "#4F46E5", keyColor: "#46D160", pinnedColor: "#F5A623" }
const REDDIT = {
	dark: {
		"--bg": "#0a0644",
		"--sidebar": "#040229",
		"--surface": "#0a0645",
		"--surface-hover": "#120c5f",
		"--surface-2": "#191175",
		"--surface-2-hover": "#20178e",
		"--surface-2-selected": "#2f22bf",
		"--menu-bg": "#0e0953",
		"--menu-line": "#2f22bf",
		"--muted": "#8985f0",
		"--text": "#f3f2fd",
		"--body": "#bebdf7",
		"--link": "#3bb552",
		"--button-blue": "#185724",
		"--button-blue-hover": "#2a873b",
		"--pinned-bg": "#1c0f00",
		"--pinned-sidebar": "#0e0600",
		"--pinned-surface-hover": "#2b1901",
		"--pinned-surface-2": "#362102",
		"--pinned-surface-2-hover": "#432a03",
		"--pinned-surface-2-selected": "#5c3c06",
		"--pinned-muted": "#c48419",
		"--pinned-text": "#fef1e7",
		"--pinned-body": "#fdb457",
	},
	light: {
		"--bg": "#fafafe",
		"--sidebar": "#f4f4fd",
		"--surface": "#f3f2fd",
		"--surface-hover": "#eeeefc",
		"--surface-2": "#e7e6fc",
		"--surface-2-hover": "#e0dffb",
		"--surface-2-selected": "#d1d0f9",
		"--menu-bg": "#fafafe",
		"--menu-line": "#a29ff3",
		"--muted": "#5850e7",
		"--text": "#0c074b",
		"--body": "#251b9e",
		"--link": "#165322",
		"--button-blue": "#165322",
		"--button-blue-hover": "#0f3f18",
		"--pinned-bg": "#fef9f6",
		"--pinned-sidebar": "#fef3eb",
		"--pinned-surface-hover": "#feecde",
		"--pinned-surface-2": "#fee3ce",
		"--pinned-surface-2-hover": "#fddbbf",
		"--pinned-surface-2-selected": "#fdca9b",
		"--pinned-muted": "#8c5d0f",
		"--pinned-text": "#201200",
		"--pinned-body": "#4b3004",
	},
}

for (const theme of ["dark", "light"] as const) {
	test(`a subreddit's colours, in ${theme}, are what Reddit's page was sent`, () => {
		const made = subredditTones(colors, theme)
		assert.deepEqual(Object.fromEntries(Object.keys(REDDIT[theme]).map((name) => [name, made[name]])), REDDIT[theme])
	})
}

test("a subreddit with no colours has Reddit's own, and a pinned post with no colour of its own has Base", () => {
	assert.equal(subredditTones({ baseColor: "", keyColor: "", pinnedColor: "" }, "dark")["--bg"], "#0B1416")
	assert.equal(subredditTones({ baseColor: "", keyColor: "", pinnedColor: "" }, "light")["--button-blue"], "#0045AC")
	const unpinned = subredditTones({ ...colors, pinnedColor: "" }, "dark")
	assert.equal(unpinned["--pinned-bg"], unpinned["--bg"])
})
