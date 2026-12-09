// What only a page on Reddit can tell: what the page is sent with and may load, what Reddit puts in it, and how much
// and how long a request to its own server may be. Each check answers with something that reads the same every time
// and names nobody: of whatever might say who's looking, only the kind of thing it is.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * What a check measured on the way to its answer: how long, how many, how much. None of it reads the same twice, so
 * none of it is in an answer or kept in a record. It's shown beside the answers for whoever is reading them.
 */
const measured = {}

/** Only what kind of thing each part is. */
const kinds = (thing, depth = 0) =>
	thing === null ? "null" : Array.isArray(thing) ? `a list of ${thing.length}` : typeof thing === "object" ? (depth > 3 ? "an object" : Object.fromEntries(Object.keys(thing).sort().map((key) => [key, kinds(thing[key], depth + 1)]))) : `a ${typeof thing}`

/** A host with what's this app's and this version's own taken out, leaving how it's put together. */
const shaped = (text) =>
	String(text)
		.replaceAll(location.host, "<the page's own host>")
		.replace(/'nonce-[^']+'/g, "'nonce-<a nonce>'")
		.replace(/[a-z0-9-]+\.devvit\.net/g, "<an app's host>.devvit.net")

/** What a request came to: its status, or what stopped it. */
const tried = async (ask) => {
	try {
		return await ask()
	} catch (problem) {
		return `failed: ${problem?.name ?? "Error"}`
	}
}

/** How a refusal reads: its status, what kind of thing it says it is, and the start of what it says, with any id taken out. */
const refusal = (status, type, text) => `refused with ${status} (${type ?? "no type"}): ${shaped(String(text).slice(0, 200)).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<an id>")}`

/** How many bytes an answer came to, counted as they arrive and kept nowhere. */
const counted = async (res) => {
	const reader = res.body.getReader()
	let bytes = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) return bytes
		bytes += value.length
	}
}

/** This opening of the page, to tell what it sent on its way out from what any other did. */
const visit = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

/** What the browser may be asked for that a frame has to be let use. */
const FEATURES = ["accelerometer", "autoplay", "camera", "clipboard-read", "clipboard-write", "display-capture", "encrypted-media", "fullscreen", "gamepad", "geolocation", "gyroscope", "microphone", "midi", "payment", "picture-in-picture", "screen-wake-lock", "storage-access", "usb", "web-share", "xr-spatial-tracking"]

