// The probe app as devvit-emu's own tests run it: nothing happening by itself, so the test decides when the cases run.
// Its subreddit is dressed as the probe's own on Reddit was when it was recorded: a description, an icon, a banner,
// a mobile banner and three colours, and no title of its own.
export default {
	port: 5914,
	cron: false,
	latency: 0,
	subreddits: [{ name: "emu-probe_dev", description: "Test subreddit for the probe", icon: "pictures/icon.png", banner: "pictures/banner.jpg", mobileBanner: "pictures/probe-pictured.png", colors: { base: "#D62929", key: "#29D6B4", pinned: "#29D6B4" } }],
}
