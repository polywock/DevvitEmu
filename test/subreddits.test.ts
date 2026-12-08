import assert from "node:assert/strict"
import { createRequire } from "node:module"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { chromium, type Browser } from "playwright-core"
import { startEmulator, type Emulator } from "../src/emulator.ts"
import { ask, choose, pagesAre } from "./support.ts"

/**
 * The fixture app installed on two subreddits. An app has one server and is told with every request which subreddit
 * it's for. Everything else is a subreddit's own, and little crosses between them: a wiki can be read from anywhere.
 * It has a file to itself because an emulator is the whole of Devvit's runtime for its process.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
/** The fixture's own Devvit, for running a line of app code as someone, somewhere. */
const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)

let emulator: Emulator
let shell: URL
let pages: URL

// The one check that needs a browser is skipped where there's no Chrome, except in CI.
let browser: Browser | undefined
let noBrowser: string | false = false
try {
	browser = await chromium.launch({ channel: process.env.EMU_BROWSER_CHANNEL ?? "chrome" })
} catch (error) {
	if (process.env.CI) throw error
	noBrowser = `no browser to drive (${(error as Error).message.split("\n")[0]})`
}

before(async () => {
	emulator = await startEmulator({ root: path.join(here, "fixtures/app"), open: false, port: 5926, configFile: path.join(here, "fixtures/subreddits.config.ts") })
	assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
	shell = new URL(emulator.url)
	pages = new URL(emulator.webviewUrl)
})
after(async () => {
	await browser?.close()
	await emulator?.close()
})

const state = async (subreddit?: string) => (await ask(shell, `/__emu/state${subreddit ? `?subreddit=${subreddit}` : ""}`)).body
const act = (subreddit: string, body: Record<string, unknown>) => ask(shell, `/__emu/act?subreddit=${subreddit}`, { body })

