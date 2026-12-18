import assert from "node:assert/strict"
import { createRequire } from "node:module"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { PostInfo } from "../src/config.ts"
import { startEmulator, type Emulator } from "../src/emulator.ts"
import { ask, communityStatusOf } from "./support.ts"

/**
 * Triggers: each is sent when the thing it's about happens, whether the app did it through the SDK or someone did
 * it in the shell, and carries the event Reddit's documentation describes. The fixture app keeps every one it gets.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const sdk = await import(pathToFileURL(createRequire(path.join(here, "fixtures/app/package.json")).resolve("@devvit/web/server")).href)

let emulator: Emulator
let shell: URL
let pages: URL
let post: PostInfo
let textPost: PostInfo

before(async () => {
	emulator = await startEmulator({ root: path.join(here, "fixtures/app"), open: false, port: 5906, configFile: path.join(here, "fixtures/app.config.ts") })
	await emulator.ready
	shell = new URL(emulator.url)
	pages = new URL(emulator.webviewUrl)
	// Made now, so the app is sent what Reddit sends: the app's own through the SDK, and somebody's text post.
	const made = await emulator.emu.as().run(() => sdk.reddit.submitCustomPost({ title: "A counter", postData: { kind: "counter" } }))
	post = emulator.emu.post(made.id)!
	textPost = await emulator.emu.as("player_two").submit({ title: "Rules", text: "Be kind." })
})
after(() => emulator?.close())

type Sent = Record<string, any>
const sent = async (): Promise<Sent[]> => (await ask(pages, "/api/triggered")).body.triggered
/** The newest trigger of a type that `matches`, waited for: triggers are sent after the thing that set them off. */
const got = async (type: string, matches: (event: Sent) => boolean = () => true): Promise<Sent> => {
	for (let waited = 0; waited < 3000; waited += 25) {
		const found = (await sent()).findLast((event) => event.type === type && matches(event))
		if (found) return found
		await new Promise((resolve) => setTimeout(resolve, 25))
	}
	throw new Error(`No ${type} trigger arrived. Got: ${(await sent()).map((event) => event.type).join(", ") || "none"}`)
}
const act = (body: Record<string, unknown>) => ask(shell, "/__emu/act", { body })
const mod = "t2_mod_one"
const player = "t2_player_two"

test("posts and comments being made, edited and deleted", async () => {
	assert.equal((await got("PostSubmit", (event) => event.post.id === post.id)).author.name, "emu-fixture")
	assert.equal((await got("PostCreate", (event) => event.post.id === textPost.id)).author.name, "player_two")

	const comment = (await act({ type: "comment", parentId: post.id, text: "First!", userId: player })).body
	const submitted = await got("CommentSubmit")
	assert.deepEqual([submitted.comment.id, submitted.comment.body, submitted.author.name, submitted.post.id, submitted.subreddit.name], [comment.id, "First!", "player_two", post.id, "emu_test"])
	assert.equal((await got("CommentCreate")).comment.id, comment.id)

	// The app edits through the SDK. The event has the new text, and nothing for the old: Reddit sends it empty.
	await emulator.emu.as().run(async () => {
		await (await sdk.reddit.getCommentById(comment.id)).edit({ text: "First, edited" })
		await (await sdk.reddit.getPostById(textPost.id)).edit({ text: "Be kind. Be brief." })
	})
	const edited = await got("CommentUpdate")
	assert.deepEqual([edited.comment.body, edited.previousBody, edited.post.id], ["First, edited", "", post.id])
	const rewritten = await got("PostUpdate")
	assert.deepEqual([rewritten.post.id, rewritten.post.selftext, rewritten.previousBody], [textPost.id, "Be kind. Be brief.", ""])

	await act({ type: "deleteComment", commentId: comment.id, userId: player })
	const deleted = await got("CommentDelete")
	// Deleted by its author, which is what source 1 says.
	assert.deepEqual([deleted.commentId, deleted.postId, deleted.parentId, deleted.source], [comment.id, post.id, post.id, 1])
})

test("a comment that calls on the app by name", async () => {
	await act({ type: "comment", parentId: post.id, text: "Nothing to see", userId: player })
	const calling = (await act({ type: "comment", parentId: post.id, text: "hey u/emu-fixture roll 2d6\nthanks", userId: player })).body
	const mention = await got("MentionInCommentCreate")
	assert.equal(mention.comment.id, calling.id)
	assert.deepEqual(mention.mentions.items, [{ user: mention.mentions.items[0].user, params: { raw: "roll 2d6", args: ["roll", "2d6"] } }])
	assert.equal(mention.mentions.items[0].user.name, "emu-fixture")
	assert.equal((await sent()).filter((event) => event.type === "MentionInCommentCreate").length, 1)
})

test("a post being marked NSFW or a spoiler, by the app or by someone", async () => {
	await emulator.emu.as().run(async () => (await sdk.reddit.getPostById(post.id)).markAsNsfw())
	const nsfw = await got("PostNsfwUpdate")
	// The author of the event is whoever changed it: here the app.
	assert.deepEqual([nsfw.post.id, nsfw.isNsfw, nsfw.author.name], [post.id, true, "emu-fixture"])

	assert.equal((await act({ type: "mark", postId: post.id, what: "spoiler", value: true, userId: mod })).status, 200)
	const spoiler = await got("PostSpoilerUpdate")
	assert.deepEqual([spoiler.isSpoiler, spoiler.author.name], [true, "mod_one"])
	// Someone who neither wrote it nor moderates can't.
	assert.equal((await act({ type: "mark", postId: post.id, what: "nsfw", value: false, userId: player })).status, 400)
})

test("reports, which say why and not who", async () => {
	const comment = (await act({ type: "comment", parentId: post.id, text: "Buy my course", userId: player })).body
	await act({ type: "report", targetId: post.id, reason: "Off topic", userId: player })
	const onPost = await got("PostReport")
	assert.deepEqual([onPost.post.id, onPost.reason, onPost.post.numReports], [post.id, "Off topic", 1])
	assert.equal("author" in onPost, false)

	await act({ type: "report", targetId: comment.id, reason: "Spam", userId: mod })
	await emulator.emu.as().run(async () => sdk.reddit.report(await sdk.reddit.getCommentById(comment.id), { reason: "Spam again" }))
	const onComment = await got("CommentReport", (event) => event.reason === "Spam again")
	assert.deepEqual([onComment.comment.id, onComment.comment.numReports], [comment.id, 2])
	await emulator.emu.as().run(async () => assert.equal((await sdk.reddit.getCommentById(comment.id)).numReports, 2))
	assert.equal((await act({ type: "report", targetId: post.id, reason: "x", userId: "none" })).status, 400)
})

