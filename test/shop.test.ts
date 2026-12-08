import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser } from "playwright-core"
import { startEmulator } from "../src/emulator.ts"
import { productIcon } from "../src/plugins/payments.ts"
import { ask, choose } from "./support.ts"

/**
 * An app that sells things: `payments` in devvit.json, the two endpoints Reddit calls, `payments` on the server and
 * `purchase` in the page. It has a file to itself because an emulator is the whole of Devvit's runtime for its
 * process.
 *
 * What Reddit does here is in the `payments` record, which `probe-payments.test.ts` holds the emulator to. These
 * are about the rest: the emulator's own ways of buying, a seed's and the shell's, the dock's panel, and a refund,
 * which a playtest has no way to give and so was never asked of Reddit.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

const emulator = await startEmulator({ root: path.join(here, "fixtures/shop-app"), open: false })
after(() => emulator.close())
assert.deepEqual(await emulator.ready, { phase: "ready", error: undefined })
const shell = new URL(emulator.url)
const { emu } = emulator
const shop = emu.post("shop")!
const [mod, player] = [emu.as("shop_mod", shop), emu.as("shop_player", shop)]
const state = async () => (await ask(shell, "/__emu/state")).body
const act = (body: object) => ask(shell, "/__emu/act", { body })
type Shop = { products: any[]; orders: any[]; pageInfo: any; gems: number; fulfilled: any; refunded: any }

let browser: Browser | undefined
let noBrowser: string | false = false
try {
	browser = await chromium.launch({ channel: process.env.EMU_BROWSER_CHANNEL ?? "chrome" })
	after(() => browser?.close())
} catch (error) {
	if (process.env.CI) throw error
	noBrowser = `no browser to drive (${(error as Error).message.split("\n")[0]})`
}

test("the products are devvit.json's, read from its products file wherever the emulator was started", async () => {
	const { products } = await player.get<Shop>("/api/shop")
	assert.deepEqual(products.map((product) => [product.sku, product.name, product.price, product.accountingType]), [
		["gems_100", "100 gems", { amount: 50, currency: 200 }, 0],
		["no_ads", "No ads", { amount: 250, currency: 200 }, 0],
		["cursed", "A cursed thing", { amount: 5, currency: 200 }, 0],
		["shrug", "A shrug", { amount: 5, currency: 200 }, 0],
	])
	// Every field Devvit gives a product is there, empty where devvit.json said nothing. How it's accounted for is
	// empty whatever devvit.json said, as it was from Reddit: only an order's products say.
	assert.deepEqual(products[0], { sku: "gems_100", name: "100 gems", description: "A hundred gems, to spend in the shop.", price: { amount: 50, currency: 200 }, accountingType: 0, environment: 1, productMetadata: { gems: "100" }, images: {} })
	assert.deepEqual(products[1].images, { icon: "no-ads.png" })
	// Asked for by sku, and by what devvit.json says of them.
	assert.deepEqual((await player.get<{ products: any[] }>("/api/products?sku=cursed&sku=no_ads")).products.map((product) => product.sku), ["no_ads", "cursed"])
	assert.deepEqual((await player.get<{ products: any[] }>("/api/products?gems=100")).products.map((product) => product.sku), ["gems_100"])
	// The shell is told what's for sale, and that the app can be told of a refund.
	const { payments } = await state()
	assert.deepEqual(payments.products.map((product: any) => [product.sku, product.displayName, product.price]).slice(0, 2), [["gems_100", "100 gems", 50], ["no_ads", "No ads", 250]])
	assert.equal(payments.refunds, true)
	// And where a product's picture is, for the one that has one: the PNG in the app's assets folder.
	assert.deepEqual(payments.products.map((product: any) => Boolean(product.icon)), [false, true, false, false])
	const picture = await fetch(new URL(payments.products[1].icon, shell))
	assert.deepEqual([picture.status, picture.headers.get("content-type"), Buffer.from(await picture.arrayBuffer()).equals(fs.readFileSync(path.join(here, "fixtures/shop-app/assets/no-ads.png")))], [200, "image/png", true])
	assert.equal((await fetch(new URL("/__emu/product-icon/gems_100", shell))).status, 404)
})

test("a product's picture is checked as Devvit's CLI checks it before it uploads an app", () => {
	const product = (icon: string) => ({ sku: "thing", displayName: "A thing", price: 5, accountingType: "INSTANT", images: { icon } })
	const [root, folder] = [fs.mkdtempSync(path.join(os.tmpdir(), "emu-icons-")), "assets"]
	fs.mkdirSync(path.join(root, folder))
	// A PNG's first bytes, which are all that's read of one: what it is, and how big.
	const png = (width: number, height: number) => Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), Buffer.from(new Uint32Array([width, height]).buffer).swap32()])
	for (const [name, bytes] of Object.entries({ "good.png": png(256, 256), "wide.png": png(512, 256), "small.png": png(64, 64), "photo.jpg": Buffer.from("not a png at all, whatever it's called") })) fs.writeFileSync(path.join(root, folder, name), bytes)
	const found = (icon: string) => productIcon(root, folder, product(icon))
	assert.deepEqual(found("good.png"), { file: path.join(root, folder, "good.png") })
	assert.deepEqual(productIcon(root, folder, { sku: "plain", displayName: "Plain", price: 5, accountingType: "INSTANT" }), {})
	// One that isn't there has nothing to show. The rest are shown, and said to be something Devvit won't upload.
	assert.match(found("missing.png").wrong!, /"missing\.png", isn't in the app's assets folder, assets\/\. Devvit won't upload the app/)
	assert.equal(found("missing.png").file, undefined)
	assert.equal(found("../devvit.json").file, undefined)
	for (const [icon, wrong] of [["/good.png", /begins with a slash.*Name it "good\.png"/], ["wide.png", /is 512x256px.*isn't square/], ["small.png", /is 64x64px.*under 256x256/], ["photo.jpg", /isn't a PNG/]] as const) {
		assert.match(found(icon).wrong!, wrong)
		assert.ok(found(icon).file)
	}
})

test("an order is posted to the app's fulfillOrder as its buyer, and delivered when the app says so", async () => {
	// The seed bought something as the moderator.
	const seeded = await mod.get<Shop>("/api/shop")
	assert.deepEqual(seeded.orders.map((order) => [order.status, order.products[0].sku, order.metadata]), [[4, "no_ads", { from: "seed" }]])

	const bought = await player.purchase("gems_100", { from: "test" })
	assert.deepEqual([bought.delivered, bought.reason], [true, undefined])
	const after = await player.get<Shop>("/api/shop")
	// What the app was sent is an order as Reddit sends one, and the request was the buyer's, for no post.
	assert.deepEqual(after.fulfilled, {
		order: {
			id: bought.orderId,
			status: "PAID",
			createdAt: after.fulfilled.order.createdAt,
			updatedAt: after.fulfilled.order.updatedAt,
			products: [{ sku: "gems_100", price: 50, displayName: "100 gems", accountingType: "CONSUMABLE", description: "A hundred gems, to spend in the shop.", metadata: { gems: "100" } }],
			metadata: { from: "test" },
		},
		userId: player.user!.id,
		postId: null,
	})
	assert.match(after.fulfilled.order.createdAt, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
	assert.equal(after.gems, 100)
	// The buyer's orders are their own: the moderator's isn't among them.
	assert.deepEqual(after.orders.map((order) => [order.id, order.status, order.environment]), [[bought.orderId, 4, 0]])
	// An answer with nothing in it is a yes too.
	assert.equal((await player.purchase("gems_100", { quietly: "yes" })).delivered, true)
	assert.equal((await player.get<Shop>("/api/shop")).gems, 200)
})

test("an order the app turns away is put back, and an answer that doesn't say yes is a no", async () => {
	const refused = await player.purchase("cursed")
	assert.deepEqual([refused.delivered, refused.reason], [false, "It bit back"])
	// `{}` is neither, and Reddit takes it for a no with no reason. The log says what would have been a yes.
	const shrugged = await player.purchase("shrug")
	assert.deepEqual([shrugged.delivered, shrugged.reason], [false, ""])
	const { orders } = await player.get<Shop>("/api/shop")
	assert.deepEqual(orders.filter((order) => order.products[0].sku === "cursed").map((order) => [order.id, order.status]), [[refused.orderId, 6]])

	// What can't be bought at all: something that isn't sold, or with nobody logged in.
	assert.match((await player.purchase("not_for_sale")).reason ?? "", /no product with the sku "not_for_sale"\. It has gems_100, no_ads, cursed, shrug\./)
	const nobody = (await act({ type: "purchase", userId: "none", postId: shop.id, skus: ["gems_100"] })).body
	assert.match(nobody.errorMessage, /Nobody is logged in/)
	// Neither made an order, and each is in the log as something that went wrong.
	assert.equal((await player.get<Shop>("/api/shop")).orders.length, 4)
	// Two things at once: the first is sold, as Reddit sold it, and the log says the second wasn't.
	const several = (await act({ type: "purchase", userId: player.user!.id, postId: shop.id, skus: ["no_ads", "gems_100"] })).body
	assert.deepEqual([several.status, several.errorMessage], [1, undefined])
	const made = (await player.get<Shop>("/api/shop")).orders[0]
	assert.deepEqual([made.id, made.products.map((product: any) => product.sku), (await player.get<Shop>("/api/shop")).gems], [several.orderId, ["no_ads"], 200])
	const { log } = (await ask(shell, "/__emu/log")).body
	const said = (text: RegExp, detail: RegExp) => log.some((entry: any) => entry.kind === "error" && text.test(entry.text) && detail.test(String(entry.detail)))
	assert.ok(said(/A purchase of cursed didn't go through/, /^It bit back$/))
	assert.ok(said(/A purchase of shrug didn't go through/, /answered without "success": true, which Reddit takes for a no/))
	assert.ok(said(/asked to buy no_ads, gems_100 at once, and Reddit sells only the first/, /Only no_ads is in the order/))
})

test("orders come the newest first, a page at a time, and nothing else narrows them", async () => {
	const all = await player.get<Shop>("/api/shop")
	const mine = ["no_ads", "shrug", "cursed", "gems_100", "gems_100"]
	assert.deepEqual(all.orders.map((order) => order.products[0].sku), mine)
	const first = await player.get<Shop>("/api/shop?limit=3")
	assert.deepEqual([first.orders.length, first.pageInfo.hasNextPage, first.pageInfo.hasPreviousPage], [3, true, false])
	// Where a page begins and ends is said even of the only page, in words that are the platform's own to read.
	assert.ok(first.pageInfo.startCursor && first.pageInfo.endCursor && all.pageInfo.endCursor && !all.pageInfo.hasNextPage)
	const rest = await player.get<Shop>(`/api/shop?limit=3&cursor=${first.pageInfo.endCursor}`)
	assert.deepEqual([rest.orders.map((order) => order.products[0].sku), rest.pageInfo.hasNextPage, rest.pageInfo.hasPreviousPage], [mine.slice(3), false, true])
	// Asked for one product's, the delivered ones, somebody else's or tomorrow's, Reddit gave back every order, and
	// so does this, saying so once in the log.
	for (const narrowed of ["sku=cursed", "status=4", "buyer=shop_mod", `buyer=${mod.user!.id}`, `start=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`])
		assert.deepEqual((await player.get<Shop>(`/api/shop?${narrowed}`)).orders.map((order) => order.products[0].sku), mine, narrowed)
	const { log } = (await ask(shell, "/__emu/log")).body
	assert.equal(log.filter((entry: any) => /payments\.getOrders was asked to narrow by sku, which Reddit doesn't do/.test(entry.text)).length, 1)
	// They're the orders of whoever the request is for, and everyone's for a request that's nobody's.
	assert.deepEqual((await mod.get<Shop>("/api/shop")).orders.map((order) => order.products[0].sku), ["no_ads"])
	assert.equal((await emu.as(null).get<Shop>("/api/shop")).orders.length, 6)
})

test("a refund puts an order back and tells the app's refundOrder, as its buyer", async () => {
	const { orders } = await player.get<Shop>("/api/shop")
	const order = orders.filter((one) => one.status === 4).at(-1)
	assert.deepEqual((await act({ type: "refund", orderId: order.id })).status, 200)
	const after = await player.get<Shop>("/api/shop")
	assert.deepEqual([after.refunded.order.id, after.refunded.order.status, after.refunded.userId, after.gems], [order.id, "REVERTED", player.user!.id, 100])
	assert.equal(after.orders.find((one) => one.id === order.id).status, 6)
	// Only once, and only what was paid for.
	assert.match((await act({ type: "refund", orderId: order.id })).body.error, /is reverted, and only one that was paid for can be refunded/)
	assert.match((await act({ type: "refund", orderId: "order_none" })).body.error, /There's no order order_none/)
	// The shell's list has every order here, the newest first, with who bought it.
	const { payments } = await state()
	assert.deepEqual(payments.orders.map((one: any) => [one.sku, one.buyer, one.status]).slice(-2), [["gems_100", "shop_player", "REVERTED"], ["no_ads", "shop_mod", "DELIVERED"]])
})

test("saying an order was delivered is refused, as Reddit refuses it", async () => {
	const { orders } = await player.get<Shop>("/api/shop")
	// Of one that was delivered and of one there isn't, alike. The log says there's nothing to say.
	for (const id of [orders.find((one) => one.status === 4).id, "order_none"]) assert.equal((await player.ask(`/api/acknowledge?order=${id}`)).status, 500)
	const { log } = (await ask(shell, "/__emu/log")).body
	assert.ok(log.some((entry: any) => entry.kind === "error" && /payments\.acknowledgeOrderDelivery, which Reddit refuses/.test(entry.text)))
})

test("a page buys something: Reddit's sheet is asked, and the page is told how it went", { skip: noBrowser }, async () => {
	const page = await browser!.newPage({ viewport: { width: 1280, height: 900 } })
	const problems: string[] = []
	page.on("pageerror", (error) => problems.push(String(error)))
	const inline = () => page.frameLocator('.post iframe[title="Post"]')
	const result = async (wanted: RegExp) => {
		await inline().locator("#result").filter({ hasText: wanted }).first().waitFor({ timeout: 8000 })
		return JSON.parse((await inline().locator("#result").textContent())!)
	}
	try {
		await page.goto(emulator.url)
		// Viewing as the player, whose gems the page shows.
		await page.locator("#viewer").waitFor({ timeout: 8000 })
		await choose(page, "#viewer", player.user!.id)
		await inline().locator("#gems").filter({ hasText: "100" }).first().waitFor({ timeout: 8000 })

		// Asked, and called off: the page is told so, and the app's server hears nothing.
		await inline().locator("#buy-gems").click()
		// The sheet is Reddit's as a playtest shows it: what's being bought, for how much, and that nothing is paid.
		const sheet = page.getByRole("dialog", { name: "Spend gold" })
		await sheet.waitFor({ timeout: 8000 })
		assert.match((await sheet.textContent())!, /No payments will be made.*100 gems.*A hundred gems, to spend in the shop\..*gems_100.*50/s)
		assert.equal(await sheet.getByLabel("50 gold").count(), 1)
		// With no picture of its own a product has the shell's, and closing the sheet calls the purchase off.
		assert.equal(await sheet.locator("svg.buy-picture").count(), 1)
		await sheet.getByRole("button", { name: "Close" }).click()
		assert.deepEqual(await result(/STATUS_CANCELLED/), { status: "STATUS_CANCELLED", errorMessage: "Payment cancelled.", order: { id: (await result(/STATUS_CANCELLED/)).order.id, skus: ["gems_100"], metadata: { from: "page" } } })

		// The payment made to fail, as a playtest's sheet can make it: the page is told so, and the app nothing.
		await inline().locator("#buy-gems").click()
		await sheet.getByRole("button", { name: "Test failure" }).click()
		assert.deepEqual((({ status, errorMessage, orderId }) => [status, errorMessage, orderId])(await result(/sandbox payment failure/)), ["STATUS_ERROR", "sandbox payment failure", undefined])

		// Agreed to: the order goes to the app, and the page is told it went through.
		await inline().locator("#buy-gems").click()
		await sheet.getByRole("button", { name: "Test success" }).click()
		const bought = await result(/STATUS_SUCCESS/)
		assert.match(bought.orderId, /^order_/)
		assert.deepEqual(bought.order.skus, ["gems_100"])
		await inline().locator("#gems").filter({ hasText: "200" }).first().waitFor({ timeout: 8000 })

		// One the app turns away, with its reason and no order to name.
		await inline().locator("#buy-cursed").click()
		await sheet.filter({ hasText: "A cursed thing" }).getByRole("button", { name: "Test success" }).click()
		assert.deepEqual((({ errorMessage, orderId }) => [errorMessage, orderId])(await result(/It bit back/)), ["It bit back", undefined])
		// One with a picture of its own, which is the PNG from the app's assets folder, loaded.
		await inline().locator("#buy-no-ads").click()
		const picture = sheet.filter({ hasText: "No ads" }).locator("img.buy-picture")
		await picture.waitFor({ timeout: 8000 })
		assert.deepEqual(await picture.evaluate((img: any) => img.decode().then(() => [img.naturalWidth, img.naturalHeight])), [256, 256])
		await sheet.getByRole("button", { name: "Close" }).click()
		await result(/no_ads/)
		// One that isn't for sale: Reddit's sheet says "Server error", and closing it is a purchase called off.
		await inline().locator("#buy-nothing").click()
		const broken = page.getByRole("dialog", { name: "Server error" })
		assert.match((await broken.textContent())!, /no product with the sku not_for_sale/)
		await broken.getByRole("button", { name: "Close" }).click()
		assert.deepEqual((({ status, errorMessage }) => [status, errorMessage])(await result(/not_for_sale/)), ["STATUS_CANCELLED", "Payment cancelled."])

		// The dock's panel lists what's sold and what's been bought, and refunds an order.
		await page.getByRole("button", { name: "Add a panel" }).click()
		await page.getByRole("menuitem", { name: /Payments/ }).click()
		const panel = page.getByRole("tabpanel")
		await panel.locator('[data-sku="gems_100"]').filter({ hasText: "50 gold" }).waitFor({ timeout: 8000 })
		const order = panel.locator(`[data-order="${bought.orderId}"]`)
		await order.filter({ hasText: "u/shop_player · delivered" }).waitFor({ timeout: 8000 })
		await order.getByRole("button", { name: "Refund gems_100 for shop_player" }).click()
		await order.filter({ hasText: "reverted" }).waitFor({ timeout: 8000 })
		assert.deepEqual(problems, [])
	} finally {
		await page.close()
	}
})
