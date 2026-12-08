// The fixture app installed on two subreddits, for what's each one's own and what crosses between them. The same
// people are on both, and each has its own moderator.
export default {
	port: 5926,
	subreddits: [{ name: "emu_home" }, { name: "emu_away", moderators: ["player_two"], settings: { welcomeMessage: "Bienvenue !" }, type: "public" }],
	// One the app isn't on, which it reads and doesn't change.
	elsewhere: ["emu_elsewhere"],
	users: [{ name: "mod_one", moderator: true }, { name: "player_two" }],
	settings: { openaiApiKey: "sk-from-config" },
	cron: false,
	// The fixture app asks for blob storage.
	granted: { blob: true },
}
