// The probe in the emulator, for looking at: `npm run emu` at the repository's root. Its cron task is left off,
// since that's what starts the suites by themselves, and they fill the feed with posts while they run. The small
// "Server suites" button on the probe's post still runs them by hand. The tests use a config of their own.
// Its subreddit is dressed as the one it's recorded on, so the two can be looked at side by side.
export default {
	cron: false,
	subreddits: [{ name: "emu-probe_dev", description: "Test subreddit for the probe", icon: "pictures/icon.png", banner: "pictures/banner.jpg", colors: { base: "#D62929", key: "#29D6B4", pinned: "#29D6B4" } }],
	// Two more of the probe's posts, under the one it makes when it's installed, as the menu's "Another probe post"
	// makes them: a feed long enough to scroll, for seeing what a phone's keyboard does to a page high and low in it.
	seed(emu) {
		for (const ago of ["1 hour ago", "2 hours ago"]) emu.createPost({ title: "devvit-emu probe, another", createdAt: ago })
	},
}
