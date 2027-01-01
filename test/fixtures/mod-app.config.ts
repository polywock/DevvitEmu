import type { EmuConfig } from "../../src/config.ts"

// The mod-app fixture as mod-app.test.ts runs it: the people a mod tool weighs up, an app account with the id it's
// known by, and a flair template the subreddit had before the app came, which the app's onAppInstall reads.
export default {
	latency: 0,
	appUserId: "t2_1cvehhb668",
	// Its external endpoints, which Reddit has to enable.
	granted: { externalEndpoints: true },
	frameAllow: ["microphone"],
	users: [
		{ name: "dev_mod", moderator: true },
		{ name: "dev_user" },
		{
			name: "karma_farmer",
			createdAt: Date.now() - 3 * 86_400_000,
			linkKarma: 5000,
			commentKarma: 12,
			displayName: "Hot deals daily",
			about: "Follow my links for deals!",
			nsfw: true,
			socialLinks: [{ outboundUrl: "https://example.com/deals", title: "Deals", type: "CUSTOM" }],
			verifiedEmail: false,
		},
		{ name: "gone_user", suspended: true },
		{ name: "hidden_user", shadowbanned: true },
	],
	beforeInstall(emu) {
		emu.createFlairTemplate({ id: "0ab378aa-a1a0-11ef-bd1f-fe6cc3602208", text: "banned", modOnly: true })
	},
} satisfies EmuConfig
