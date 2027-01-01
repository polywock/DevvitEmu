// The world devvit-emu's own tests run the fixture app in: two users, nothing seeded, nothing happening on its own.
export default {
	port: 5890,
	subreddit: "emu_test",
	users: [{ name: "mod_one", moderator: true }, { name: "player_two" }],
	settings: { openaiApiKey: "sk-from-config" },
	installTrigger: false,
	// As for an app whose version Reddit has approved, so that its notifications reach anybody and it can badge its
	// posts in the games drawer, and that's one of the few it lets have notifications, blob storage, and keys that
	// every subreddit shares.
	approved: true,
	granted: { notifications: true, blob: true, globalRedis: true },
	cron: false,
	latency: 0,
	// Reddit gives a request 30 seconds. A fifth of one lets a test go over it without waiting.
	limits: { requestSeconds: 0.2 },
	// What answers in place of example.com, which devvit.json lets the app fetch from: a webhook, say.
	sites: { "example.com": async (request: Request) => new Response(`taken: ${((await request.json()) as { text: string }).text}`, { status: 202 }) },
}
