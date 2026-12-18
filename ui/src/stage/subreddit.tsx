import { Bot, Cake, Ellipsis, Globe, Lock, Plus, Smile } from "lucide-react"
import { Avatar } from "@/components/avatar"
import { StandardTooltip } from "@/components/standard-tooltip"
import { askForm, createPost, go, runMenuItem, toast } from "@/actions"
import { act } from "@/emu"
import { Menu } from "@/overlay/menu"
import { feedOf, menuItemsFor, modOf, pageOf, topRoute, useShell, viewerUser, type Shell } from "@/store"
import type { SidebarWidget } from "@/types"
import { FlairChip } from "./post"
import { Rich } from "./rich"

/** A colour of the subreddit's own, from its name, for the round icon a subreddit without one is given. */
const hue = (name: string): number => [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7)

/** Who a subreddit lets in, as its sidebar says it. */
const KINDS: Record<string, string> = { public: "Public", private: "Private", restricted: "Restricted", archived: "Archived", gold_only: "Premium only", employees_only: "Employees only" }

/**
 * A subreddit's round icon: the picture its moderators chose, or where there's none, Reddit's "r/" in its Key
 * colour, or for one without, in the page's strongest words. Another subreddit's is in a colour of its own.
 */
export function SubredditIcon({ name, className }: { name: string; className?: string }) {
	const { data } = useShell()
	const own = data?.subreddit.name.toLowerCase() === name.toLowerCase() ? data.subreddit : undefined
	if (own?.icon) return <img className={`sub-icon ${className ?? ""}`} src={own.icon} alt="" />
	return (
		<span className={`sub-icon ${own && !own.keyColor ? "is-plain" : ""} ${className ?? ""}`} style={{ "--sub-hue": hue(name), ...(own?.keyColor ? { background: own.keyColor, color: "var(--bg)" } : {}) } as React.CSSProperties} aria-hidden="true">
			r/
		</span>
	)
}

/**
 * The top of a subreddit's feed, as Reddit lays it out: its banner, its icon over the banner's edge, its name, and
 * Create Post, Mod Tools for a moderator, and the `…` menu, where Reddit puts an app's menu items for a subreddit.
 */
export function SubredditHeader({ s }: { s: Shell }) {
	const data = s.data!
	const me = viewerUser(s)
	const forSubreddit = menuItemsFor("subreddit", s)
	return (
		<section className="sub-header" aria-label="Community">
			{/* Its banner, or where there's no picture, a strip half as tall in the colour behind it, as Reddit draws one. */}
			<div className={data.subreddit.banner ? "sub-banner" : "sub-banner is-plain"} style={{ ...(data.subreddit.bannerBackgroundColor ? { backgroundColor: data.subreddit.bannerBackgroundColor } : {}), ...(data.subreddit.banner ? { backgroundImage: `url("${data.subreddit.banner}")` } : {}) }} />
			<div className="sub-identity">
				<SubredditIcon name={data.subreddit.name} />
				<div className="sub-titles">
					<h1 className="sub-name">r/{data.subreddit.name}</h1>
					{/* What the app has said of the subreddit, under its name as Reddit puts it, until it runs out. */}
					{data.communityStatus && (data.communityStatus.expiresAt === undefined || data.communityStatus.expiresAt > Date.now() + data.clock) && (
						<div className="sub-status" aria-label="Community status">
							<StandardTooltip text={`:${data.communityStatus.emojiName}:`}>
								<span className="sub-status-emoji" aria-label={data.communityStatus.emojiName}>
									<Smile />
								</span>
							</StandardTooltip>
							<Rich of={data.communityStatus.rich} />
						</div>
					)}
				</div>
				<div className="sub-buttons">
					{me && (
						<button type="button" className="rd-button is-bordered" onClick={() => void createPost()}>
							<Plus /> Create Post
						</button>
					)}
					{/* A moderator has Mod Tools where anyone else has Join. */}
					{me?.moderator ? (
						<button type="button" className="rd-button is-blue" onClick={() => go(modOf("queue", data.subreddit.name))}>
							Mod Tools
						</button>
					) : me && data.joined.includes(me.id) ? (
						<button type="button" className="rd-button is-bordered" onClick={() => void act("join", { joined: false })}>
							Joined
						</button>
					) : (
						me && (
							<button type="button" className="rd-button is-blue" onClick={() => void act("join", { joined: true })}>
								Join
							</button>
						)
					)}
					{forSubreddit.length > 0 && (
						<Menu
							align="end"
							tip="The app's menu items for the subreddit"
							trigger={
								<button type="button" className="rd-button is-bordered is-round" id="subreddit-menu" aria-label="Subreddit options">
									<Ellipsis />
								</button>
							}
							entries={() => forSubreddit.map((item) => ({ label: item.label, icon: Bot, what: item.description, run: () => void runMenuItem(item, "subreddit", data.subreddit.id) }))}
						/>
					)}
				</div>
			</div>
			{/* Where there's no room for the sidebar, it's a page of its own, as Reddit has it on a phone. */}
			<nav className="sub-tabs" aria-label="Community pages">
				<a href={feedOf(data.subreddit.name, s)} data-link aria-current={topRoute(s).name === "feed" ? "page" : undefined}>
					Feed
				</a>
				<a href={pageOf("about", data.subreddit.name, s)} data-link aria-current={topRoute(s).name === "about" ? "page" : undefined}>
					About
				</a>
			</nav>
		</section>
	)
}

