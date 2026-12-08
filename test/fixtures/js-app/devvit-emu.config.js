// The emulator's config in JavaScript, found by its name. A project would wrap this in `defineConfig` from
// "devvit-emu"; the type below gives an editor the same help without it.

/** @type {import("../../../src/index.ts").EmuConfig} */
export default {
	port: 5910,
	subreddit: "emu_js_test",
	users: [{ name: "js_mod", moderator: true }, { name: "js_player" }],
	installTrigger: false,
	cron: false,
	async seed(emu) {
		await emu.as("js_player").get("/api/visit")
		emu.createPost({ title: "Seeded from a JavaScript config", text: "By the seed.", author: "js_mod", id: "seeded" })
	},
}
