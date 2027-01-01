import { defineConfig } from "../../src/config.ts"
import base from "./subreddits.base.ts"

// The fixture app on two subreddits (subreddits.base.ts), with what's the emulator's alone: its port, no cron, and the
// secret setting, which is kept out of the base so that tests never take it.
export default defineConfig({
	...base,
	port: 5926,
	settings: { openaiApiKey: "sk-from-config" },
	cron: false,
	latency: 0,
})