export const pageCases = {
	"where the page is": () => ({
		// The host with its letters and digits counted rather than given: `7x-5x-3x.devvit.net`.
		host: location.host.replace(/[a-z0-9]+/g, (part) => (part === "devvit" || part === "net" || part === "localhost" ? part : /^\d+$/.test(part) ? "<digits>" : "<letters and digits>")),
		scheme: location.protocol,
		inAFrame: window.parent !== window,
		path: location.pathname,
		query: [...new URLSearchParams(location.search).keys()].sort(),
	}),
	"what the page is sent with": async () => {
		const res = await fetch(location.href)
		const wanted = ["content-security-policy", "content-security-policy-report-only", "permissions-policy", "x-frame-options", "cross-origin-opener-policy", "cross-origin-embedder-policy", "cross-origin-resource-policy", "referrer-policy", "cache-control", "content-type", "x-content-type-options", "strict-transport-security"]
		return Object.fromEntries(wanted.map((name) => [name, res.headers.get(name) === null ? "(not sent)" : shaped(res.headers.get(name))]))
	},
	"what the page may load": async () => {
		// The browser says what it refused and under which rule. Each of these asks for something from somewhere
		// else, and what's refused is noted.
		const refused = []
		// Only where it was from. The browser in Reddit's app on an iPhone names the port too, which says nothing.
		const noted = (event) => refused.push(`${event.effectiveDirective}: ${shaped(event.blockedURI).replace(/^(https?:\/\/[^/]+).*/, "$1").replace(/:(443|80)$/, "")}`)
		document.addEventListener("securitypolicyviolation", noted)
		const loaded = (make) =>
			new Promise((resolve) => {
				const element = make()
				element.onload = () => resolve("loaded")
				element.onerror = () => resolve("didn't load")
				setTimeout(() => resolve("no answer"), 4000)
				if (element.tagName !== "IMG") document.head.append(element)
			})
		const image = (src) => loaded(() => Object.assign(new Image(), { src }))
		const answers = {
			"an image from a site of no kin": await image("https://example.com/probe.png"),
			"an image from Reddit's own": await image("https://www.redditstatic.com/shreddit/assets/favicon/64x64.png"),
			"an image from where uploads are kept": await image("https://i.redd.it/probe.png"),
			"a script from elsewhere": await loaded(() => Object.assign(document.createElement("script"), { src: "https://example.com/probe.js" })),
			"a stylesheet from elsewhere": await loaded(() => Object.assign(document.createElement("link"), { rel: "stylesheet", href: "https://example.com/probe.css" })),
			"a fetch to elsewhere": await tried(async () => `answered ${(await fetch("https://example.com/", { mode: "no-cors" })).type}`),
			"a fetch to its own server": await tried(async () => `answered ${(await fetch("/api/probe/suites")).status}`),
			"a script written into the page": await new Promise((resolve) => {
				window.__probeInline = () => resolve("ran")
				document.head.append(Object.assign(document.createElement("script"), { textContent: "window.__probeInline()" }))
				setTimeout(() => resolve("didn't run"), 500)
			}),
			"text made into code": (() => {
				try {
					return new Function("return 'ran'")()
				} catch {
					return "didn't run"
				}
			})(),
		}
		await wait(500)
		document.removeEventListener("securitypolicyviolation", noted)
		return { ...answers, refused: [...new Set(refused)].sort() }
	},
	"what the page may keep": async () => {
		const kept = (store) => {
			try {
				store.setItem("probe", "1")
				const there = store.getItem("probe") === "1"
				store.removeItem("probe")
				return there
			} catch {
				return false
			}
		}
		return {
			localStorage: kept(window.localStorage),
			sessionStorage: kept(window.sessionStorage),
			cookies: (() => {
				try {
					document.cookie = "probe=1; SameSite=None; Secure"
					const there = document.cookie.includes("probe=1")
					document.cookie = "probe=; Max-Age=0; SameSite=None; Secure"
					return there
				} catch {
					return false
				}
			})(),
			indexedDB: await new Promise((resolve) => {
				try {
					const open = indexedDB.open("probe")
					open.onsuccess = () => (open.result.close(), indexedDB.deleteDatabase("probe"), resolve(true))
					open.onerror = () => resolve(false)
				} catch {
					resolve(false)
				}
			}),
		}
	},
	"what the frame may do": () => {
		// What the browser will let a page in this frame use. Only Chromium says, so elsewhere it's not known.
		const policy = document.featurePolicy
		return {
			allowed: policy ? FEATURES.filter((feature) => policy.allowsFeature(feature)) : "this browser doesn't say",
			refused: policy ? FEATURES.filter((feature) => !policy.allowsFeature(feature)) : "this browser doesn't say",
			secure: window.isSecureContext,
			isolated: window.crossOriginIsolated,
			// Whether the page can see anything of the page it's set in.
			parentInReach: (() => {
				try {
					return typeof window.parent.location.href === "string"
				} catch {
					return false
				}
			})(),
			referrer: document.referrer ? new URL(document.referrer).host.replace(/^[^.]+\.(?=reddit\.com$)/, "<a front of>.") : "(none)",
		}
	},
	"what Reddit puts in the page": () => ({
		// Reddit's own script builds `devvit` in the page before the app's runs. Only what kind of thing each part
		// is, since some of it says who's looking and some of it signs for them.
		devvit: kinds(globalThis.devvit),
		// The few parts that are a setting and not a secret, as they are.
		settings: {
			webViewMode: globalThis.devvit?.webViewMode,
			consentStatus: globalThis.devvit?.appPermissionState?.consentStatus,
			client: globalThis.devvit?.dependencies?.client,
			entrypoints: Object.fromEntries(Object.entries(globalThis.devvit?.entrypoints ?? {}).map(([name, url]) => [name, shaped(url).replace(/^https?:\/\/[^/]+/, "<the page's own host>")])),
		},
		// The name the frame is given carries what the script builds it from.
		frameName: (() => {
			try {
				return kinds(JSON.parse(window.name))
			} catch {
				return window.name ? "text that isn't JSON" : "(none)"
			}
		})(),
	}),
	"how big the page is": () => ({ width: window.innerWidth, height: window.innerHeight }),
	"what the server is told of a page's request": async () => (await fetch("/api/probe/whoami")).json().then(({ context, headers }) => ({ context, headers })),
	// Opts whoever pressed RUN TEST in to the app's notifications, sends them one, opts them out again, and joins them
	// to the subreddit.
	"what somebody signed in can be signed up for": async () => (await fetch("/api/probe/signing-up", { method: "POST" })).json(),
	"what the server runs on": async () => {
		const { itself } = await (await fetch("/api/probe/runtime")).json()
		measured["what the server runs on"] = itself
		return { node: String(itself.node).split(".")[0], platform: itself.platform, arch: itself.arch }
	},
	// How long a request to the page's own server takes to come back, asked one after another: the quickest, the
	// quarters and the slowest, in milliseconds. The route answers at once, so it's the time there and back. The
	// emulator's Latency, set to Reddit's, delays each request from a page by the middle of it.
	"how long a request to its server takes": async () => {
		const ask = () => fetch("/api/probe/nothing", { cache: "no-store" }).then((res) => res.json())
		// The first may set up a connection the rest share.
		await ask()
		const took = []
		for (let index = 0; index < 15; index++) {
			const started = performance.now()
			await ask()
			took.push(performance.now() - started)
		}
		took.sort((a, b) => a - b)
		const at = (share) => Math.round(took[Math.min(took.length - 1, Math.floor(share * took.length))] * 10) / 10
		return { asked: took.length, quickest: at(0), quarter: at(0.25), middle: at(0.5), threeQuarters: at(0.75), slowest: at(1) }
	},
	"a request that doesn't carry what says whose it is": async () => {
		// Reddit's script in the page puts a token on every `fetch` the page makes to its own server. Nothing else
		// that can ask gets one: not this older way of asking, nor a beacon, an image or a form.
		const asked = (prepare) =>
			new Promise((resolve) => {
				const request = new XMLHttpRequest()
				request.open("GET", "/api/probe/whoami")
				prepare?.(request)
				request.onload = () => {
					if (request.status !== 200) return resolve(refusal(request.status, request.getResponseHeader("content-type"), request.responseText))
					let someone = false
					try {
						someone = JSON.parse(request.responseText).context.userId !== "a undefined"
					} catch {}
					resolve(`answered 200, as ${someone ? "someone" : "nobody"}`)
				}
				request.onerror = () => resolve("failed")
				request.send()
			})
		return {
			"with none": await asked(),
			"with one made up": await asked((request) => request.setRequestHeader("Authorization", "Bearer made-up")),
			"with the page's own, put there by hand": await asked((request) => request.setRequestHeader("Authorization", `Bearer ${globalThis.devvit?.token}`)),
		}
	},
	"a request meant to outlive the page, sent while the page is there": async () => {
		const tag = `now ${Date.now().toString(36)}`
		const kept = await tried(async () => `answered ${(await fetch(`/api/probe/arrived?by=${tag}, a fetch kept alive`, { method: "POST", body: "here", keepalive: true })).status}`)
		const queued = (() => {
			try {
				return navigator.sendBeacon(`/api/probe/arrived?by=${tag}, a beacon`, "here")
			} catch {
				return "threw"
			}
		})()
		// A beacon goes when the browser gets to it.
		await wait(3000)
		const { arrivals } = await (await fetch("/api/probe/arrivals")).json()
		const mine = arrivals.filter((arrival) => arrival.by.startsWith(tag)).map(({ by, asSomeone, withAuthorization, type }) => ({ what: by.slice(tag.length + 2), asSomeone, withAuthorization, type }))
		return { "a fetch kept alive": kept, "a beacon, taken by the browser": queued, "what reached the server": mine.sort((a, b) => (a.what < b.what ? -1 : 1)) }
	},
	"what reached the server from the page as it was last left": async () => {
		const { arrivals } = await (await fetch("/api/probe/arrivals")).json()
		// Whatever each opening of the page sent on its way out, by which opening it was. Not this one, which is
		// still here.
		const openings = {}
		for (const arrival of arrivals) {
			const [, how, which, way] = /^as the page was (left|hidden) (\w+), (.+)$/.exec(arrival.by) ?? []
			if (!which || which === visit) continue
			const opening = (openings[which] ??= { at: arrival.secondsAgo, left: {}, hidden: {} })
			opening.at = Math.min(opening.at, arrival.secondsAgo)
			const seen = (opening[how][way] ??= { times: 0, asSomeone: arrival.asSomeone })
			seen.times++
		}
		measured["what reached the server from the page as it was last left"] = openings
		// The last opening that was left for good, which is the one before this if the page was reloaded.
		const last = Object.values(openings)
			.filter((opening) => Object.keys(opening.left).length)
			.sort((a, b) => a.at - b.at)[0]
		if (!last) return "nothing has left yet: reload the page and run this again"
		const came = (way) => (last.left[way] ? `arrived${last.left[way].times > 1 ? ` ${last.left[way].times} times` : ""}, as ${last.left[way].asSomeone ? "someone" : "nobody"}` : "didn't arrive")
		return { "a fetch kept alive": came("a fetch kept alive"), "a beacon": came("a beacon") }
	},
	"an answer sent a piece at a time": async () => {
		// The server writes three pieces two seconds apart and doesn't say how long the answer will be.
		const began = Date.now()
		const res = await fetch("/api/probe/pieces")
		const reader = res.body.getReader()
		const pieces = []
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			pieces.push({ at: Date.now() - began, text: new TextDecoder().decode(value) })
		}
		const whole = Date.now() - began
		measured["an answer sent a piece at a time"] = { pieces, whole }
		return {
			status: res.status,
			"what came": pieces.map((piece) => piece.text).join("").trim().split("\n").join(" "),
			// As it was written, the first piece is here seconds before the last.
			how: pieces.length && whole - pieces[0].at > 1500 ? "a piece at a time, as it was written" : "all at once, when it was whole",
			"says how long it is": res.headers.get("content-length") !== null,
		}
	},
	"how long the server remembers": async () => {
		// The server counts how often it's asked, in its own memory. Asked again and again with longer and longer
		// between, and nothing else asked of it meanwhile, the count says whether it was the same server each time or
		// one that had started afresh.
		const ask = async () => (await fetch("/api/probe/memory")).json()
		let last = await ask()
		const seen = [last]
		const counts = {}
		for (const seconds of [5, 10, 20, 30]) {
			await wait(seconds * 1000)
			const now = await ask()
			seen.push(now)
			// Reddit asks the probe's own cron task of it every minute, which may fall in one of these waits. How long
			// the server had really gone unasked is in what was measured.
			counts[`left alone for ${seconds} seconds`] = now.asked === last.asked + 1 ? "the same server" : now.age < seconds ? "a server started since" : "another server, one that was already going"
			last = now
		}
		measured["how long the server remembers"] = seen
		return counts
	},
	"a request, how long it may take": async () => {
		const timed = async (seconds) => {
			const began = Date.now()
			const came = await tried(async () => {
				const res = await fetch(`/api/probe/slow?seconds=${seconds}`)
				// What Reddit says when it gives up on a request, and how it says it.
				return res.ok ? "answered" : refusal(res.status, res.headers.get("content-type"), await res.text())
			})
			// To the nearest five seconds, which is as near as it comes twice running.
			return `${came}, after about ${Math.round((Date.now() - began) / 5000) * 5} seconds`
		}
		const [short, long] = await Promise.all([timed(20), timed(35)])
		return { "one that takes 20 seconds": short, "one that takes 35 seconds": long }
	},
	"a request sent slowly": async () => {
		// A thousand bytes every half second, for three seconds, six, nine and twelve. None of it is much, so
		// whichever are refused were refused for how long the sending took, and between which two the line falls
		// says how long Reddit gives a body to arrive. Only Chromium sends a request this way, and only where the
		// server speaks HTTP/2.
		const timings = (measured["a request sent slowly"] = [])
		const sending = async (seconds) => {
			const began = Date.now()
			const body = new ReadableStream({
				async start(controller) {
					for (let half = 0; half < seconds * 2; half++) {
						controller.enqueue(new TextEncoder().encode("x".repeat(1000)))
						await wait(500)
					}
					controller.close()
				},
			})
			const came = await tried(async () => {
				const res = await fetch("/api/probe/echo", { method: "POST", headers: { "content-type": "text/plain" }, body, duplex: "half" })
				return res.ok ? `received ${(await res.json()).received}` : refusal(res.status, res.headers.get("content-type"), await res.text())
			})
			timings.push({ seconds, came: came.slice(0, 30), ms: Date.now() - began })
			return came
		}
		const lengths = [3, 6, 9, 12]
		const came = await Promise.all(lengths.map(sending))
		return Object.fromEntries(lengths.map((seconds, index) => [`${seconds * 2} thousand bytes, over ${seconds} seconds`, came[index]]))
	},
	"a request, how much may be sent": async () => {
		// Reddit's documentation says 4 MB. Ten got through and sixteen didn't, so the edge is between, and this
		// halves the gap until it's within fifty thousand bytes of it.
		const sendings = (measured["a request, how much may be sent"] = [])
		const send = async (bytes) => {
			const began = Date.now()
			const said = await tried(async () => {
				const res = await fetch("/api/probe/echo", { method: "POST", headers: { "content-type": "text/plain" }, body: "x".repeat(bytes) })
				return res.ok ? `received ${(await res.json()).received}` : refusal(res.status, res.headers.get("content-type"), await res.text())
			})
			sendings.push({ bytes, said: said.slice(0, 30), ms: Date.now() - began })
			return said
		}
		let passed = 10_000_000
		let refused = 16_000_000
		let saying = await send(refused)
		if (!(await send(passed)).startsWith("received") || saying.startsWith("received")) return { "the edge": "not where it was", "sixteen million": saying }
		while (refused - passed > 50_000) {
			const middle = Math.round((passed + refused) / 2 / 10_000) * 10_000
			const said = await send(middle)
			if (said.startsWith("received")) passed = middle
			else [refused, saying] = [middle, said]
		}
		// Twice what's refused, only to see how long the refusing takes: as long again, if Reddit reads it all first.
		await send(30_000_000)
		return { "the most that got through": passed, "the least that didn't": refused, saying }
	},
	"an answer, how much may come back": async () => {
		const answers = {}
		const timings = (measured["an answer, how much may come back"] = [])
		// Reddit's documentation says 10 MB. A hundred came back whole. A hundred and fifty ended the app when the
		// server made it all before sending any, so that much is sent a million at a time, which holds nearly nothing.
		for (const [label, bytes, how] of [["64 million bytes, made whole", 64_000_000, "whole"], ["100 million bytes, made whole", 100_000_000, "whole"], ["150 million bytes, a million at a time", 150_000_000, "pieces"]]) {
			const began = Date.now()
			answers[label] = await tried(async () => {
				const res = await fetch(`/api/probe/big?bytes=${bytes}&how=${how}`)
				return res.ok ? `got ${await counted(res)}` : refusal(res.status, res.headers.get("content-type"), await res.text())
			})
			timings.push({ label, ms: Date.now() - began })
			if (!answers[label].startsWith("got")) break
		}
		return answers
	},
	"how much the server may hold": async () => {
		// The last check, since it ends with the app ended: the server is asked to hold more and more in memory
		// until Reddit stops it.
		const holdings = (measured["how much the server may hold"] = [])
		let most = 0
		for (const millions of [100, 150, 200, 300, 400, 600, 800]) {
			const said = await tried(async () => {
				const res = await fetch(`/api/probe/hold?bytes=${millions * 1_000_000}`)
				if (!res.ok) return refusal(res.status, res.headers.get("content-type"), await res.text())
				holdings.push({ millions, ...(await res.json()).itself?.megabytes })
				return "held"
			})
			if (said !== "held") return { "the most it held, in millions of bytes": most, "the least it couldn't": millions, saying: said }
			most = millions
		}
		await tried(() => fetch("/api/probe/hold?bytes=0"))
		return { "the most it held, in millions of bytes": most, "the least it couldn't": "more than was tried" }
	},
}

