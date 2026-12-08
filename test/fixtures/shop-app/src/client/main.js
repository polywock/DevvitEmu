import { OrderResultStatus, purchase } from "@devvit/web/client"

// The shop's page: a button to buy each thing, and what Reddit said of the last purchase, for the tests to read.

const el = (id) => document.getElementById(id)
const gems = async () => (el("gems").textContent = String((await (await fetch("/api/shop")).json()).gems))
const buy = (sku) => async () => {
	const result = await purchase(sku, { from: "page" })
	el("result").textContent = JSON.stringify({ ...result, status: OrderResultStatus[result.status] ?? result.status })
	await gems()
}
el("buy-gems").addEventListener("click", buy("gems_100"))
el("buy-no-ads").addEventListener("click", buy("no_ads"))
el("buy-cursed").addEventListener("click", buy("cursed"))
el("buy-nothing").addEventListener("click", buy("not_for_sale"))
void gems()
