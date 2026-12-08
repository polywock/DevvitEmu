import { context, createServer, getServerPort, payments, redis } from "@devvit/web/server"

/**
 * An app that sells things, for devvit-emu's tests. Its two payment endpoints are the ones devvit.json names: Reddit
 * posts an order to the first when somebody has agreed to buy, and to the second when the money goes back. Each
 * keeps what it was sent and who the request was for, so a test can see what the emulator told it.
 */
const read = async (req) => {
	const chunks = []
	for await (const chunk of req) chunks.push(chunk)
	const text = Buffer.concat(chunks).toString()
	return text ? JSON.parse(text) : {}
}
const kept = async (key) => JSON.parse((await redis.get(key)) ?? "null")

createServer(async (req, res) => {
	const answer = (status, payload, text = payload === undefined ? "" : JSON.stringify(payload)) =>
		res.writeHead(status, text ? { "content-type": "application/json", "content-length": Buffer.byteLength(text) } : {}).end(text)
	const url = new URL(req.url, "http://app")
	try {
		if (url.pathname === "/internal/payments/fulfill") {
			const order = await read(req)
			await redis.set("last:fulfill", JSON.stringify({ order, userId: context.userId ?? null, postId: context.postId ?? null }))
			const [product] = order.products
			// The shop won't part with this one, and says why.
			if (product.sku === "cursed") return answer(200, { success: false, reason: "It bit back" })
			// An answer that says neither yes nor no, which Reddit's bridge takes for a no.
			if (product.sku === "shrug") return answer(200, {})
			if (product.metadata.gems) await redis.incrBy(`gems:${context.userId}`, Number(product.metadata.gems))
			// Delivered, and said so with no body at all, which is a yes as much as `success: true` is.
			if (order.metadata.quietly) return answer(200, undefined)
			return answer(200, { success: true })
		}
		if (url.pathname === "/internal/payments/refund") {
			const order = await read(req)
			await redis.set("last:refund", JSON.stringify({ order, userId: context.userId ?? null }))
			const gems = Number(order.products[0].metadata.gems ?? 0)
			if (gems) await redis.incrBy(`gems:${context.userId}`, -gems)
			return answer(200, {})
		}
		if (url.pathname === "/api/shop") {
			const orders = await payments.getOrders({ limit: 10, ...Object.fromEntries(url.searchParams) })
			return answer(200, {
				products: (await payments.getProducts()).products,
				orders: orders.orders,
				pageInfo: orders.pageInfo,
				gems: Number((await redis.get(`gems:${context.userId}`)) ?? 0),
				fulfilled: await kept("last:fulfill"),
				refunded: await kept("last:refund"),
			})
		}
		if (url.pathname === "/api/products") return answer(200, await payments.getProducts({ skus: url.searchParams.getAll("sku"), metadata: url.searchParams.get("gems") ? { gems: url.searchParams.get("gems") } : {} }))
		if (url.pathname === "/api/acknowledge") return answer(200, await payments.acknowledgeOrderDelivery(url.searchParams.get("order")))
		answer(404, {})
	} catch (error) {
		answer(500, { error: String(error?.message ?? error) })
	}
}).listen(getServerPort())
