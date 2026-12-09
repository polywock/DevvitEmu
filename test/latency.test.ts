import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { REDDIT_LATENCY, serviceLatency } from "../src/latency.ts"

/**
 * What the shell's Latency waits, when it's Reddit's, held to what the probe found on Reddit: each figure is within
 * the middle half of what was recorded. The records are times, so no two are the same, and the figures are held to
 * the spread and not to one number. http.test.ts holds the emulator to waiting them.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const recorded = (suite: string, name: string): { quarter: number; middle: number; threeQuarters: number } | undefined => {
	const answers = (JSON.parse(fs.readFileSync(path.join(here, "fixtures/on-reddit", `${suite}.json`), "utf8")) as { answers: Record<string, string> }).answers
	return answers[name] === undefined ? undefined : JSON.parse(answers[name]!)
}
const within = (figure: number, found: { quarter: number; threeQuarters: number }, what: string) =>
	assert.ok(figure >= found.quarter && figure <= found.threeQuarters, `${what} waits ${figure} ms, outside the middle half of what Reddit took: ${found.quarter} to ${found.threeQuarters} ms. Make it the middle of the record (src/latency.ts).`)

test("a Redis command, a Reddit API call and reading a setting wait as long as on Reddit", () => {
	within(REDDIT_LATENCY.redis, recorded("timing", "a Redis command")!, "A Redis command")
	within(REDDIT_LATENCY.reddit, recorded("timing", "a call to the Reddit API")!, "A call to the Reddit API")
	within(REDDIT_LATENCY.settings, recorded("timing", "reading a setting")!, "Reading a setting")
})

test("a page's request waits as long as one took on Reddit's site, there and back", () => {
	const found = recorded("page", "how long a request to its server takes")
	assert.ok(found, `The page record has no "how long a request to its server takes". Record the page (node tools/record.ts --page, then RUN TEST on Reddit's site).`)
	within(REDDIT_LATENCY.request, found, "A page's request")
})

test("each call of the platform waits for what it is: Redis, the Reddit API, or anything else as a setting", () => {
	assert.equal(serviceLatency("RedisAPI"), REDDIT_LATENCY.redis)
	for (const service of ["LinksAndComments", "Users", "Subreddits", "Moderation", "NewModmail", "Wiki"]) assert.equal(serviceLatency(service), REDDIT_LATENCY.reddit, service)
	for (const service of ["Settings", "Scheduler", "Realtime", "MediaService", "Notifications"]) assert.equal(serviceLatency(service), REDDIT_LATENCY.settings, service)
})
