// An app that sells things, for what devvit.json's `payments` asks of Reddit.

/** @type {import("../../../src/index.ts").EmuConfig} */
export default {
	port: 5946,
	users: [{ name: "shop_mod", moderator: true }, { name: "shop_player" }],
	installTrigger: false,
	cron: false,
	latency: 0,
	async seed(emu) {
		const post = emu.createPost({ title: "The shop", id: "shop" })
		// Somebody bought something before anyone looked, which is how a seed has a buyer to show.
		await emu.as("shop_mod", post).purchase("no_ads", { from: "seed" })
	},
}