test("what moderators do goes in the log, whether the app does it or a person", async () => {
	const comment = (await act({ type: "comment", parentId: post.id, text: "Rude", userId: player })).body
	await emulator.emu.as().run(async () => (await sdk.reddit.getCommentById(comment.id)).remove())
	const removed = await got("ModAction", (event) => event.action === "removecomment")
	assert.deepEqual([removed.moderator.name, removed.targetComment.id, removed.targetUser.name, removed.targetPost], ["emu-fixture", comment.id, "player_two", undefined])
	// Nothing names the action itself: Reddit sends no id with it.
	assert.equal("id" in removed, false)
	assert.ok(!Number.isNaN(Date.parse(removed.actionedAt)))
	// A removal is a deletion too, as far as that trigger goes, and source 3 says a moderator did it.
	assert.deepEqual([(await got("CommentDelete", (event) => event.commentId === comment.id)).source], [3])

	assert.equal((await act({ type: "moderate", kind: "approve", targetId: comment.id, userId: mod })).status, 200)
	assert.equal((await got("ModAction", (event) => event.action === "approvecomment")).moderator.name, "mod_one")
	await act({ type: "moderate", kind: "lock", targetId: post.id, userId: mod })
	assert.equal((await got("ModAction", (event) => event.action === "lock")).targetPost.id, post.id)
	await emulator.emu.as().run(async () => (await sdk.reddit.getPostById(post.id)).sticky())
	assert.equal((await got("ModAction", (event) => event.action === "sticky")).targetPost.id, post.id)

	const refused = await act({ type: "moderate", kind: "remove", targetId: post.id, userId: player })
	assert.deepEqual([refused.status, refused.body.error], [400, "Only a moderator can do that"])
})

test("a post's flair changing", async () => {
	await emulator.emu.as().run(async () => sdk.reddit.setPostFlair({ subredditName: "emu_test", postId: post.id, text: "Solved" }))
	const flaired = await got("PostFlairUpdate")
	// The author is whoever changed it, and the flair is on the post.
	assert.deepEqual([flaired.post.id, flaired.post.linkFlair.text, flaired.author.name], [post.id, "Solved", "emu-fixture"])
	// The SDK sends "dark" for the text's colour with every flair. Reddit gives it only with a colour behind it.
	assert.deepEqual(flaired.post.linkFlair, { text: "Solved", cssClass: "", templateId: "", backgroundColor: "", textColor: "" })
	// The app flaired its own post, which isn't moderation. Flairing someone else's is.
	assert.equal((await sent()).some((event) => event.type === "ModAction" && event.action === "editflair"), false)
	await emulator.emu.as().run(async () => sdk.reddit.setPostFlair({ subredditName: "emu_test", postId: textPost.id, text: "Seen", backgroundColor: "#ff4500", textColor: "light" }))
	const theirs = await got("ModAction", (event) => event.action === "editflair")
	assert.deepEqual([theirs.targetPost.id, theirs.targetPost.linkFlair.backgroundColor, theirs.targetPost.linkFlair.textColor], [textPost.id, "#ff4500", "light"])
	await emulator.emu.as().run(async () => sdk.reddit.removePostFlair("emu_test", post.id))
	// With no flair, every part of it is there and empty.
	assert.equal((await got("PostFlairUpdate", (event) => event.post.id === post.id && event.post.linkFlair.text === "")).post.id, post.id)
})

test("AutoModerator holding something back", async () => {
	const before = (await sent()).filter((event) => event.type === "PostDelete").length
	await act({ type: "automod", targetId: textPost.id, reason: "Account too new", userId: mod })
	const held = await got("AutomoderatorFilterPost")
	// Here, unlike everywhere else, the author is a name.
	assert.deepEqual([held.post.id, held.reason, held.author], [textPost.id, "Account too new", "player_two"])
	assert.ok(!Number.isNaN(Date.parse(held.removedAt)))
	// It's out of the feed, still there for a moderator, and no deletion was announced for it.
	assert.equal(emulator.emu.posts().some((found) => found.id === textPost.id), false)
	const state = (await ask(shell, "/__emu/state")).body
	assert.equal(state.posts.find((found: Sent) => found.id === textPost.id).removed, true)
	assert.equal((await sent()).filter((event) => event.type === "PostDelete").length, before)
})

test("triggers sent by hand carry the event Reddit would send", async () => {
	for (const [name, check] of [
		// As Reddit sends it: the installer by id alone, and the subreddit by its id and name, the rest left empty.
		["onAppUpgrade", (event: Sent) => assert.deepEqual([event.installer.id, event.installer.name, event.subreddit.name, event.subreddit.title], ["t2_mod_one", "", "emu_test", ""])],
		["onPostFlairUpdate", (event: Sent) => assert.deepEqual([event.post.id, event.author.name], [post.id, "emu-fixture"])],
		["onModMail", (event: Sent) => assert.deepEqual([event.conversationId, event.conversationSubreddit.name, event.messageAuthor.name], ["ModmailConversation_emu1", "emu_test", "mod_one"])],
		["onAutomoderatorFilterComment", (event: Sent) => assert.equal(typeof event.author, "string")],
		["onModAction", (event: Sent) => assert.deepEqual([event.action, event.targetPost.id], ["approvelink", post.id])],
	] as const) {
		const count = (await sent()).length
		assert.equal((await act({ type: "trigger", name, postId: post.id, userId: mod })).status, 200, name)
		const event = (await sent()).at(-1)!
		assert.equal((await sent()).length, count + 1, name)
		assert.equal(event.type, name.slice(2), name)
		assert.equal(event.subreddit.name, "emu_test", name)
		check(event)
	}
})

test("somebody posting and editing from the shell", async () => {
	const made = await act({ type: "post", title: "Is this a bot?", text: "Asking for a friend.", userId: player })
	assert.equal(made.status, 200)
	const submitted = await got("PostSubmit", (event) => event.post.id === made.body.id)
	assert.deepEqual([submitted.author.name, submitted.post.title, submitted.post.selftext], ["player_two", "Is this a bot?", "Asking for a friend."])
	assert.equal((await got("PostCreate", (event) => event.post.id === made.body.id)).author.name, "player_two")
	const link = await act({ type: "post", title: "A link", link: "https://example.com/thing", userId: player })
	assert.equal((await got("PostSubmit", (event) => event.post.id === link.body.id)).post.url, "https://example.com/thing")
	// A link with words under it, as Reddit's form has a body box under the link too.
	const worded = await act({ type: "post", title: "A link, explained", link: "https://example.com/other", text: "Have a look.", userId: player })
	assert.deepEqual(((await got("PostSubmit", (event) => event.post.id === worded.body.id)).post as Sent).selftext, "Have a look.")
	await act({ type: "edit", targetId: worded.body.id, text: "", userId: player })
	assert.equal(((await got("PostUpdate", (event) => event.post.id === worded.body.id)).post as Sent).selftext, "")

	// What isn't a post, in the shell's words.
	for (const [sent, error] of [
		[{ title: "  " }, "A post needs a title"],
		[{ title: "x".repeat(301) }, "A post's title is 300 characters at most"],
	] as const) {
		const refused = await act({ type: "post", ...sent, userId: player })
		assert.deepEqual([refused.status, refused.body.error], [400, error])
	}
	assert.equal((await act({ type: "post", title: "Logged out", userId: "none" })).status, 400)

	await act({ type: "edit", targetId: made.body.id, text: "Asking for a friend. Really.", userId: player })
	const updated = await got("PostUpdate", (event) => event.post.id === made.body.id)
	assert.deepEqual([updated.post.selftext, updated.author.name], ["Asking for a friend. Really.", "player_two"])
	const comment = (await act({ type: "comment", parentId: made.body.id, text: "Beep", userId: player })).body
	// A moderator can edit as its author would, as with deleting.
	await act({ type: "edit", targetId: comment.id, text: "Boop", userId: mod })
	assert.equal((await got("CommentUpdate", (event) => event.comment.id === comment.id)).comment.body, "Boop")
	await emulator.emu.as().run(async () => assert.equal((await sdk.reddit.getCommentById(comment.id)).body, "Boop"))

	// Nobody else can, and a custom post's text is the app's.
	assert.equal((await act({ type: "edit", targetId: made.body.id, text: "Mine now", userId: "none" })).status, 400)
	const custom = await act({ type: "edit", targetId: post.id, text: "Not text", userId: mod })
	assert.match(custom.body.error, /^Only a text post's text, or what's under a link, can be edited here/)
})

