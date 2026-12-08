import { ArrowLeft, BookOpen, ChevronRight, CircleSlash, Gavel, Inbox, List, ScrollText, Settings, Shield, Tag, UserRound, Users } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { useState } from "react"
import { approve, askForm, moderatorItems, remove } from "@/actions"
import { act } from "@/emu"
import { Menu } from "@/overlay/menu"
import { many } from "@/format"
import { useAsked } from "@/lib/use-asked"
import { about, ago, feedOf, modOf, until, viewerUser, type Shell } from "@/store"
import type { Comment, ModPage, Moderating, Post, WikiPageContents, WikiPageInfo, WikiPages } from "@/types"
import { pickPostFlair } from "@/overlay/flair"
import { Modmail } from "./modmail"
import { AppBadge } from "./people"
import { Flags, flagged } from "./flags"
import { FlairChip } from "./post"
import { SubredditIcon } from "./subreddit"

/** Mod Tools' left side, as Reddit lays it out: the way out, the subreddit, and its pages, grouped as Reddit groups them. */
const NAV: { heading: string; pages: { page: ModPage; label: string; icon: typeof Inbox }[] }[] = [
	{
		heading: "Overview",
		pages: [
			{ page: "queue", label: "Queues", icon: Inbox },
			{ page: "modmail", label: "Mod Mail", icon: Shield },
			{ page: "banned", label: "Restricted Users", icon: Gavel },
			{ page: "moderators", label: "Mods & Members", icon: Users },
		],
	},
	{
		heading: "Moderation",
		pages: [
			{ page: "rules", label: "Rules", icon: ScrollText },
			{ page: "removalreasons", label: "Removal Reasons", icon: CircleSlash },
			{ page: "log", label: "Mod Log", icon: List },
		],
	},
	{
		heading: "Settings",
		pages: [
			{ page: "settings", label: "Community settings", icon: Settings },
			{ page: "postflair", label: "Post flair", icon: Tag },
			{ page: "userflair", label: "User flair", icon: UserRound },
		],
	},
	{ heading: "Content", pages: [{ page: "wiki", label: "Wiki", icon: BookOpen }] },
]

/**
 * Mod Tools, as a moderator finds them on Reddit: a place of their own, with a page for each of the things a mod
 * tool works with. Everything on them is what the app reads with the SDK, and what's done here is done as the
 * moderator who's viewing, which the app hears of as it would on Reddit.
 */
export function ModTools({ page, s }: { page: ModPage; s: Shell }) {
	const data = s.data!
	const me = viewerUser(s)
	const sub = data.subreddit.name
	// Mod Mail is a place of its own, as Reddit's is: the whole width for the mail, and a way out.
	if (page === "modmail")
		return (
			<div className="mod-mail-page">
				<a className="mod-nav-exit" href={feedOf(sub, s)} data-link>
					<ArrowLeft /> Exit mod mail
				</a>
				{me?.moderator ? (
					<div className="modmail-room">
						<Modmail />
					</div>
				) : (
					<p className="empty">Only r/{sub}'s moderators see this. View as one of them.</p>
				)}
			</div>
		)
	return (
		<div className="mod-tools">
			<nav className="mod-nav" aria-label="Mod tools">
				<a className="mod-nav-exit" href={feedOf(sub, s)} data-link>
					<ArrowLeft /> Exit mod tools
				</a>
				<div className="mod-nav-sub">
					<SubredditIcon name={sub} className="is-small" />
					r/{sub}
				</div>
				{NAV.map((group) => (
					<div key={group.heading}>
						<h3 className="mod-nav-heading">{group.heading}</h3>
						{group.pages.map((one) => (
							<a key={one.page} className="mod-nav-item" href={modOf(one.page, sub, s)} data-link aria-current={one.page === page ? "page" : undefined}>
								<one.icon /> {one.label}
							</a>
						))}
					</div>
				))}
			</nav>
			<section className="mod-page">
				{!me?.moderator ? (
					<p className="empty">Only r/{sub}'s moderators see this. View as one of them.</p>
				) : page === "queue" ? (
					<Queues s={s} />
				) : page === "banned" ? (
					<Restricted s={s} />
				) : page === "moderators" ? (
					<Members s={s} />
				) : page === "rules" ? (
					<Rules s={s} />
				) : page === "removalreasons" ? (
					<RemovalReasons s={s} />
				) : page === "settings" ? (
					<CommunitySettings s={s} />
				) : page === "wiki" ? (
					<Wiki s={s} />
				) : page === "postflair" || page === "userflair" ? (
					<FlairTemplates s={s} kind={page === "postflair" ? "post" : "user"} />
				) : (
					<ModLog s={s} />
				)}
			</section>
		</div>
	)
}

