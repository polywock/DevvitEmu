// The playground: `npm run playground` at the repository's root. Gatekeeper, a small mod tool with a board of its own,
// on two subreddits full of people worth weighing up, with something in every one of the shell's panels to look at.
// Change anything here and restart. Reset in the shell's General tab seeds it all again.

import { notifications, reddit, scheduler } from "@devvit/web/server"
import type { EmuConfig } from "../src/index.ts"
import { devOptions } from "./dev-options.ts"

export default {
	subreddits: [
		{
			name: "playground",
			moderators: ["mod_mia"],
			// How it's dressed, which the shell draws and the app reads: its board shows the icon, in the key colour.
			title: "The Playground",
			description: "Where Gatekeeper watches the door. New accounts are looked at before they're seen.",
			icon: "assets/icon.png",
			banner: "assets/banner.png",
			colors: { base: "#4F46E5", key: "#46D160", pinned: "#F5A623", bannerBackground: "#1E1850" },
		},
		{ name: "playground_two", moderators: ["mod_mia", "regular_rae"] },
	],
	// Where people keep a list of known bots, which Gatekeeper reads. The app isn't installed there.
	elsewhere: ["botwatch"],
	// As if Reddit had approved Gatekeeper, so it can badge its board in the games drawer, and let it have what it
	// has to ask Reddit for: notifications to anybody, and blob storage.
	approved: true,
	granted: { notifications: true, blob: true },
	// The board answers as slowly as it would on Reddit, so it shows what a mod tool feels like there.
	latency: 1,
	// Switches and the like for whoever is working on the board, in General.
	devOptions,
	users: [
		{ name: "mod_mia", moderator: true, createdAt: "8 years ago", linkKarma: 18_400, commentKarma: 52_000, about: "Moderating since forever.", premium: true },
		{ name: "regular_rae", createdAt: "3 years ago", linkKarma: 5400, commentKarma: 1200, about: "Here for the puzzles." },
		{ name: "quiet_quinn", createdAt: "700 days ago", linkKarma: 2, commentKarma: 1, verifiedEmail: false },
		{ name: "fresh_bot_42", createdAt: "1 day ago", linkKarma: 1, commentKarma: 0, displayName: "Crypto Deals 🚀", about: "DM me for deals", socialLinks: [{ outboundUrl: "https://example.com/deals", title: "Deals" }] },
		{ name: "karma_farmer", createdAt: "3 days ago", linkKarma: 41_000, commentKarma: 12 },
		{ name: "listed_lou", createdAt: "400 days ago", linkKarma: 300, commentKarma: 900 },
		{ name: "ghost_gus", createdAt: "90 days ago", shadowbanned: true },
		{ name: "spam_sam", createdAt: "5 days ago", linkKarma: 3, commentKarma: 0 },
		{ name: "gone_gwen", createdAt: "200 days ago", linkKarma: 40, commentKarma: 80 },
	],
	async seed(emu) {
		// The subreddit as moderators set it up: post flair, and a regular's flair that Gatekeeper trusts.
		const question = emu.createFlairTemplate({ text: "Question" })
		emu.createFlairTemplate({ text: "Showcase", backgroundColor: "#46d160", textColor: "light" })
		emu.createFlairTemplate({ text: "Mod post", backgroundColor: "#4f46e5", textColor: "light", modOnly: true })
		// User flair: a regular's, which Gatekeeper trusts by its class, a puzzler's anyone may pick, and the mods'.
		emu.createFlairTemplate({ text: "Regular", type: "user", backgroundColor: "#46d160", textColor: "light", modOnly: true })
		emu.createFlairTemplate({ text: "Puzzler", type: "user", backgroundColor: "#f5a623", textColor: "dark" })
		emu.createFlairTemplate({ text: "Mod", type: "user", backgroundColor: "#4f46e5", textColor: "light", modOnly: true })
		emu.setUserFlair("regular_rae", { template: "Regular", cssClass: "trustedproof" })
		emu.setUserFlair("quiet_quinn", { template: "Puzzler" })
		emu.setUserFlair("mod_mia", { template: "Mod" })
		emu.writeWiki("rules", "1. Be kind.\n2. No selling.\n3. New accounts are looked at before they're seen.")
		emu.writeWiki("rules/new-accounts", "An account under a week old, or with under ten karma, is looked at by Gatekeeper before anyone sees what it posts.")
		emu.elsewhere("botwatch").writeWiki("known", "- u/listed_lou\n- u/spam_sam")
		// The board Gatekeeper posted when it was installed.
		const board = emu.posts().find((post) => post.title === "Gatekeeper board")!
		// A moderator who wants to hear of each catch, which Gatekeeper sends as a notification, and the reasons the
		// moderators give for what they take down.
		await emu.as("mod_mia").run(async () => {
			await notifications.optInCurrentUser()
			await reddit.addSubredditRemovalReason("playground", { title: "Avoid reposts", message: "This has been posted here before. Search before posting." })
			await reddit.addSubredditRemovalReason("playground", { title: "No selling", message: "Selling, and links to shops, aren't allowed here." })
			await reddit.addSubredditRemovalReason("playground", { title: "Low effort", message: "Posts here need a little more to them." })
		})

		// Each of them, to keep for the whole seed: what they'd already done, and what they do now.
		const rae = emu.user("regular_rae")
		const mia = emu.user("mod_mia")
		const quinn = emu.user("quiet_quinn")
		const bot = emu.user("fresh_bot_42")
		const farmer = emu.user("karma_farmer")
		const lou = emu.user("listed_lou")
		const gus = emu.user("ghost_gus")
		const gwen = emu.user("gone_gwen")

		// What was there before Gatekeeper came: last week's thread, and what people have posted elsewhere, which an app
		// weighing them up reads. Past tense, and nothing is sent for any of it.
		const thread = rae.posted({ title: "Weekly puzzle thread", createdAt: "2 days ago", score: 48, text: "Post your best of the week.\n\n| Puzzle | Moves |\n| --- | --- |\n| Tower | 14 |\n| Bridge | 9 |" })
		mia.commented({ on: thread, text: "Nice one. **Bridge in 9** is the record.", createdAt: "46 hours ago", score: 12, distinguished: "moderator" })
		// Somebody from Reddit itself, whose comment is marked as an admin's.
		emu.user("reddit_ally", { admin: true }).commented({ on: thread, text: "Featured in this week's community spotlight. Nice work, all.", createdAt: "30 hours ago", score: 31, distinguished: "admin" })
		bot.posted({ in: "FreeKarma4U", title: "Upvote this and I upvote you", link: "https://example.com/deals", createdAt: "20 hours ago", score: 54 })
		bot.commented({ in: "CryptoMoonShots", text: "This one is going to the moon 🚀", createdAt: "18 hours ago" })
		for (const [where, ago] of [["cats", "3 days ago"], ["aww", "2 days ago"], ["pics", "40 hours ago"], ["mildlyinteresting", "1 day ago"], ["Catswithjobs", "10 hours ago"]] as const)
			farmer.posted({ in: where, title: "Look at my cat", link: "https://example.com/cat.jpg", createdAt: ago, score: 9000 })

		// People posting and commenting now. Gatekeeper screens each one as it comes, and reports what it catches.
		await quinn.comment(thread, "Same here, Tower in 15.")
		await quinn.submit({ title: "Is there a trick to the Bridge puzzle?", text: "I'm stuck at 12 moves.", flair: question.id })
		const pitch = await bot.comment(thread, "Want more puzzles? DM me, cheap!")
		await rae.comment(thread, "u/emu-playground check u/fresh_bot_42")
		const giveaway = await bot.submit({ title: "Free crypto giveaway, click fast", text: "First 100 only 🚀" })
		await gus.submit({ title: "Am I shadowbanned?", text: "Nobody answers anything I write." })
		await lou.submit({ title: "My solver, written in an afternoon", text: "Feedback welcome." })
		// Somebody who has since deleted their account: what they posted is by [deleted] now.
		await gwen.submit({ title: "Is anyone still here?", text: "Asking before I leave." })
		gwen.update({ deleted: true })
		const repost = await farmer.submit({ title: "Look at my cat", link: "https://example.com/cat.jpg" })
		// A moderator takes the repost down, and says why in a comment under it; the giveaway, with no reason given yet.
		await mia.moderate("remove", repost)
		await mia.removalReason(repost, { reason: "Avoid reposts" })
		await mia.moderate("remove", giveaway)
		// AutoModerator holds the pitch back for a moderator, as well.
		await emu.automodFilter(pitch.id, "Link to a shop")

		// What moderators did before today: a ban that runs out, a mute, an approved user, and notes about people, which
		// the shell marks beside their names: two on the karma farmer, the newest about the repost, and a good one.
		await emu.as("mod_mia").run(async () => {
			await reddit.banUser({ subredditName: "playground", username: "spam_sam", duration: 3, reason: "Spam", note: "Same link in every thread" })
			await reddit.muteUser({ subredditName: "playground", username: "karma_farmer", note: "Shouting in modmail" })
			await reddit.approveUser("regular_rae", "playground")
			await reddit.addModNote({ subreddit: "playground", user: "karma_farmer", note: "Posts the same cat in five subreddits.", label: "SPAM_WATCH" })
			await reddit.addModNote({ subreddit: "playground", user: "karma_farmer", note: "Reposted the cat here too. Next one is a ban.", label: "SPAM_WARNING", redditId: repost.id })
			await reddit.addModNote({ subreddit: "playground", user: "regular_rae", note: "Answers newcomers' questions in the weekly thread.", label: "HELPFUL_USER", redditId: thread.id })
			// A second look at somebody, waiting in the Scheduler.
			await scheduler.runJob({ name: "recheck", runAt: new Date(Date.now() + 2 * 3_600_000), data: { name: "quiet_quinn" } })
		})

		// Modmail: somebody new writes in, Gatekeeper answers and notes what it makes of them, and a moderator answers too.
		const appeal = await emu.writeModmail({ from: "fresh_bot_42", subject: "Why was my post reported?", body: "I'm a real person, I promise." })
		await emu.writeModmail({ from: "mod_mia", conversation: appeal, body: "Your account is a day old. Come back in a week." })
		await emu.writeModmail({ from: "regular_rae", subject: "Can I run a puzzle contest?", body: "With a prize for the fewest moves." })

		// Somebody supports the board, and the board's export is in blob storage.
		await emu.as("regular_rae", board).purchase("supporter")
		await emu.as("mod_mia", board).post("/api/export", {})

		// The second subreddit, with a little of its own.
		const two = emu.in("playground_two")
		await two.as("regular_rae").submit({ title: "Welcome to the other playground", text: "Quieter here." })
		await two.as("spam_sam").submit({ title: "Selling followers", text: "Cheap." })
	},
} satisfies EmuConfig