/**
 * Sent as the page is hidden or left, each a different way, to learn which of them Reddit lets through: a fetch
 * marked to outlive the page, a beacon, and an ordinary fetch. The page asks what arrived the next time it's opened.
 */
export function sendOnLeaving() {
	const leaving = (how) => {
		try {
			void fetch(`/api/probe/arrived?by=${how} ${visit}, a fetch kept alive`, { method: "POST", body: "leaving", keepalive: true }).catch(() => {})
		} catch {}
		try {
			navigator.sendBeacon(`/api/probe/arrived?by=${how} ${visit}, a beacon`, "leaving")
		} catch {}
		try {
			void fetch(`/api/probe/arrived?by=${how} ${visit}, a plain fetch`, { method: "POST", body: "leaving" }).catch(() => {})
		} catch {}
	}
	window.addEventListener("pagehide", () => leaving("as the page was left"))
	document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && leaving("as the page was hidden"))
}

/**
 * The checks that take minutes, or megabytes by the hundred, or the app's life. A quick run leaves them out, which
 * is the run for a phone, and for asking again after the page has been left.
 */
export const SLOW = ["how long the server remembers", "a request, how long it may take", "a request, how much may be sent", "an answer, how much may come back", "how much the server may hold"]

/** The checks that may run side by side: each only waits, and neither is in the other's way. */
const TOGETHER = ["a request, how long it may take", "a request sent slowly"]