test("somebody writing to the moderators, and a moderator answering", async () => {
	const started = await act({ type: "modmailSend", subject: "Am I a bot?", body: "I don't think so.", userId: player })
	assert.equal(started.status, 200)
	const written = await got("ModMail", (event) => event.conversationId === `ModmailConversation_${started.body.id}`)
	assert.deepEqual([written.messageAuthor.name, written.messageAuthorType, written.conversationType, written.conversationState, written.isAutoGenerated], ["player_two", "participant_user", "sr_user", "new", false])

	await act({ type: "modmailReply", conversationId: started.body.id, body: "Looks like one to me.", internal: true, userId: mod })
	const noted = await got("ModMail", (event) => event.messageAuthor.name === "mod_one")
	// Anything a moderator writes, a note included, has it in progress, as the app's own do.
	assert.deepEqual([noted.messageAuthorType, noted.conversationState], ["moderator", "inprogress"])
	await act({ type: "modmailReply", conversationId: started.body.id, body: "Appeal, please.", userId: mod })
	await got("ModMail", (event) => event.messageId !== noted.messageId && event.messageAuthor.name === "mod_one")

	// The app reads it all back, the note marked as one, and whoever wrote in was sent the answer and not the note.
	const read = await emulator.emu.as().run(() => sdk.reddit.modMail.getConversation({ conversationId: started.body.id }))
	const messages = Object.values(read.conversation.messages) as Sent[]
	assert.deepEqual(
		messages.map((message) => [message.author.name, message.bodyMarkdown, message.isInternal]),
		[
			["player_two", "I don't think so.", false],
			["mod_one", "Looks like one to me.", true],
			["mod_one", "Appeal, please.", false],
		],
	)
	assert.equal(read.conversation.participant.name, "player_two")
	const state = (await ask(shell, "/__emu/state")).body
	assert.deepEqual(
		state.messages.filter((message: Sent) => message.to === "player_two").map((message: Sent) => message.body),
		["Appeal, please."],
	)
	const shown = state.modmail.find((one: Sent) => one.id === started.body.id)
	assert.deepEqual([shown.state, shown.participant.name, shown.messages.map((message: Sent) => message.internal)], ["inprogress", "player_two", [false, true, false]])

	// Nobody logged out writes in one, and a note is a moderator's.
	assert.equal((await act({ type: "modmailReply", conversationId: started.body.id, body: "Hi", userId: "none" })).status, 400)
	const note = await act({ type: "modmailReply", conversationId: started.body.id, body: "Psst", internal: true, userId: player })
	assert.deepEqual([note.status, note.body.error], [400, "Only a moderator can write a note only moderators see"])
	await act({ type: "mute", targetUserId: player, userId: mod })
	const muted = await act({ type: "modmailSend", subject: "Again", body: "Hello?", userId: player })
	assert.deepEqual([muted.status, muted.body.error], [400, "u/player_two is muted, and can't write to r/emu_test's moderators"])
	await act({ type: "unmute", targetUserId: player, userId: mod })
})

test("the Moderation panel's queue, lists and log are what the app reads", async () => {
	const queued = await act({ type: "post", title: "Buy followers", text: "Cheap.", userId: player })
	await act({ type: "report", targetId: queued.body.id, reason: "Spam", userId: player })
	await act({ type: "ban", targetUserId: player, reason: "Spamming", userId: mod })
	const state = (await ask(shell, "/__emu/state")).body
	const queue = await emulator.emu.as().run(async () => (await sdk.reddit.getModQueue({ subreddit: "emu_test", type: "all", limit: 100 }).all()).map((thing: Sent) => thing.id))
	assert.deepEqual(state.moderation.queues.modqueue, queue)
	assert.ok(state.moderation.queues.modqueue.includes(queued.body.id))
	assert.deepEqual(
		state.moderation.lists.filter((one: Sent) => one.list === "banned").map((one: Sent) => [one.user, one.reason]),
		[["player_two", "Spamming"]],
	)
	assert.deepEqual([state.moderation.log[0].action, state.moderation.log[0].moderator, state.moderation.log[0].target], ["banuser", "mod_one", "u/player_two"])
	assert.ok(state.moderators.includes("mod_one") && state.moderators[0] === "emu-fixture")
	// Banned, they can't post.
	const refused = await act({ type: "post", title: "Let me back", userId: player })
	assert.deepEqual([refused.status, refused.body.error], [400, "u/player_two is banned from r/emu_test"])
	await act({ type: "unban", targetUserId: player, userId: mod })
	await act({ type: "moderate", kind: "approve", targetId: queued.body.id, userId: mod })
	assert.equal((await ask(shell, "/__emu/state")).body.moderation.queues.modqueue.includes(queued.body.id), false)
})

test("a seed writes in modmail as somebody, and the app is told as when it's done in the shell", async () => {
	const id = await emulator.emu.writeModmail({ from: "player_two", subject: "From a seed", body: "Hello" })
	const told = await got("ModMail", (event) => event.conversationId === `ModmailConversation_${id}`)
	assert.deepEqual([told.messageAuthor.name, told.messageAuthorType], ["player_two", "participant_user"])
	await emulator.emu.writeModmail({ from: "mod_one", conversation: id, body: "Hi" })
	assert.equal((await got("ModMail", (event) => event.conversationId === `ModmailConversation_${id}` && event.messageAuthor.name === "mod_one")).messageAuthorType, "moderator")
})

test("votes move the score the app reads, an author's own upvote counted from the start", async () => {
	const made = (await act({ type: "post", title: "Vote on me", text: "Please.", userId: player })).body
	const score = () => emulator.emu.as().run(async () => (await sdk.reddit.getPostById(made.id)).score)
	assert.equal(await score(), 1)
	await act({ type: "vote", targetId: made.id, direction: 1, userId: mod })
	assert.equal(await score(), 2)
	// Down instead of up is two down, and taking it back is where it started.
	assert.deepEqual((await act({ type: "vote", targetId: made.id, direction: -1, userId: mod })).body, { score: 0 })
	await act({ type: "vote", targetId: made.id, direction: 0, userId: mod })
	assert.equal(await score(), 1)
	// Its author takes back their own upvote.
	await act({ type: "vote", targetId: made.id, direction: 0, userId: player })
	assert.equal(await score(), 0)
	const state = (await ask(shell, "/__emu/state")).body
	assert.deepEqual(state.posts.find((post: Sent) => post.id === made.id).votes, {})
	assert.equal((await act({ type: "vote", targetId: made.id, direction: 1, userId: "none" })).status, 400)
	assert.equal((await act({ type: "vote", targetId: made.id, direction: 2, userId: mod })).status, 400)
})

