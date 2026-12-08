import { defineBase } from "../../src/config.ts"

// The fixture app installed on two subreddits, for what's each one's own and what crosses between them. The same
// people are on both, and each has its own moderator. It's a base, so the emulator's config (subreddits.config.ts)
// and a test platform (testing.test.ts) are made with the same.
export default defineBase({
	subreddits: [{ name: "emu_home" }, { name: "emu_away", moderators: ["player_two"], settings: { welcomeMessage: "Bienvenue !" }, type: "public" }],
	// One the app isn't on, which it reads and doesn't change.
	elsewhere: ["emu_elsewhere"],
	users: [{ name: "mod_one", moderator: true }, { name: "player_two" }],
	// The fixture app asks for blob storage.
	granted: { blob: true },
})
