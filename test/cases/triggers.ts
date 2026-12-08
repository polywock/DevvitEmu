import { called, plain, SEEN, setting, type Case, type Known, type Suite } from "./run.ts"

/**
 * What Reddit sends an app when things happen. Each scene makes something of its own on the subreddit and does one
 * thing to it, and the answer is every trigger that arrived about that and what each carried. What differs from run
 * to run, ids and names and times, is named rather than given, so the same thing done twice reads the same.
 *
 * Reddit takes its time: a trigger arrives some seconds after what set it off, and carries things as they are when
 * it's sent, not as they were. So there are two suites. `scenes` does everything, and `triggers`, run a while later,
 * reads what came.
 *
 * They need every trigger in devvit.json pointed at an endpoint that keeps what it's sent under `SEEN`, which is what
 * the probe app does. The app has to moderate the subreddit, as an app does where it's installed.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** What a scene left for the answers to be read from. */
type Done = { post: string; comment?: string; about: string; before: string[]; known: Known }

/** Where a scene leaves that word: under its own name, which is all the two suites have in common. */
const done = (scene: string) => `probe:scene:${scene}`

/** Every trigger the app has been sent that mentions this id, each with the name the probe kept it under. */
const seen = async ({ redis }: any, id: string): Promise<{ id: string; body: any }[]> =>
	(await redis.zRange(SEEN, 0, 9e15, { by: "score" })).map((entry: { member: string }) => JSON.parse(entry.member)).filter((kept: { body: unknown }) => JSON.stringify(kept.body).includes(id))

/** Waits until Reddit has sent this many triggers about something, or until it's clear it isn't going to. */
const untilSeen = async (sdk: any, id: string, count: number): Promise<void> => {
	for (let waited = 0; waited < 15_000 && (await seen(sdk, id)).length < count; waited += 500) await wait(500)
}

/** The triggers that arrived, by kind. One of a kind is given as it is, and more than one as a list in a settled order. */
const byKind = (bodies: any[], known: Known): Record<string, unknown> => {
	const kinds: Record<string, unknown[]> = {}
	for (const body of bodies) (kinds[String(body.type)] ??= []).push(plain(body, known))
	return Object.fromEntries(
		Object.keys(kinds)
			.sort()
			.map((kind) => [kind, kinds[kind]!.length === 1 ? kinds[kind]![0] : kinds[kind]!.map((body) => JSON.stringify(body)).sort().map((text) => JSON.parse(text))]),
	)
}

/**
 * A scene: what's made, and the one thing done to it. With nothing done, the scene is the making. Something a scene
 * makes while doing its thing, a reply say, becomes what the answer is about.
 */
type Scene = { of: "a text post" | "a link" | "a post of the app's own" | "a comment"; does?: (thing: any, sdk: any) => Promise<any>; takesDown?: boolean }

const scenes: Record<string, Scene> = {
	// Posts
	"a text post is made": { of: "a text post" },
	"a post of the app's own kind is made": { of: "a post of the app's own" },
	"a link is posted": { of: "a link" },
	"a post is edited": { of: "a text post", does: (post) => post.edit({ text: "As it was written second." }) },
	// A second edit is what says whether `previousBody` is ever filled in: the first was empty.
	"a post is edited twice": { of: "a text post", does: async (post) => (await post.edit({ text: "As it was written second." }), await wait(5000), post.edit({ text: "As it was written third." })) },
	"a post of the app's own kind has its text changed": { of: "a post of the app's own", does: (post) => post.setTextFallback({ text: "Its text, written second." }) },
	"a post is marked NSFW": { of: "a text post", does: (post) => post.markAsNsfw() },
	"a post is marked a spoiler": { of: "a text post", does: (post) => post.markAsSpoiler() },
	"a post is given flair": { of: "a text post", does: (post, sdk) => sdk.reddit.setPostFlair({ subredditName: sdk.context.subredditName, postId: post.id, text: "Probed" }) },
	"a post is given flair with colours": {
		of: "a text post",
		does: (post, sdk) => sdk.reddit.setPostFlair({ subredditName: sdk.context.subredditName, postId: post.id, text: "Coloured", cssClass: "probe", backgroundColor: "#ff4500", textColor: "light" }),
	},
	"a post is locked": { of: "a text post", does: (post) => post.lock() },
	"a post is distinguished": { of: "a text post", does: (post) => post.distinguish() },
	"a post is stickied": { of: "a text post", does: (post) => post.sticky() },
	"a post is reported": { of: "a text post", does: (post, sdk) => sdk.reddit.report(post, { reason: "A probe's report" }) },
	"a post is approved": { of: "a text post", does: (post) => post.approve() },
	"a post is removed": { of: "a text post", does: (post) => post.remove() },
	"a post is removed as spam": { of: "a text post", does: (post) => post.remove(true) },
	"a post is deleted by who wrote it": { of: "a text post", does: (post) => post.delete(), takesDown: true },

	// Comments
	"a comment is made": { of: "a comment" },
	"a comment is replied to": { of: "a comment", does: (comment) => comment.reply({ text: "A reply." }) },
	"a comment names the app": { of: "a comment", does: async (comment, sdk) => comment.reply({ text: `u/${(await sdk.reddit.getAppUser())?.username} is named here.` }) },
	"a comment is edited": { of: "a comment", does: (comment) => comment.edit({ text: "As it was written second." }) },
	"a comment is edited twice": { of: "a comment", does: async (comment) => (await comment.edit({ text: "As it was written second." }), await wait(5000), comment.edit({ text: "As it was written third." })) },
	"a comment is reported": { of: "a comment", does: (comment, sdk) => sdk.reddit.report(comment, { reason: "A probe's report" }) },
	"a comment is distinguished": { of: "a comment", does: (comment) => comment.distinguish() },
	"a comment is locked": { of: "a comment", does: (comment) => comment.lock() },
	"a comment is approved": { of: "a comment", does: (comment) => comment.approve() },
	"a comment is removed": { of: "a comment", does: (comment) => comment.remove() },
	"a comment is removed as spam": { of: "a comment", does: (comment) => comment.remove(true) },
	"a comment is deleted by who wrote it": { of: "a comment", does: (comment) => comment.delete(), takesDown: true },
}

