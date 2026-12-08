import assert from "node:assert/strict"
import { test } from "node:test"
import { fromMarkdown, fromRichtext, inline } from "../src/rich.ts"

/**
 * What someone wrote, read into the shapes the shell draws: Markdown as Reddit reads it, and the rich text Devvit's
 * builder writes. This is the shell's reading of Reddit's page, so these hold it to itself and not to a record.
 */

test("Markdown: a line's end reads as a space, and a gap or two trailing spaces is what breaks it", () => {
	// The line's end is kept where it was, which a page shows as a space. A break made with a backslash says so,
	// since Reddit's page breaks there and the HTML it hands an app doesn't.
	assert.deepEqual(fromMarkdown("One\ntwo\n\nThree  \nfour\\\nfive"), [
		{ kind: "paragraph", children: ["One\ntwo"] },
		{ kind: "paragraph", children: ["Three", { kind: "break" }, "four", { kind: "break", written: "\\" }, "five"] },
	])
})

test("Markdown: what's written into a line", () => {
	assert.deepEqual(inline("**Bold**, *italic*, ~~gone~~, `code`, ^up and ^(up there)"), [
		{ kind: "bold", children: ["Bold"] },
		", ",
		{ kind: "italic", children: ["italic"] },
		", ",
		{ kind: "strike", children: ["gone"] },
		", ",
		{ kind: "code", text: "code" },
		", ",
		{ kind: "super", children: ["up"] },
		" and ",
		{ kind: "super", children: ["up there"] },
	])
	// One inside another, and marks that are only themselves.
	assert.deepEqual(inline("**bold and *both***, snake_case_name, 2 * 3 * 4, \\*not\\*"), [{ kind: "bold", children: ["bold and ", { kind: "italic", children: ["both"] }] }, ", snake_case_name, 2 * 3 * 4, *not*"])
	assert.deepEqual(inline(">!It was the butler!< &amp; &#x1F600;"), [{ kind: "spoiler", children: ["It was the butler"] }, " & 😀"])
})

test("Markdown: links, written out, bare, and to a subreddit or a person", () => {
	assert.deepEqual(inline("[Rules](/r/demo/wiki/rules) at https://example.com/a?b=1. See r/demo or u/alice, not a/b/c."), [
		{ kind: "link", href: "https://www.reddit.com/r/demo/wiki/rules", written: "/r/demo/wiki/rules", children: ["Rules"] },
		" at ",
		{ kind: "link", href: "https://example.com/a?b=1", children: ["https://example.com/a?b=1"] },
		". See ",
		{ kind: "link", href: "https://www.reddit.com/r/demo", written: "/r/demo", children: ["r/demo"] },
		" or ",
		{ kind: "link", href: "https://www.reddit.com/user/alice", written: "/u/alice", children: ["u/alice"] },
		", not a/b/c.",
	])
})

test("Markdown: headings, rules, quotes, lists, code and tables", () => {
	assert.deepEqual(fromMarkdown("# Score\n\n---\n\n> Quoted\n> twice\n\n* one\n* two\n  * under two\n\n1. first\n2. second"), [
		{ kind: "heading", level: 1, children: ["Score"] },
		{ kind: "rule" },
		{ kind: "quote", children: [{ kind: "paragraph", children: ["Quoted\ntwice"] }] },
		{
			kind: "list",
			ordered: false,
			items: [[{ kind: "paragraph", children: ["one"] }], [{ kind: "paragraph", children: ["two"] }, { kind: "list", ordered: false, items: [[{ kind: "paragraph", children: ["under two"] }]] }]],
		},
		{ kind: "list", ordered: true, items: [[{ kind: "paragraph", children: ["first"] }], [{ kind: "paragraph", children: ["second"] }]] },
	])
	assert.deepEqual(fromMarkdown("Before\n\n    let a = 1\n    **as typed**\n\n```\nfenced *too*\n```"), [
		{ kind: "paragraph", children: ["Before"] },
		{ kind: "code", text: "let a = 1\n**as typed**" },
		{ kind: "code", text: "fenced *too*", fenced: true },
	])
	assert.deepEqual(fromMarkdown("| Player | Score |\n|:--|--:|\n| alice | **12** |\n| bob | 9 |"), [
		{
			kind: "table",
			head: [["Player"], ["Score"]],
			rows: [
				[["alice"], [{ kind: "bold", children: ["12"] }]],
				[["bob"], ["9"]],
			],
			align: ["left", "right"],
		},
	])
})

