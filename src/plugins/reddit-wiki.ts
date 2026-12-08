import { rendered } from "../html.ts"
import type { User, WikiPage, World } from "../world.ts"
import type { RedditKit } from "./reddit-people.ts"
import type { Metadata } from "./redis.ts"

/**
 * The subreddit's wiki, where mod tools tend to keep their settings and notes. Reddit has two wikis, the original and
 * a newer one, each with pages of its own; a call says which it means, and gets the original if it doesn't.
 *
 * A call also says which subreddit's wiki it means, and it needn't be the one the app is installed on. An app can
 * read a page of another subreddit's wiki, which is how one installed on many subreddits keeps something in one
 * place for all of them, Reddit giving very few apps `redis.global`. It can change a wiki only where it moderates,
 * which is where it's installed. Another subreddit's wiki holds what the seed put in it (`emu.writeWiki`).
 *
 * Not asked of Reddit yet: what it answers an app that reads or writes another subreddit's wiki. Until it has been,
 * a page that isn't there is answered as one of this subreddit's is, and a write is refused with a 403.
 */

type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>

const seconds = (ms: number) => Math.floor(ms / 1000)
/** The newer wiki's number in a request, as Devvit sends it. */
const V2 = 2

export function createWiki({ world, userThing }: RedditKit) {
	const keyOf = (req: { page?: unknown; wikiVersion?: unknown }) => `${req.wikiVersion === V2 || req.wikiVersion === "WIKI_VERSION_V2" ? "v2" : "v1"}:${String(req.page ?? "").toLowerCase()}`
	/**
	 * The wiki a call is about: the one it names, or this subreddit's. A subreddit's wiki is closed until its
	 * moderators open it, and a closed one answers an app that isn't installed there with a 403, whatever it asks:
	 * that was Reddit's answer about a subreddit nobody had set up, where one whose wiki was in use was read, and
	 * said of a page it didn't have that it wasn't there. Here a wiki that nothing has been written in is a closed
	 * one. Where the app is installed it moderates, and reads the wiki open or closed. `one` is for reading a
	 * single page, which Reddit refuses in fewer words than it refuses the rest.
	 */
	const wikiFor = (req: { subreddit?: unknown }, one = false) => {
		const named = String(req.subreddit || world.subreddit.name)
		const wiki = world.wikiOf(named)
		if (!world.isHome(named) && !world.place(named)?.app && wiki.size === 0) {
			throw new Error(`7 PERMISSION_DENIED: ${one ? "" : "grpc invocation failed with status 7; "}403 Forbidden (devvit-emu: r/${named}'s wiki has nothing in it, and a wiki nobody has opened can't be read by an app that isn't installed there. The seed's \`writeWiki\` puts a page in it.)`)
		}
		return wiki
	}
	/**
	 * The subreddit whose wiki a call changes. An app changes the wiki of any subreddit it's installed on from any
	 * other, which Reddit was asked: the wiki is the one thing an app writes outside the subreddit its request is
	 * for. Changing the wiki of one it isn't installed on is refused, in the words Reddit refused it with.
	 */
	const ours = (req: { subreddit?: unknown }): World => {
		const named = String(req.subreddit || world.subreddit.name)
		if (world.isHome(named)) return world
		const place = world.place(named)
		if (place?.app) return place
		throw new Error(`7 PERMISSION_DENIED: grpc invocation failed with status 7; 403 Forbidden (devvit-emu: an app can change the wiki of a subreddit it's installed on, and it isn't installed on r/${named}.)`)
	}
	const pageFor = (req: { subreddit?: unknown; page?: unknown; wikiVersion?: unknown }, one = false): WikiPage => {
		const page = wikiFor(req, one).get(keyOf(req))
		// Reddit answers a page that isn't there with a 404, which Devvit throws.
		if (!page) throw new Error(`5 NOT_FOUND: 404 Not Found (devvit-emu: there's no wiki page "${req.page}". createWikiPage makes one.)`)
		return page
	}
	const by = (id: string) => ({ kind: "t2", data: userThing(world.userById(id) ?? world.appUser) })
	const settings = (page: WikiPage) => ({ data: { listed: page.listed, permLevel: page.permLevel, editors: [...page.editors].map(by) } })

	const Wiki: Service = {
		/** A page as it stands, or as it stood at one of its revisions. */
		async GetWikiPage(req) {
			const page = pageFor(req, true)
			const revision = req.revisionId ? page.revisions.find((found) => found.id === req.revisionId) : page.revisions.at(-1)
			if (!revision) throw new Error(`devvit-emu: the wiki page "${req.page}" has no revision ${req.revisionId}`)
			return { data: { contentMd: revision.content, contentHtml: rendered(revision.content, true), revisionId: revision.id, revisionDate: seconds(revision.at), reason: revision.reason, revisionBy: by(revision.authorId), mayRevise: true } }
		},
		async GetWikiPages(req) {
			const version = keyOf({ page: "", wikiVersion: req.wikiVersion }).split(":")[0]!
			return { data: [...wikiFor(req)].filter(([key]) => key.startsWith(`${version}:`)).map(([, page]) => page.name) }
		},
		/** Writes a page, making it if it isn't there. Every write is a revision. */
		async EditWikiPage(req) {
			const there = ours(req)
			there.editWiki(keyOf(req), String(req.page ?? ""), String(req.content ?? ""), String(req.reason ?? ""), there.appUser)
			return {}
		},
		/** A page's revisions, or every page's if none is named, newest first, in one answer. */
		async GetWikiPageRevisions(req) {
			if (req.after || req.before) return { data: { children: [] } }
			const version = keyOf({ page: "", wikiVersion: req.wikiVersion }).split(":")[0]!
			const pages = req.page ? [pageFor(req)] : [...wikiFor(req)].filter(([key]) => key.startsWith(`${version}:`)).map(([, page]) => page)
			// Newest first. Two written in the same instant keep the order they were written in. The time is in seconds,
			// as Reddit sends it. The SDK reads it as milliseconds, so `date` on a revision comes out in 1970, there and here.
			const children = pages
				.flatMap((page) => page.revisions.map((revision, index) => ({ index, id: revision.id, page: page.name, timestamp: seconds(revision.at), author: by(revision.authorId), reason: revision.reason, revisionHidden: false })))
				.sort((a, b) => b.timestamp - a.timestamp || b.index - a.index)
				.map(({ index: _index, ...revision }) => revision)
			return { data: { children } }
		},
		/** Puts a page back to how one of its revisions had it, which is itself a new revision. */
		async RevertWikiPage(req) {
			const there = ours(req)
			const page = pageFor(req)
			const revision = page.revisions.find((found) => found.id === req.revision)
			if (!revision) throw new Error(`devvit-emu: the wiki page "${req.page}" has no revision ${req.revision}`)
			there.editWiki(keyOf(req), page.name, revision.content, `reverted back to ${revision.id}`, there.appUser)
			return {}
		},
		async GetWikiPageSettings(req) {
			return settings(pageFor(req))
		},
		async UpdateWikiPageSettings(req) {
			ours(req)
			const page = pageFor(req)
			page.listed = req.listed === "on" || req.listed === true
			if (req.permlevel !== undefined) page.permLevel = Number(req.permlevel)
			world.changed("wiki")
			return settings(page)
		},
		/** Lets someone edit a page, or stops them. */
		async AllowEditor(req) {
			ours(req)
			const page = pageFor(req)
			const user: User = world.userNamed(String(req.username ?? ""))
			if (req.act === "del") page.editors.delete(user.id)
			else page.editors.add(user.id)
			world.changed("wiki")
			return {}
		},
		/** Whether the subreddit has the newer wiki. Here it always does. */
		async IsWikiVersionEnabledInSubreddit() {
			return { enabled: true }
		},
	}

	return { Wiki }
}