/**
 * Runs every check, saying which it's on, and answers with what each found: `THROWS` and why when one failed. One at
 * a time and in the order they're written, which ends with the ones that ask the most of the server: a check that
 * ends the app would take down any other that was waiting on it. `leaveOut` names checks to pass over, and so does
 * `globalThis.probeLeavesOut`, which is how devvit-emu's own test passes over the ones that only take time or memory.
 * A check passed over answers "(not asked)", and a record keeps the answer it had for it.
 */
export async function runPageCases(saying = () => {}, leaveOut = []) {
	const answers = {}
	const began = Date.now()
	for (const key of Object.keys(measured)) delete measured[key]
	const leftOut = new Set([...leaveOut, ...(globalThis.probeLeavesOut ?? [])])
	const names = Object.keys(pageCases)
	const run = async (name) => {
		if (leftOut.has(name)) return void (answers[name] = "(not asked)")
		try {
			answers[name] = JSON.stringify(await pageCases[name]())
		} catch (problem) {
			answers[name] = `THROWS ${problem?.message ?? problem}`
		}
	}
	for (const name of names) {
		if (name in answers) continue
		const now = TOGETHER.includes(name) ? TOGETHER : [name]
		saying(`${Object.keys(answers).length} of ${names.length} checks done. Now: ${now.join(", and ")}`)
		await Promise.all(now.map(run))
	}
	return { answers: Object.fromEntries(names.map((name) => [name, answers[name]])), seconds: Math.round((Date.now() - began) / 100) / 10, measured: { ...measured } }
}