test("Markdown: a score a game leaves under a comment, as it's commonly written", () => {
	// A rule, then small print, then rows of squares that each end in two spaces so they stay rows.
	assert.deepEqual(fromMarkdown("Fun one\n\n---\n\n^(Solved in 36 sec · Score: 4)\n\n⬛⬛🟧  \n🟧🟧🟧"), [
		{ kind: "paragraph", children: ["Fun one"] },
		{ kind: "rule" },
		{ kind: "paragraph", children: [{ kind: "super", children: ["Solved in 36 sec · Score: 4"] }] },
		{ kind: "paragraph", children: ["⬛⬛🟧", { kind: "break" }, "🟧🟧🟧"] },
	])
})

test("rich text: what Devvit's builder writes, with a picture standing by itself", () => {
	const document = {
		document: [
			{ e: "par", c: [{ e: "text", t: "Bold then plain", f: [[1, 0, 4]] }, { e: "br" }, { e: "link", t: "a link", u: "https://example.com" }, { e: "u/", t: "alice", l: true }] },
			{ e: "par", c: [{ e: "text", t: "Before" }, { e: "img", mediaUrl: "https://i.redd.it/emu0000000001.png", c: "My score" }, { e: "text", t: "after" }] },
			{ e: "video", mediaUrl: "https://i.redd.it/emu0000000002.mp4" },
			{ e: "gif", mediaUrl: "https://i.redd.it/emu0000000003.gif" },
			{ e: "h", l: 2, c: [{ e: "raw", t: "Heading" }] },
			{ e: "list", o: true, c: [{ e: "li", c: [{ e: "par", c: [{ e: "text", t: "one" }] }] }] },
			{ e: "code", c: [{ e: "raw", t: "a" }, { e: "raw", t: "b" }] },
			{ e: "table", h: [{ a: "C", c: [{ e: "text", t: "H" }] }], c: [[{ c: [{ e: "text", t: "cell" }] }]] },
			{ e: "hr" },
		],
	}
	const local = (url: string) => url.replace("https://i.redd.it/", "/__emu/media/")
	// As the SDK sends it, which is as text.
	assert.deepEqual(fromRichtext(JSON.stringify(document), local), [
		{ kind: "paragraph", children: [{ kind: "bold", children: ["Bold"] }, " then plain", { kind: "break" }, { kind: "link", href: "https://example.com", children: ["a link"] }, { kind: "link", href: "https://www.reddit.com/user/alice", children: ["u/alice"] }] },
		{ kind: "paragraph", children: ["Before"] },
		{ kind: "image", src: "/__emu/media/emu0000000001.png", caption: "My score" },
		{ kind: "paragraph", children: ["after"] },
		{ kind: "video", src: "/__emu/media/emu0000000002.mp4", caption: "" },
		{ kind: "image", src: "/__emu/media/emu0000000003.gif", caption: "" },
		{ kind: "heading", level: 2, children: ["Heading"] },
		{ kind: "list", ordered: true, items: [[{ kind: "paragraph", children: ["one"] }]] },
		{ kind: "code", text: "a\nb" },
		{ kind: "table", head: [["H"]], rows: [[["cell"]]], align: ["center"] },
		{ kind: "rule" },
	])
	// Stretches of text that overlap wear both.
	assert.deepEqual(fromRichtext({ document: [{ e: "par", c: [{ e: "text", t: "abcd", f: [[1, 0, 3], [2, 2, 2]] }] }] }), [
		{ kind: "paragraph", children: [{ kind: "bold", children: ["ab"] }, { kind: "italic", children: [{ kind: "bold", children: ["c"] }] }, { kind: "italic", children: ["d"] }] },
	])
})
