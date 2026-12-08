import { useState } from "react"
import { Line, Nothing, Row, Section, ValueButton } from "@/components/reddit"
import { Menu } from "@/overlay/menu"
import { ago, emuNow, useShell, viewerUser } from "@/store"
import type { HistoryItem, User } from "@/types"

const DAY = 86_400_000

/** What an account nobody dressed up says, which isn't worth saying again. */
const PLAIN = { linkKarma: 1, commentKarma: 1, verifiedEmail: true }

/** What's said of an account where it isn't as an account nobody dressed up has it, by what it's called on Reddit. */
const FLAGS: { name: "nsfw" | "premium" | "admin" | "suspended" | "shadowbanned" | "deleted"; label: string }[] = [
	{ name: "nsfw", label: "Profile marked NSFW" },
	{ name: "premium", label: "Reddit Premium" },
	{ name: "admin", label: "Works for Reddit" },
	{ name: "suspended", label: "Suspended" },
	{ name: "shadowbanned", label: "Shadowbanned" },
	{ name: "deleted", label: "Deleted their account" },
]

/**
 * Who's on this Reddit, as the app reads them: what each one's profile says, with `getUserByUsername`, `getSocialLinks`
 * and in what a trigger says of who did something, and what they've posted and commented everywhere. For an app that
 * weighs people up, like a mod tool looking for bots, this is where it's seen why it decided what it did. Who they are
 * is set up in code, in the config's `users` and the seed's `emu.user(...)`, and Reset sets it up again.
 */
export function People() {
	const s = useShell()
	const users = s.data!.users
	const [chosen, setChosen] = useState<string | undefined>(undefined)
	const person = users.find((user) => user.id === chosen) ?? viewerUser(s) ?? users[0]
	if (!person) return <Nothing>Nobody's here</Nothing>
	return (
		<>
			<Row label="Person">
				<Menu
					trigger={
						<ValueButton id="person" aria-label={`Person: u/${person.name}`} data-value={person.id}>
							u/{person.name}
						</ValueButton>
					}
					entries={() => users.map((user) => ({ label: `u/${user.name}`, chosen: user.id === person.id, run: () => setChosen(user.id), data: { value: user.id } }))}
				/>
			</Row>
			<Account person={person} optedIn={s.data!.notificationOptIns.includes(person.id)} />
			<History person={person} items={s.data!.history[person.id] ?? []} />
		</>
	)
}

/** What someone's profile says, as the app reads it, a row to a thing as General has them. */
function Account({ person, optedIn }: { person: User; optedIn: boolean }) {
	const profile = person.profile
	const days = Math.max(0, Math.floor((emuNow() - person.createdAt) / DAY))
	const flags = [...((profile.verifiedEmail ?? PLAIN.verifiedEmail) ? [] : ["Email not verified"]), ...FLAGS.filter((flag) => profile[flag.name]).map((flag) => flag.label)]
	const rows: [string, string][] = [
		["Account age", `${days} ${days === 1 ? "day" : "days"}`],
		["Karma", `${profile.linkKarma ?? PLAIN.linkKarma} post · ${profile.commentKarma ?? PLAIN.commentKarma} comment`],
	]
	if (profile.displayName) rows.push(["Display name", profile.displayName])
	// Theirs to choose, in the app's own page, so it's said only when they have.
	if (optedIn) rows.push(["Notifications", "Opted in"])
	for (const flag of flags) rows.push([flag, "Yes"])
	return (
		<section aria-label={`u/${person.name}'s account`}>
			{rows.map(([label, value]) => (
				<Row key={label} label={label}>
					<span className="truncate pr-2 text-sm text-(--muted)">{value}</span>
				</Row>
			))}
			{/* What's longer than a row has: said under its name, the whole of it. */}
			{profile.about && (
				<div className="py-2">
					<div className="text-sm text-(--text)">About</div>
					<p className="mt-1 text-sm wrap-anywhere text-(--muted)">{profile.about}</p>
				</div>
			)}
			{profile.socialLinks?.length ? (
				<div className="py-2">
					<div className="text-sm text-(--text)">Links</div>
					{profile.socialLinks.map((link) => (
						<p key={link.outboundUrl} className="mt-1 truncate text-sm text-(--muted)">
							{link.outboundUrl}
						</p>
					))}
				</div>
			) : null}
		</section>
	)
}

/** What someone has posted and commented, on every subreddit, as the app reads it with `getCommentsAndPostsByUser`. */
function History({ person, items }: { person: User; items: HistoryItem[] }) {
	return (
		<section aria-label={`u/${person.name}'s history`} className="mt-4">
			<Section title="History">
				{items.length ? (
					items.map((item) => (
						<Line
							key={item.id}
							className="history-item"
							title={item.kind === "post" ? item.title : item.text}
							under={[`r/${item.subreddit}`, item.kind, ago(item.createdAt), `${item.score} ${item.score === 1 ? "point" : "points"}`, item.edited && "edited", item.nsfw && "NSFW", item.removed && "removed", item.kind === "comment" && `on “${item.title}”`].filter(Boolean).join(" · ")}
						/>
					))
				) : (
					<Nothing>Nothing posted anywhere</Nothing>
				)}
			</Section>
		</section>
	)
}
