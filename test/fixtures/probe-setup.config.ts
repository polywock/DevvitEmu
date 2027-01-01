// The probe app as the tests run it for the suites that change how a subreddit is set up: nothing happening by
// itself, so the test decides when each suite runs.
export default {
	port: 5942,
	cron: false,
	latency: 0,
	// The subreddit given to be changed has AutoModerator among its moderators, as one does once its rules are set.
	users: [{ name: "dev_mod", moderator: true }, { name: "dev_user" }, { name: "AutoModerator", moderator: true }],
}
