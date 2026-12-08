import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createTestPlatform } from "../src/testing.ts"
import { runCases, suites } from "./cases/index.ts"
import { heldToReddit } from "./on-reddit.ts"

/** The emulator's Redis against Reddit's, on the test platform, which has the same Redis as the emulator. */
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(process.env.EMU_TEST_PROJECT ?? path.join(here, "fixtures/app"))
const devvit = await import(pathToFileURL(createRequire(path.join(root, "package.json")).resolve("@devvit/web/server")).href)

const platform = createTestPlatform(devvit, { appName: "redis-cases", users: [{ name: "alice" }] })
const answers = await platform.run(() => runCases(suites.redis!, devvit))

heldToReddit("redis", answers, {
	"hScan, first page of 25": {
		answer: "10",
		why: "Reddit hands over a small hash whole and pages a large one. The emulator always pages, so code that never follows the cursor fails here before it has enough data to fail there.",
	},
	"zScan, first page of 25": { answer: "10", why: "As for hScan." },
}, (name, answer) =>
	// Reddit has said each of these, in recordings made a day apart and in recordings made the same day, for a
	// transaction run a second time. The emulator says the second, and either is taken.
	name === "transaction, run twice" ? answer.replace(/(2 UNKNOWN|5 NOT_FOUND): transaction not found/, "2 UNKNOWN or 5 NOT_FOUND: transaction not found") : answer,
)
