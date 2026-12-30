import assert from "node:assert/strict"
import { createRequire } from "node:module"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { chromium, type Browser, type FrameLocator, type Locator, type Page } from "playwright-core"
import type { PostInfo } from "../src/config.ts"
import { clock } from "../src/clock.ts"
import { startEmulator, type Emulator } from "../src/emulator.ts"
import { choose, chromeToLaunch, pagesAre } from "./support.ts"

/**
 * The shell in a real browser, with the fixture app's page inside it: Devvit's own client script talking to the
 * shell as it talks to Reddit. Uses the Chrome that's installed (or another: see `chromeToLaunch`) and
 * is skipped where there isn't one, except in CI, where that's a failure.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

let browser: Browser | undefined
let skip: string | false = false
try {
	browser = await chromium.launch(chromeToLaunch())
} catch (error) {
	if (process.env.CI) throw error
	skip = `no browser to drive (${(error as Error).message.split("\n")[0]})`
}

let emulator: Emulator
let page: Page
let post: PostInfo
const problems: string[] = []

before(async () => {
	if (!browser) return
	emulator = await startEmulator({ root: path.join(here, "fixtures/app"), open: false, port: 5898, configFile: path.join(here, "fixtures/app.config.ts") })
	await emulator.ready
	// An id of its own, so that /?post=counter opens it.
	post = emulator.emu.createPost({ title: "A counter", postData: { kind: "counter" }, id: "counter" })
	page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
	page.on("pageerror", (error) => problems.push(String(error)))
	page.on("console", (message) => message.type() === "error" && problems.push(message.text()))
})
after(async () => {
	await browser?.close()
	await emulator?.close()
})

/** Waits until `locator` shows `text`, which is how every check here is made: the shell and the pages are both live. */
const sees = (locator: Locator, text: string | RegExp) => locator.filter({ hasText: text }).first().waitFor({ timeout: 8000 })
/** Opens General, where the subreddit, who's viewing and the clock are, if another panel is showing. */
const general = async (on: Page = page) => {
	const tab = on.getByRole("tab", { name: "General" })
	if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click()
}
/** Views the page as someone, chosen in General: in the shell, which is opened first where the tab isn't on it yet. */
const viewAs = async (on: Page, id: string) => {
	if (!on.url().startsWith(emulator.url)) await on.goto(emulator.url)
	await choose(on, "#viewer", id)
}
const gone = (locator: Locator) => locator.first().waitFor({ state: "detached", timeout: 8000 })
/** Waits until `locator` shows nothing at all, as a page loaded afresh does where the last one had something. */
const empty = async (locator: Locator) => {
	for (let tries = 0; tries < 80; tries++) {
		if ((await locator.innerText().catch(() => "not there yet")) === "") return
		await new Promise((resolve) => setTimeout(resolve, 100))
	}
	assert.equal(await locator.innerText(), "")
}
/** Checks until `check` passes, for what takes a moment to settle: a smooth scroll, a page told its new size. */
const settles = async (check: () => Promise<void>) => {
	for (let tries = 0; ; tries++) {
		try {
			return await check()
		} catch (error) {
			if (tries >= 40) throw error
		}
		await new Promise((resolve) => setTimeout(resolve, 100))
	}
}
const inline = (): FrameLocator => page.frameLocator('.post iframe[title="Post"]')
const expanded = (): FrameLocator => page.frameLocator(".expanded iframe")
const openPost = () => page.goto(`${emulator.url}/?post=counter`)

test("a post's page runs in the shell with Devvit's context, as whoever is viewing", { skip }, async () => {
	await openPost()
	await sees(inline().locator("#who"), `mod_one on ${post.id} in r/emu_test`)
	await sees(inline().locator("#mode"), "inline")
	await sees(inline().locator("#count"), "0")

	// The page's own fetch reaches the app's server as this viewer, on this post.
	await inline().locator("#count-up").click()
	await sees(inline().locator("#count"), "1")

	await viewAs(page, "t2_player_two")
	await sees(inline().locator("#who"), `player_two on ${post.id}`)
	await sees(inline().locator("#count"), "1")
	await viewAs(page, "none")
	await sees(inline().locator("#who"), "logged out on")
	await viewAs(page, "t2_mod_one")
	await sees(inline().locator("#who"), "mod_one on")
})

test("a post's address opens it expanded at a size, or its page alone, and as whoever it names", { skip }, async () => {
	// Fullscreen, as player_two, with the post under it.
	await page.goto(`${emulator.url}${post.permalink}?expanded=fullscreen&user=player_two`)
	await sees(expanded().locator("#mode"), "expanded")
	await sees(expanded().locator("#who"), `player_two on ${post.id}`)
	assert.equal(await page.locator(".expanded").getAttribute("data-device"), "fullscreen")
	await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
	await sees(inline().locator("#who"), `player_two on ${post.id}`)

	// The page alone: nothing of Reddit around it, and the shell still answering it.
	await page.goto(`${emulator.url}${post.permalink}?expanded=isolated&user=t2_mod_one`)
	const alone = page.frameLocator(".isolated iframe")
	await sees(alone.locator("#who"), `mod_one on ${post.id}`)
	await sees(alone.locator("#mode"), "expanded")
	assert.equal(await page.locator(".post, #dock").count(), 0)
	await alone.locator("#toast").click()
	await sees(page.locator("[data-sonner-toast]"), /./)

	// Without either, inline, as whoever this tab viewed as.
	await page.goto(`${emulator.url}${post.permalink}`)
	await sees(inline().locator("#mode"), "inline")
	assert.equal(await page.locator(".expanded").count(), 0)

	// The shorter addresses Reddit has, with no title, or no subreddit either, and the shell's `?post=`: each opens
	// the post, and what it asked for goes on with it.
	const id = post.id.slice(3)
	for (const [address, device] of [
		[`/r/emu_test/comments/${id}?expanded=desktop`, "desktop"],
		[`/comments/${id}?expanded=mobile&user=player_two`, "mobile"],
		[`/?post=${id}&expanded=fullscreen`, "fullscreen"],
	] as const) {
		await page.goto(`${emulator.url}${address}`)
		await sees(expanded().locator("#mode"), "expanded")
		assert.equal(await page.locator(".expanded").getAttribute("data-device"), device, address)
		if (address.includes("player_two")) await sees(expanded().locator("#who"), `player_two on ${post.id}`)
		// A post found by its id alone goes to the address it has, still asking for the same.
		if (!address.startsWith("/r/")) assert.match(page.url(), new RegExp(`${post.permalink}\\?.*expanded=${device}`), address)
	}
	await page.goto(`${emulator.url}/comments/${id}?expanded=isolated`)
	await sees(page.frameLocator(".isolated iframe").locator("#mode"), "expanded")

	// On the post's own page the address keeps up with the view, to be kept and opened the same way again: the size
	// it's at, and nothing once it's closed.
	const says = () => new URL(page.url()).searchParams.get("expanded")
	await page.goto(`${emulator.url}${post.permalink}?expanded=mobile`)
	await sees(expanded().locator("#mode"), "expanded")
	await page.selectOption('.expanded select[aria-label="Size"]', { label: "Fullscreen" })
	await page.waitForURL((url) => url.searchParams.get("expanded") === "fullscreen")
	await page.selectOption('.expanded select[aria-label="Size"]', { label: "Desktop" })
	await page.waitForURL((url) => url.searchParams.get("expanded") === "desktop")
	await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
	await gone(page.locator(".expanded"))
	assert.equal(says(), null)
	assert.equal(new URL(page.url()).pathname, post.permalink)
	// A size chosen is remembered for the tab, so the phone's, as the tests after this one expect.
	await page.goto(`${emulator.url}${post.permalink}?expanded=desktop`)
	await page.selectOption('.expanded select[aria-label="Size"]', { label: "Mobile" })
	await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
	await gone(page.locator(".expanded"))
})

test("expanded mode opens at Reddit's size, and closes from either side", { skip }, async () => {
	await openPost()
	await inline().locator("#clock").click()
	const now = await inline().locator("#now").innerText()
	assert.notEqual(now, "")
	await inline().locator("#expand").click()
	await sees(expanded().locator("#mode"), "expanded")
	// What the page held in memory came with it.
	assert.equal(await expanded().locator("#now").innerText(), now)
	await sees(expanded().locator("#who"), `mod_one on ${post.id}`)
	await sees(page.locator(".expanded-size"), /375\D+596/)
	const frame = await page.locator(".expanded iframe").boundingBox()
	assert.deepEqual([Math.round(frame!.width), Math.round(frame!.height)], [375, 596])

	// Fullscreen is the whole window under the bar, and the window has nothing of its own to scroll: a scrollbar
	// there would lie over the page's edge.
	await page.selectOption('.expanded select[aria-label="Size"]', { label: "Fullscreen" })
	const whole = await page.locator("html").evaluate((root) => ({ width: root.clientWidth, height: root.clientHeight, scrolls: root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth }))
	await sees(page.locator(".expanded-size"), new RegExp(`${whole.width}\\D+${whole.height - 48}`))
	const filling = await page.locator(".expanded iframe").boundingBox()
	assert.deepEqual([filling!.x, filling!.y, filling!.width, filling!.height], [0, 48, whole.width, whole.height - 48])
	assert.equal(whole.scrolls, false, "the shell's window scrolls, which only the stage and the dock should")

	await page.selectOption('.expanded select[aria-label="Size"]', { label: "Desktop" })
	await sees(page.locator(".expanded-size"), /724\D+496/)

	// The page asks to leave. On Reddit's site it's the same page all along, with everything it held: it was told
	// its view had changed, and now it's told again.
	await expanded().locator("#collapse").click()
	await gone(page.locator(".expanded"))
	await sees(inline().locator("#mode"), "inline")
	assert.equal(await inline().locator("#now").innerText(), now)
	// And the shell's own close button does the same.
	await inline().locator("#expand-plain").click()
	await sees(expanded().locator("#mode"), "expanded")
	await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
	await gone(page.locator(".expanded"))
	await sees(inline().locator("#mode"), "inline")
	assert.equal(await inline().locator("#now").innerText(), now)

	// The same page with a query on it is another address, which Reddit loads as a page of its own, query and all,
	// and the page that was showing stays where it was.
	const showing = await page.locator('.post iframe[title="Post"]').elementHandle()
	await inline().locator("#expand-query").click()
	await sees(expanded().locator("#query"), "query")
	assert.equal(await expanded().locator("#now").innerText(), "")
	assert.equal(await inline().locator("#query").innerText(), "")
	await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
	await gone(page.locator(".expanded"))
	// Brought back as it was: the same frame. A page loaded again takes its place once its address is made, which
	// is a moment after the view closes, so give that moment before looking.
	await page.waitForTimeout(500)
	assert.equal(await showing!.evaluate((frame) => frame.isConnected), true, "the page that was showing was loaded again")
	assert.equal(await inline().locator("#now").innerText(), now)

	// A kept page that loads again where it is, as a dev server has it do after a change, starts in the view it's
	// in, and the next one it's moved to is the one it loads in after that.
	await inline().locator("#expand-plain").click()
	await sees(expanded().locator("#mode"), "expanded")
	await expanded().locator("body").evaluate((body) => body.ownerDocument.defaultView!.location.reload())
	await empty(expanded().locator("#now"))
	await page.waitForTimeout(2000)
	await sees(expanded().locator("#mode"), "expanded")
	await expanded().locator("#collapse").click()
	await gone(page.locator(".expanded"))
	await sees(inline().locator("#mode"), "inline")
	await inline().locator("body").evaluate((body) => body.ownerDocument.defaultView!.location.reload())
	await empty(inline().locator("#now"))
	await sees(inline().locator("#mode"), "inline")
})

