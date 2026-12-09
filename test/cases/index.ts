import { acrossSuite } from "./across.ts"
import { api } from "./api.ts"
import { blob } from "./blob.ts"
import { external } from "./external.ts"
import { unasked } from "./unasked.ts"
import { commenting, limits, rate } from "./limits.ts"
import { notifications } from "./notifications.ts"
import { redis } from "./redis.ts"
import type { Suite } from "./run.ts"
import { setup } from "./setup.ts"
import { tail } from "./tail.ts"
import { ticked, ticking } from "./ticking.ts"
import { timing } from "./timing.ts"
import { traces } from "./traces.ts"
import { scenesPlayed, triggers } from "./triggers.ts"
import { upgraded, upgrading } from "./upgrade.ts"

export { acrossFrom, LAID_PAGE, LAID_TEXT, type Places } from "./across.ts"
export { runCases, SEEN, shown, type Suite } from "./run.ts"
export { TICKS } from "./ticking.ts"
export { ARRIVED } from "./upgrade.ts"
export { BANNED, GONE, SHADOWBANNED, type Gone, type Shadowbanned } from "./traces.ts"
export { setup, setupOn, type Given } from "./setup.ts"

/**
 * Every suite, in the order the probe runs them on Reddit. `rate` is last: it uses up the minute's allowance of
 * jobs, which the probe needs to start each suite after the first. `tail` is after `triggers`, since it stickies
 * posts, and Reddit then sends more about the post a scene stickied, which `triggers` would read as that scene's.
 * `traces` is after them both, since it reports things, and the app's own reports would come to `triggers` too.
 * `notifications` is after those, since it makes posts that would otherwise be among what they look at.
 * `commenting` counts how many comments in a row Reddit takes on one thing, and every case of it comments on posts of
 * its own.
 * `ticking` and `ticked` are a pair, the second two and a half minutes after the first, with nothing between them.
 * `upgrading` leaves jobs for the next version, so it's after everything that counts jobs, and before `rate`, which
 * waits a minute after it. `timing` is early, before the suites that leave Reddit busy.
 */
export const suites: Record<string, Suite> = { redis, timing, limits, scenes: scenesPlayed, api, triggers, tail, traces, notifications, commenting, ticking, ticked, upgrading, rate }

/**
 * Suites a new version runs as it arrives, in its upgrade trigger, before any other and once: `upgraded` says what
 * the version before left, which the suites after would change.
 */
export const arriving: Record<string, Suite> = { upgraded }

/**
 * Suites that are run only when they're asked for, since they need something set up that a recording doesn't always
 * have. `across` needs the probe on a second subreddit, with a post and a wiki page laid out there. The ones in
 * `setup` change how a subreddit is set up, and need one that was given for that. `blob` and `external` each need
 * the probe uploaded asking for what they're about: blob storage, and an external endpoint. `unasked` needs it
 * uploaded asking for less than it uses: no Redis, no post and no menu.
 */
export const apart: Record<string, Suite> = { across: acrossSuite, blob, external, unasked, ...setup }
/** Every suite there is, by name. */
export const every: Record<string, Suite> = { ...arriving, ...suites, ...apart }