/** Plays a scene, and leaves word of what it made and when for the answers to be read from. */
const played = (name: string, scene: Scene): Case => async (sdk) => {
	const { reddit, redis, context } = sdk
	const post =
		scene.of === "a post of the app's own"
			? await reddit.submitCustomPost({ title: "A probe's post, of the app's own kind", postData: { probe: true } })
			: scene.of === "a link"
				? await reddit.submitPost({ subredditName: context.subredditName, title: "A probe's link", url: "https://example.com/probe?of=links" })
				: await reddit.submitPost({ subredditName: context.subredditName, title: "A probe's post: made to be looked at!", text: "As it was first written." })
	const comment = scene.of === "a comment" ? await reddit.submitComment({ id: post.id, text: "As it was first written." }) : undefined
	const thing = comment ?? post
	const known: Known = [...(comment ? called(comment.id, "comment") : []), ...called(post.id, "post"), ...(await setting(sdk))]
	let about = thing.id
	let before: string[] = []
	if (scene.does) {
		// Reddit sends a trigger as things are when it's sent. Until the two about the making have come, anything
		// done next would be in them. And what has come by now isn't about what's done next.
		await untilSeen(sdk, thing.id, 2)
		before = (await seen(sdk, thing.id)).map((kept) => kept.id)
		const made = await scene.does(thing, sdk)
		if (made?.id?.startsWith?.("t1_") && made.id !== thing.id) {
			about = made.id
			known.unshift(...called(made.id, "reply"))
		}
	}
	await redis.set(done(name), JSON.stringify({ post: post.id, comment: comment?.id, about, before, known } satisfies Done))
	return "played"
}

/** Reads what Reddit sent about a scene, and takes down what the scene made. */
const answered = (name: string): Case => async (sdk) => {
	const { reddit, redis } = sdk
	const left = await redis.get(done(name))
	if (!left) return "the scene wasn't played"
	const { post, comment, about, before, known } = JSON.parse(left) as Done
	try {
		// What came once the thing was done. For a making, that's everything.
		const sent = (await seen(sdk, about)).filter((kept) => !before.includes(kept.id)).map((kept) => kept.body)
		return byKind(sent, known)
	} finally {
		// Newest first: the reply, the comment, then the post they're on.
		for (const id of new Set([about, comment, post])) {
			if (!id) continue
			await (id.startsWith("t1_") ? reddit.getCommentById(id) : reddit.getPostById(id)).then((thing: any) => thing.delete()).catch(() => undefined)
		}
		await redis.del(done(name))
	}
}

/**
 * The scenes, played. All at once: each is about a post of its own, and most of its time goes on waiting for Reddit.
 * The answers are in `triggers`, which has to run after it, on the same keys.
 */
export const scenesPlayed: Suite = { subject: (sdk) => sdk, atOnce: Object.keys(scenes).length, cases: Object.fromEntries(Object.entries(scenes).map(([name, scene]) => [name, played(name, scene)])) }

/**
 * What Reddit sent about each scene, read a minute after they were played. Most triggers come within a few seconds.
 * The ones about moderation have been seen to take more than twenty-five.
 */
export const triggers: Suite = { subject: (sdk) => sdk, atOnce: Object.keys(scenes).length, waitFirst: 60, cases: Object.fromEntries(Object.keys(scenes).map((name) => [name, answered(name)])) }