/** One of the sidebar's widgets, as Reddit draws each kind. What one kind keeps is read as that kind keeps it. */
function Widget({ widget, s }: { widget: SidebarWidget; s: Shell }) {
	const data = s.data!
	const heading = <h3 className="sidebar-heading" style={widget.styles.headerColor ? { color: widget.styles.headerColor } : undefined}>{widget.shortName}</h3>
	const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
	if (widget.kind === "subreddit-rules") {
		if (!data.rules.length) return null
		return (
			<section data-widget={widget.kind}>
				<h3 className="sidebar-heading">r/{data.subreddit.name} rules</h3>
				<ol className="sidebar-rules">
					{data.rules.map((rule, index) => (
						<li key={rule.name}>
							<details>
								<summary>
									<span className="sidebar-rule-number">{index + 1}</span>
									{rule.name}
								</summary>
								{rule.description && <p>{rule.description}</p>}
							</details>
						</li>
					))}
				</ol>
			</section>
		)
	}
	return (
		<section data-widget={widget.kind} style={widget.styles.backgroundColor ? { background: widget.styles.backgroundColor } : undefined}>
			{heading}
			{widget.kind === "textarea" && <p className="sidebar-text is-written">{String(widget.text ?? "")}</p>}
			{widget.kind === "button" && (
				<>
					{Boolean(widget.description) && <p className="sidebar-text">{String(widget.description)}</p>}
					<div className="sidebar-buttons">
						{list<{ text?: string; url?: string; fillColor?: string; textColor?: string }>(widget.buttons).map((button, index) => (
							<a key={index} className="rd-button is-bordered is-wide" href={button.url} target="_blank" rel="noopener" style={{ ...(button.fillColor ? { background: button.fillColor } : {}), ...(button.textColor ? { color: button.textColor } : {}) }}>
								{button.text}
							</a>
						))}
					</div>
				</>
			)}
			{widget.kind === "image" &&
				list<{ url?: string; linkUrl?: string }>(widget.data).map((image, index) => (
					<a key={index} href={image.linkUrl || undefined} target="_blank" rel="noopener">
						<img className="sidebar-image" src={image.url} alt="" />
					</a>
				))}
			{widget.kind === "community-list" && (
				<ul className="sidebar-mods">
					{list<{ name: string; subscribers?: number }>(widget.data).map((one) => (
						<li key={one.name}>
							<SubredditIcon name={one.name} className="is-tiny" />
							r/{one.name}
							<span className="sidebar-aside">{one.subscribers ?? 0} members</span>
						</li>
					))}
				</ul>
			)}
			{widget.kind === "post-flair" && (
				<div className={widget.display === "cloud" ? "sidebar-flair is-cloud" : "sidebar-flair"}>
					{list<string>(widget.order).map((id) => {
						const template = data.postFlair.find((one) => one.id === id)
						return template && <FlairChip key={id} flair={{ ...template, cssClass: "" }} title="Post flair" />
					})}
				</div>
			)}
			{widget.kind === "calendar" && <p className="sidebar-text">Events from a Google Calendar, which shows here on Reddit.</p>}
			{widget.kind === "custom" && <p className="sidebar-text">A custom widget, which Reddit draws from its own CSS and pictures.</p>}
		</section>
	)
}

/**
 * Writes to the subreddit's moderators, as Reddit's Message Mods does, which starts a modmail conversation and
 * sends the app onModMail. Their answers come to the writer's inbox, to be answered from there.
 */
async function messageMods(subreddit: string) {
	const answer = await askForm({
		title: `Message r/${subreddit}'s moderators`,
		fields: [
			{ type: "string", name: "subject", label: "Subject", required: true },
			{ type: "paragraph", name: "body", label: "Message", required: true },
		],
		acceptLabel: "Send",
	})
	if (!answer) return
	await act("modmailSend", { subject: String(answer.subject ?? ""), body: String(answer.body ?? "") })
	toast(`Sent to r/${subreddit}'s moderators`, undefined, "success")
}

/**
 * Beside the feed and a post, as on Reddit: what the subreddit is, its rules, and its moderators, with a way to
 * write to them. A moderator is taken to Mod Mail instead.
 */
export function Sidebar({ s, inPage }: { s: Shell; /** Drawn as a page of its own, About, where there's no room for it beside the feed. */ inPage?: boolean }) {
	const data = s.data!
	const { subreddit } = data
	const created = new Date(subreddit.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
	return (
		<aside className={inPage ? "sidebar is-page" : "sidebar"} aria-label={`About r/${subreddit.name}`}>
			<section>
				<h2 className="sidebar-title">{subreddit.title || `r/${subreddit.name}`}</h2>
				{subreddit.description && <p className="sidebar-text">{subreddit.description}</p>}
				<p className="sidebar-fact">
					<Cake /> Created {created}
				</p>
				<p className="sidebar-fact">
					{subreddit.type === "public" ? <Globe /> : <Lock />} {KINDS[subreddit.type] ?? subreddit.type}
				</p>
				<p className="sidebar-count">
					<strong>{subreddit.subscribers}</strong>
					<span>{subreddit.subscribers === 1 ? "Member" : "Members"}</span>
				</p>
			</section>
			{/* Its widgets, top to bottom, as its moderators and the app have them: the rules among them. */}
			{data.widgets.map((widget) => (
				<Widget key={widget.id} widget={widget} s={s} />
			))}
			<section>
				<h3 className="sidebar-heading">Moderators</h3>
				<button type="button" className="rd-button is-bordered is-wide" disabled={!viewerUser(s)} onClick={() => (viewerUser(s)?.moderator ? go(modOf("modmail", subreddit.name)) : void messageMods(subreddit.name))}>
					Message Mods
				</button>
				<ul className="sidebar-mods">
					{data.moderators.map((name) => (
						<li key={name}>
							<Avatar name={name} />u/{name}
						</li>
					))}
				</ul>
			</section>
		</aside>
	)
}