test("joining the subreddit from the shell is what the app counts", async () => {
	const members = () => emulator.emu.as().run(async () => (await sdk.reddit.getCurrentSubreddit()).numberOfSubscribers)
	const before = await members()
	await act({ type: "join", joined: true, userId: player })
	assert.equal(await members(), before + 1)
	assert.ok((await ask(shell, "/__emu/state")).body.joined.includes(player))
	await act({ type: "join", joined: false, userId: player })
	assert.equal(await members(), before)
})

test("a moderator archives modmail from the shell, and the app reads it; the app keeps notes, and the shell shows them", async () => {
	const id = await emulator.emu.writeModmail({ from: "player_two", subject: "To be filed", body: "Hi" })
	await act({ type: "modmailArchive", conversationId: id, archived: true, userId: mod })
	const archived = await emulator.emu.as().run(() => sdk.reddit.modMail.getConversations({ state: "archived" }))
	assert.ok(Object.keys(archived.conversations).includes(id))
	await act({ type: "modmailArchive", conversationId: id, archived: false, userId: mod })
	assert.equal((await ask(shell, "/__emu/state")).body.modmail.find((one: Sent) => one.id === id).state, "inprogress")
	assert.equal((await act({ type: "modmailArchive", conversationId: id, archived: true, userId: player })).status, 400)

	// A note is the app's to write, with the SDK: the shell shows it, and doesn't write one.
	await emulator.emu.as().run(() => sdk.reddit.addModNote({ subreddit: "emu_test", user: "player_two", note: "Sells things", label: "SPAM_WATCH" }))
	const shown = (await ask(shell, "/__emu/state")).body.moderation.notes.find((note: Sent) => note.note === "Sells things")
	assert.deepEqual([shown.user, shown.label, shown.by], ["player_two", "SPAM_WATCH", "emu-fixture"])
	assert.equal((await act({ type: "modNote", targetUserId: player, note: "By hand", userId: mod })).body.error, 'Unknown action "modNote"')
})

test("a post's flair, from the shell's picker: a moderator's on any post, its author's on their own", async () => {
	const showcase = emulator.emu.createFlairTemplate({ text: "Showcase", backgroundColor: "#46d160" })
	const pinned = emulator.emu.createFlairTemplate({ text: "Mods only", modOnly: true })
	const made = (await act({ type: "post", title: "Look what I made", text: "A thing.", userId: player })).body
	await act({ type: "postFlair", postId: made.id, flairTemplateId: showcase.id, userId: mod })
	const flaired = await got("PostFlairUpdate", (event) => event.post.id === made.id)
	assert.deepEqual([flaired.post.linkFlair.text, flaired.post.linkFlair.backgroundColor, flaired.author.name], ["Showcase", "#46d160", "mod_one"])
	assert.equal((await got("ModAction", (event) => event.action === "editflair" && event.targetPost?.id === made.id)).moderator.name, "mod_one")
	// Its author takes it away, and can't give it what's kept for moderators.
	await act({ type: "postFlair", postId: made.id, userId: player })
	await got("PostFlairUpdate", (event) => event.post.id === made.id && event.post.linkFlair.text === "")
	assert.equal((await act({ type: "postFlair", postId: made.id, flairTemplateId: pinned.id, userId: player })).status, 400)
	assert.equal((await act({ type: "postFlair", postId: post.id, flairTemplateId: showcase.id, userId: player })).status, 400)
})

test("what the app changes through the SDK is in the shell, the parts it has no trigger or reading for included", async () => {
	const made = (await act({ type: "post", title: "To be moderated", text: "Some text.", userId: player })).body
	const { reason, link } = await emulator.emu.as().run(async () => {
		const { reddit } = sdk
		// A link with a body, which Devvit documents from 0.15.8 (the types before it have no `text` on a link), and
		// which the shell draws under the link.
		const link = await reddit.submitPost({ subredditName: "emu_test", title: "A link with words", url: "https://example.com/linked", text: "Worth **reading**." } as any)
		await reddit.addWidget({ type: "textarea", subreddit: "emu_test", shortName: "Welcome", text: "Be nice in here.", styles: { backgroundColor: "", headerColor: "" } })
		await reddit.createRule("emu_test", { shortName: "No spam", kind: "all", description: "Nothing for sale." })
		await reddit.createPostFlairTemplate({ subredditName: "emu_test", text: "Question", backgroundColor: "#46D160" })
		await reddit.createUserFlairTemplate({ subredditName: "emu_test", text: "Regular" })
		await reddit.inviteModerator({ subredditName: "emu_test", username: "player_two", permissions: ["posts"] })
		await reddit.addWikiContributor("mod_one", "emu_test")
		await reddit.banWikiContributor({ subredditName: "emu_test", username: "player_two", reason: "Vandalism" })
		await (await reddit.getCurrentSubreddit()).updateSettings({ description: "Changed from the app", allowPolls: false })
		const id = await reddit.addSubredditRemovalReason("emu_test", { title: "Spam", message: "This is spam." })
		const post = await reddit.getPostById(made.id)
		await post.remove()
		await post.addRemovalNote({ reasonId: id, modNote: "Selling" })
		await post.setSuggestedCommentSort("NEW")
		await post.updateCrowdControlLevel("MEDIUM")
		await post.snoozeReports("Spam")
		await post.ignoreReports()
		return { reason: id, link: { id: link.id, body: (await reddit.getPostById(link.id)).body } }
	})
	const state = (await ask(shell, "/__emu/state")).body
	const linked = state.posts.find((one: Sent) => one.id === link.id)
	assert.equal(linked.link, "https://example.com/linked")
	assert.equal(link.body, "Worth **reading**.")
	assert.match(JSON.stringify(linked.rich), /reading/)
	assert.deepEqual(state.widgets.filter((one: Sent) => one.kind === "textarea").map((one: Sent) => [one.shortName, one.text]), [["Welcome", "Be nice in here."]])
	assert.ok(state.rules.some((rule: Sent) => rule.name === "No spam" && rule.description === "Nothing for sale."))
	assert.ok(state.postFlair.some((one: Sent) => one.text === "Question" && one.backgroundColor === "#46D160"))
	assert.ok(state.userFlairTemplates.some((one: Sent) => one.text === "Regular"))
	const lists = (list: string) => state.moderation.lists.filter((one: Sent) => one.list === list).map((one: Sent) => one.user)
	assert.ok(lists("moderator_invite").includes("player_two"))
	assert.ok(lists("wikicontributor").includes("mod_one"))
	assert.ok(lists("wikibanned").includes("player_two"))
	assert.deepEqual([state.subreddit.description, state.subredditSettings.allowPolls], ["Changed from the app", false])
	assert.deepEqual(state.removalReasons.find((one: Sent) => one.id === reason), { id: reason, title: "Spam", message: "This is spam." })
	const shown = state.posts.find((one: Sent) => one.id === made.id)
	assert.deepEqual([shown.removed, shown.removalReason, shown.suggestedSort, shown.crowdControl, shown.snoozedReports, shown.ignoreReports], [true, "Spam", "NEW", "MEDIUM", ["Spam"], true])
	await act({ type: "moderate", kind: "approve", targetId: made.id, userId: mod })
})

