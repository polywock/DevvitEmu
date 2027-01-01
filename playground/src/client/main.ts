import { addWebViewModeListener, connectRealtime, exitExpandedMode, getShareData, getWebViewMode, navigateTo, OrderResultStatus, purchase, requestExpandedMode, showForm, showShareSheet, showToast } from "@devvit/web/client"

// Gatekeeper's board: what it has caught, kept up to date as it happens, and a button for each thing a page can ask
// of Reddit.

type Caught = { name: string; why: string; kind: string; permalink: string; at: number }
type Board = { look: { icon: string; key: string }; viewer: string | null; subreddit: string; stats: Record<string, string>; modActions: Record<string, string>; caught: Caught[]; supporters: string[]; mine: boolean }

const el = (id: string) => document.getElementById(id)!
const api = async <T>(path: string, body?: unknown): Promise<T> => (await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<T>

let newest: Caught | undefined
// Who the board was shared about, where it was opened from a link somebody shared: they're picked out in the list.
const shared = getShareData()
if (shared) el("shared").textContent = `Shared with you: u/${shared}`

const item = (one: Caught, fresh = false) => {
	const line = document.createElement("li")
	line.className = [fresh && "fresh", one.name === shared && "shared"].filter(Boolean).join(" ")
	line.innerHTML = `<b></b><span></span>`
	line.querySelector("b")!.textContent = `u/${one.name}`
	line.querySelector("span")!.textContent = `${one.kind}: ${one.why}`
	return line
}

// Who's in the list, narrowed to the name being typed.
const find = el("find") as HTMLInputElement
const narrow = () => {
	const wanted = find.value.trim().toLowerCase()
	for (const line of el("list").children) (line as HTMLElement).hidden = Boolean(wanted) && !line.textContent!.toLowerCase().includes(wanted)
}
find.addEventListener("input", narrow)

async function load() {
	const board = await api<Board>("/api/board")
	el("where").textContent = `r/${board.subreddit} · ${board.viewer ? `u/${board.viewer}` : "logged out"}`
	// The subreddit's own icon and colour, where its moderators have set them.
	if (board.look.key) document.documentElement.style.setProperty("--accent", board.look.key)
	const badge = el("badge")
	if (board.look.icon && !badge.querySelector("img")) badge.replaceChildren(Object.assign(document.createElement("img"), { src: board.look.icon, alt: "" }))
	el("screened").textContent = board.stats.screened ?? "0"
	el("caught").textContent = board.stats.caught ?? "0"
	el("reports").textContent = String(Number(board.stats.PostReport ?? 0) + Number(board.stats.CommentReport ?? 0))
	el("actions").textContent = String(Object.values(board.modActions).reduce((sum, count) => sum + Number(count), 0))
	el("list").replaceChildren(...(board.caught.length ? board.caught.map((one) => item(one)) : [Object.assign(document.createElement("li"), { textContent: "Nothing yet." })]))
	newest = board.caught[0]
	el("supporters").textContent = board.supporters.length ? board.supporters.map((name) => `u/${name}`).join(", ") : "Nobody yet."
	el("support").textContent = board.mine ? "You're a supporter" : "Become a supporter"
	narrow()
}

// The board's own tools, which a build has none of: `import.meta.env.DEV` is false there, and the import goes with it.
if (import.meta.env.DEV)
	void import("./dev.ts").then(({ pretend }) =>
		pretend((name) => {
			el("list").prepend(item({ name, why: "pretend, for the look of it", kind: "post", permalink: "", at: Date.now() }, true))
			narrow()
		}),
	)

const showMode = (mode: string) => {
	el("mode").textContent = mode
	document.body.classList.toggle("expanded", mode === "expanded")
}
showMode(getWebViewMode())
addWebViewModeListener(showMode)
// A page that was waiting under another one, as on an iPhone, looks again when it's back.
addEventListener("focus", () => void load())
void load()

// What's caught, bought or waved shows on every board that's open, as it happens.
connectRealtime<{ caught?: Caught; bought?: string; wave?: string }>({
	channel: "board",
	onConnect: () => el("live").classList.add("on"),
	onDisconnect: () => el("live").classList.remove("on"),
	onMessage: (message) => {
		if (message.wave) showToast(`u/${message.wave} waves`)
		if (message.caught) {
			el("list").prepend(item(message.caught, true))
			narrow()
		}
		void load()
	},
})

el("check").addEventListener("click", async () => {
	const result = await showForm({ title: "Check a user", fields: [{ type: "string", name: "name", label: "Username", required: true }], acceptLabel: "Check" })
	if (result.action !== "SUBMITTED") return
	const verdict = await api<{ name: string; ok: boolean; why: string }>("/api/check", { name: result.values.name })
	showToast({ text: `u/${verdict.name}: ${verdict.ok ? "fine" : "would be caught"}, ${verdict.why}`, appearance: verdict.ok ? "success" : "neutral" })
})
el("newest").addEventListener("click", () => (newest ? navigateTo(`https://www.reddit.com${newest.permalink}`) : showToast("Nothing caught yet")))
el("recheck").addEventListener("click", async () => {
	if (!newest) return showToast("Nothing caught yet")
	await api("/api/recheck-later", { name: newest.name })
	showToast(`Gatekeeper will look at u/${newest.name} again in an hour`)
})
el("export").addEventListener("click", async () => showToast(`Saved ${(await api<{ key: string }>("/api/export", {})).key}`))
el("wave").addEventListener("click", () => void api("/api/wave", {}))
// A link to the board that says who it's about, for whoever it's sent to.
el("share").addEventListener("click", () => (newest ? void showShareSheet({ data: newest.name, title: `Gatekeeper caught u/${newest.name}` }) : showToast("Nothing caught yet")))
// Off Reddit, which Reddit asks about first.
el("docs").addEventListener("click", () => navigateTo("https://developers.reddit.com/docs"))
el("expand").addEventListener("click", (event) => requestExpandedMode(event, "default"))
el("collapse").addEventListener("click", (event) => exitExpandedMode(event))

const buy = (sku: string) => async () => {
	const result = await purchase(sku)
	if (result.status === OrderResultStatus.STATUS_SUCCESS) showToast({ text: "Thank you!", appearance: "success" })
	else if (result.errorMessage) showToast(result.errorMessage)
	await load()
}
el("support").addEventListener("click", buy("supporter"))
el("coffee").addEventListener("click", buy("coffee"))
