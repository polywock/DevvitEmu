import * as client from "@devvit/web/client"
import { addWebViewModeListener, connectRealtime, context, disconnectRealtime, exitExpandedMode, getWebViewMode, navigateTo, requestExpandedMode, showForm, showToast } from "@devvit/web/client"

// The page of the fixture app: it shows who Devvit says is looking, and has a button for each thing a page can ask
// of Reddit, so the emulator's tests can press them.

const el = (id: string) => document.getElementById(id)!
const api = async <T>(path: string, init?: RequestInit): Promise<T> => (await fetch(path, init)).json() as Promise<T>

el("who").textContent = `${context.username ?? "logged out"} on ${context.postId ?? "no post"} in r/${context.subredditName}`
el("mode").textContent = getWebViewMode()
// A page that's kept when it's expanded is told so, where one that's loaded afresh finds out as it loads.
addWebViewModeListener((mode) => (el("mode").textContent = mode))
// How many times the page has been given focus, which is how a page that waited behind another learns it's back.
let focused = 0
addEventListener("focus", () => (el("focused").textContent = String(++focused)))
// What this loading of the page found in sessionStorage, and a button that leaves something there.
el("session").textContent = sessionStorage.getItem("mark") ?? "nothing"
el("mark").addEventListener("click", () => sessionStorage.setItem("mark", "marked"))

const show = ({ count }: { count: number }) => (el("count").textContent = String(count))
void api<{ count: number }>("/api/count").then(show)

el("count-up").addEventListener("click", () => void api<{ count: number }>("/api/count", { method: "POST", body: JSON.stringify({ by: 1 }) }).then(show))
el("expand").addEventListener("click", (event) => requestExpandedMode(event, "default"))
// Devvit's types want an entry named. Its code doesn't, and an app written in JavaScript can leave it out.
el("expand-plain").addEventListener("click", (event) => (requestExpandedMode as (event: MouseEvent) => void)(event))
// The page's own address with a query on it, asked for under a name of its own: an app's way to open its expanded
// view with something to read, which Reddit loads as a page of its own.
el("expand-query").addEventListener("click", (event) => {
	const devvit = (globalThis as any).devvit
	const url = new URL(devvit.entrypoints.default)
	url.searchParams.set("from", "query")
	devvit.entrypoints["default?from=query"] = `${url}`
	requestExpandedMode(event, "default?from=query")
})
el("query").textContent = new URLSearchParams(location.search).get("from") ?? ""
el("collapse").addEventListener("click", (event) => exitExpandedMode(event))
el("toast").addEventListener("click", () => showToast({ text: "Hello from the page", appearance: "success" }))
el("visit").addEventListener("click", () => navigateTo(`https://www.reddit.com/r/${context.subredditName}/`))
// The page's own clock, which follows the emulator's.
el("clock").addEventListener("click", () => (el("now").textContent = String(Date.now())))

// Realtime: everyone with the page open hears what anyone shouts.
connectRealtime<{ from: string; text: string }>({
	channel: "shouts",
	onConnect: () => (el("live").textContent = "connected"),
	onDisconnect: () => (el("live").textContent = "disconnected"),
	onMessage: (message) => (el("heard").textContent = `${message.from}: ${message.text}`),
})
el("shout").addEventListener("click", () => void api("/api/shout", { method: "POST", body: JSON.stringify({ text: `hello from ${getWebViewMode()}` }) }))
el("deafen").addEventListener("click", () => disconnectRealtime("shouts"))

// Something Reddit wouldn't let a page do: ask another site for data.
el("elsewhere").addEventListener("click", () => void fetch("https://elsewhere.invalid/data.json").catch(() => {}))
// Links into the app, and out of Reddit. Through `client`, as a Devvit older than these may not have them.
const { getShareData, navigateToPost, showShareSheet } = client as Partial<typeof client>
el("shared").textContent = getShareData?.() ?? "nothing"
el("share").addEventListener("click", () => void showShareSheet?.({ data: "level-7", title: "Beat my score" }))
el("deep").addEventListener("click", () => navigateToPost?.(context.postId!, { presentation: "expanded", title: "Today's puzzle" }))
// Devvit 0.14.0 has no navigateToPost, and the button says so.
;(el("deep") as HTMLButtonElement).disabled = !navigateToPost
el("leave").addEventListener("click", () => navigateTo("https://example.com/somewhere"))
el("form").addEventListener("click", async () => {
	const result = await showForm({ title: "A question", fields: [{ type: "string", name: "answer", label: "Your answer" }], acceptLabel: "Send" })
	el("answer").textContent = result.action === "SUBMITTED" ? `Answered: ${String(result.values.answer)}` : "Cancelled"
})