test("the app's community status is drawn under the subreddit's name, reads back, and is gone once it's cleared", async () => {
	const until = Date.now() + 3 * 3_600_000
	const read = await emulator.emu.as().run(async () => {
		const status = communityStatusOf(sdk, await sdk.reddit.getCurrentSubreddit())
		const before = await status.get()
		await status.set({ emojiName: "snoo_smile", text: "Game day thread is live", expiresAt: new Date(until) })
		const refused = await Promise.all([status.set({ emojiName: "snoo_smile", text: "x".repeat(251) }), status.set({ emojiName: "snoo_smile", text: "Late", expiresAt: new Date(Date.now() - 1000) })].map((one) => one.then(() => "taken", (error: Error) => error.message)))
		return { before, after: await status.get(), refused }
	})
	assert.equal(read.before, undefined)
	assert.deepEqual([read.after.emojiName, read.after.expiresAt.getTime()], ["snoo_smile", Math.floor(until / 1000) * 1000])
	assert.match(read.after.richtext, /Game day thread is live/)
	assert.match(read.refused[0], /250 letters at most/)
	assert.match(read.refused[1], /only in the future/)
	const shown = (await ask(shell, "/__emu/state")).body.communityStatus
	assert.deepEqual([shown.emojiName, shown.expiresAt, JSON.stringify(shown.rich)], ["snoo_smile", Math.floor(until / 1000) * 1000, JSON.stringify([{ kind: "paragraph", children: ["Game day thread is live"] }])])

	const cleared = await emulator.emu.as().run(async () => {
		const status = communityStatusOf(sdk, await sdk.reddit.getCurrentSubreddit())
		await status.clear()
		// Clearing what isn't there is nothing, and nothing's refused.
		await status.clear()
		return status.get()
	})
	assert.equal(cleared, undefined)
	assert.equal((await ask(shell, "/__emu/state")).body.communityStatus, undefined)
})

test("a game badge, notifications and a post's colours are kept where the shell shows them, and read back", async () => {
	const made = await emulator.emu.as().run(() => sdk.reddit.submitCustomPost({ title: "Today's puzzle", postData: { kind: "counter" } }))
	const until = Date.now() + 3_600_000
	const read = await emulator.emu.as("player_two", made.id).run(async () => {
		const { notifications } = sdk
		const before = await notifications.getGameBadgeStatus()
		const shown = await notifications.requestShowGameBadge({ post: made.id, expiresAt: new Date(until) })
		const badged = await notifications.getGameBadgeStatus()
		await notifications.optInCurrentUser()
		const sent = await notifications.enqueue({ title: "Your turn", body: "Come back and play", recipients: [{ userId: "t2_player_two", link: made.id }, { userId: "t2_mod_one", link: made.id }] })
		await made.setCustomPostStyles({ backgroundColor: "#FF0000FF", backgroundColorDark: "#000080FF" })
		return { before, shown, badged, sent }
	})
	assert.deepEqual(read.before.hasActiveBadge, false)
	assert.equal(read.shown.success, true)
	assert.deepEqual([read.badged.hasActiveBadge, read.badged.post, new Date(read.badged.expiresAt).getTime()], [true, made.id, until])

	const state = (await ask(shell, "/__emu/state")).body
	assert.deepEqual(state.gameBadge, { postId: made.id, expiresAt: until })
	assert.ok(state.notificationOptIns.includes("t2_player_two"))
	// Sent to both, and delivered only to whoever had opted in. The other is a failure, as on Reddit.
	assert.deepEqual([read.sent.successCount, read.sent.failureCount, read.sent.errors], [1, 1, [{ userId: "t2_mod_one", message: "user has not opted in to receive push notifications" }]])
	assert.deepEqual(state.notifications.slice(-2).map((one: Sent) => [one.userId, one.title, one.link, one.optedIn]), [
		["t2_player_two", "Your turn", made.id, true],
		["t2_mod_one", "Your turn", made.id, false],
	])
	assert.deepEqual(state.posts.find((one: Sent) => one.id === made.id).background, { light: "#FF0000FF", dark: "#000080FF" })

	// Gone, the badge is gone from the shell too.
	const after = await emulator.emu.as().run(async () => (await sdk.notifications.dismissGameBadge(), await sdk.notifications.getGameBadgeStatus()))
	assert.equal(after.hasActiveBadge, false)
	assert.equal((await ask(shell, "/__emu/state")).body.gameBadge, undefined)
})

test("a moderator gives a removal reason, and tells whoever wrote it in a comment or in modmail", async () => {
	const reasonId = await emulator.emu.as().run(() => sdk.reddit.addSubredditRemovalReason("emu_test", { title: "Avoid reposts", message: "This has been posted before." }))
	const post = (await act({ type: "post", title: "Seen it before", text: "Again.", userId: player })).body
	const comment = (await act({ type: "comment", parentId: post.id, text: "Buy now", userId: player })).body
	// Only something a moderator removed, and only by a moderator.
	assert.match((await act({ type: "removalReason", targetId: post.id, reasonId, notify: "none", userId: mod })).body.error, /Only something a moderator has removed/)
	await act({ type: "moderate", kind: "remove", targetId: post.id, userId: mod })
	await act({ type: "moderate", kind: "remove", targetId: comment.id, userId: mod })
	assert.equal((await act({ type: "removalReason", targetId: post.id, reasonId, notify: "none", userId: player })).body.error, "Only a moderator can do that")
	assert.equal((await act({ type: "removalReason", targetId: post.id, reasonId, notify: "comment", message: " ", userId: mod })).body.error, "Write the message to the user, or don't notify them")

	// As a comment under the post, from the subreddit's Mod Team, marked as a moderator's, at the top and locked.
	assert.equal((await act({ type: "removalReason", targetId: post.id, reasonId, notify: "comment", as: "team", message: "This has been posted before.", note: "Third time", lock: true, userId: mod })).status, 200)
	let state = (await ask(shell, "/__emu/state")).body
	const shown = state.posts.find((one: Sent) => one.id === post.id)
	assert.deepEqual([shown.removalReason, shown.removedBy], ["Avoid reposts", "mod_one"])
	const said = state.comments.find((one: Sent) => one.parentId === post.id && one.body === "This has been posted before.")
	assert.deepEqual([said.author, said.distinguished, said.stickied, said.locked], ["emu_test-ModTeam", "moderator", true, true])
	assert.ok(state.moderation.notes.some((note: Sent) => note.type === "REMOVAL" && note.note === "Third time"))
	// The app reads the reason as it reads one the app gave.
	await emulator.emu.as().run(async () => assert.equal((await sdk.reddit.getPostById(post.id)).removedBy, "mod_one"))

	// In modmail, as the moderator: a conversation with whoever wrote it, which they find in their inbox.
	await act({ type: "removalReason", targetId: comment.id, reasonId, notify: "modmail", as: "moderator", message: "Not here, please.", userId: mod })
	state = (await ask(shell, "/__emu/state")).body
	const conversation = state.modmail.find((one: Sent) => one.subject === "Your comment in r/emu_test was removed")
	assert.deepEqual([conversation.participant.name, conversation.messages[0].author, conversation.messages[0].body], ["player_two", "mod_one", "Not here, please."])
	assert.ok(state.messages.some((one: Sent) => one.to === "player_two" && one.body === "Not here, please."))
	assert.equal(state.comments.find((one: Sent) => one.id === comment.id).removalReason, "Avoid reposts")

	// Reddit's own reason, which every subreddit's moderators are offered beside the subreddit's, and which the app
	// doesn't find among them. A seed gives it by name, as it does the subreddit's.
	const breaking = (await act({ type: "post", title: "Against the rules", text: "x", userId: player })).body
	const another = (await act({ type: "post", title: "Against them again", text: "x", userId: player })).body
	for (const one of [breaking, another]) await act({ type: "moderate", kind: "remove", targetId: one.id, userId: mod })
	assert.equal((await act({ type: "removalReason", targetId: breaking.id, reasonId: "breaking-platform-rules", notify: "comment", message: "This breaks Reddit's rules.", userId: mod })).status, 200)
	await emulator.emu.as("mod_one").removalReason(another.id, { reason: "Breaking platform rules", message: "So does this." })
	state = (await ask(shell, "/__emu/state")).body
	for (const one of [breaking, another]) assert.equal(state.posts.find((shown: Sent) => shown.id === one.id).removalReason, "Breaking platform rules")
	await emulator.emu.as().run(async () => {
		const listed = (await sdk.reddit.getSubredditRemovalReasons("emu_test")).map((one: { title: string }) => one.title)
		assert.ok(listed.includes("Avoid reposts") && !listed.includes("Breaking platform rules"), listed.join(", "))
	})
})

