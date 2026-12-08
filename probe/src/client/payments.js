// Buying from the probe, which takes somebody: a button to each way a purchase can go, pressed by hand, with what
// Reddit's sheet is to be answered said beside it. In a playtest that sheet has three ways out, which is all of
// them: Test success, Test failure, and the X that closes it. Each keeps what the page was told and what the server knew
// afterwards. The probe has something to sell only when it's uploaded with `node tools/record.ts --payments`.
import { OrderResultStatus, purchase } from "@devvit/web/client"

/** Each way of buying, what's bought, and what whoever's pressing does when Reddit asks. */
export const PURCHASES = [
	{ name: "a purchase the app says yes to", says: "yes", skus: "probe_yes", metadata: { round: "3" }, then: "agree" },
	{ name: "a purchase the app says no to", says: "no", skus: "probe_no", then: "agree" },
	{ name: "a purchase the app answers with an empty object", says: "{}", skus: "probe_shrug", then: "agree" },
	{ name: "a purchase the app answers with nothing at all", says: "nothing", skus: "probe_quiet", then: "agree" },
	{ name: "a purchase the app's endpoint fails at", says: "fails", skus: "probe_broken", then: "agree" },
	{ name: "a purchase called off", says: "called off", skus: "probe_yes", then: "cancel" },
	{ name: "a purchase Reddit's sheet is told to fail", says: "test failure", skus: "probe_yes", then: "fail" },
	// Reddit's sheet has only "Server error" to say to this one, and an X.
	{ name: "a purchase of what isn't sold", says: "not sold", skus: "probe_not_sold", then: "cancel" },
	{ name: "a purchase of two things at once", says: "two", skus: ["probe_yes", "probe_no"], then: "agree" },
	// The last, so that it's the newest order when the server is asked about one.
	{ name: "a purchase of something with a picture", says: "pictured", skus: "probe_pictured", then: "agree" },
]

/** Whether an address loads as an image in the page, and how big the image is. */
const loads = (address) =>
	new Promise((resolve) => {
		const image = new Image()
		image.onload = () => resolve(`loads, ${image.naturalWidth}x${image.naturalHeight}`)
		image.onerror = () => resolve("doesn't load")
		setTimeout(() => resolve("neither loaded nor failed in ten seconds"), 10_000)
		image.src = address
	})

/** What to press in the sheet a playtest shows, for each thing a button may ask of whoever's pressing. */
const PRESS = { agree: "Test success", cancel: "the X that closes it", fail: "Test failure" }

/** Waits for Reddit, as long as whoever opened the page has patience for: all of it there, none in the emulator's tests. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms * (globalThis.probePatience ?? 1)))

/** What the page was told of a purchase, with the ids Reddit and the page made up named. */
function tidy(result, mark) {
	if (!result || typeof result !== "object") return result ?? "(nothing)"
	const named = (held) =>
		typeof held === "string"
			? [[result.orderId, "<order>"], [result.order?.id, "<the page's own id>"], [mark, "<this purchase>"]].reduce((text, [actual, called]) => (actual ? text.replaceAll(actual, called) : text), held)
			: Array.isArray(held)
				? held.map(named)
				: held && typeof held === "object"
					? Object.fromEntries(Object.entries(held).filter(([, inside]) => inside !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inside]) => [key, named(inside)]))
					: held
	return named({ ...result, status: OrderResultStatus[result.status] ?? result.status })
}

/**
 * Lays the buttons out, if the app has anything to sell, and tells `report` the answers so far each time one comes.
 * `say` puts a line where the page says what it's doing.
 */
export async function watchPurchases(shop, say, report) {
	const { skus, icons } = await (await fetch("/api/probe/payments")).json().catch(() => ({ skus: [] }))
	if (!skus?.length) return
	shop.hidden = false
	const answers = {}
	// What was seen on the way and isn't kept, since it's Reddit's own each time: a picture's address, as it came.
	const measured = { icons }
	// A purchase nobody pressed says so, and the record keeps the answer it had for it.
	const done = async () =>
		report({
			suite: "payments",
			recorded: new Date().toISOString(),
			appVersion: (await (await fetch("/api/probe/whoami")).json()).appVersion,
			why: "buttons",
			answers: { ...Object.fromEntries(PURCHASES.map((one) => [one.name, "(not asked)"])), ...Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, JSON.stringify(answer)])) },
			measured,
		})
	for (const one of PURCHASES) {
		const button = document.createElement("button")
		button.type = "button"
		button.textContent = one.says
		button.title = `${one.name}. In Reddit's sheet: ${PRESS[one.then]}.`
		button.dataset.purchase = one.name
		button.dataset.then = one.then
		button.addEventListener("click", async () => {
			button.disabled = true
			delete button.dataset.done
			say(`${one.name}. In Reddit's sheet: ${PRESS[one.then]}.`)
			// Something of this purchase's own goes with it, for the server to know which order was its.
			const mark = crypto.randomUUID().slice(0, 8)
			let orderId = ""
			// A purchase that Reddit never answers is an answer too, and is waited for only so long.
			const told = await Promise.race([purchase(one.skus, { ...one.metadata, probe: mark }).then((result) => ((orderId = result?.orderId ?? ""), tidy(result, mark)), (error) => `THROWS ${error?.message ?? error}`), new Promise((resolve) => setTimeout(() => resolve("(nothing came back in two minutes)"), 120_000))])
			// A moment for Reddit to settle the order before the server is asked how it stands.
			await wait(2500)
			const after = await (await fetch(`/api/probe/payments/after?probe=${mark}&order=${encodeURIComponent(orderId)}`)).json().catch((error) => ({ "the server couldn't say": String(error) }))
			answers[one.name] = { "what the page is told": told, ...after }
			button.disabled = false
			button.dataset.done = "yes"
			await done()
			say(`${Object.keys(answers).length} of ${PURCHASES.length + 1} answered. Press the rest, then “server”, then Copy all.`)
		})
		shop.append(button)
	}
	// What the server is answered about products and orders, once there are orders to ask about.
	const server = document.createElement("button")
	server.type = "button"
	server.textContent = "server"
	server.title = "What the server is answered about products and orders. Press it last."
	server.dataset.purchase = "server"
	server.addEventListener("click", async () => {
		server.disabled = true
		delete server.dataset.done
		say("Asking the server about products and orders.")
		const found = await (await fetch("/api/probe/payments/server", { method: "POST" })).json().catch((error) => ({ "the server couldn't say": String(error) }))
		Object.assign(answers, found)
		// Whether a product's picture, as the server is given it, is something the page can show.
		const [icon] = Object.values(icons ?? {})
		answers["a product's picture, as an image in the page"] = icon ? await loads(icon) : "(no product has one)"
		server.disabled = false
		server.dataset.done = "yes"
		await done()
		say("The server has answered. Copy all.")
	})
	shop.append(server)
}