/** A row of tabs, as Reddit's pages in Mod Tools have them. */
function Tabs<T extends string>({ tabs, chosen, choose, label }: { tabs: [NoInfer<T>, string][]; chosen: T; choose: (tab: NoInfer<T>) => void; label: string }) {
	return (
		<div className="mod-tabs" role="tablist" aria-label={label}>
			{tabs.map(([tab, text]) => (
				<button key={tab} type="button" role="tab" aria-selected={tab === chosen} className="mod-tab" onClick={() => choose(tab)}>
					{text}
				</button>
			))}
		</div>
	)
}

type Queue = keyof Moderating["queues"]
const QUEUES: [Queue, string][] = [
	["modqueue", "Needs Review"],
	["reports", "Reported"],
	["spam", "Removed"],
	["edited", "Edited"],
	["unmoderated", "Unmoderated"],
]

/** The queues, as Reddit's Queue page has them: a tab for each, and what's in it, each with what a moderator does to it. */
function Queues({ s }: { s: Shell }) {
	const [queue, setQueue] = useState<Queue>("modqueue")
	const data = s.data!
	const ids = data.moderation.queues[queue]
	return (
		<>
			<h1 className="mod-title">Queue</h1>
			<Tabs label="Queues" tabs={QUEUES} chosen={queue} choose={setQueue} />
			{ids.length ? (
				<div className="queue-list">
					{ids.map((id) => (
						<Queued key={id} id={id} queue={queue} s={s} />
					))}
				</div>
			) : (
				<div className="mod-empty">
					<strong>Queue is clean.</strong>
					<span>Nothing here is waiting on a moderator.</span>
				</div>
			)}
		</>
	)
}

/**
 * One thing in a queue, as Reddit lists it: who and when, what it is, why it's there, and the words that act on it.
 * The subreddit isn't said, as Mod Tools here are one subreddit's, and a link is copied from its title.
 */