/** How many triggers have arrived, once they've stopped arriving: what the test before set off is still on its way. */
const settled = async (): Promise<number> => {
	for (let last = -1; ; ) {
		await new Promise((resolve) => setTimeout(resolve, 250))
		const now = (await sent()).length
		if (now === last) return now
		last = now
	}
}

test("what was already there sends nothing, and what somebody does now sends what Reddit would", async () => {
	const { emu } = emulator
	const before = await settled()
	// Facts: posts and comments that were there before, on this subreddit and on others, with what time left them.
	const old = emu.createPost({ title: "Old news", text: "From last week.", author: "player_two", createdAt: "7 days ago", score: 40, edited: true })
	emu.addComment({ on: old, text: "An old answer.", author: "mod_one", createdAt: "6 days ago", score: 3 })
	const newcomer = emu.user("fresh_account_1", { createdAt: "1 day ago", linkKarma: 2 })
	newcomer.posted({ in: "FreeKarmaHere", title: "Upvote me", link: "https://example.com/deal", createdAt: "20 hours ago", score: 54 })
	newcomer.commented({ in: "AskReddit", text: "Check my profile", createdAt: "2 hours ago" })
	await new Promise((resolve) => setTimeout(resolve, 300))
	assert.deepEqual((await sent()).slice(before).map((event) => event.type), [], "nothing is sent for what was already there")

	// The app reads them as Reddit would answer it.
	await emu.as().run(async () => {
		const read = await sdk.reddit.getPostById(old.id)
		assert.deepEqual([read.score, read.edited, Math.round((Date.now() - read.createdAt.getTime()) / 86_400_000)], [40, true, 7])
		const account = await sdk.reddit.getUserByUsername("fresh_account_1")
		assert.deepEqual([Math.round((Date.now() - account.createdAt.getTime()) / 3_600_000), account.linkKarma], [24, 2])
		const history = await sdk.reddit.getCommentsAndPostsByUser({ username: "fresh_account_1" }).all()
		assert.deepEqual(history.map((one: { subredditName: string }) => one.subredditName).sort(), ["AskReddit", "FreeKarmaHere"])
	})

	// Actions: somebody doing something now, with Reddit's rules, which sends what Reddit sends.
	const now = await emu.as("player_two").submit({ title: "Something new", text: "Posted now." })
	assert.equal((await got("PostCreate", (event) => event.post.id === now.id)).author.name, "player_two")
	const reply = await emu.as("mod_one").comment(now, "Welcome!")
	assert.equal((await got("CommentCreate", (event) => event.comment.id === reply.id)).author.name, "mod_one")
	await emu.as("player_two").vote(reply, 1)
	await emu.as("player_two").report(reply, "Rude")
	assert.equal((await got("CommentReport", (event) => event.comment.id === reply.id)).reason, "Rude")
	await emu.as("mod_one").moderate("remove", now)
	assert.equal(emu.post(now.id)!.removed, true)

	// What someone has posted everywhere is in the shell's state, for the People panel to show.
	const history = (await ask(shell, "/__emu/state")).body.history[newcomer.id] as { kind: string; subreddit: string; score: number }[]
	assert.deepEqual(
		history.map((item) => [item.kind, item.subreddit, item.score]),
		[
			["comment", "AskReddit", 1],
			["post", "FreeKarmaHere", 54],
		],
	)

	// One object for somebody, kept for as long as it's wanted: who they are, what they'd done, and what they do.
	const player = emu.user("player_two")
	player.posted({ in: "Elsewhere_Too", title: "Months ago", text: "x", createdAt: "90 days ago" })
	const mine = await player.submit({ title: "Mine", text: "First words" })
	await player.edit(mine, "Second words")
	assert.equal((await got("PostUpdate", (event) => event.post.id === mine.id)).post.selftext, "Second words")
	const looking = player.viewing(mine)
	assert.deepEqual([looking.name, looking.viewedPost?.id, await looking.run(() => sdk.context.postId)], ["player_two", mine.id, mine.id])
	await player.delete(mine)
	assert.equal((await got("PostDelete", (event) => event.postId === mine.id)).postId, mine.id)

	// What a person can't say of something they post, and what they can't do.
	await assert.rejects(() => emu.as("player_two").submit({ title: "Backdated", text: "x", createdAt: "1 day ago" } as never), /not createdAt.*emu\.createPost/)
	await assert.rejects(() => emu.as("player_two").delete(reply), /only whoever wrote it can delete it, and that's u\/mod_one/)
	await assert.rejects(() => emu.as(null).comment(now, "Hello?"), /Log in to comment/)
	assert.throws(() => emu.createPost({ title: "From the future", createdAt: Date.now() + 86_400_000 }), /in the future/)
	const both = emu.createPost({ title: "Both", text: "Under it", link: "https://example.com" })
	assert.deepEqual([both.kind, both.link, both.body], ["link", "https://example.com", "Under it"])
	assert.throws(() => emu.user("x").update({ createdAt: "last tuesday" as never }), /"3 days ago"/)
})

test("a run of the app's server is kept with what set it off, what the app said, and the keys it handed work on by", async () => {
	const { emu } = emulator
	await settled()
	const doomed = await emu.as("player_two").submit({ title: "Doomed", text: "Not for long." })
	// A moderator's page asks the app to flag it. The app leaves the post's id in Redis and queues a job, the job
	// reads the id and removes the post, and Reddit tells the app a moderator did something.
	await emu.as("mod_one").post("/api/flag", { id: doomed.id })
	await got("ModAction", (event) => event.targetPost?.id === doomed.id && event.action === "removelink")
	await settled()

	const flag = emu.runs({ name: "POST /api/flag" }).at(-1)!
	assert.deepEqual([flag.kind, flag.subreddit, flag.status, flag.ok, flag.cause], ["request", "emu_test", 200, true, undefined])
	assert.deepEqual(flag.said, [{ level: "log", text: `Flagged ${doomed.id} by mod_one` }])
	assert.deepEqual([flag.read, flag.wrote], [[], [{ scope: "emu_test", key: "flagged", parts: [doomed.id] }]])
	// What it asked of the platform, but for Redis, which is its keys: the job it queued.
	assert.deepEqual(flag.calls.map((call) => [call.call, call.times, call.failed, call.after]), [["Scheduler.Schedule", 1, undefined, 1]])
	assert.match(flag.calls[0]!.with, /^action\.type=sweep when=\d{4}-/)

	// The job came of the request twice over: the request queued it, and wrote what it read.
	const sweep = emu.runs({ kind: "task", name: "sweep" }).at(-1)!
	assert.deepEqual([sweep.cause, sweep.cron, sweep.ok], [flag.id, undefined, true])
	assert.deepEqual(sweep.said, [{ level: "warn", text: `Sweeping ${doomed.id}` }])
	assert.deepEqual(sweep.read, [{ scope: "emu_test", key: "flagged", parts: [], by: [flag.id] }])
	assert.deepEqual(sweep.calls, [{ call: "Moderation.Remove", with: `id=${doomed.id} spam=false`, times: 1, failed: undefined, after: 1 }])
	// What it did is on the run, in Reddit's own word for it, and a run can be asked for by that.
	assert.deepEqual(sweep.did, [`u/emu-fixture moderated "Doomed" (${doomed.id}): removelink`])
	assert.equal(emu.runs({ did: "removelink" }).at(-1)?.id, sweep.id)
	assert.deepEqual(emu.runs({ did: "no such thing" }), [])
	// What the app did on Reddit in a run is in the log as that run's doing, a moderator's action included.
	const log: Sent[] = (await ask(shell, "/__emu/log")).body.log
	assert.deepEqual(log.filter((line) => line.run === sweep.id && line.id !== sweep.answer).map((line) => line.text), [`u/emu-fixture moderated "Doomed" (${doomed.id}): removelink`])
	assert.equal(log.find((line) => line.id === sweep.answer)?.text, "Task sweep → 200")
	// And the trigger that followed came of the job.
	const told = emu.runs({ kind: "trigger", name: "onModAction" }).at(-1)!
	assert.equal(told.cause, sweep.id)

	// Why, in words, from the last run that did something to the post back to where it began.
	const why = emu.why(doomed.id).replace(/\d+ ms/g, "N ms")
	assert.equal(
		why,
		[
			`#${sweep.id} task sweep on r/emu_test → 200, N ms`,
			`  said   warn: Sweeping ${doomed.id}`,
			`  called Moderation.Remove id=${doomed.id} spam=false`,
			`  did    u/emu-fixture moderated "Doomed" (${doomed.id}): removelink`,
			`  queued by #${flag.id}`,
			`  read   flagged, written by #${flag.id}`,
			`  wrote  flagged (${doomed.id})`,
			"",
			`#${flag.id} request POST /api/flag on r/emu_test → 200, N ms`,
			`  said   Flagged ${doomed.id} by mod_one`,
			"  called the platform once",
			`  wrote  flagged (${doomed.id})`,
		].join("\n"),
	)
	assert.equal(emu.why(sweep.id).replace(/\d+ ms/g, "N ms"), why)
	assert.match(emu.why("nobody_at_all"), /No run that's kept had to do with "nobody_at_all"/)

	// The same over HTTP, for whoever is poking at a running emulator: the runs as data, one whole, and why as text.
	assert.deepEqual((await ask(shell, `/__emu/runs?about=${doomed.id}`)).body.runs.map((run: Sent) => run.id), [flag.id, sweep.id])
	assert.deepEqual((await ask(shell, `/__emu/run?id=${sweep.id}`)).body.run, JSON.parse(JSON.stringify(sweep)))
	assert.equal(((await (await fetch(new URL(`/__emu/why?about=${doomed.id}`, shell))).text()) as string).replace(/\d+ ms/g, "N ms"), `${why}\n`)
	// The shell is sent each run in a line, with what it said counted and none of its keys.
	const listed = (await ask(shell, "/__emu/state")).body.runs.find((run: Sent) => run.id === sweep.id)
	assert.deepEqual([listed.name, listed.said, listed.lines, "read" in listed, "did" in listed], ["sweep", 1, 1, false, false])

	// A call the platform refused is kept with what it was refused for, whatever the app made of that. This app
	// carries on without a word, and the run says where it stopped short: nothing was written, and here's why.
	await emu.as("mod_one").post("/api/approve", { id: "t3_nothere" })
	const refused = emu.runs({ about: "t3_nothere" }).at(-1)!
	assert.deepEqual([refused.name, refused.ok, refused.wrote, refused.calls.length], ["POST /api/approve", true, [], 1])
	assert.deepEqual([refused.calls[0]!.call, refused.calls[0]!.with], ["Moderation.Approve", "id=t3_nothere"])
	assert.match(refused.calls[0]!.failed ?? "", /./)
	assert.match(emu.why("t3_nothere"), /POST \/api\/approve on r\/emu_test → 200, \d+ ms\n {2}called Moderation\.Approve id=t3_nothere, which failed: /)

	// A page's request that changed nothing and said nothing isn't kept: a page may ask every second.
	await emu.as("mod_one").get("/api/whoami")
	assert.deepEqual(emu.runs({ name: "GET /api/whoami" }), [])
	// One the app got wrong is, and can be asked for by that.
	await assert.rejects(() => emu.runTask("unhandled"), /^Error: Task unhandled: Failed to POST to Node\.js server endpoint \/internal\/tasks\/nobody-home; server responded with HTTP status 404/)
	const failed = emu.runs({ failed: true }).at(-1)!
	assert.deepEqual([failed.kind, failed.name, failed.ok, failed.status], ["task", "unhandled", false, 404])
})

test("a seed does what a moderator does, reads what came of it, and moves the clock on until something is so", async () => {
	const { emu } = emulator
	await settled()
	const mod = emu.as("mod_one")

	// A menu item, by its label: the app posts a counter, and sends whoever chose it there.
	const posts = emu.posts().length
	const chosen = await mod.menu("make a counter")
	assert.deepEqual([chosen.toast, chosen.form, emu.posts().length], [undefined, undefined, posts + 1])
	const made = emu.post(chosen.navigateTo!)!
	assert.equal(made.title, "A counter from the menu")
	await assert.rejects(() => mod.menu("Make a counter", made), /"Make a counter" is a menu item for a subreddit, and this chose it on a post\./)
	await assert.rejects(() => mod.menu("Tidy up"), /devvit\.json has no menu item "Tidy up"\. It has "Make a counter"\./)
	// It's one Reddit shows to moderators, and nobody else gets to choose it, whoever asks.
	await assert.rejects(() => emu.as("player_two").menu("Make a counter"), /"Make a counter" is a menu item for moderators/)
	// The shell's own Redis editor writes this subreddit's keys, and not under a name nobody's keys are kept by.
	const stray = await act({ type: "redisSet", scope: "undefined", key: "stray", contents: "x", userId: "t2_mod_one" })
	assert.equal(stray.status, 400)
	assert.match(String(stray.body.error), /There are no Redis keys under "undefined" here/)
	assert.equal((await act({ type: "clock", advance: 1e18, userId: "t2_mod_one" })).status, 400)

	// A post's flair, by the flair's text, as Reddit's picker gives it: a moderator's to give, and the trigger is sent.
	const solved = emu.createFlairTemplate({ text: "Solved by a seed", modOnly: true })
	await mod.flair(textPost, "solved by a seed")
	assert.equal(emu.post(textPost.id)?.flair?.templateId, solved.id)
	assert.equal((await got("PostFlairUpdate", (event) => event.post.id === textPost.id && event.post.linkFlair?.text === "Solved by a seed")).post.id, textPost.id)
	await mod.flair(textPost, null)
	assert.equal(emu.post(textPost.id)?.flair, undefined)
	await assert.rejects(() => mod.flair(textPost, "Unsolved"), /r\/emu_test has no post flair "Unsolved"\. It has /)
	await assert.rejects(() => emu.as("player_two").flair(textPost, solved.id), /Only a moderator, or the post's author, can do that/)

	// What there is to read back: comments, who's banned, and the modmail.
	const said = await emu.as("player_two").comment(textPost, "Read back")
	assert.equal(emu.comments(textPost).at(-1)?.id, said.id)
	assert.ok(emu.comments().length >= emu.comments(textPost).length)
	assert.throws(() => emu.comments("t3_nothere"), /comments: no post matches "t3_nothere"/)
	await emu.as().run(() => sdk.reddit.banUser({ subredditName: "emu_test", username: "player_two", reason: "For a test" }))
	assert.deepEqual(emu.banned().map((user) => user.name), ["player_two"])
	await emu.as().run(() => sdk.reddit.unbanUser("player_two", "emu_test"))
	assert.deepEqual(emu.banned(), [])
	// A moderator's own ban and mute, which the app is told of as it is of its own.
	await settled()
	await mod.ban("player_two", { reason: "By hand", days: 3 })
	assert.deepEqual(emu.banned().map((user) => user.name), ["player_two"])
	const banned = await got("ModAction", (event) => event.action === "banuser" && event.targetUser?.name === "player_two" && event.moderator?.name === "mod_one")
	assert.equal(banned.moderator.name, "mod_one")
	await mod.unban("player_two")
	assert.deepEqual(emu.banned(), [])
	await mod.mute("player_two", "A day off")
	assert.equal((await emu.as().run(() => sdk.reddit.getMutedUsers({ subredditName: "emu_test" }).all())).map((user: { username: string }) => user.username).join(), "player_two")
	await mod.unmute("player_two")
	await assert.rejects(() => emu.as("player_two").ban("mod_one"), /moderator/i)
	const id = await emu.writeModmail({ from: "player_two", subject: "Read back too", body: "Hello" })
	const conversation = emu.modmail().find((one) => one.id === id)!
	assert.deepEqual([conversation.subject, conversation.participant?.name, conversation.messages.map((message) => [message.author, message.internal, message.body])], ["Read back too", "player_two", [["player_two", false, "Hello"]]])

	// A job five minutes off. The clock is moved on a minute at a time until it has run, and no further.
	const now = async () => (await mod.get<{ now: number }>("/api/now")).now
	const ticks = async () => Number((await emu.as().run(() => sdk.redis.get("ticks"))) ?? 0)
	const [began, ticked] = [await now(), await ticks()]
	await mod.post("/api/later", { ms: 5 * 60_000 })
	await emu.until(async () => (await ticks()) > ticked)
	const moved = (await now()) - began
	assert.ok(moved >= 5 * 60_000 && moved < 6 * 60_000, `the clock moved on ${moved} ms`)
	// A recurring job the app starts runs as its cron line says, to the second where it names seconds, and with
	// `cron: false`, which is for devvit.json's own. One that names a single second is found without the clock
	// stopping at every second on the way.
	const every = async (cron: string, ms: number) => {
		const from = await ticks()
		const job = await emu.as().run(() => sdk.scheduler.runJob({ name: "a-task", cron }))
		await emu.advance(ms)
		await emu.as().run(() => sdk.scheduler.cancelJob(job))
		return (await ticks()) - from
	}
	assert.deepEqual([await every("*/20 * * * * *", 60_000), await every("30 * * * * *", 120_000), await every("* * * * *", 180_000)], [3, 2, 3])
	// Two moves asked for at once are made one after the other, and nothing runs twice.
	const from = await ticks()
	const job = await emu.as().run(() => sdk.scheduler.runJob({ name: "a-task", cron: "* * * * *" }))
	await Promise.all([emu.advance(60_000), emu.advance(60_000)])
	await emu.as().run(() => sdk.scheduler.cancelJob(job))
	assert.equal((await ticks()) - from, 2)

	// The clock has been moved, so `Date` is the emulator's stand-in. A class of an app's own that extends it is
	// still made as that class, as a time-zone library's is.
	class Stamp extends Date {
		year() {
			return this.getUTCFullYear()
		}
	}
	const stamp = new Stamp()
	assert.deepEqual([stamp instanceof Stamp, stamp instanceof Date, typeof stamp.year(), new Stamp(0).year(), Date.now === Date.now], [true, true, "number", 1970, true])
	assert.ok(Math.abs(stamp.getTime() - (await now())) < 5000)

	// A job a month off waits a month: a timer can't be set for that long, and Node would run it at once.
	const far = (await mod.post<{ id: string }>("/api/later", { ms: 30 * 86_400_000 })).id
	await new Promise((resolve) => setTimeout(resolve, 60))
	assert.deepEqual((await ask(shell, "/__emu/state")).body.jobs.map((job: Sent) => job.id), [far])
	await emu.as().run(() => sdk.scheduler.cancelJob(far))

	// A cron line the emulator can't read is said to be one, where the job would otherwise sit there and never run.
	const named = await emu.as().run(() => sdk.scheduler.runJob({ name: "a-task", cron: "0 9 * * MON-FRI" }))
	await emu.as().run(() => sdk.scheduler.cancelJob(named))
	assert.ok((await ask(shell, "/__emu/log")).body.log.some((line: Sent) => line.kind === "error" && line.text === 'The cron line "0 9 * * MON-FRI" of the job a-task isn\'t one devvit-emu can read, so the job never runs here.'))

	// What's never so is given up on, with why what's named is as it is.
	await assert.rejects(() => emu.until(() => false, { within: 2 * 60_000, about: "ticks" }), /until: it still wasn't so after 2 minutes of the emulator's clock\.\n#\d+ task a-task on r\/emu_test/)
	assert.ok((await now()) - began >= 15 * 60_000)
})