test("with pages fresh, as on Android, every move loads the page again, with an empty sessionStorage", { skip }, async () => {
	await openPost()
	await pagesAre(page, "fresh")
	try {
		// Loaded again, so that the page is one of that way's from the start.
		await openPost()
		await inline().locator("#clock").click()
		assert.notEqual(await inline().locator("#now").innerText(), "")

		// With no entry named, the expanded view opens with nothing in it, and the shell says why.
		await page.getByRole("tab", { name: "Activity" }).click()
		await inline().locator("#expand-plain").click()
		await page.locator(".expanded .frame-blank").waitFor({ timeout: 8000 })
		await sees(page.getByRole("tabpanel").locator("summary"), /requestExpandedMode with no entry\. Reddit's app on Android opens the expanded view on a blank page/)
		assert.equal(await page.locator(".expanded iframe").count(), 0)
		// The inline page is loaded afresh on the way back from that too.
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
		await empty(inline().locator("#now"))
		await sees(inline().locator("#mode"), "inline")

		// With one, the expanded view is another loading of the page: nothing in memory, nothing in sessionStorage.
		await inline().locator("#clock").click()
		await inline().locator("#mark").click()
		await inline().locator("#expand").click()
		await sees(expanded().locator("#mode"), "expanded")
		await sees(expanded().locator("#session"), "nothing")
		assert.equal(await expanded().locator("#now").innerText(), "")
		await expanded().locator("#mark").click()

		// And so is the inline page on the way back.
		await expanded().locator("#collapse").click()
		await gone(page.locator(".expanded"))
		await empty(inline().locator("#now"))
		await sees(inline().locator("#mode"), "inline")
		await sees(inline().locator("#session"), "nothing")
	} finally {
		await pagesAre(page, "kept")
	}
})

test("with pages stacked, as on an iPhone, a new page goes on top and the one beneath comes back as it was", { skip }, async () => {
	await page.goto(emulator.url)
	await pagesAre(page, "stacked")
	const inFeed = () => page.frameLocator(`.view:not([hidden]) .post[data-id="${post.id}"] iframe[title="Post"]`)
	try {
		await page.goto(emulator.url)
		// In the feed.
		await inFeed().locator("#clock").click()
		await inFeed().locator("#mark").click()
		const inTheFeed = await inFeed().locator("#now").innerText()
		assert.notEqual(inTheFeed, "")

		// On to the post: a new page over the feed's, with nothing in memory and a sessionStorage of its own.
		await page.click(`.view:not([hidden]) .post[data-id="${post.id}"] .post-title`)
		await sees(inFeed().locator("#session"), "nothing")
		assert.equal(await inFeed().locator("#now").innerText(), "")
		await inFeed().locator("#clock").click()
		const onThePost = await inFeed().locator("#now").innerText()

		// With no entry named, nothing happens, and the shell says why.
		await page.getByRole("tab", { name: "Activity" }).click()
		await inFeed().locator("#expand-plain").click()
		await sees(page.getByRole("tabpanel").locator("summary"), /requestExpandedMode with no entry\. Reddit's app on an iPhone does nothing with that/)
		assert.equal(await page.locator(".expanded").count(), 0)

		// On into the expanded view: another new page, over the post's, which waits as it was and is told the view
		// is expanded.
		await inFeed().locator("#expand").click()
		await sees(expanded().locator("#mode"), "expanded")
		await sees(expanded().locator("#session"), "nothing")
		assert.equal(await expanded().locator("#now").innerText(), "")
		await sees(inFeed().locator("#mode"), "expanded")
		assert.equal(await inFeed().locator("#now").innerText(), onThePost)
		const focused = Number(await inFeed().locator("#focused").innerText())

		// Back: the post's page as it was left, told it's inline again and given focus.
		await expanded().locator("#collapse").click()
		await gone(page.locator(".expanded"))
		await sees(inFeed().locator("#mode"), "inline")
		assert.equal(await inFeed().locator("#now").innerText(), onThePost)
		await sees(inFeed().locator("#focused"), String(focused + 1))

		// And back again: the feed's page as it was left, three pages deep and two moves ago.
		await page.click(".view:not([hidden]) .back")
		await sees(inFeed().locator("#now"), inTheFeed)
		assert.equal(await page.locator(".view").count(), 1)

		// The post again is a new page again: what was on top went when it was left.
		await page.click(`.view:not([hidden]) .post[data-id="${post.id}"] .post-title`)
		await empty(inFeed().locator("#now"))
		await page.goBack()
		await sees(inFeed().locator("#now"), inTheFeed)
	} finally {
		await pagesAre(page, "kept")
	}
})

test("toasts, forms and links are the shell's to show", { skip }, async () => {
	await openPost()
	await inline().locator("#toast").click()
	await sees(page.locator("[data-sonner-toast]"), "Hello from the page")

	await inline().locator("#form").click()
	await sees(page.getByRole("dialog").getByRole("heading"), "A question")
	await page.fill('form [name="answer"]', "42")
	await page.click('form button[type="submit"]')
	await sees(inline().locator("#answer"), "Answered: 42")

	await inline().locator("#form").click()
	await sees(page.getByRole("dialog").getByRole("heading"), "A question")
	await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
	await sees(inline().locator("#answer"), "Cancelled")

	// A link to Reddit stays in the shell when it's one the shell has.
	await inline().locator("#visit").click()
	await page.waitForURL(`${emulator.url}/`)
	await sees(page.locator(".post"), "A counter")
})

test("a link into the app carries what it was given and opens the post as it asks, and one out of Reddit is asked about first", { skip }, async () => {
	await openPost()
	await sees(inline().locator("#shared"), "nothing")
	// The share sheet makes a link that opens the post, with what the app gave it for the page there to read.
	await inline().locator("#share").click()
	const copied = page.locator("[data-sonner-toast]").filter({ hasText: "Copied link!" })
	await copied.getByRole("button", { name: "Open it" }).click()
	await page.waitForURL(/devvitshare=/)
	await sees(inline().locator("#shared"), "level-7")
	// navigateToPost can ask for the post expanded, under a title of its own, where the page's Devvit has it.
	if (await inline().locator("#deep").isEnabled()) {
		await inline().locator("#deep").click()
		await sees(page.locator(".expanded-title"), "Today's puzzle")
		await sees(expanded().locator("#mode"), "expanded")
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
	}
	// Reddit asks before a link takes somebody off Reddit, as this app hasn't said it may skip that.
	await inline().locator("#leave").click()
	await sees(page.getByRole("dialog").getByRole("heading"), "You're leaving Reddit")
	await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
	await gone(page.getByRole("dialog"))
})

test("a card in the feed opens its post from anywhere on it, but what does something of its own", { skip }, async () => {
	const text = emulator.emu.createPost({ title: "Somewhere to click", text: "Anywhere on this card.", author: "player_two" })
	await page.goto(`${emulator.url}/`)
	const card = page.locator(".post", { hasText: "Somewhere to click" })
	// Its buttons are their own: a vote stays in the feed.
	await card.getByRole("button", { name: "Upvote" }).click()
	assert.equal(new URL(page.url()).pathname, "/")
	// Its text, its line of who wrote it, its empty space: the post.
	await card.locator(".post-body").click()
	await page.waitForURL(new RegExp(`/comments/${text.id.slice(3)}/`))
	await page.goBack()
	await page.locator(".post", { hasText: "Somewhere to click" }).locator(".post-footer").click({ position: { x: 420, y: 10 } })
	await page.waitForURL(new RegExp(`/comments/${text.id.slice(3)}/`))
	// Gone again, so the feed is as the tests after this one expect it.
	await emulator.emu.as("player_two").delete(text)
	await page.goto(`${emulator.url}/`)
})

test("the notes the app keeps about someone are marked beside their name, for a moderator, and open there", { skip }, async () => {
	const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)
	await emulator.emu.as().run(() => sdk.reddit.addModNote({ subreddit: "emu_test", user: "player_two", note: "Answers everyone's questions", label: "HELPFUL_USER" }))
	const written = emulator.emu.createPost({ title: "Noted", text: "By somebody with a note.", author: "player_two" })
	try {
		await viewAs(page, "t2_mod_one")
		await page.goto(`${emulator.url}/`)
		const mark = page.locator(".post", { hasText: "Noted" }).getByRole("button", { name: "Mod notes about u/player_two" })
		await mark.click()
		await sees(page.locator(".note-card"), "Helpful")
		await sees(page.locator(".note-card"), "Answers everyone's questions")
		await page.keyboard.press("Escape")
		// Nobody else sees that there are any.
		await viewAs(page, "t2_player_two")
		await page.goto(`${emulator.url}/`)
		await page.locator(".post", { hasText: "Noted" }).waitFor()
		assert.equal(await page.getByRole("button", { name: "Mod notes about u/player_two" }).count(), 0)
	} finally {
		await emulator.emu.as("player_two").delete(written)
		await viewAs(page, "t2_mod_one")
	}
})

test("comments and menu items work from the shell", { skip }, async () => {
	await openPost()
	await page.getByLabel("Comment", { exact: true }).fill("First!")
	await page.getByRole("button", { name: "Comment", exact: true }).click()
	await sees(page.locator(".comment-body"), "First!")
	assert.equal(emulator.emu.posts().length, 1)

	// The app's menu items for the subreddit are behind the dots beside its name, as on Reddit.
	await page.goto(`${emulator.url}/`)
	await page.getByRole("button", { name: "Subreddit options" }).click()
	await page.getByRole("menuitem", { name: "Make a counter" }).click()
	// The menu's endpoint answers with the post it made, and the shell goes there.
	await page.waitForURL(/a_counter_from_the_menu/)
	await sees(page.locator(".post"), "A counter from the menu")
	assert.equal(emulator.emu.posts().length, 2)
})

test("reporting and moderating from the shell", { skip }, async () => {
	await openPost()
	await page.getByLabel("Comment", { exact: true }).fill("Buy my course")
	await page.getByRole("button", { name: "Comment", exact: true }).click()
	const comment = page.locator(".comment", { hasText: "Buy my course" })
	await sees(comment, "Buy my course")

	// Anyone signed in can report, and says why, from the reasons Reddit offers. Nothing is sent until one is chosen.
	await viewAs(page, "t2_player_two")
	await comment.getByRole("button", { name: "More actions" }).click()
	await page.getByRole("menuitem", { name: "Report" }).click()
	const reporting = page.getByRole("dialog")
	await sees(reporting.getByRole("heading"), "Submit a report")
	assert.equal(await reporting.getByRole("button", { name: "Submit" }).isDisabled(), true)
	await reporting.getByRole("button", { name: "Spam", exact: true }).click()
	await reporting.getByRole("button", { name: "Submit" }).click()
	await gone(reporting)
	// The subreddit's own rules are a reason too, and which rule is whatever's written.
	await comment.getByRole("button", { name: "More actions" }).click()
	await page.getByRole("menuitem", { name: "Report" }).click()
	await reporting.getByRole("button", { name: "Breaks r/emu_test rules" }).click()
	await reporting.getByLabel("Which rule").fill("No selling")
	await reporting.getByRole("button", { name: "Submit" }).click()
	await gone(reporting)
	// Only a moderator sees what it was reported for, each reason on its own under the name.
	await viewAs(page, "t2_mod_one")
	await sees(comment.locator(".flag"), "Spam")
	await sees(comment.locator(".flag"), "No selling")
	const told = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { comments: { body: string; reports: string[] }[] }
	assert.deepEqual(told.comments.find((one) => one.body === "Buy my course")?.reports, ["Spam", "No selling"])
	// A moderator's report is a moderator's, and counts once however often they make it, as the app's did on Reddit.
	for (let time = 0; time < 2; time++) {
		await comment.getByRole("button", { name: "More actions" }).click()
		await page.getByRole("menuitem", { name: "Report" }).click()
		await reporting.getByRole("button", { name: "Spam", exact: true }).click()
		await reporting.getByRole("button", { name: "Submit" }).click()
		await gone(reporting)
	}
	// With their own name on it, once.
	await comment.locator(".flag", { has: page.locator(".avatar") }).first().waitFor({ timeout: 8000 })
	assert.equal(await comment.locator(".flag", { has: page.locator(".avatar") }).count(), 1)

	// A moderator removes it, with the cross beside the comment. They still see it, with who removed it and a way to
	// say why, as Reddit shows them; everyone else sees that something was there.
	await comment.getByRole("button", { name: "Remove", exact: true }).click()
	await comment.getByLabel("Removed by u/mod_one").waitFor({ timeout: 8000 })
	await comment.getByRole("button", { name: "Add removal reason" }).waitFor()
	await sees(comment.locator(".comment-body"), "Buy my course")
	await viewAs(page, "t2_player_two")
	await sees(page.locator(".comment-body"), "[removed]")
	assert.equal(await page.locator(".comment .chip").count(), 0)

	// The same for the post: gone for a player, still there for a moderator to put back.
	await viewAs(page, "t2_mod_one")
	await page.goto(`${emulator.url}/`)
	const menuPost = page.locator(".post", { hasText: "A counter from the menu" })
	await menuPost.getByRole("button", { name: "Remove", exact: true }).click()
	await menuPost.getByRole("button", { name: "Add removal reason" }).waitFor({ timeout: 8000 })
	await viewAs(page, "t2_player_two")
	await gone(page.locator(".post", { hasText: "A counter from the menu" }))
	await viewAs(page, "t2_mod_one")
	// Putting it back is behind the shield, once it's removed, as on Reddit.
	await menuPost.getByRole("button", { name: "Moderator actions" }).click()
	await page.getByRole("menuitem", { name: "Approve" }).click()
	await gone(menuPost.getByRole("button", { name: "Add removal reason" }))
	// Approved, it says who approved it and when, where the buttons were, and taking it down again is behind the shield.
	await menuPost.getByLabel("Approved by u/mod_one").waitFor({ timeout: 8000 })
	await sees(menuPost.locator(".decided-said"), "Approved just now")
	assert.equal(await menuPost.getByRole("button", { name: "Approve", exact: true }).count(), 0)
	await menuPost.getByRole("button", { name: "Moderator actions" }).click()
	await page.getByRole("menuitem", { name: "Remove", exact: true }).waitFor()
	await page.keyboard.press("Escape")
})

test("a post's menus: its own, a moderator's, its author's and the subreddit's", { skip }, async () => {
	await viewAs(page, "t2_mod_one")
	await page.goto(`${emulator.url}/`)
	const post = page.locator(".post", { hasText: "A counter from the menu" })
	// What a menu that's just been opened has in it, by each item's first line.
	const items = async () => {
		await page.getByRole("menuitem").first().waitFor()
		return (await page.getByRole("menuitem").allInnerTexts()).map((text) => text.split("\n")[0])
	}

	// Behind the dots: what's done with the page, and what anyone can do to a post.
	await post.getByRole("button", { name: "Post options" }).click()
	assert.deepEqual(await items(), ["Reload this post", "Open expanded", "Open in a new tab", "See post data", "Report", "Delete as u/emu-fixture"])
	await page.getByRole("menuitem", { name: "See post data" }).click()
	await sees(page.getByRole("dialog").locator(".json-key"), '"kind"')
	await sees(page.getByRole("dialog").locator(".json-string"), '"counter"')
	await page.keyboard.press("Escape")

	// Under it: its comments, and for a moderator who approved it, as the test before did, that they did, and the rest
	// behind the shield, removing it first.
	assert.equal(await post.locator(".post-footer a.pill").getAttribute("href"), await post.locator(".post-title").getAttribute("href"))
	await post.getByRole("button", { name: "Moderator actions" }).click()
	assert.deepEqual(await items(), ["Remove", "Mark as Spam", "Add to highlights", "Lock comments", "Add NSFW tag", "Add spoiler tag", "Change post flair", "Hold with AutoModerator"])
	// A menu opens by the button that opened it, tooltip or no: one that lost its button would open in a corner.
	const beside = async (opener: Locator) => {
		// The newest, where one that's just been closed is still on its way out.
		const [button, menu] = [(await opener.boundingBox())!, (await page.getByRole("menu").last().boundingBox())!]
		return Math.abs(menu.y - (button.y + button.height)) < 40 || Math.abs(menu.y + menu.height - button.y) < 40
	}
	assert.equal(await beside(post.getByRole("button", { name: "Moderator actions" })), true)
	await page.keyboard.press("Escape")
	await gone(page.getByRole("menuitem"))
	await page.getByRole("button", { name: "Add a panel" }).click()
	await items()
	assert.equal(await beside(page.getByRole("button", { name: "Add a panel" })), true)
	await page.keyboard.press("Escape")
	await gone(page.getByRole("menuitem"))
	await post.getByRole("button", { name: "Moderator actions" }).click()
	await items()
	await page.getByRole("menuitem", { name: "Lock comments" }).click()
	await post.locator('.post-meta [aria-label="Locked"]').waitFor()
	// Highlighting is Reddit's word for stickying a post, which puts it at the top, and is marked on the post.
	await post.getByRole("button", { name: "Moderator actions" }).click()
	await page.getByRole("menuitem", { name: "Add to highlights" }).click()
	await post.locator('.post-meta [aria-label="Highlighted"]').waitFor()
	assert.equal(emulator.emu.posts().find((one) => one.title === "A counter from the menu")?.stickied, true)
	await post.getByRole("button", { name: "Moderator actions" }).click()
	await page.getByRole("menuitem", { name: "Remove from highlights" }).click()
	await gone(post.locator('.post-meta [aria-label="Highlighted"]'))
	await post.getByRole("button", { name: "Moderator actions" }).click()
	await page.getByRole("menuitem", { name: "Unlock comments" }).click()

	// Someone's name opens what can be done about them: for a moderator their flair, muting them and banning them.
	// As u/ and their name, as a subreddit's feed has it, with the app's own account marked as one.
	await sees(post.locator(".post-meta .badge-app"), "App")
	const author = post.getByRole("button", { name: "u/emu-fixture", exact: true })
	await author.click()
	assert.deepEqual(await items(), ["Edit user flair", "Mute u/emu-fixture", "Ban u/emu-fixture", "User mod log"])
	// Muted, they're marked so for moderators, and the app reads the same list.
	await page.getByRole("menuitem", { name: "Mute u/emu-fixture" }).click()
	await sees(post.locator(".post-meta .chip"), "Muted")
	const told = async () => (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { muted: string[]; userFlair: Record<string, { text: string; cssClass: string }>; users: { id: string; name: string }[]; posts: { title: string; authorId: string }[] }
	const appId = (await told()).posts.find((one) => one.title === "A counter from the menu")!.authorId
	assert.deepEqual((await told()).muted, [appId])
	await author.click()
	await page.getByRole("menuitem", { name: "Unmute u/emu-fixture" }).click()
	await gone(post.locator(".post-meta .chip", { hasText: "Muted" }))
	// Their flair is written in a form, and shows beside their name on the post's own page, though not in the feed, as
	// on Reddit. Emptied, it's taken away.
	await author.click()
	await page.getByRole("menuitem", { name: "Edit user flair" }).click()
	await page.fill('form [name="text"]', "🥇 Gold | Lv. 42")
	// And a CSS class, which isn't shown and which an app may read.
	await page.fill('form [name="cssClass"]', "botbustproof")
	await page.click('form button[type="submit"]')
	await gone(page.getByRole("dialog"))
	assert.equal(await post.locator(".post-meta .chip.is-flair").count(), 0)
	await post.locator(".post-title").click()
	await sees(post.locator(".post-meta .chip.is-flair"), "Gold | Lv. 42")
	assert.deepEqual([(await told()).userFlair[appId]?.text, (await told()).userFlair[appId]?.cssClass], ["🥇 Gold | Lv. 42", "botbustproof"])
	await author.click()
	await page.getByRole("menuitem", { name: "Edit user flair" }).click()
	assert.equal(await page.locator('form [name="text"]').inputValue(), "🥇 Gold | Lv. 42")
	assert.equal(await page.locator('form [name="cssClass"]').inputValue(), "botbustproof")
	await page.fill('form [name="text"]', "")
	await page.fill('form [name="cssClass"]', "")
	await page.click('form button[type="submit"]')
	await gone(post.locator(".post-meta .chip.is-flair"))
	await post.locator(".post-title").click()
	await page.getByLabel("Comment", { exact: true }).fill("From the moderator")
	await page.getByRole("button", { name: "Comment", exact: true }).click()
	const comment = page.locator(".comment", { hasText: "From the moderator" })
	// A moderator can't mute or ban themself. Their own flair is theirs to write.
	await comment.getByRole("button", { name: "mod_one", exact: true }).click()
	assert.deepEqual(await items(), ["Edit user flair", "User mod log"])
	await page.keyboard.press("Escape")
	await viewAs(page, "t2_player_two")
	// To someone who doesn't moderate, there's nothing of a moderator's under a post or beside a comment.
	assert.equal(await page.getByRole("button", { name: "Moderator actions" }).count(), 0)
	// Nor can they delete what isn't theirs, which on Reddit nobody can. Their own comment they can.
	await page.getByRole("button", { name: "Post options" }).click()
	assert.deepEqual(await items(), ["Reload this post", "Open expanded", "Open in a new tab", "See post data", "Report"])
	await page.keyboard.press("Escape")
	await comment.getByRole("button", { name: "More actions" }).click()
	assert.deepEqual(await items(), ["Report"])
	await page.keyboard.press("Escape")
	// A name opens who they are, and for somebody who doesn't moderate, nothing to do about them: who to view as is
	// the dock's to choose.
	await comment.getByRole("button", { name: "mod_one", exact: true }).click()
	await sees(page.getByRole("menu"), "Post karma")
	assert.equal(await page.getByRole("menuitem").count(), 0)
	await page.keyboard.press("Escape")
	await viewAs(page, "t2_mod_one")

	// Beside the subreddit's name: the app's menu items for the subreddit.
	await page.goto(`${emulator.url}/`)
	const before = emulator.emu.posts().length
	await page.getByRole("button", { name: "Subreddit options" }).click()
	assert.deepEqual(await items(), ["Make a counter"])
	await page.getByRole("menuitem", { name: "Make a counter" }).click()
	await page.waitForURL(/a_counter_from_the_menu/)
	assert.equal(emulator.emu.posts().length, before + 1)
	// It's a moderator's menu item, so nobody else has anything there.
	await viewAs(page, "t2_player_two")
	await gone(page.getByRole("button", { name: "Subreddit options" }))
	await viewAs(page, "t2_mod_one")
})

test("realtime reaches every page that's connected, in this tab and others", { skip }, async () => {
	await viewAs(page, "t2_mod_one")
	await openPost()
	await sees(inline().locator("#live"), "connected")

	// Someone else, in a tab of their own, looking at the same post.
	const other = await browser!.newPage({ viewport: { width: 1000, height: 800 } })
	const theirs = other.frameLocator('.post iframe[title="Post"]')
	try {
		await other.goto(`${emulator.url}/?post=counter`)
		await viewAs(other, "t2_player_two")
		await sees(theirs.locator("#who"), "player_two on")
		await sees(theirs.locator("#live"), "connected")

		// What one says, both hear: the server sends it, and it comes back to the sender too.
		await theirs.locator("#shout").click()
		await sees(inline().locator("#heard"), "player_two: hello from inline")
		await sees(theirs.locator("#heard"), "player_two: hello from inline")

		// Expanded on Reddit's site, it's the same page, and still connected.
		await inline().locator("#expand").click()
		await sees(expanded().locator("#mode"), "expanded")
		await sees(expanded().locator("#live"), "connected")
		await other.bringToFront()
		await theirs.locator("#deafen").click()
		await sees(theirs.locator("#live"), "disconnected")
		await page.bringToFront()
		await expanded().locator("#shout").click()
		await sees(expanded().locator("#heard"), "mod_one: hello from expanded")
		// Whoever stopped listening heard nothing more.
		await other.waitForTimeout(300)
		assert.equal(await theirs.locator("#heard").innerText(), "player_two: hello from inline")
		// Back inline it's the page that heard it, and it goes on listening.
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await sees(inline().locator("#heard"), "mod_one: hello from expanded")
		await sees(inline().locator("#live"), "connected")
	} finally {
		await other.close()
	}
	// The activity log has a line for the channel, not one for every message on it.
	const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { log: { kind: string; text: string }[] }
	assert.deepEqual(state.log.filter((entry) => entry.kind === "realtime").map((entry) => entry.text), ['"shouts"'])
})

test("the settings form saves what the app's own check allows", { skip }, async () => {
	await page.goto(`${emulator.url}/`)
	await viewAs(page, "t2_mod_one")
	// A panel that can be added because the app has settings.
	await page.getByRole("button", { name: "Add a panel" }).click()
	await page.getByRole("menuitem", { name: /^Settings/ }).click()
	await page.locator('form [name="welcomeMessage"]').waitFor()
	assert.equal(await page.inputValue('form [name="welcomeMessage"]'), "Welcome!")
	assert.equal(await page.inputValue('form [name="dailyGames"]'), "10")

	// The app refuses this one, and the form comes back saying so with what was typed still in it.
	await page.fill('form [name="welcomeMessage"]', "a badword")
	await page.fill('form [name="maxPlayers"]', "8")
	await page.click('form button[type="submit"]')
	await sees(page.locator("form"), "Keep it friendly")
	assert.equal(await page.inputValue('form [name="maxPlayers"]'), "8")

	await page.fill('form [name="welcomeMessage"]', "Hello, players")
	// A checkbox is Base UI's, which is a button, with a hidden input beside it that carries the name. That's what saving
	// reads, so a box that's been ticked has to be sent as ticked.
	await page.getByRole("checkbox", { name: "Say hello in the comments" }).click()
	await page.click('form button[type="submit"]')
	await sees(page.locator("[data-sonner-toast]"), "Settings saved")
	const set = (await (await fetch(`${emulator.webviewUrl}/api/settings`)).json()) as Record<string, unknown>
	assert.deepEqual([set.welcomeMessage, set.maxPlayers, set.chatty], ["Hello, players", 8, true])

	// Someone who isn't a moderator can look, and can't change the subreddit's. Who's viewing is chosen in General.
	await viewAs(page, "t2_player_two")
	await page.getByRole("tab", { name: "Settings" }).click()
	await page.locator('form [name="welcomeMessage"]:disabled').waitFor()
	assert.equal(await page.isDisabled('form [name="openaiApiKey"]'), false)
	await viewAs(page, "t2_mod_one")
	await page.getByRole("tab", { name: "Settings" }).click()
	// Taken off again, it's no longer among the tabs, and the tab beside it is what's showing.
	await page.getByRole("button", { name: "Close Settings" }).click()
	await gone(page.getByRole("tab", { name: "Settings" }))
	assert.equal(await page.getByRole("tab", { selected: true }).innerText(), "Activity")
	// And it can be added again, being something this app has.
	await page.getByRole("button", { name: "Add a panel" }).click()
	await sees(page.getByRole("menuitem"), /^Settings/)
	await page.keyboard.press("Escape")
})

test("the People panel shows who someone is, as the app reads them, and what they've posted everywhere", { skip }, async () => {
	// Set up in code, as everything about who someone is is.
	const player = emulator.emu.user("player_two")
	player.update({ linkKarma: 4200, about: "Follow for deals", suspended: true })
	player.posted({ in: "FreeKarma4U", title: "Upvote me", link: "https://example.com/deal", createdAt: "20 hours ago", score: 54 })
	await page.goto(`${emulator.url}/`)
	await page.getByRole("button", { name: "Add a panel" }).click()
	await page.getByRole("menuitem", { name: /^People/ }).click()
	await page.click("#person")
	await page.click('[role="menuitemradio"][data-value="t2_player_two"]')
	const account = page.getByRole("region", { name: "u/player_two's account" })
	await sees(account, "4200 post")
	await sees(account, "Follow for deals")
	await sees(account, "Suspended")
	await sees(page.getByRole("region", { name: "u/player_two's history" }), /r\/FreeKarma4U · post · 20 hr\. ago · 54 points/)
	// It's to look at: nothing in it changes anybody.
	assert.equal(await page.getByRole("tabpanel").getByRole("form").count(), 0)
	assert.equal(await page.getByRole("tabpanel").getByRole("textbox").count(), 0)

	player.update({ linkKarma: undefined, about: undefined, suspended: undefined })
	assert.deepEqual(player.profile, {})
	await page.getByRole("button", { name: "Close People" }).click()
})

test("the clock can be moved on, and the pages go with it", { skip }, async () => {
	await viewAs(page, "t2_mod_one")
	await openPost()
	const pageTime = async () => {
		await inline().locator("#clock").click()
		return Number(await inline().locator("#now").innerText())
	}
	// The emulator shares this process, so its clock is this test's Date too. This is the time that doesn't move.
	const real = () => performance.timeOrigin + performance.now()
	try {
		assert.ok(Math.abs((await pageTime()) - real()) < 5_000)
		// The clock is in General, and says how far on it's been moved.
		await general()
		await page.click("#clock")
		await page.getByRole("menuitem", { name: "+1 day" }).click()
		await sees(page.locator("#clock"), "1 day ahead")
		// The page that was already open is told, and one opened afterwards starts out knowing.
		assert.ok(Math.abs((await pageTime()) - (real() + 86_400_000)) < 5_000)
		await openPost()
		await sees(inline().locator("#who"), "mod_one on")
		assert.ok(Math.abs((await pageTime()) - (real() + 86_400_000)) < 5_000)
		// What was posted before the jump is a day old now.
		await sees(page.locator(".post .post-meta"), "1 day ago")
		// There's no going back from the shell: what's happened can't be made not to have. Reset is the way back.
		await page.click("#clock")
		assert.equal(await page.getByRole("menuitem", { name: /now/i }).count(), 0)
		await page.keyboard.press("Escape")
	} finally {
		// The emulator shares this process, and the tests after this one want the real time.
		clock.reset()
	}
	await page.reload()
	await general()
	await sees(page.locator("#clock"), "Now")
	assert.ok(Math.abs((await pageTime()) - real()) < 5_000)
})

test("what a page asks of another site is reported, as Reddit would block it", { skip }, async () => {
	await openPost()
	await inline().locator("#elsewhere").click()
	// The browser sends its report when it gets round to it.
	const asked = "A page asked https://elsewhere.invalid for data (fetch, XHR or a socket)."
	let errors: string[] = []
	for (let waited = 0; waited < 8000 && !errors.includes(asked); waited += 200) {
		await page.waitForTimeout(200)
		const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { log: { kind: string; text: string }[] }
		errors = state.log.filter((entry) => entry.kind === "error").map((entry) => entry.text)
	}
	assert.ok(errors.includes(asked), errors.join("\n") || "nothing was logged")
	// The browser's own notes about it aren't the pages going wrong.
	problems.splice(0, problems.length, ...problems.filter((text) => !/elsewhere\.invalid|Report Only|ERR_NAME_NOT_RESOLVED/.test(text)))
})

test("a post that keeps a scroll in the feed is said to, once, whatever kept it, and not in the expanded view", { skip }, async () => {
	const said = '"A counter" kept a scroll in the feed: a scroll over it didn\'t move the feed.'
	const kept = async () => {
		const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { log: { kind: string; text: string }[] }
		return state.log.filter((entry) => entry.kind === "error" && entry.text === said).length
	}
	const keptBecomes = async (count: number) => {
		for (let waited = 0; waited < 8000 && (await kept()) < count; waited += 200) await page.waitForTimeout(200)
		return kept()
	}
	/** Has the page in `selector` keep a scroll one way, or none, and scrolls over it. */
	const scrollOver = async (selector: string, how?: "contained" | "cancelled" | "scrolled") => {
		if (how)
			await page
				.frameLocator(selector)
				.locator("body")
				.evaluate((body: any, how: string) => {
					const box = body.ownerDocument.createElement("div")
					box.style.cssText = "position:fixed;inset:0;z-index:9;overflow-y:auto;background:#fff"
					// Taller than it is when it's to scroll, and with nothing to scroll otherwise.
					box.innerHTML = `<div style="height:${how === "scrolled" ? 3000 : 10}px"></div>`
					if (how === "contained") box.style.overscrollBehavior = "contain"
					if (how === "cancelled") box.addEventListener("wheel", (event: any) => event.preventDefault(), { passive: false })
					body.append(box)
				}, how)
		const at = (await page.locator(selector).boundingBox())!
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
		await page.mouse.wheel(0, 200)
	}
	const stageTop = () => page.locator("#stage").evaluate((stage: any) => stage.scrollTop as number)
	// A window short enough for the feed to have somewhere to go.
	const size = page.viewportSize()!
	await page.setViewportSize({ width: size.width, height: 600 })
	try {
		// A page that keeps nothing: the feed goes on past it, and nothing is said.
		await openPost()
		await sees(inline().locator("#mode"), "inline")
		await scrollOver('.post iframe[title="Post"]')
		await page.waitForTimeout(600)
		assert.ok((await stageTop()) > 0, "the feed didn't move over a page that keeps nothing")
		assert.equal(await kept(), 0)

		// Each way a page can keep it is the same to the feed, which didn't move, and it's said once however often.
		for (const [index, how] of (["contained", "cancelled", "scrolled"] as const).entries()) {
			await openPost()
			await sees(inline().locator("#mode"), "inline")
			await scrollOver('.post iframe[title="Post"]', how)
			assert.equal(await keptBecomes(index + 1), index + 1, how)
			await page.mouse.wheel(0, 200)
			await page.waitForTimeout(600)
			assert.equal(await kept(), index + 1, `${how}, said again`)
		}

		// Expanded, the page has the scroll to itself, and nothing is said.
		await openPost()
		await inline().locator("#expand").click()
		await sees(expanded().locator("#mode"), "expanded")
		await scrollOver(".expanded iframe", "contained")
		await page.waitForTimeout(600)
		assert.equal(await kept(), 3)
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
	} finally {
		await page.setViewportSize(size)
	}
})

test("the Redis panel changes what the app has stored, and the app reads it", { skip }, async () => {
	const look = async (key: string) => {
		const listed = (await (await fetch(`${emulator.url}/__emu/redis?${new URLSearchParams({ match: key })}`)).json()) as { keys: { scope: string; key: string }[]; scopes: string[] }
		const scope = listed.keys.find((entry) => entry.key === key)?.scope ?? listed.scopes[0]!
		return (await (await fetch(`${emulator.url}/__emu/redis/key?${new URLSearchParams({ scope, key })}`)).json()) as { found: boolean; contents?: unknown; expiresAt?: number }
	}
	const remembered = async () => ((await (await fetch(`${emulator.webviewUrl}/api/remember`)).json()) as { remembered: string | null }).remembered
	await fetch(`${emulator.webviewUrl}/api/remember`, { method: "POST" })
	assert.equal(await remembered(), "yes")

	await page.goto(emulator.url)
	await page.getByRole("button", { name: "Add a panel" }).click()
	await page.getByRole("menuitem", { name: /^Redis/ }).click()
	const panel = page.getByRole("tabpanel")

	// A key the app wrote is picked, changed and saved, and the app reads what was saved.
	await page.getByLabel("Filter keys").fill("remembered")
	// Its own line of the list, whatever else is still listed while the list is narrowed. Anywhere on the line opens
	// the key under it, and closes it again.
	const line = panel.locator('button[aria-expanded][data-key="remembered"]')
	const opened = panel.getByRole("region", { name: "The key remembered" })
	await line.click()
	await opened.waitFor()
	// The line says which key it is, so what's under it doesn't say so again.
	assert.equal(await opened.locator("#redis-key").count(), 0)
	await line.click()
	await gone(opened)
	assert.equal(await line.getAttribute("aria-expanded"), "false")
	await line.click()
	await opened.waitFor()
	const save = panel.getByRole("button", { name: "Save", exact: true })
	assert.equal(await save.isDisabled(), true)
	await panel.getByLabel("Value", { exact: true }).fill("edited")
	await save.click()
	for (let tries = 0; tries < 80 && (await remembered()) !== "edited"; tries++) await page.waitForTimeout(100)
	assert.equal(await remembered(), "edited")

	// When it goes is asked in a popover by its button, so nothing in the panel moves: how long, in what, and set.
	const inTwoHours = async () => Math.abs(((await look("remembered")).expiresAt ?? 0) - (Date.now() + 2 * 3_600_000)) < 60_000
	assert.equal(await inTwoHours(), false)
	await panel.getByRole("button", { name: "Update expiration" }).click()
	await page.getByLabel("How long until the key goes").fill("2")
	await page.getByLabel("In what").selectOption("hours")
	await page.getByRole("button", { name: "Set", exact: true }).click()
	for (let tries = 0; tries < 80 && !(await inTwoHours()); tries++) await page.waitForTimeout(100)
	assert.equal(await inTwoHours(), true)
	await sees(line, "goes in")
	await panel.getByRole("button", { name: "Update expiration" }).waitFor()

	// What the app writes meanwhile shows without being asked for, while nothing's been typed.
	await fetch(`${emulator.webviewUrl}/api/remember`, { method: "POST" })
	for (let tries = 0; tries < 80 && (await panel.getByLabel("Value", { exact: true }).inputValue()) !== "yes"; tries++) await page.waitForTimeout(100)
	assert.equal(await panel.getByLabel("Value", { exact: true }).inputValue(), "yes")

	// A key that wasn't there is made, with a kind of its own.
	await page.getByLabel("Filter keys").fill("")
	await panel.getByRole("button", { name: "New key" }).click()
	await panel.getByLabel("The new key's name").fill("made:here")
	await panel.getByLabel("Kind").selectOption("hash")
	await panel.getByRole("button", { name: "Next" }).click()
	await panel.getByLabel("Field", { exact: true }).fill("a")
	await panel.getByLabel("Value", { exact: true }).fill("1")
	await panel.getByRole("button", { name: "Create" }).click()
	for (let tries = 0; tries < 80 && !(await look("made:here")).found; tries++) await page.waitForTimeout(100)
	assert.deepEqual((await look("made:here")).contents, { a: "1" })

	// And deleted, which asks first.
	await panel.getByRole("button", { name: "Delete", exact: true }).click()
	await page.getByRole("button", { name: "Delete it" }).click()
	for (let tries = 0; tries < 80 && (await look("made:here")).found; tries++) await page.waitForTimeout(100)
	assert.equal((await look("made:here")).found, false)
	await gone(panel.getByRole("region", { name: /^The key/ }))
})

/** Does something in the emulator's Reddit as a moderator, without the shell. */
const act = (body: Record<string, unknown>) => fetch(`${emulator.url}/__emu/act`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: "t2_mod_one", ...body }) })

