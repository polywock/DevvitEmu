// An app that hides its user and is in an experiment, for the two things devvit.json asks of Reddit that way.

/** @type {import("../../../src/index.ts").EmuConfig} */
export default {
	port: 5938,
	users: [{ name: "seen_mod", moderator: true }, { name: "seen_player" }],
	installTrigger: false,
	cron: false,
	latency: 0,
	// The first is named in devvit.json and is given. The second isn't, and so isn't.
	experiments: { new_onboarding: "enabled", never_declared: "treatment" },
	seed(emu) {
		emu.createPost({ title: "A post", id: "post" })
	},
}