function Queued({ id, queue, s }: { id: string; queue: Queue; s: Shell }) {
	const data = s.data!
	const thing: Post | Comment | undefined = id.startsWith("t1_") ? data.comments.find((one) => one.id === id) : data.posts.find((one) => one.id === id)
	if (!thing) return null
	const isPost = "kind" in thing
	const post = isPost ? thing : data.posts.find((one) => one.id === thing.postId)
	const permalink = post && (isPost ? post.permalink : `${post.permalink}${thing.id.slice(3)}/`)
	const moderate = (kind: "spam" | "lock" | "unlock" | "sticky" | "unsticky") => void act("moderate", { kind, targetId: thing.id })
	// What's removed is removed: Remove and Spam are for what's up, or for what AutoModerator holds, while it's
	// waiting on a moderator and not yet in Removed.
	const removable = !thing.removed || (thing.filtered && queue !== "spam")
	return (
		<article className="queue-item" data-id={id}>
			<div className="post-meta">
				<Avatar name={thing.author} />
				<strong>u/{thing.author}</strong>
				<span>•</span>
				<span>{ago(thing.createdAt)}</span>
				<span>•</span>
				<span>
					{thing.score} {Math.abs(thing.score) === 1 ? "upvote" : "upvotes"}
				</span>
				{isPost && (
					<>
						<span>•</span>
						<span>
							{thing.comments} {thing.comments === 1 ? "comment" : "comments"}
						</span>
					</>
				)}
			</div>
			<a className="queue-title" href={permalink} data-link>
				{isPost ? thing.title : `Comment on “${post?.title ?? "a post"}”`}
			</a>
			{isPost && thing.flair?.text && (
				<div className="queue-flair">
					<FlairChip flair={thing.flair} title="Post flair" />
				</div>
			)}
			{thing.body && <p className="queue-text">{thing.body}</p>}
			<div className="queue-why">
				{thing.removed && (
					<span className="is-removed">
						Removed {thing.removedAt ? ago(thing.removedAt) : ""}
						{thing.removalReason ? `: ${thing.removalReason}` : ""}
					</span>
				)}
				{thing.ignoreReports && <span>Reports ignored</span>}
				{thing.snoozedReports.length > 0 && <span>Snoozed: {thing.snoozedReports.join(", ")}</span>}
			</div>
			{flagged(thing) && (
				<div className="queue-flags">
					<Flags thing={thing} />
				</div>
			)}
			<div className="queue-buttons">
				<button type="button" className="mod-button is-filled" aria-label={`Approve ${id}`} onClick={() => approve(thing)}>
					Approve
				</button>
				{removable && (
					<button type="button" className="mod-button is-filled" aria-label={`Remove ${id}`} onClick={() => remove(thing)}>
						Remove
					</button>
				)}
				{removable && (
					<button type="button" className="mod-button" aria-label={`Spam ${id}`} onClick={() => moderate("spam")}>
						Spam
					</button>
				)}
				{isPost && (
					<button type="button" className="mod-button" aria-label={`Flair ${id}`} onClick={() => pickPostFlair(thing)}>
						Flair
					</button>
				)}
				<button type="button" className="mod-button" onClick={() => moderate(thing.locked ? "unlock" : "lock")}>
					{thing.locked ? "Unlock" : "Lock"}
				</button>
				{isPost && (
					<button type="button" className="mod-button" onClick={() => moderate(thing.stickied ? "unsticky" : "sticky")}>
						{thing.stickied ? "Remove from highlights" : "Add to highlights"}
					</button>
				)}
				<Menu
					align="start"
					tip="Moderator actions"
					trigger={
						<button type="button" className="mod-button is-icon" aria-label="Moderator actions">
							<Shield />
						</button>
					}
					entries={() => moderatorItems(thing, { inQueue: true })}
				/>
			</div>
		</article>
	)
}