test("a feed that changes its order keeps its pages", { skip }, async () => {
	await viewAs(page, "t2_mod_one")
	await page.goto(emulator.url)
	const pageOf = (id: string) => page.frameLocator(`.post[data-id="${id}"] iframe[title="Post"]`)
	const order = (): Promise<string[]> => page.locator(".post:has(.frame)").evaluateAll((posts) => posts.map((post) => post.getAttribute("data-id")))
	await page.locator(".post:has(.frame)").nth(1).waitFor()
	const [upper, lower] = (await order()) as [string, string]
	// Each page is given something to hold in memory, which a page that's loaded again wouldn't have.
	const held: Record<string, string> = {}
	for (const id of [upper, lower]) {
		await pageOf(id).locator("#clock").click()
		held[id] = await pageOf(id).locator("#now").innerText()
		assert.notEqual(held[id], "")
	}
	// Stickied, the lower post goes above the other, which is moved down the page to make way.
	await act({ type: "moderate", kind: "sticky", targetId: lower })
	try {
		for (let tries = 0; tries < 80 && (await order())[0] !== lower; tries++) await page.waitForTimeout(100)
		assert.deepEqual((await order()).slice(0, 2), [lower, upper])
		for (const id of [upper, lower]) assert.equal(await pageOf(id).locator("#now").innerText(), held[id], `the page of ${id} was loaded again`)
	} finally {
		await act({ type: "moderate", kind: "unsticky", targetId: lower })
	}
})