test("the app is installed on each subreddit, and each is told so", async () => {
	const { emu } = emulator
	assert.deepEqual(emu.subreddits.map((one) => one.name), ["emu_home", "emu_away"])
	assert.equal(emu.subreddit.name, "emu_home")
	assert.equal(emu.in("emu_away").subreddit.name, "emu_away")
	assert.throws(() => emu.in("emu_nowhere"), /the app isn't installed on r\/emu_nowhere/)

	// Asked for nothing in particular, the shell is told of the first. Each is asked for by name.
	const [home, away] = [await state(), await state("emu_away")]
	assert.deepEqual([home.subreddit.name, away.subreddit.name], ["emu_home", "emu_away"])
	assert.deepEqual(home.subreddits.map((one: { name: string }) => one.name), ["emu_home", "emu_away"])
	assert.deepEqual((await state("EMU_AWAY")).subreddit.name, "emu_away")
	assert.deepEqual([(await ask(shell, "/__emu/state?subreddit=emu_nowhere")).status, (await ask(shell, "/__emu/state?subreddit=emu_nowhere")).body.error], [404, "The app isn't installed on r/emu_nowhere"])

	// Its `onAppInstall` posts a welcome, and did on each: a post of its own each, with an id no other post has.
	assert.deepEqual([home.posts.map((post: { title: string }) => post.title), away.posts.map((post: { title: string }) => post.title)], [["Welcome"], ["Welcome"]])
	assert.notEqual(home.posts[0].id, away.posts[0].id)
	assert.match(away.posts[0].permalink, /^\/r\/emu_away\/comments\//)
})

test("a request is for the subreddit it's made on", async () => {
	const { emu } = emulator
	// As the seed makes one, for someone on each.
	assert.equal((await emu.as("mod_one").get<{ subredditName: string }>("/api/whoami")).subredditName, "emu_home")
	assert.equal((await emu.in("emu_away").as("mod_one").get<{ subredditName: string }>("/api/whoami")).subredditName, "emu_away")
	// As a page makes one: the shell names its frame for the subreddit it's shown on, and the page's token says which.
	const post = (await state("emu_away")).posts[0]
	const bridge = (await ask(shell, `/__emu/bridge?${new URLSearchParams({ subreddit: "emu_away", post: post.id, mode: "inline", user: "t2_player_two" })}`)).body
	const context = JSON.parse(bridge.name)
	const asked = (await ask(pages, "/api/whoami", { headers: { authorization: `Bearer ${context.webbitToken}` } })).body
	assert.deepEqual([asked.subredditName, asked.username, asked.postId], ["emu_away", "player_two", post.id])
	// And app code run as someone there finds itself there, as does `emu` imported by whatever it calls.
	const { emu: imported } = await import("../src/index.ts")
	assert.equal(imported.subreddit.name, "emu_home")
	await emu.in("emu_away").as("player_two").run(async () => {
		assert.equal(imported.subreddit.name, "emu_away")
		assert.equal(sdk.context.subredditName, "emu_away")
		assert.equal((await sdk.reddit.getCurrentSubreddit()).name, "emu_away")
		// Who it lets in is its own too: the config says this one is public, and the other is left as a playtest's is.
		assert.equal((await sdk.reddit.getCurrentSubreddit()).type, "public")
	})
	await emu.as("mod_one").run(async () => assert.equal((await sdk.reddit.getCurrentSubreddit()).type, "private"))
})

test("each subreddit has its own Redis, posts and scheduled jobs", async () => {
	const { emu } = emulator
	const away = emu.in("emu_away")
	// Redis: what's remembered on one isn't on the other, and the shell lists each one's keys for it alone.
	await away.as("mod_one").post("/api/remember")
	assert.equal((await away.as("mod_one").get<{ remembered: string | null }>("/api/remember")).remembered, "yes")
	assert.equal((await emu.as("mod_one").get<{ remembered: string | null }>("/api/remember")).remembered, null)
	const keys = async (subreddit: string) => ((await ask(shell, `/__emu/redis?subreddit=${subreddit}`)).body.keys as { key: string }[]).map((entry) => entry.key)
	assert.ok((await keys("emu_away")).includes("remembered"))
	assert.ok(!(await keys("emu_home")).includes("remembered"))

	// Posts: one made on a subreddit is on that subreddit, and its triggers go to that installation.
	const made = await away.as("mod_one").submit({ title: "Only here", text: "Posted on the second." })
	assert.equal(away.posts().some((post) => post.id === made.id), true)
	assert.equal(emu.posts().some((post) => post.id === made.id), false)
	await new Promise((resolve) => setTimeout(resolve, 300))
	const triggered = async (where: typeof emu) => (await where.as("mod_one").get<{ triggered: { type: string; post?: { id: string }; subreddit?: { name: string } }[] }>("/api/triggered")).triggered
	const there = (await triggered(away)).filter((sent) => sent.post?.id === made.id)
	assert.ok(there.length > 0, "the post's triggers reached the subreddit it was made on")
	assert.deepEqual([...new Set(there.map((sent) => sent.subreddit?.name))], ["emu_away"])
	assert.equal((await triggered(emu)).some((sent) => sent.post?.id === made.id), false)

	// A task run on one is run for that one, and a job started on one waits there.
	await away.runTask("tick")
	assert.deepEqual([(await keys("emu_away")).includes("ticks"), (await keys("emu_home")).includes("ticks")], [true, false])
	await away.as("mod_one").post("/api/later", { ms: 3_600_000 })
	assert.deepEqual([(await state("emu_away")).jobs.length, (await state("emu_home")).jobs.length], [1, 0])
})

test("each subreddit has its own moderators and its own settings", async () => {
	const moderators = async (subreddit: string) => ((await state(subreddit)).users as { name: string; moderator: boolean }[]).filter((user) => user.moderator).map((user) => user.name)
	// The same people are on both. Who moderates is as the config says of each.
	assert.deepEqual([await moderators("emu_home"), await moderators("emu_away")], [["mod_one"], ["player_two"]])

	const { emu } = emulator
	const set = async (where: typeof emu) => where.as("mod_one").get<Record<string, unknown>>("/api/settings")
	// The config gives one subreddit a setting of its own.
	assert.deepEqual([(await set(emu)).welcomeMessage, (await set(emu.in("emu_away"))).welcomeMessage], ["Welcome!", "Bienvenue !"])
	// What a moderator saves is saved for the subreddit they moderate, and not by someone who doesn't.
	const refused = await act("emu_away", { type: "settings", values: { welcomeMessage: "Salut" }, userId: "t2_mod_one" })
	assert.deepEqual([refused.status, refused.body.error], [400, "Only a moderator can change the subreddit's settings"])
	assert.equal((await act("emu_away", { type: "settings", values: { welcomeMessage: "Salut" }, userId: "t2_player_two" })).body.ok, true)
	assert.deepEqual([(await set(emu)).welcomeMessage, (await set(emu.in("emu_away"))).welcomeMessage], ["Welcome!", "Salut"])
	// The app's own settings are the same wherever it's installed.
	assert.equal((await act("emu_home", { type: "settings", values: { openaiApiKey: "sk-from-the-form" }, userId: "t2_mod_one" })).body.ok, true)
	assert.deepEqual([(await set(emu)).openaiApiKey, (await set(emu.in("emu_away"))).openaiApiKey], ["sk-from-the-form", "sk-from-the-form"])
})

test("what one subreddit writes in its wiki, the other reads", async () => {
	const { emu } = emulator
	const { reddit } = sdk
	await emu.as("mod_one").run(async () => {
		await reddit.createWikiPage({ subredditName: "emu_home", page: "shared/words", content: "{\"today\": \"atlas\"}", reason: "" })
	})
	await emu.in("emu_away").as("player_two").run(async () => {
		// Read from where it was written, by the installation on the other.
		assert.equal((await reddit.getWikiPage("emu_home", "shared/words")).content, "{\"today\": \"atlas\"}")
		// It's no page of this subreddit's wiki.
		await assert.rejects(() => reddit.getWikiPage("emu_away", "shared/words"), /404 Not Found/)
	})
	await emu.as("mod_one").run(async () => {
		await reddit.updateWikiPage({ subredditName: "emu_home", page: "shared/words", content: "{\"today\": \"basin\"}", reason: "" })
	})
	await emu.in("emu_away").as("player_two").run(async () => assert.equal((await reddit.getWikiPage("emu_home", "shared/words")).content, "{\"today\": \"basin\"}"))
})

test("the shell lists each subreddit's own wiki, to read, and writes none of them", async () => {
	const { emu } = emulator
	const pages = async (subreddit?: string) => ((await ask(shell, `/__emu/wiki${subreddit ? `?subreddit=${subreddit}` : ""}`)).body.pages as { subreddit: string; page: string; revisions: number }[]).map((page) => `${page.subreddit}/${page.page}`)
	const page = async (of: string, name: string) => (await ask(shell, `/__emu/wiki/page?${new URLSearchParams({ of, page: name })}`)).body
	// What the app wrote on the first subreddit, in the test before this, is the first's. The second has its own.
	emu.in("emu_away").writeWiki("local/notes", "Ici")
	assert.deepEqual(await pages(), ["emu_home/shared/words"])
	assert.deepEqual(await pages("emu_away"), ["emu_away/local/notes"])
	// A page of another's is still read by name, as the app reads one.
	const words = await page("emu_home", "shared/words")
	assert.deepEqual([words.found, words.content, words.revisions.length, words.revisions[0].by], [true, "{\"today\": \"basin\"}", 2, "emu-fixture"])
	assert.deepEqual(await page("emu_home", "shared/nothing"), { found: false })
	// What's in a wiki is the app's to write, or the seed's: the shell only reads it.
	const refused = await act("emu_home", { type: "wikiWrite", page: "shared/words", content: "x", userId: "t2_mod_one" })
	assert.deepEqual([refused.status, refused.body.error], [400, 'Unknown action "wikiWrite"'])
})

test("the shell shows one subreddit at a time, and goes from one to another", { skip: noBrowser }, async () => {
	const page = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
	const problems: string[] = []
	page.on("pageerror", (error) => problems.push(String(error)))
	page.on("console", (message) => message.type() === "error" && problems.push(message.text()))
	const sees = (selector: string, text: string | RegExp) => page.locator(selector).filter({ hasText: text }).first().waitFor({ timeout: 8000 })
	const inline = () => page.frameLocator('.post iframe[title="Post"]')
	try {
		const [home, away] = [(await state()).posts[0], (await state("emu_away")).posts.find((post: { title: string }) => post.title === "Welcome")]
		// It opens on the first, with a way to choose another, and the app's page there is told where it is.
		await page.goto(emulator.url)
		await page.locator(`.post[data-id="${home.id}"]`).waitFor({ timeout: 8000 })
		assert.equal(await page.locator("#subreddit").getAttribute("data-value"), "emu_home")
		await inline().locator("#who").filter({ hasText: "in r/emu_home" }).first().waitFor({ timeout: 8000 })

		// The other, chosen: its own address, its own posts, its own moderator, and a page that's told it's there.
		await choose(page, "#subreddit", "emu_away")
		await page.waitForURL(`${emulator.url}/r/emu_away/`)
		await page.locator(`.post[data-id="${away.id}"]`).waitFor({ timeout: 8000 })
		assert.equal(await page.locator(`.post[data-id="${home.id}"]`).count(), 0)
		await inline().first().locator("#who").filter({ hasText: "in r/emu_away" }).first().waitFor({ timeout: 8000 })
		// Who's a moderator is that subreddit's: player_two is one there.
		await page.click("#viewer")
		await page.locator('[role="menuitemradio"]', { hasText: "u/player_two (mod)" }).waitFor({ timeout: 8000 })
		await page.keyboard.press("Escape")
		// The General tab is about the subreddit that's shown.
		await sees("#pane", "r/emu_away")

		// A post's page there, and a comment made on it, which is that subreddit's and not the other's.
		await page.click(`.post[data-id="${away.id}"] .post-title`)
		await page.waitForURL(new RegExp(`/r/emu_away/comments/${away.id.slice(3)}/`))
		await page.getByLabel("Comment", { exact: true }).fill("Bonjour")
		await page.getByRole("button", { name: "Comment", exact: true }).click()
		await sees(".comment-body", "Bonjour")
		assert.deepEqual([(await state("emu_away")).comments.length, (await state()).comments.length], [1, 0])
		// Back is to that subreddit's feed, and the address of one opens on it.
		await page.click(".back")
		await page.waitForURL(`${emulator.url}/r/emu_away/`)
		await page.goto(`${emulator.url}/r/emu_away/`)
		await page.locator(`.post[data-id="${away.id}"]`).waitFor({ timeout: 8000 })
		assert.equal(await page.locator("#subreddit").getAttribute("data-value"), "emu_away")
		// And the first again, from the other.
		await choose(page, "#subreddit", "emu_home")
		await page.waitForURL(`${emulator.url}/`)
		await page.locator(`.post[data-id="${home.id}"]`).waitFor({ timeout: 8000 })

		// A post asked for by its id is found on whichever subreddit it's on.
		await page.goto(`${emulator.url}/?post=${away.id}`)
		await page.waitForURL(new RegExp(`/r/emu_away/comments/${away.id.slice(3)}/`))
		await page.locator(`.post[data-id="${away.id}"]`).waitFor({ timeout: 8000 })

		// Mod Tools' Wiki: the subreddit's own pages, read as the app writes them, and not another's.
		await page.goto(`${emulator.url}/mod/emu_home/wiki`)
		await page.locator('.mod-wiki-line[data-page="shared/words"]').waitFor({ timeout: 8000 })
		assert.equal(await page.locator('.mod-wiki-line[data-page="local/notes"]').count(), 0)
		// The second's are for its own moderator.
		await page.goto(`${emulator.url}/mod/emu_away/wiki`)
		await choose(page, "#viewer", "t2_player_two")
		// A page's line opens it in place, and again closes it.
		await page.locator('.mod-wiki-line[data-page="local/notes"]').click()
		const read = page.getByRole("region", { name: "The wiki page local/notes" })
		await read.getByLabel("Content").filter({ hasText: "Ici" }).waitFor({ timeout: 8000 })
		assert.equal(await read.getByRole("textbox").count(), 0)
		emulator.emu.in("emu_away").writeWiki("local/notes", "Écrit ailleurs")
		await read.getByLabel("Content").filter({ hasText: "Écrit ailleurs" }).waitFor({ timeout: 8000 })
		await page.locator('.mod-wiki-line[data-page="local/notes"]').click()
		await read.getByLabel("Content").waitFor({ state: "detached", timeout: 8000 })
		await choose(page, "#viewer", "t2_mod_one")
		// And the dock has no Wiki of its own.
		await page.getByRole("button", { name: "Add a panel" }).click()
		await page.getByRole("menuitem").first().waitFor()
		assert.equal(await page.getByRole("menuitem", { name: /^Wiki/ }).count(), 0)
		await page.keyboard.press("Escape")

		// With pages stacked, going to another subreddit puts it on top, and back shows the first as it was left.
		await page.goto(emulator.url)
		await pagesAre(page, "stacked")
		try {
			await page.goto(emulator.url)
			const first = () => page.frameLocator(`.view:not([hidden]) .post[data-id="${home.id}"] iframe[title="Post"]`)
			await first().locator("#clock").click()
			const held = await first().locator("#now").innerText()
			assert.notEqual(held, "")
			await choose(page, "#subreddit", "emu_away")
			await page.locator(`.view:not([hidden]) .post[data-id="${away.id}"]`).waitFor({ timeout: 8000 })
			assert.equal(await page.locator(".view").count(), 2)
			await page.goBack()
			await page.locator(`.view:not([hidden]) .post[data-id="${home.id}"]`).waitFor({ timeout: 8000 })
			assert.equal(await first().locator("#now").innerText(), held)
		} finally {
			await pagesAre(page, "kept")
		}
		assert.deepEqual(problems, [])
	} finally {
		await page.close()
	}
})

test("starting again fills every subreddit again", async () => {
	await emulator.reset()
	const [home, away] = [await state(), await state("emu_away")]
	assert.deepEqual([home.posts.map((post: { title: string }) => post.title), away.posts.map((post: { title: string }) => post.title)], [["Welcome"], ["Welcome"]])
	// What was kept is gone, but for what being installed again wrote.
	const kept = ((await ask(shell, "/__emu/redis?subreddit=emu_away")).body.keys as { key: string }[]).map((entry) => entry.key)
	assert.deepEqual([kept.includes("remembered"), kept.includes("ticks")], [false, false])
	assert.equal((await state("emu_away")).jobs.length, 0)
	assert.equal((await emulator.emu.in("emu_away").as("mod_one").get<Record<string, unknown>>("/api/settings")).welcomeMessage, "Bienvenue !")
})

test("an app reads anything of another subreddit's, and changes only its wiki, where it's installed", async () => {
	const { emu } = emulator
	const { reddit } = sdk
	const away = emu.in("emu_away")
	const theirs = away.createPost({ title: "On the other", text: "Read from the first." })
	const said = away.addComment({ on: theirs, author: "player_two", text: "Said there." })
	const elsewhere = emu.elsewhere("emu_elsewhere")
	const stranger = elsewhere.createPost({ title: "Somebody else's" })
	elsewhere.writeWiki("index", "Their own page.")
	assert.deepEqual([stranger.kind, stranger.authorName, stranger.subredditName, elsewhere.subreddit.name], ["self", "mod_one", "emu_elsewhere", "emu_elsewhere"])
	assert.throws(() => emu.elsewhere("emu_away"), /the app is installed on r\/emu_away\. Use `emu.in\("emu_away"\)`/)

	await emu.as("mod_one").run(async () => {
		// Posts, comments, listings and the subreddit itself: all read from here, as Reddit was recorded to let an app.
		const read = await reddit.getPostById(theirs.id)
		assert.deepEqual([read.subredditName, read.body, read.numberOfComments, read.permalink.startsWith("/r/emu_away/comments/")], ["emu_away", "Read from the first.", 1, true])
		assert.equal((await reddit.getCommentById(said.id)).subredditName, "emu_away")
		assert.deepEqual((await reddit.getComments({ postId: theirs.id }).all()).map((comment: { id: string }) => comment.id), [said.id])
		assert.ok((await reddit.getNewPosts({ subredditName: "emu_away" }).all()).some((post: { id: string }) => post.id === theirs.id))
		assert.deepEqual([(await reddit.getSubredditByName("emu_away")).type, (await reddit.getSubredditInfoByName("emu_away")).type, (await reddit.getSubredditInfoByName("emu_home")).type], ["public", "public", "private"])
		// One the app isn't on is read the same.
		assert.equal((await reddit.getPostById(stranger.id)).subredditName, "emu_elsewhere")
		assert.equal((await reddit.getWikiPage("emu_elsewhere", "index")).content, "Their own page.")
		const found = await reddit.getSubredditByName("emu_elsewhere")
		assert.deepEqual([found.name, found.type, (await reddit.getNewPosts({ subredditName: "emu_elsewhere" }).all()).length], ["emu_elsewhere", "public", 1])
		// And one there isn't is answered as Reddit answers a name nobody has.
		await assert.rejects(() => reddit.getSubredditByName("emu_nowhere"), /404 Not Found.*`elsewhere` in the emulator config/)
		await assert.rejects(() => reddit.getNewPosts({ subredditName: "emu_nowhere" }).all(), /404 Not Found/)

		// Nothing of another subreddit's is changed from here, though the app is on it and moderates it.
		const here = sdk.context.subredditId
		await assert.rejects(() => reddit.submitComment({ id: theirs.id, text: "From the first." }), new RegExp(`this action is only allowed inside the current subreddit: ${here}$`))
		await assert.rejects(() => read.lock(), new RegExp(`this action is only allowed inside the current subreddit: ${here}$`))
		await assert.rejects(() => read.remove(), /only allowed inside the current subreddit/)
		await assert.rejects(() => reddit.submitPost({ subredditName: "emu_away", title: "From the first", text: "" }), /this action is only allowed inside the current subreddit: r\/emu_home$/)
		await assert.rejects(() => reddit.submitCustomPost({ subredditName: "emu_away", title: "From the first" }), /this action is only allowed inside the current subreddit: r\/emu_home$/)
		assert.deepEqual([away.posts().filter((post) => post.title === "From the first").length, away.post(theirs)?.locked], [0, false])

		// Except its wiki, which an app writes wherever it's installed. The edit is that subreddit's moderators' doing.
		await reddit.updateWikiPage({ subredditName: "emu_away", page: "shared/from-home", content: "Written from the first.", reason: "" })
		assert.equal(away.wikiPage("shared/from-home"), "Written from the first.")
		await assert.rejects(() => reddit.updateWikiPage({ subredditName: "emu_elsewhere", page: "index", content: "Mine now.", reason: "" }), /403 Forbidden.*it isn't installed on r\/emu_elsewhere/)
	})
	await away.as("mod_one").run(async () => assert.ok((await reddit.getModerationLog({ subredditName: "emu_away", type: "wikirevise" }).all()).length >= 1))
})
