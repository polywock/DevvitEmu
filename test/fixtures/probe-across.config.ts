// The probe app on two subreddits, for what crosses from one to the other. The second is public, as the one the
// record was made with is, where a playtest's own is private.
export default {
	port: 5934,
	cron: false,
	latency: 0,
	subreddits: ["probe_home", { name: "probe_other", type: "public" }],
	// One the probe isn't on, with a post and a wiki of its own, as the one the record read has.
	elsewhere: ["Devvit", "probe_lent"],
	seed(emu: { elsewhere(name: string): { createPost(input: { title: string; text: string }): unknown; writeWiki(page: string, content: string): void } }) {
		const there = emu.elsewhere("Devvit")
		there.createPost({ title: "Somebody else's post", text: "Nothing of the probe's." })
		there.writeWiki("index", "Somebody else's wiki.")
		// And one lent to be written to, with a post to say something under.
		emu.elsewhere("probe_lent").createPost({ title: "A post in the lent subreddit", text: "Somebody's own." })
	},
}
