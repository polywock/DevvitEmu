// What a page keeps as Reddit moves it about: from the feed to the post's own page, into the expanded view and back.
// Reddit's site and Reddit's apps don't do the same, and nothing says which does what, so this is for someone to
// press and watch: a count kept three ways, and a log of everything the page was told on the way.
import { addWebViewModeListener, context, exitExpandedMode, getShareData, getWebViewMode, navigateTo, requestExpandedMode } from "@devvit/web/client"

const LOG = "probe:moves"
const COUNT = "probe:count"
const LOADS = "probe:loads"
/** As much of the log as is kept. */
const MOST = 400

/** This loading of the page. Another loading has another name, which is how a page that was loaded afresh shows. */
const page = Math.random().toString(36).slice(2, 6)
const loaded = Date.now()
/** The count as the page holds it itself, which is gone when the page is. */
let memory = 0
/** Seconds this page has been running, by a timer of its own: fewer than have gone by if the page was put to sleep. */
let ran = 0
/** The log as this page has it, for where storage isn't kept or isn't shared. */
const own = []

/** A store that may not be there, or not allowed. */
const store = (name) => {
	try {
		return window[name]
	} catch {
		return undefined
	}
}
const read = (name, key) => {
	try {
		return Number(store(name).getItem(key)) || 0
	} catch {
		return "?"
	}
}
const add = (name, key) => {
	try {
		store(name).setItem(key, String((Number(store(name).getItem(key)) || 0) + 1))
	} catch {}
}
const mode = () => {
	try {
		return getWebViewMode()
	} catch {
		return "?"
	}
}

/** How big the page is, and how much of it can be seen: a phone's keyboard may make the page shorter, or only cover it. */
const sizes = () => {
	const seen = globalThis.visualViewport
	return `${innerWidth}x${innerHeight}${seen ? ` seen ${Math.round(seen.width)}x${Math.round(seen.height)}${seen.offsetTop ? ` from ${Math.round(seen.offsetTop)}` : ""}` : ""}${scrollY ? ` scrolled ${Math.round(scrollY)}` : ""}`
}

const kept = () => {
	try {
		return JSON.parse(store("localStorage").getItem(LOG) ?? "[]")
	} catch {
		return undefined
	}
}

/** Writes down something that happened to the page, with what it held at that moment. */
function note(what) {
	const entry = { at: Date.now(), page, mode: mode(), size: `${innerWidth}x${innerHeight}`, memory, session: read("sessionStorage", COUNT), local: read("localStorage", COUNT), up: Math.round((Date.now() - loaded) / 1000), ran, what }
	own.push(entry)
	try {
		// Read and written whole each time, so two pages open at once both end up in it.
		store("localStorage").setItem(LOG, JSON.stringify([...(kept() ?? []), entry].slice(-MOST)))
	} catch {}
}

/** The log as text, a line to a happening, oldest first, with times counted from the first. */
function told() {
	const entries = kept()?.length ? kept() : own
	const first = entries[0]?.at ?? Date.now()
	const client = globalThis.devvit?.context?.client?.name ?? "the site"
	const lines = entries.map((entry) =>
		[`${((entry.at - first) / 1000).toFixed(1).padStart(7)}s`, entry.page, String(entry.mode).padEnd(8), entry.size.padEnd(9), `mem ${entry.memory} ses ${entry.session} loc ${entry.local}`.padEnd(22), `up ${entry.up}s ran ${entry.ran}s`.padEnd(17), entry.what].join("  "),
	)
	return [
		`What the probe's page kept as it was moved about. Reddit's client: ${client}. ${kept() ? "From storage, which every loading of the page adds to." : "From this page only: storage isn't kept here."}`,
		`"page" names one loading of the page: a new name is the page loaded afresh. mem is what the page holds itself, ses is sessionStorage, loc is localStorage.`,
		"",
		...lines,
	].join("\n")
}