/** Who's restricted, as Reddit's Restricted Users page has them: the banned and the muted, and a way to add one. */
function Restricted({ s }: { s: Shell }) {
	const [tab, setTab] = useState<"banned" | "muted" | "wikibanned">("banned")
	const data = s.data!
	const people = data.moderation.lists.filter((one) => one.list === tab)
	const others = data.users.filter((user) => !user.moderator && !people.some((one) => one.userId === user.id))
	const add = async () => {
		const answer = await askForm({
			title: tab === "banned" ? "Ban a user" : "Mute a user",
			description: tab === "banned" ? "They can't post or comment here, and the app reads them in getBannedUsers." : "They can't write to the moderators, and the app reads them in getMutedUsers.",
			fields: [
				{ type: "select", name: "user", label: "User", required: true, options: others.map((user) => ({ label: `u/${user.name}`, value: user.id })) },
				{ type: "string", name: "reason", label: tab === "banned" ? "Reason" : "Note" },
				...(tab === "banned" ? [{ type: "number", name: "days", label: "Days", helpText: "Leave empty to ban them for good." }] : []),
			],
			acceptLabel: tab === "banned" ? "Ban" : "Mute",
		})
		const targetUserId = [answer?.user ?? []].flat()[0] as string | undefined
		if (!answer || !targetUserId) return
		if (tab === "banned") await act("ban", { targetUserId, reason: String(answer.reason ?? ""), ...(answer.days ? { days: Number(answer.days) } : {}) })
		else await act("mute", { targetUserId, note: String(answer.reason ?? "") })
	}
	return (
		<>
			<div className="mod-title-row">
				<h1 className="mod-title">Restricted Users</h1>
				{tab !== "wikibanned" && (
					<button type="button" className="rd-button is-white" onClick={() => void add()} disabled={!others.length}>
						{tab === "banned" ? "Ban user" : "Mute user"}
					</button>
				)}
			</div>
			<Tabs
				label="Restricted users"
				tabs={[
					["banned", "Banned"],
					["muted", "Muted"],
					["wikibanned", "Banned from wiki"],
				]}
				chosen={tab}
				choose={setTab}
			/>
			{people.length ? (
				<table className="mod-table">
					<thead>
						<tr>
							<th>Username</th>
							<th>{tab === "banned" ? "Reason" : "Note"}</th>
							<th>{tab === "banned" ? "Ends" : "Muted"}</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{people.map((one) => (
							<tr key={one.userId}>
								<td>
									<Avatar name={one.user} />u/{one.user}
								</td>
								<td>{one.reason ?? one.note ?? ""}</td>
								<td>{tab !== "muted" ? (one.until ? `in ${until(one.until)}` : "Permanent") : ago(one.at)}</td>
								<td className="is-end">
									{tab !== "wikibanned" && (
										<button type="button" className="mod-button" aria-label={`${tab === "banned" ? "Unban" : "Unmute"} u/${one.user}`} onClick={() => void act(tab === "banned" ? "unban" : "unmute", { targetUserId: one.userId })}>
											{tab === "banned" ? "Unban" : "Unmute"}
										</button>
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			) : (
				<div className="mod-empty">
					<strong>{tab === "banned" ? "No banned users" : tab === "muted" ? "No muted users" : "Nobody is banned from the wiki"}</strong>
				</div>
			)}
		</>
	)
}

/** Mods & Members, as Reddit's page has them: the moderators, and the users approved to post. */
function Members({ s }: { s: Shell }) {
	const [tab, setTab] = useState<"moderators" | "contributor" | "moderator_invite" | "wikicontributor">("moderators")
	const data = s.data!
	const listed = data.moderation.lists.filter((one) => one.list === tab)
	return (
		<>
			<h1 className="mod-title">Mods & Members</h1>
			<Tabs
				label="Members"
				tabs={[
					["moderators", "Moderators"],
					["contributor", "Approved Users"],
					["moderator_invite", "Invites"],
					["wikicontributor", "Wiki contributors"],
				]}
				chosen={tab}
				choose={setTab}
			/>
			<table className="mod-table">
				<thead>
					<tr>
						<th>Username</th>
						<th>{tab === "moderators" || tab === "moderator_invite" ? "Permissions" : "Added"}</th>
					</tr>
				</thead>
				<tbody>
					{tab === "moderators"
						? data.moderators.map((name) => (
								<tr key={name}>
									<td>
										<Avatar name={name} />u/{name}
										{name === data.appUser && <AppBadge />}
									</td>
									<td>{data.moderatorPermissions[name] ? data.moderatorPermissions[name].join(", ") || "Nothing" : "Everything"}</td>
								</tr>
							))
						: listed.map((one) => (
								<tr key={one.userId}>
									<td>
										<Avatar name={one.user} />u/{one.user}
									</td>
									<td>{tab === "moderator_invite" ? (one.permissions?.length ? one.permissions.join(", ") : "Everything") : ago(one.at)}</td>
								</tr>
							))}
				</tbody>
			</table>
		</>
	)
}

/** The mod log, newest first, the app's own actions in it, and the notes moderators keep about people. */
function ModLog({ s }: { s: Shell }) {
	const [tab, setTab] = useState<"log" | "notes">("log")
	const mod = s.data!.moderation
	return (
		<>
			<h1 className="mod-title">Mod Log</h1>
			<Tabs
				label="Mod log"
				tabs={[
					["log", "Actions"],
					["notes", "Mod notes"],
				]}
				chosen={tab}
				choose={setTab}
			/>
			{tab === "log" ? (
				mod.log.length ? (
					<table className="mod-table">
						<thead>
							<tr>
								<th>When</th>
								<th>Moderator</th>
								<th>Action</th>
								<th>Content</th>
							</tr>
						</thead>
						<tbody>
							{mod.log.map((entry) => (
								<tr key={entry.id}>
									<td>{ago(entry.at)}</td>
									<td>u/{entry.moderator}</td>
									<td className="is-mono">{entry.action}</td>
									<td>
										{entry.target &&
											(entry.permalink ? (
												<a href={entry.permalink} data-link>
													{entry.target}
												</a>
											) : (
												entry.target
											))}
										{entry.details && <span className="mod-table-aside">{entry.details}</span>}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				) : (
					<div className="mod-empty">
						<strong>Nothing done yet</strong>
						<span>What moderators do, the app included, goes here, as in getModerationLog.</span>
					</div>
				)
			) : mod.notes.length ? (
				<table className="mod-table">
					<thead>
						<tr>
							<th>When</th>
							<th>About</th>
							<th>Note</th>
							<th>By</th>
						</tr>
					</thead>
					<tbody>
						{mod.notes.map((note) => (
							<tr key={note.id}>
								<td>{ago(note.at)}</td>
								<td>u/{note.user}</td>
								<td>
									{note.label && <span className="chip">{note.label}</span>} {note.note}
								</td>
								<td>u/{note.by}</td>
							</tr>
						))}
					</tbody>
				</table>
			) : (
				<div className="mod-empty">
					<strong>No mod notes</strong>
					<span>What the app writes with addModNote shows here.</span>
				</div>
			)}
		</>
	)
}

/** The subreddit's rules, as its Rules page lists them: what each is about, and what it says. */
function Rules({ s }: { s: Shell }) {
	const rules = s.data!.rules
	return (
		<>
			<h1 className="mod-title">Rules</h1>
			{rules.length ? (
				<ol className="mod-rules">
					{rules.map((rule, index) => (
						<li key={rule.name}>
							<span className="mod-rules-number">{index + 1}</span>
							<div>
								<strong>{rule.name}</strong>
								{rule.description && <p>{rule.description}</p>}
							</div>
						</li>
					))}
				</ol>
			) : (
				<div className="mod-empty">
					<strong>No rules yet</strong>
					<span>What the app adds with createRule shows here, and in the sidebar.</span>
				</div>
			)}
		</>
	)
}

/**
 * The subreddit's wiki, to read, as its moderators see it: a line to a page, which opens to what it holds and its
 * history. What's in it is the app's to write, or the seed's, so there's nothing to write with here. What the app
 * writes shows as it's written.
 */
function Wiki({ s }: { s: Shell }) {
	const pages = useAsked<WikiPages>(about("/__emu/wiki"), s.kept.wiki, { keep: true })?.pages ?? []
	return (
		<>
			<h1 className="mod-title">Wiki</h1>
			{pages.length ? (
				<div className="mod-wiki">
					{pages.map((page) => (
						<WikiGroup key={`${page.wiki} ${page.page}`} page={page} kept={s.kept.wiki} />
					))}
				</div>
			) : (
				<div className="mod-empty">
					<strong>No wiki pages yet</strong>
					<span>What the app writes with updateWikiPage shows here, and what the seed writes with emu.writeWiki.</span>
				</div>
			)}
		</>
	)
}

/** One page of the wiki: its line, and opened, what it holds and who wrote it. What it holds is asked for once it's opened. */
function WikiGroup({ page, kept }: { page: WikiPageInfo; kept: number }) {
	const [open, setOpen] = useState(false)
	const contents = useAsked<WikiPageContents>(open ? about("/__emu/wiki/page", { of: page.subreddit, page: page.page, wiki: String(page.wiki) }) : undefined, kept)
	return (
		<section className="mod-wiki-group" aria-label={`The wiki page ${page.page}`}>
			<button type="button" className="mod-wiki-line" data-page={page.page} aria-expanded={open} onClick={() => setOpen(!open)}>
				<ChevronRight aria-hidden="true" />
				<span className="mod-wiki-name">
					{/* A page under another is named by its path: the folders quieter than the page itself. */}
					{page.page.includes("/") && <span className="mod-wiki-folder">{page.page.slice(0, page.page.lastIndexOf("/") + 1)}</span>}
					{page.page.slice(page.page.lastIndexOf("/") + 1)}
				</span>
				{page.wiki === 2 && <span className="chip">newer wiki</span>}
				<span className="mod-wiki-where">
					{many(page.revisions, "revision")} · {ago(page.at)}
				</span>
			</button>
			{open &&
				(contents === undefined ? (
					<pre className="mod-wiki-content mod-wiki-under">…</pre>
				) : !contents.found ? (
					<p className="mod-wiki-where mod-wiki-under">This page is gone.</p>
				) : (
					<div className="mod-wiki-under">
						{/* As it's kept, which for an app is often JSON: shown as it is, and not drawn as Markdown. */}
						<pre className="mod-wiki-content" aria-label="Content">
							{contents.content}
						</pre>
						<ul className="mod-wiki-history" aria-label="History">
							{contents.revisions.map((revision) => (
								<li key={revision.id}>
									<span>{revision.reason || "No reason given"}</span>
									<span className="mod-wiki-where">
										u/{revision.by} · {ago(revision.at)}
									</span>
								</li>
							))}
						</ul>
					</div>
				))}
		</section>
	)
}

/** The reasons moderators give for removing something, as Reddit's Removal Reasons page lists them. */
function RemovalReasons({ s }: { s: Shell }) {
	const reasons = s.data!.removalReasons
	return (
		<>
			<h1 className="mod-title">Removal Reasons</h1>
			{reasons.length ? (
				<ol className="mod-rules">
					{reasons.map((reason, index) => (
						<li key={reason.id}>
							<span className="mod-rules-number">{index + 1}</span>
							<div>
								<strong>{reason.title}</strong>
								{reason.message && <p>{reason.message}</p>}
							</div>
						</li>
					))}
				</ol>
			) : (
				<div className="mod-empty">
					<strong>No removal reasons</strong>
					<span>What the app adds with addRemovalReason shows here, and on what's removed with one.</span>
				</div>
			)}
		</>
	)
}

/** How the subreddit is set up, as `subreddit.settings` reads it and `updateSettings` changes it. */
function CommunitySettings({ s }: { s: Shell }) {
	const data = s.data!
	const settings = data.subredditSettings
	const said = (value: unknown) => (typeof value === "boolean" ? (value ? "On" : "Off") : Array.isArray(value) ? value.join(", ") || "None" : String(value))
	return (
		<>
			<h1 className="mod-title">Community settings</h1>
			<table className="mod-table">
				<tbody>
					<tr>
						<td>Type</td>
						<td>{data.subreddit.type}</td>
					</tr>
					<tr>
						<td>Description</td>
						<td>{data.subreddit.description || "None"}</td>
					</tr>
					{Object.entries(settings).map(([name, value]) => (
						<tr key={name}>
							<td>{name}</td>
							<td>{said(value)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</>
	)
}

/** The flair moderators have set up, for posts or for people, as Reddit's Post flair and User flair pages list it. */
function FlairTemplates({ s, kind }: { s: Shell; kind: "post" | "user" }) {
	const templates = kind === "post" ? s.data!.postFlair : s.data!.userFlairTemplates
	return (
		<>
			<h1 className="mod-title">{kind === "post" ? "Post Flair" : "User Flair"}</h1>
			{templates.length ? (
				<table className="mod-table">
					<thead>
						<tr>
							<th>Flair preview</th>
							<th>Settings</th>
						</tr>
					</thead>
					<tbody>
						{templates.map((template) => (
							<tr key={template.id}>
								<td>
									<FlairChip flair={{ ...template, cssClass: "" }} title={kind === "post" ? "Post flair" : "User flair"} />
								</td>
								<td>{template.modOnly ? "Mods only" : "Everyone"}</td>
							</tr>
						))}
					</tbody>
				</table>
			) : (
				<div className="mod-empty">
					<strong>No {kind} flair yet</strong>
					<span>What the app makes with create{kind === "post" ? "Post" : "User"}FlairTemplate shows here.</span>
				</div>
			)}
		</>
	)
}