test("a browser that can't move a frame loads the page afresh, and the shell says so", { skip }, async () => {
	const other = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
	// As in a browser without moveBefore, which is how the shell keeps a page that's expanded.
	await other.addInitScript("delete Element.prototype.moveBefore")
	const theirs = other.frameLocator('.post iframe[title="Post"]')
	const theirsExpanded = other.frameLocator(".expanded iframe")
	try {
		await other.goto(`${emulator.url}/?post=counter`)
		await theirs.locator("#clock").click()
		assert.notEqual(await theirs.locator("#now").innerText(), "")
		// Expanded, it's another loading of the page, with nothing in memory.
		await theirs.locator("#expand").click()
		await sees(theirsExpanded.locator("#mode"), "expanded")
		assert.equal(await theirsExpanded.locator("#now").innerText(), "")
		// And so is the inline page on the way back.
		await other.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(other.locator(".expanded"))
		await sees(theirs.locator("#mode"), "inline")
		await empty(theirs.locator("#now"))
		const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { log: { kind: string; text: string }[] }
		assert.ok(state.log.some((entry) => entry.kind === "info" && /can't move a frame without loading it again/.test(entry.text)), "the shell says why the page was loaded afresh")
	} finally {
		await other.close()
	}
})

test("the bar between the dock and the stage resizes the dock, and the size is remembered", { skip }, async () => {
	await page.goto(emulator.url)
	const width = async () => Math.round((await page.locator("#dock").boundingBox())!.width)
	const before = await width()
	// The dock is on the left of the stage.
	assert.ok((await page.locator("#dock").boundingBox())!.x < (await page.locator("#stage").boundingBox())!.x)
	const bar = (await page.locator("#splitter").boundingBox())!
	// Dragged toward the stage, the dock grows by as far as it's dragged.
	await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
	await page.mouse.down()
	await page.mouse.move(bar.x + bar.width / 2 + 100, bar.y + bar.height / 2, { steps: 5 })
	await page.mouse.up()
	assert.equal(await width(), before + 100)
	// The arrow keys move it too.
	await page.locator("#splitter").focus()
	await page.keyboard.press("ArrowLeft")
	assert.equal(await width(), before + 84)
	await page.reload()
	await page.locator("#dock").waitFor()
	assert.equal(await width(), before + 84)
})

test("the dock hides, and its button over the stage shows it again as it was", { skip }, async () => {
	await page.goto(emulator.url)
	await page.getByRole("tab", { name: "Activity" }).click()
	await page.getByRole("button", { name: "Hide the tools" }).click()
	await page.locator("#dock").waitFor({ state: "hidden" })
	assert.equal(await page.locator("#splitter").isVisible(), false)
	// Hidden is remembered.
	await page.reload()
	await page.getByRole("button", { name: "Show the tools" }).click()
	await page.locator("#dock").waitFor()
	assert.equal(await page.getByRole("tab", { selected: true }).innerText(), "Activity")
	await general()
})

test("the expanded view's Custom size is dragged to, and remembered", { skip }, async () => {
	await openPost()
	await inline().locator("#expand").click()
	await sees(expanded().locator("#mode"), "expanded")
	const size = page.locator('.expanded select[aria-label="Size"]')
	try {
		// Custom starts from the size that was showing, which an earlier test may have left at Desktop.
		await size.selectOption({ label: "Mobile" })
		await sees(page.locator(".expanded-size"), /375\D+596/)
		await size.selectOption({ label: "Custom" })
		await sees(page.locator(".expanded-size"), /375\D+596/)
		// The view stays in the middle, so its width grows by twice as far as its edge is dragged.
		const grip = (await page.locator(".grip-x").boundingBox())!
		await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
		await page.mouse.down()
		await page.mouse.move(grip.x + grip.width / 2 + 40, grip.y + grip.height / 2, { steps: 5 })
		await page.mouse.up()
		await sees(page.locator(".expanded-size"), /455\D+596/)
		// The page inside is the one that was there all along.
		await sees(expanded().locator("#mode"), "expanded")
		// Closed and opened again, it's the size it was left at.
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
		await inline().locator("#expand").click()
		await sees(page.locator(".expanded-size"), /455\D+596/)
	} finally {
		await size.selectOption({ label: "Mobile" })
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
	}
})

test("with the keyboard on, a field being typed into brings one up, over the feed at Mobile width and shortening the expanded view's page, which fills the phone", { skip }, async () => {
	await openPost()
	await choose(page, "#feed", "mobile")
	// At Mobile width the stage is a phone's screen, as wide as Reddit's apps lay a feed out, and as tall as a phone's.
	assert.deepEqual(await page.locator("#stage").evaluate((stage) => [stage.clientWidth, stage.clientHeight]), [375, 812])
	await page.locator("#keyboard").click()
	// Comments under the counter, for the page to scroll far enough to have the top of the post's page off the screen.
	const under = [1, 2].map(() => emulator.emu.addComment({ on: post.id, text: "Room to scroll. ".repeat(60), author: "player_two" }))
	try {
		await settles(async () => assert.equal(await page.locator(".comment").count(), 2))
		// Fields the fixture's page doesn't have: one at its top, tall enough to be pressed with its top off the screen,
		// and one low in the post, where the keyboard comes up over it.
		await inline().locator("body").evaluate((body) => {
			for (const [id, css] of [["high", "top: 4px; height: 80px"], ["typed", "bottom: 4px"]]) {
				const field = Object.assign(body.ownerDocument.createElement("input"), { id })
				field.style.cssText = `position: fixed; left: 4px; ${css}`
				body.append(field)
			}
		})
		const stage = page.locator("#stage")
		const box = page.locator(".post .frame").first()
		const title = page.locator(".post-title")
		/** Scrolls the feed to have the post's box `by` under the top of the screen, and says where that is. */
		const scrollTo = (by: number) =>
			stage.evaluate((stage, by) => {
				const top = stage.getBoundingClientRect().top + stage.clientTop
				stage.scrollTop += stage.querySelector(".post .frame")!.getBoundingClientRect().top - top - by
				return { top, scrolled: stage.scrollTop }
			}, by)
		/** Presses the field at the page's top, where it shows, with its top 40px off the screen. */
		const pressHigh = async () => {
			const { top } = await scrollTo(-40)
			const at = (await box.boundingBox())!
			await page.mouse.click(at.x + 40, top + 20)
			return top
		}

		// The first time a field in the page has focus, the feed moves it into sight, as Reddit's app on Android does.
		const top = await pressHigh()
		await settles(async () => assert.equal(Math.round((await inline().locator("#high").boundingBox())!.y), Math.round(top)))
		await title.click()
		await gone(page.locator(".keyboard"))
		// Not the next time.
		await pressHigh()
		await page.locator(".keyboard.is-feed").waitFor({ timeout: 8000 })
		const still = await stage.evaluate((stage) => stage.scrollTop)
		await new Promise((resolve) => setTimeout(resolve, 500))
		assert.equal(await stage.evaluate((stage) => stage.scrollTop), still, "the feed moved the second time")
		await title.click()
		await gone(page.locator(".keyboard"))

		// Low in the post, the keyboard comes up over the field. The feed and the post's box stay where they are, as in
		// Reddit's app on Android's emulator, and a box well clear of the foot of the screen doesn't slide.
		const keyboard = page.locator(".keyboard.is-feed")
		const frame = page.locator('.post iframe[title="Post"]')
		const { scrolled } = await scrollTo(100)
		const stayed = (await box.boundingBox())!.y
		await inline().locator("#typed").click()
		await keyboard.waitFor({ timeout: 8000 })
		await new Promise((resolve) => setTimeout(resolve, 500))
		assert.ok((await inline().locator("#typed").boundingBox())!.y > (await keyboard.boundingBox())!.y, "the field isn't under the keyboard")
		assert.equal(Math.round((await frame.boundingBox())!.y), Math.round(stayed + 1), "the page slid")
		assert.equal(await stage.evaluate((stage) => stage.scrollTop), scrolled, "the feed moved")
		await title.click()
		await gone(keyboard)
		// One reaching near the foot slides up by the keyboard's height less twice what's under the box, to its foot,
		// where the field is.
		// The stage is given room above the post for that, as a feed with posts above it has.
		await stage.evaluate((stage) => (stage.style.paddingTop = "400px"))
		const near = await scrollTo(812 - 512 - 2 - 20)
		const low = (await box.boundingBox())!
		const unslid = (await frame.boundingBox())!
		const under = near.top + 812 - (unslid.y + unslid.height)
		await inline().locator("#typed").click()
		await keyboard.waitFor({ timeout: 8000 })
		await settles(async () => {
			const slid = (await frame.boundingBox())!.y
			assert.equal(Math.round(low.y + 1 - slid), Math.round((await keyboard.boundingBox())!.height - 2 * under), "the page didn't slide as far as on Android")
		})
		assert.equal((await box.boundingBox())!.y, low.y, "the post's box moved")
		assert.equal(await stage.evaluate((stage) => stage.scrollTop), near.scrolled, "the feed moved")
		// A press on the keyboard keeps it, and one anywhere else puts it away, and the page back.
		await keyboard.click()
		assert.equal(await keyboard.isVisible(), true)
		await title.click()
		await gone(keyboard)
		assert.equal(Math.round((await frame.boundingBox())!.y), Math.round((await box.boundingBox())!.y + 1), "the page didn't slide back")
		await stage.evaluate((stage) => (stage.style.paddingTop = ""))

		// Expanded at Mobile width, the view is the phone's whole screen, as in Reddit's app, with no size to pick.
		await inline().locator("#expand").click()
		await sees(expanded().locator("#mode"), "expanded")
		const view = page.locator('.expanded[data-device="phone"]')
		await view.waitFor({ timeout: 8000 })
		assert.equal(await page.locator('.expanded select[aria-label="Size"]').count(), 0)
		const screen = await page.locator("#stage").evaluate((stage) => {
			const outside = stage.getBoundingClientRect()
			return [outside.left + stage.clientLeft, outside.top + stage.clientTop, stage.clientWidth, stage.clientHeight].map(Math.round)
		})
		const covers = (await view.boundingBox())!
		assert.deepEqual([covers.x, covers.y, covers.width, covers.height].map(Math.round), screen)
		const tall = () => expanded().locator("body").evaluate((body) => body.ownerDocument.defaultView.innerHeight)
		const before = await tall()
		assert.ok(before > 596, `the page has the screen but for Reddit's bars, not ${before}px`)
		// The keyboard comes up at its foot and the page is made shorter by Gboard's height, and told so.
		await expanded().locator("#typed").click()
		await page.locator(".keyboard.is-phone").waitFor({ timeout: 8000 })
		await settles(async () => assert.equal(await tall(), before - Math.round((375 * 336) / 411)))
		await sees(page.locator(".expanded-size"), `375 × ${before - Math.round((375 * 336) / 411)}`)
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
		await gone(page.locator(".keyboard"))

		// In the window, at Reddit's phone size, the keyboard is over the foot of the page, which is made as much
		// shorter.
		await choose(page, "#feed", "desktop")
		await inline().locator("#expand").click()
		await sees(expanded().locator("#mode"), "expanded")
		await page.locator('.expanded select[aria-label="Size"]').selectOption({ label: "Mobile" })
		await expanded().locator("#typed").click()
		await page.locator(".keyboard.is-expanded").waitFor({ timeout: 8000 })
		await sees(page.locator(".expanded-size"), /375\D+289/)
		await settles(async () => assert.equal(await tall(), 289))
		await page.locator(".expanded").getByRole("button", { name: "Close" }).click()
		await gone(page.locator(".expanded"))
	} finally {
		for (const one of under) await emulator.emu.as("player_two").delete(one)
		await page.locator("#keyboard").click()
		await choose(page, "#feed", "desktop")
	}
})

test("a window as narrow as a phone's is the phone, with the tools in a sheet over its foot", { skip }, async () => {
	// As Chrome's device toolbar makes one: a Pixel 7's screen, touched, in a window of its own with nothing remembered.
	const phone = await browser!.newPage({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
	phone.on("pageerror", (error) => problems.push(String(error)))
	try {
		await phone.goto(`${emulator.url}/?post=counter`)
		const inPost = phone.frameLocator('.post iframe[title="Post"]')
		await sees(inPost.locator("#mode"), "inline")
		// A mark on the page, which a page loaded again wouldn't have: nothing here loads it again.
		const kept = () => inPost.locator("body").evaluate((body) => (body.ownerDocument.defaultView as any).kept === true)
		await inPost.locator("body").evaluate((body) => ((body.ownerDocument.defaultView as any).kept = true))

		// The stage is the whole window, with no phone's body around it, and the feed is as wide as the window.
		const stage = phone.locator("#stage")
		const screen = () => stage.evaluate((stage) => [stage.getBoundingClientRect().x, stage.getBoundingClientRect().y, stage.clientWidth, stage.clientHeight].map(Math.round))
		assert.deepEqual(await screen(), [0, 0, 412, 915])
		assert.equal(Math.round((await phone.locator("#column").boundingBox())!.width), 412)
		// The tools start put away, with a button in the corner that brings them up over the foot of the window, and
		// the stage under them stays the phone's size.
		assert.equal(await phone.locator("#dock").isVisible(), false)
		await phone.getByRole("button", { name: "Show the tools" }).tap()
		const dock = (await phone.locator("#dock").boundingBox())!
		assert.deepEqual([dock.x, dock.width, dock.y + dock.height].map(Math.round), [0, 412, 915])
		assert.deepEqual(await screen(), [0, 0, 412, 915])
		// Device is the phone, with nothing to choose.
		await general(phone)
		assert.equal(await phone.locator("#feed").innerText(), "Phone")
		assert.equal(await phone.locator("#feed").evaluate((element) => element.tagName), "SPAN")
		await phone.getByRole("button", { name: "Hide the tools" }).tap()
		await phone.locator("#dock").waitFor({ state: "hidden" })

		// Expanded, the page has the whole window, as in Reddit's app, and the tools still come up over it.
		await inPost.locator("#expand").tap()
		await sees(phone.frameLocator(".expanded iframe").locator("#mode"), "expanded")
		const covers = (await phone.locator('.scrim:has(.expanded[data-device="phone"])').boundingBox())!
		assert.deepEqual([covers.x, covers.y, covers.width, covers.height].map(Math.round), [0, 0, 412, 915])
		await phone.getByRole("button", { name: "Show the tools" }).tap()
		const over = await phone.locator("#dock").evaluate((dock) => {
			const box = dock.getBoundingClientRect()
			return dock.contains(dock.ownerDocument.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
		})
		assert.ok(over, "the expanded view is over the tools")
		await phone.getByRole("button", { name: "Hide the tools" }).tap()
		await phone.locator(".expanded").getByRole("button", { name: "Close" }).tap()
		await gone(phone.locator(".expanded"))
		assert.ok(await kept(), "the page was loaded again")

		// Widened to a computer's window, it's Reddit's site again, as Device says, with the dock beside it, and the
		// same page.
		await phone.setViewportSize({ width: 1280, height: 900 })
		await phone.locator("#dock").waitFor()
		await settles(async () => assert.equal(await phone.locator("#feed").getAttribute("data-value"), "desktop"))
		assert.equal(await stage.evaluate((stage) => stage.classList.contains("is-phone")), false)
		assert.ok((await phone.locator("#dock").boundingBox())!.x < (await stage.boundingBox())!.x)
		assert.ok(await kept(), "the page was loaded again")
		// Expanded in a window there, and narrowed to a phone's again, the view stays open with the same page in it, and
		// is the phone's whole screen. Widened, it's a window's again.
		await inPost.locator("#expand").click()
		await phone.locator('.expanded[data-device]:not([data-device="phone"])').waitFor({ timeout: 8000 })
		const expanded = phone.frameLocator(".expanded iframe").locator("body")
		const keptExpanded = () => expanded.evaluate((body) => (body.ownerDocument.defaultView as any).kept === true)
		await phone.setViewportSize({ width: 412, height: 915 })
		const filling = phone.locator('.scrim:has(.expanded[data-device="phone"])')
		await filling.waitFor({ timeout: 8000 })
		await settles(async () => {
			const box = (await filling.boundingBox())!
			assert.deepEqual([box.x, box.y, box.width, box.height].map(Math.round), [0, 0, 412, 915])
		})
		assert.ok(await keptExpanded(), "the expanded page was loaded again")
		await phone.setViewportSize({ width: 1280, height: 900 })
		await phone.locator('.expanded[data-device]:not([data-device="phone"])').waitFor({ timeout: 8000 })
		assert.ok(await keptExpanded(), "the expanded page was loaded again")
		await phone.setViewportSize({ width: 412, height: 915 })
		await filling.waitFor({ timeout: 8000 })
		await phone.locator(".expanded").getByRole("button", { name: "Close" }).tap()
		await gone(phone.locator(".expanded"))
		await sees(inPost.locator("#mode"), "inline")
		// Opened on the phone, a Custom size from before isn't cut down to the phone's: it's there once there's a window.
		await phone.evaluate(() => {
			localStorage.setItem("emu:device", "custom")
			localStorage.setItem("emu:custom", "640x480")
		})
		await inPost.locator("#expand").tap()
		await filling.waitFor({ timeout: 8000 })
		await phone.setViewportSize({ width: 1280, height: 900 })
		await settles(async () => {
			const box = (await phone.locator('.expanded[data-device="custom"] .expanded-frame').boundingBox())!
			assert.deepEqual([box.width, box.height].map(Math.round), [640, 480])
		})
		await phone.setViewportSize({ width: 412, height: 915 })
		await filling.waitFor({ timeout: 8000 })
		await phone.locator(".expanded").getByRole("button", { name: "Close" }).tap()
		await gone(phone.locator(".expanded"))
		assert.deepEqual(await screen(), [0, 0, 412, 915])
		assert.ok(await kept(), "the page was loaded again")
	} finally {
		await phone.close()
	}
})

test("the shell is drawn at the sizes it was designed at", { skip }, async () => {
	// In a window of its own, with nothing remembered: no dock dragged wider, no tab left open.
	const fresh = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
	try {
		await fresh.goto(`${emulator.url}/?post=counter`)
		await fresh.locator(".post .frame").waitFor()
		await fresh.locator("#pane button").first().waitFor()
		const font = (selector: string): Promise<string> => fresh.locator(selector).first().evaluate((element) => element.ownerDocument.defaultView.getComputedStyle(element).fontSize)
		const box = async (selector: string) => (await fresh.locator(selector).first().boundingBox())!
		const measured = {
			// Tailwind counts its sizes from the root's, so the root's has to stay the browser's own.
			root: await font("html"),
			text: await font("body"),
			dock: Math.round((await box("#dock")).width),
			feed: Math.round((await box("#column")).width),
			// On a post's own page, where it's larger than in the feed, as on Reddit.
			title: await font(".post-title"),
			meta: await font(".post-meta"),
			// A row of General, as Reddit's settings have one.
			dockText: await font("#viewer"),
			// Reset, a pill as tall as Reddit's, as are the others in General.
			dockButton: Math.round((await box("#reset")).height),
			frame: Math.round((await box(".post .frame")).height),
		}
		const state = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { posts: { id: string; height: number }[] }
		// The page's height is its own, as on Reddit, with the line around it outside that.
		const frame = state.posts.find((entry) => entry.id === post.id)!.height + 2
		assert.deepEqual(measured, { root: "16px", text: "14px", dock: 360, feed: 756, title: "24px", meta: "12px", dockText: "14px", dockButton: 32, frame })
	} finally {
		await fresh.close()
	}
})

test("a comment is drawn as Reddit draws it, and what the app uploads is in the Media panel", { skip }, async () => {
	await viewAs(page, "t2_mod_one")
	await openPost()
	// Markdown, as a game leaves a score: a rule, small print, and rows that stay rows.
	await page.getByLabel("Comment", { exact: true }).fill("**Solved** it\n\n---\n\n^(Score: 4)\n\n* first\n* second")
	await page.getByRole("button", { name: "Comment", exact: true }).click()
	const comment = page.locator(".comment", { hasText: "Solved it" })
	await sees(comment.locator(".comment-body strong"), "Solved")
	await sees(comment.locator(".comment-body sup"), "Score: 4")
	assert.deepEqual([await comment.locator(".comment-body hr").count(), await comment.locator(".comment-body li").count()], [1, 2])
	// Nothing of it is left as the marks it was written with.
	assert.doesNotMatch(await comment.locator(".comment-body").innerText(), /\*\*|\^\(|---/)

	// A picture the app uploaded and put in a comment, as rich text, is shown in it.
	const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
	const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)
	const uploaded = await emulator.emu.as("mod_one").run(async () => {
		const made = await sdk.media.upload({ url: pixel, type: "image" })
		await sdk.reddit.submitComment({ id: post.id, richtext: new sdk.RichTextBuilder().paragraph((p: any) => p.text({ text: "My score" })).image({ mediaUrl: made.mediaUrl }) })
		return made
	})
	const pictured = page.locator(".comment", { hasText: "My score" })
	await pictured.locator(".comment-body img").waitFor()
	// It's really there: loaded, from the emulator's own copy.
	assert.equal(await pictured.locator(".comment-body img").evaluate((image: any) => image.decode().then(() => image.naturalWidth)), 1)

	// A game that gives someone flair: it's on a line of its own under their name, as Reddit has it on a comment.
	await emulator.emu.as("mod_one").run(() => sdk.reddit.setUserFlair({ subredditName: "emu_test", username: "mod_one", text: "🥇 Gold | Lv. 42 | 147 Answers" }))
	await sees(comment.locator(".comment-flair .chip"), "Gold | Lv. 42")
	assert.equal(await comment.locator(".post-meta .chip.is-flair").count(), 0)

	// And it's in the Media panel, by the id the app was given.
	await page.getByRole("button", { name: "Add a panel" }).click()
	await page.getByRole("menuitem", { name: /^Media/ }).click()
	await page.getByRole("tabpanel").locator(`[data-media="${uploaded.mediaId}"] img`).waitFor()
})

test("the subreddit's page as Reddit lays it out: its header, sidebar, sort row and votes", { skip }, async () => {
	// Wide enough for the sidebar beside the whole feed.
	const wide = await browser!.newPage({ viewport: { width: 1600, height: 900 } })
	try {
		await wide.goto(`${emulator.url}/`)
		await viewAs(wide, "t2_player_two")
		const header = wide.locator(".sub-header")
		await sees(header.getByRole("heading"), "r/emu_test")
		// Somebody who doesn't moderate joins, where a moderator has Mod Tools.
		await header.getByRole("button", { name: "Join", exact: true }).click()
		await sees(header.getByRole("button", { name: "Joined" }), "Joined")
		const sidebar = wide.getByRole("complementary", { name: "About r/emu_test" })
		await sees(sidebar.locator(".sidebar-count strong"), "1")
		await sees(sidebar, "u/mod_one")
		await header.getByRole("button", { name: "Joined" }).click()
		await viewAs(wide, "t2_mod_one")
		await sees(header.getByRole("button", { name: "Mod Tools" }), "Mod Tools")
		assert.equal(Math.round((await sidebar.boundingBox())!.width), 316)

		// A vote moves the score, colours the pill, and Top puts the post first after anything pinned.
		const counter = wide.locator(".post", { hasText: "A counter" }).first()
		await counter.getByRole("button", { name: "Upvote" }).click()
		await sees(counter.locator('.vote[data-vote="up"]'), "2")
		await wide.getByRole("button", { name: "Sort by" }).click()
		await wide.getByRole("menuitemradio", { name: "Top" }).click()
		await sees(wide.getByRole("button", { name: "Sort by" }), "Top")
		const first = wide.locator(".posts > .post").filter({ hasNot: wide.locator('[aria-label="Highlighted"]') }).first()
		await sees(first.locator(".post-title"), "A counter")
		await counter.getByRole("button", { name: "Upvote" }).click()
		await sees(counter.locator(".vote:not([data-vote])"), "1")
		await wide.getByRole("button", { name: "Sort by" }).click()
		await wide.getByRole("menuitemradio", { name: "New" }).click()
	} finally {
		await wide.close()
	}
})

test("somebody posts and edits, writes to the moderators, and a moderator answers and sees it in Mod Tools", { skip }, async () => {
	await page.goto(`${emulator.url}/`)
	await viewAs(page, "t2_player_two")
	// Create Post is a page of its own, as on Reddit.
	await page.locator(".sub-header").getByRole("button", { name: "Create Post" }).click()
	await page.waitForURL(/\/r\/emu_test\/submit$/)
	const creating = page.getByRole("form", { name: "Create post" })
	await creating.locator('[name="title"]').fill("Selling accounts")
	await creating.locator('[name="text"]').fill("DM me.")
	await creating.getByRole("button", { name: "Post" }).click()
	const dialog = page.getByRole("dialog")
	// The new post is gone to, as Reddit goes to it.
	await page.waitForURL(/\/comments\/[a-z0-9]+\/selling_accounts\/$/)
	await sees(page.locator(".post-body"), "DM me.")
	const made = emulator.emu.posts().find((one) => one.title === "Selling accounts")!
	assert.deepEqual([made.authorName, made.kind, made.body], ["player_two", "self", "DM me."])

	// Its author edits it from its menu, where the form has its text.
	await page.locator(".post").getByRole("button", { name: "Post options" }).click()
	await page.getByRole("menuitem", { name: "Edit" }).click()
	assert.equal(await dialog.locator('[name="text"]').inputValue(), "DM me.")
	await dialog.locator('[name="text"]').fill("DM me. Cheap.")
	await dialog.getByRole("button", { name: "Save" }).click()
	await sees(page.locator(".post-body"), "DM me. Cheap.")
	assert.equal(emulator.emu.post(made.id)!.body, "DM me. Cheap.")

	// Somebody writes to the moderators from the sidebar, which is there beside the feed where the window is wide enough.
	await page.setViewportSize({ width: 1600, height: 900 })
	await page.locator(".sidebar").getByRole("button", { name: "Message Mods" }).click()
	await dialog.locator('[name="subject"]').fill("Why was my post removed?")
	await dialog.locator('[name="body"]').fill("It was a real offer.")
	await dialog.getByRole("button", { name: "Send" }).click()
	await sees(page.locator("[data-sonner-toast]"), "Sent to r/emu_test's moderators")

	// A moderator reads it in Mod Tools' Mod Mail, and leaves a note only moderators see, then answers.
	await viewAs(page, "t2_mod_one")
	await page.locator(".sidebar").getByRole("button", { name: "Message Mods" }).click()
	await page.waitForURL(/\/mod\/emu_test\/modmail$/)
	await page.locator(".modmail-item", { hasText: "Why was my post removed?" }).click()
	await sees(page.getByRole("list", { name: "Messages" }), "It was a real offer.")
	const answering = page.getByRole("form", { name: "Answer" })
	await answering.getByRole("textbox", { name: "Answer" }).fill("Seller. Keep it down.")
	await answering.getByRole("checkbox").click()
	await answering.getByRole("button", { name: "Send" }).click()
	await sees(page.getByRole("list", { name: "Messages" }).getByRole("listitem"), "moderators only")
	// Sent, the form is empty again, checkbox and all.
	await page.getByRole("form", { name: "Answer" }).getByRole("textbox", { name: "Answer" }).fill("It's against the rules here.")
	assert.equal(await page.getByRole("form", { name: "Answer" }).getByRole("checkbox").getAttribute("aria-checked"), "false")
	await page.getByRole("form", { name: "Answer" }).getByRole("button", { name: "Send" }).click()
	await sees(page.getByRole("list", { name: "Messages" }), "It's against the rules here.")

	// Whoever wrote in has the answer in their inbox, by the bell beside their name in General, and not the note, and
	// answers from there.
	await viewAs(page, "t2_player_two")
	await general()
	assert.notEqual(await page.locator("#inbox").getAttribute("data-unseen"), null)
	await page.click("#inbox")
	const inbox = page.getByRole("dialog", { name: "Inbox" })
	await sees(inbox, "It's against the rules here.")
	assert.equal(await inbox.getByText("Seller. Keep it down.").count(), 0)
	await inbox.getByRole("button", { name: "Reply" }).last().click()
	await dialog.locator('[name="body"]').fill("Fair enough.")
	await dialog.getByRole("button", { name: "Send" }).click()
	await gone(page.getByRole("dialog", { name: /^Answer/ }))
	await page.keyboard.press("Escape")
	// Opened, what's in it is seen, and the bell's dot is for what comes after.
	assert.equal(await page.locator("#inbox").getAttribute("data-unseen"), null)
	await viewAs(page, "t2_mod_one")
	await page.goto(`${emulator.url}/mod/emu_test/modmail`)
	await page.locator(".modmail-item", { hasText: "Why was my post removed?" }).click()
	await sees(page.getByRole("list", { name: "Messages" }), "Fair enough.")

	// Reported, the post waits in Mod Tools' queue, and approving it there clears it and goes in the mod log.
	await page.request.post(`${emulator.url}/__emu/act`, { data: { type: "report", targetId: made.id, reason: "Spam", userId: "t2_player_two" } })
	// Mod Mail is a place of its own, with a way out and no Mod Tools beside it.
	assert.equal(await page.locator(".mod-nav").count(), 0)
	await page.getByRole("link", { name: "Exit mod mail" }).click()
	await page.waitForURL(`${emulator.url}/`)
	await page.getByRole("button", { name: "Mod Tools" }).click()
	await page.locator(".mod-nav").getByRole("link", { name: "Queues" }).click()
	await page.getByRole("button", { name: `Approve ${made.id}` }).click()
	await sees(page.locator(".mod-page"), "Queue is clean.")
	await page.locator(".mod-nav").getByRole("link", { name: "Mod Log" }).click()
	await sees(page.locator(".mod-table tbody tr").first(), /approvelink\s*Selling accounts/)
	// Exit is back to the feed.
	await page.locator(".mod-nav").getByRole("link", { name: "Exit mod tools" }).click()
	await page.waitForURL(`${emulator.url}/`)
	await page.setViewportSize({ width: 1280, height: 900 })
})

test("a post's page as Reddit draws it: a way back, threads hung on a line, folding, comment votes and order", { skip }, async () => {
	await openPost()
	await viewAs(page, "t2_mod_one")
	await page.locator(".post .post-title").first().click()
	await page.locator(".post-meta.is-single").waitFor()
	await page.getByLabel("Comment", { exact: true }).first().fill("Who solved it first?")
	await page.getByRole("button", { name: "Comment", exact: true }).click()
	// By its id, since folded it doesn't show what it says.
	const parent = page.locator(`.comment[data-id="${await page.locator(".comment", { hasText: "Who solved it first?" }).first().getAttribute("data-id")}"]`)
	await parent.getByRole("button", { name: "Reply" }).click()
	await parent.getByLabel("Comment", { exact: true }).fill("Me, in nine moves")
	await parent.getByRole("button", { name: "Comment", exact: true }).click()
	const child = parent.locator(".replies .comment", { hasText: "Me, in nine moves" })
	await child.waitFor()

	// Somebody else upvotes the reply: its score is its author's own upvote and theirs.
	await viewAs(page, "t2_player_two")
	await child.getByRole("button", { name: "Upvote" }).click()
	await sees(child.locator('.vote[data-vote="up"]'), "2")

	// Folded, a comment is its author and its time, with its replies gone, and unfolded it's all back.
	await parent.getByRole("button", { name: "Collapse comment" }).click()
	await gone(child)
	await parent.getByRole("button", { name: "Expand comment" }).click()
	await child.waitFor()

	// Oldest first puts the first comment made on the post at the top.
	await page.getByRole("button", { name: "Sort comments by" }).click()
	await page.getByRole("menuitemradio", { name: "Old" }).click()
	type Said = { id: string; postId: string; parentId: string; createdAt: number }
	const said = ((await (await fetch(`${emulator.url}/__emu/state`)).json()) as { comments: Said[] }).comments
	const first = said.filter((one) => one.postId === post.id && one.parentId === post.id).sort((a, b) => a.createdAt - b.createdAt)[0]!
	assert.equal(await page.locator(".comments > .comment").first().getAttribute("data-id"), first.id)

	// The way back is to the subreddit's feed.
	await page.locator(".post .back").click()
	await page.waitForURL(`${emulator.url}/`)
	await viewAs(page, "t2_mod_one")
})

test("About, a user's card, highlights as cards, and Mod Mail's archive", { skip }, async () => {
	await page.goto(`${emulator.url}/`)
	await viewAs(page, "t2_mod_one")
	// With no room for the sidebar, About is a page, with Message Mods on it.
	await page.locator(".sub-tabs").getByRole("link", { name: "About" }).click()
	await page.waitForURL(/\/r\/emu_test\/about\/$/)
	await sees(page.locator(".sidebar.is-page"), "Moderators")
	await page.locator(".sub-tabs").getByRole("link", { name: "Feed" }).click()

	// Somebody's name opens their card, over what can be done about them. A mod note is the app's to write, and goes
	// in the mod log.
	await page.locator(".post .author", { hasText: "u/emu-fixture" }).first().click()
	await sees(page.locator(".user-card"), "u/emu-fixture")
	assert.equal(await page.getByRole("menuitem", { name: "Add mod note" }).count(), 0)
	await page.keyboard.press("Escape")
	const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)
	await emulator.emu.as().run(() => sdk.reddit.addModNote({ subreddit: "emu_test", user: "emu-fixture", note: "Posts a lot of counters" }))
	await page.goto(`${emulator.url}/mod/emu_test/log`)
	await page.getByRole("tab", { name: "Mod notes" }).click()
	await sees(page.locator(".mod-table"), "Posts a lot of counters")

	// Two pinned are two cards over the feed, and neither is in it.
	const pinned = emulator.emu.posts().slice(0, 2)
	for (const one of pinned) await page.request.post(`${emulator.url}/__emu/act`, { data: { type: "moderate", kind: "sticky", targetId: one.id, userId: "t2_mod_one" } })
	await page.goto(`${emulator.url}/`)
	await sees(page.locator(".highlight-card").nth(1), "vote")
	assert.equal(await page.locator(".highlight-card").count(), 2)
	for (const one of pinned) assert.equal(await page.locator(`.posts > .post[data-id="${one.id}"]`).count(), 0)
	for (const one of pinned) await page.request.post(`${emulator.url}/__emu/act`, { data: { type: "moderate", kind: "unsticky", targetId: one.id, userId: "t2_mod_one" } })

	// Flair, from a queue: Reddit's picker, with the subreddit's templates.
	const template = emulator.emu.createFlairTemplate({ text: "Counter", backgroundColor: "#46d160" })
	const counter = emulator.emu.createPost({ title: "Counting in a queue", author: "player_two", text: "One, two." })
	await page.request.post(`${emulator.url}/__emu/act`, { data: { type: "report", targetId: counter.id, reason: "Spam", userId: "t2_player_two" } })
	await page.goto(`${emulator.url}/mod/emu_test/queue`)
	await page.getByRole("button", { name: `Flair ${counter.id}` }).click()
	await page.getByRole("dialog").getByRole("radio", { name: "Counter" }).check()
	await page.getByRole("dialog").getByRole("button", { name: "Apply" }).click()
	await sees(page.locator(`.queue-item[data-id="${counter.id}"] .queue-flair`), "Counter")
	assert.equal(emulator.emu.post(counter.id)!.flair?.templateId, template.id)
	// Its shield doesn't say again what the row has as buttons.
	await page.locator(`.queue-item[data-id="${counter.id}"]`).getByRole("button", { name: "Moderator actions" }).click()
	await page.getByRole("menuitem").first().waitFor()
	assert.deepEqual((await page.getByRole("menuitem").allInnerTexts()).map((text) => text.split("\n")[0]), ["Add NSFW tag", "Add spoiler tag", "Hold with AutoModerator"])
	await page.keyboard.press("Escape")
	await page.getByRole("button", { name: `Approve ${counter.id}` }).click()

	// A conversation is archived from Mod Mail, and is then in Archived.
	const id = await emulator.emu.writeModmail({ from: "player_two", subject: "Archive me", body: "Please" })
	await page.goto(`${emulator.url}/mod/emu_test/modmail`)
	await page.locator(".modmail-item", { hasText: "Archive me" }).click()
	await page.locator(".modmail-thread").getByRole("button", { name: "Archive" }).click()
	await gone(page.locator(".modmail-item", { hasText: "Archive me" }))
	await page.locator(".modmail-folders").getByRole("button", { name: /^Archived/ }).click()
	await sees(page.locator(".modmail-item"), "Archive me")
	const { modmail } = (await (await fetch(`${emulator.url}/__emu/state`)).json()) as { modmail: { id: string; state: string }[] }
	assert.equal(modmail.find((one) => one.id === id)?.state, "archived")
})

test("what the app sets up through the SDK is drawn: its widgets, rules, removal reasons, flair and settings", { skip }, async () => {
	const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)
	const removed = emulator.emu.createPost({ title: "Buy my course", author: "player_two", text: "Cheap." })
	await emulator.emu.as("mod_one").run(async () => {
		const { reddit } = sdk
		await reddit.addWidget({ type: "textarea", subreddit: "emu_test", shortName: "House rules", text: "Counters only, please.", styles: { backgroundColor: "", headerColor: "" } })
		await reddit.createRule("emu_test", { shortName: "Counters only", kind: "all", description: "Nothing else." })
		await reddit.createPostFlairTemplate({ subredditName: "emu_test", text: "Counting", backgroundColor: "#46D160" })
		const reason = await reddit.addSubredditRemovalReason("emu_test", { title: "Off topic", message: "Not a counter." })
		const post = await reddit.getPostById(removed.id)
		await post.remove()
		await post.addRemovalNote({ reasonId: reason })
		await (await reddit.getCurrentSubreddit()).updateSettings({ description: "Where counters count." })
	})
	const wide = await browser!.newPage({ viewport: { width: 1600, height: 900 } })
	try {
		await wide.goto(`${emulator.url}/`)
		await viewAs(wide, "t2_mod_one")
		const sidebar = wide.locator(".sidebar")
		await sees(sidebar.locator('[data-widget="textarea"]'), "Counters only, please.")
		await sees(sidebar.locator('[data-widget="subreddit-rules"]'), "Counters only")
		await sees(sidebar, "Where counters count.")
		const page = async (name: string, text: string) => {
			await wide.goto(`${emulator.url}/mod/emu_test/${name}`)
			await sees(wide.locator(".mod-page"), text)
		}
		await page("rules", "Nothing else.")
		await page("removalreasons", "Not a counter.")
		await page("postflair", "Counting")
		await page("settings", "Where counters count.")
		// What's removed with a reason says which, in the queue and on the post.
		await page("queue", "Queue")
		await wide.getByRole("tab", { name: "Removed" }).click()
		await sees(wide.locator(`.queue-item[data-id="${removed.id}"] .queue-why`), "Off topic")
		await wide.goto(`${emulator.url}${emulator.emu.post(removed.id)!.permalink}`)
		await sees(wide.locator(".post .decided-said"), "Off topic")
	} finally {
		await wide.close()
		await act({ type: "moderate", kind: "approve", targetId: removed.id })
	}
})

test("Activity has a line to each run of the app's server, which opens to what it did and what the app said", { skip }, async () => {
	// A moderator's page has the app flag a post: the app queues a job, and the job removes the post.
	const doomed = await emulator.emu.as("player_two").submit({ title: "Swept away", text: "Soon." })
	await emulator.emu.as("mod_one").post("/api/flag", { id: doomed.id })
	await page.goto(emulator.url)
	await page.getByRole("tab", { name: "Activity" }).click()
	const panel = page.getByRole("tabpanel")
	// The job's run is one line. What it did isn't a line of its own any more: it's inside.
	const run = panel.locator("summary").filter({ hasText: "sweep → 200" }).first()
	await run.waitFor({ timeout: 8000 })
	assert.equal(await panel.locator("summary").filter({ hasText: 'moderated "Swept away"' }).count(), 0)
	await run.click()
	// Which run it is and what it came of, what it did on Reddit, and what the app wrote to the console.
	await sees(panel, /Run \d+ · r\/emu_test · \d+ ms · queued by run \d+, request POST \/api\/flag/)
	await sees(panel, `u/emu-fixture moderated "Swept away" (${doomed.id}): removelink`)
	await sees(panel.locator("pre"), `Sweeping ${doomed.id}`)
	// The request that queued it left nothing in the log, so it's with the other quiet runs, in a line that opens.
	for (const quiet of await panel.locator("summary").filter({ hasText: /\d+ quiet/ }).all()) await quiet.click()
	await panel.locator("summary").filter({ hasText: "POST /api/flag → 200" }).first().click()
	await sees(panel.locator("pre"), `Flagged ${doomed.id} by mod_one`)
	await general()
})

test("a notification the app sends is in its recipient's inbox, opens its post, and says where it wouldn't have been delivered", { skip }, async () => {
	const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)
	const about = emulator.emu.createPost({ title: "Your turn to count", text: "Count up.", author: "mod_one" })
	// One opts in, as a page would have them, and the other doesn't. The app tells them both.
	await emulator.emu.as("player_two").run(() => sdk.notifications.optInCurrentUser())
	await emulator.emu.as().run(() => sdk.notifications.enqueue({ title: "It's your turn", body: "The counter is waiting for you.", recipients: [{ userId: "t2_player_two", link: about.id }, { userId: "t2_mod_one", link: about.id }] }))
	const inbox = page.getByRole("dialog", { name: "Inbox" })
	const notification = inbox.getByRole("article", { name: "Notification: It's your turn" })

	// Somebody who opted in has it, new, and it takes them to the post.
	await viewAs(page, "t2_player_two")
	await general()
	assert.notEqual(await page.locator("#inbox").getAttribute("data-unseen"), null)
	await page.click("#inbox")
	await sees(notification, "The counter is waiting for you.")
	assert.equal(await notification.getByText("not delivered").count(), 0)
	await notification.getByRole("button", { name: "Open" }).click()
	await page.waitForURL(new RegExp(`/comments/${about.id.slice(3)}/`))
	await gone(inbox)

	// Somebody who didn't has it too, marked as one Reddit wouldn't have delivered.
	await viewAs(page, "t2_mod_one")
	await general()
	await page.click("#inbox")
	await sees(notification, "not delivered: they hadn't opted in")
	await page.keyboard.press("Escape")
	await emulator.emu.as("mod_one").delete(about)
})

test("Reset asks before it throws everything away", { skip }, async () => {
	await page.goto(`${emulator.url}/`)
	await viewAs(page, "t2_mod_one")
	const before = emulator.emu.posts().length
	assert.ok(before > 0)
	const asking = page.getByRole("alertdialog")

	// Cancelled, nothing has happened.
	await page.click("#reset")
	await sees(asking.getByRole("heading"), "Start over?")
	await asking.getByRole("button", { name: "Cancel" }).click()
	await gone(asking)
	assert.equal(emulator.emu.posts().length, before)

	// Gone ahead with, Reddit is emptied and seeded again, which here leaves the one post the app makes on arriving.
	await page.click("#reset")
	await asking.getByRole("button", { name: "Reset", exact: true }).click()
	await gone(asking)
	for (let tries = 0; tries < 80 && emulator.emu.posts().some((one) => one.title === "A counter from the menu"); tries++) await page.waitForTimeout(100)
	assert.deepEqual(emulator.emu.posts().filter((one) => one.title === "A counter from the menu"), [])
	await gone(page.locator(".post", { hasText: "A counter from the menu" }))
})

test("nothing went wrong in the pages along the way", { skip }, () => {
	assert.deepEqual(problems, [])
})

test("any number of shells can be open at once, and each hears of what changes", { skip }, async () => {
	// A browser allows six connections to a host at once, and each shell keeps one for as long as it's open: with
	// those, a sixth couldn't load. Kept up with over a WebSocket, which isn't counted among them, any number can.
	const context = await browser!.newContext({ viewport: { width: 1000, height: 700 } })
	try {
		const shells: Page[] = []
		for (let i = 0; i < 8; i++) {
			const shellPage = await context.newPage()
			await shellPage.goto(emulator.url)
			// Loaded, and drawn: the tools, and the subreddit's page, whatever's in its feed by now.
			await shellPage.getByRole("tablist", { name: "Tools" }).waitFor({ timeout: 8000 })
			await shellPage.locator(".sub-header").waitFor({ timeout: 8000 })
			shells.push(shellPage)
		}
		const said = await emulator.emu.user("player_two").submit({ title: "Seen in every shell", text: "Hello, all eight." })
		for (const shellPage of shells) await sees(shellPage.locator(".post-title"), "Seen in every shell")
		await emulator.emu.user("player_two").delete(said)
	} finally {
		await context.close()
	}
})