/** Sets the strip going. `show` puts text where it can be copied. */
export function watchMoves(show) {
	const at = (id) => document.getElementById(id)
	const draw = () => {
		const expanded = mode() === "expanded"
		at("kept").textContent = `${location.pathname.split("/").pop() || "/"} · mem ${memory} · session ${read("sessionStorage", COUNT)} · local ${read("localStorage", COUNT)} · ${mode()} · page ${page} · up ${Math.round((Date.now() - loaded) / 1000)}s · ${sizes()}`
		at("expand").hidden = at("expand-entry").hidden = at("expand-other").hidden = expanded
		at("inline").hidden = !expanded
	}

	add("sessionStorage", LOADS)
	add("localStorage", LOADS)
	const how = performance.getEntriesByType("navigation")[0]?.type ?? "?"
	note(`loaded ${location.pathname} (${how}), shared ${JSON.stringify(getShareData() ?? null)}: loading ${read("sessionStorage", LOADS)} in this session, ${read("localStorage", LOADS)} in all. ${document.visibilityState}, ${document.hasFocus() ? "in focus" : "not in focus"}`)

	setInterval(() => (ran++, draw()), 1000)
	draw()

	at("bump").addEventListener("click", () => {
		memory++
		add("sessionStorage", COUNT)
		add("localStorage", COUNT)
		note("+1")
		draw()
	})
	// Whatever the SDK does with a press, with what it threw if it threw.
	const asked = (what, ask) => (event) => {
		try {
			ask(event)
			note(what)
		} catch (problem) {
			note(`${what}: threw ${problem?.message ?? problem}`)
		}
	}
	at("expand").addEventListener("click", asked("asked for the expanded view, naming no entry", (event) => requestExpandedMode(event)))
	at("expand-entry").addEventListener("click", asked('asked for the expanded view, with the entry "default", the one that\'s showing', (event) => requestExpandedMode(event, "default")))
	at("expand-other").addEventListener("click", asked('asked for the expanded view, with the entry "other", another page', (event) => requestExpandedMode(event, "other")))
	// What a share link's path opens: navigateToPost(id, { path }) puts it in devvitshare from Devvit 0.15.8, and this is
	// the same link made by hand, so it can be asked on the release before.
	at("by-path").addEventListener("click", asked('followed a link to this post naming the path "/other.html"', () => {
		const share = JSON.stringify({ path: "/other.html", userData: "by path" })
		navigateTo(`https://www.reddit.com/r/${context.subredditName}/comments/${context.postId.slice(3)}/?${new URLSearchParams({ devvitshare: share }).toString().replaceAll("+", "%20")}`)
	}))
	at("inline").addEventListener("click", asked("asked to go back inline", (event) => exitExpandedMode(event)))
	at("moves").addEventListener("click", () => show(told(), "The log of what the page kept, ready to copy."))
	at("forget").addEventListener("click", () => {
		for (const name of ["localStorage", "sessionStorage"])
			for (const key of [LOG, COUNT, LOADS]) {
				try {
					store(name).removeItem(key)
				} catch {}
			}
		own.length = 0
		note("the log and the counts in storage were emptied")
		draw()
	})

	// Everything a page is told as it's shown, hidden, kept or let go.
	addEventListener("pageshow", (event) => event.persisted && note("shown again, having been kept whole while away"))
	addEventListener("pagehide", (event) => note(`left${event.persisted ? ", to be kept whole" : ""}`))
	document.addEventListener("visibilitychange", () => note(document.visibilityState === "hidden" ? "hidden" : "visible again"))
	addEventListener("focus", () => note("given focus"))
	addEventListener("blur", () => note("lost focus"))
	document.addEventListener("freeze", () => note("put to sleep"))
	document.addEventListener("resume", () => note("woken"))
	// A phone's keyboard: what has focus, and what it does to the page, which is resized or only partly seen.
	const field = (target) => (target instanceof HTMLElement && target.matches("input, textarea, [contenteditable]") ? `#${target.id || target.tagName.toLowerCase()}` : undefined)
	document.addEventListener("focusin", (event) => field(event.target) && (note(`${field(event.target)} given focus: ${sizes()}`), draw()))
	document.addEventListener("focusout", (event) => field(event.target) && (note(`${field(event.target)} lost focus: ${sizes()}`), draw()))
	let seen = sizes()
	let looking
	addEventListener("scroll", () => draw(), { passive: true })
	globalThis.visualViewport?.addEventListener("resize", () => {
		clearTimeout(looking)
		looking = setTimeout(() => {
			if (seen === sizes()) return
			note(`what's seen of it went from ${seen} to ${sizes()}`)
			seen = sizes()
			draw()
		}, 300)
	})
	addWebViewModeListener((now) => (note(`told its view is now ${now}`), draw()))
	let size = `${innerWidth}x${innerHeight}`
	let settling
	addEventListener("resize", () => {
		clearTimeout(settling)
		settling = setTimeout(() => {
			if (size === `${innerWidth}x${innerHeight}`) return
			note(`resized from ${size}`)
			size = `${innerWidth}x${innerHeight}`
		}, 300)
	})
}
