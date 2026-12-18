import http from "node:http"

/** What the HTTP tests share: a way to ask one of the emulator's servers something, exactly as given. */

export type Answer = { status: number; headers: http.IncomingHttpHeaders; body: any }

/** A request with exactly the headers given, Host included, which `fetch` won't let a caller set. */
export const ask = (base: URL, pathname: string, options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<Answer> =>
	new Promise((resolve, reject) => {
		const payload = options.body === undefined ? undefined : JSON.stringify(options.body)
		const req = http.request(
			{
				host: "127.0.0.1",
				port: base.port,
				path: pathname,
				method: options.method ?? (payload ? "POST" : "GET"),
				headers: { host: base.host, ...(payload ? { "content-type": "application/json" } : {}), ...options.headers },
			},
			(res) => {
				let text = ""
				res.on("data", (chunk) => (text += chunk))
				res.on("end", () => {
					let body: unknown = text
					try {
						body = JSON.parse(text)
					} catch {
						// Not JSON: the text is the answer.
					}
					resolve({ status: res.statusCode ?? 0, headers: res.headers, body })
				})
			},
		)
		req.on("error", reject)
		req.end(payload)
	})

/** The errors in an emulator's activity log, as the shell would show them. */
/**
 * Which Chrome the browser tests launch: the one installed, `EMU_BROWSER_CHANNEL` for another channel of it, or
 * `EMU_BROWSER_PATH` for one anywhere, such as the version CI's runner has, to see what fails there.
 */
export const chromeToLaunch = (): { executablePath: string } | { channel: string } =>
	process.env.EMU_BROWSER_PATH ? { executablePath: process.env.EMU_BROWSER_PATH } : { channel: process.env.EMU_BROWSER_CHANNEL ?? "chrome" }

export const errorsLogged = async (base: URL): Promise<string[]> =>
	(await ask(base, "/__emu/state")).body.log.filter((entry: { kind: string }) => entry.kind === "error").map((entry: { text: string }) => entry.text)

/** Chooses what becomes of a post's page as it's moved about, from the shell's own menu, as someone would. */
export const pagesAre = async (page: { click(selector: string): Promise<void> }, way: "kept" | "fresh" | "stacked"): Promise<void> => {
	// It's in General, the first of the dock's tabs, whose tab is still `inspector` by id.
	await page.click("#tab-inspector")
	await page.click("#pages")
	await page.click(`[role="menuitemradio"][data-way="${way}"]`)
}

/**
 * Chooses one of General's values from its menu, as someone would: who's viewing (`#viewer`, a user's id or `"none"`),
 * which subreddit (`#subreddit`, its name), or the feed's width (`#feed`).
 */
export const choose = async (page: { click(selector: string): Promise<void> }, menu: "#viewer" | "#subreddit" | "#feed", value: string): Promise<void> => {
	await page.click("#tab-inspector")
	await page.click(menu)
	await page.click(`[role="menuitemradio"][data-value="${value}"]`)
}

/**
 * A subreddit's community status, from @devvit/reddit in the release after 0.15.8. On a Devvit without it, the
 * platform is asked as that release's `Subreddit.js` asks it, so the emulator's answer is held to the same calls
 * either way.
 */
export const communityStatusOf = (sdk: any, subreddit: any) => {
	if (typeof subreddit.setCommunityStatus === "function") return { get: () => subreddit.getCommunityStatus(), set: (options: { emojiName: string; text?: string; expiresAt?: Date }) => subreddit.setCommunityStatus(options), clear: () => subreddit.clearCommunityStatus() }
	const client = () => (globalThis as any).devvit.config.use({ name: "Subreddits" })
	const subredditId = subreddit.id
	return {
		get: async () => {
			const { status } = await client().GetCommunityStatus({ subredditId }, sdk.context.metadata)
			return status ? { emojiName: status.emojiName, ...(status.richtextJson == null ? {} : { richtext: status.richtextJson }), ...(status.expiresAt == null ? {} : { expiresAt: new Date(status.expiresAt * 1000) }) } : undefined
		},
		set: async (options: { emojiName: string; text?: string; expiresAt?: Date }) => {
			const richtextJson = options.text == null ? undefined : JSON.stringify({ document: [{ e: "par", c: [{ e: "text", t: options.text }] }] })
			await client().SetCommunityStatus({ subredditId, emojiName: options.emojiName, richtextJson, expiresAt: options.expiresAt == null ? undefined : Math.floor(options.expiresAt.getTime() / 1000) }, sdk.context.metadata)
		},
		clear: async () => void (await client().DeleteCommunityStatus({ subredditId }, sdk.context.metadata)),
	}
}
