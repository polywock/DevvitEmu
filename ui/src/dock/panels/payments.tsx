import { Line, Nothing, PillButton, Section } from "@/components/reddit"
import { StandardTooltip } from "@/components/standard-tooltip"
import { act } from "@/emu"
import { since, useShell } from "@/store"

/** An order's standing, as someone would say it. */
const STANDING: Record<string, string> = { DELIVERED: "delivered", REVERTED: "reverted", PAID: "paid, not delivered", CREATED: "not paid", CANCELED: "cancelled", NEW: "new" }

/** What the app sells, and what's been bought of it here, each to refund. */
export function Payments() {
	const payments = useShell().data!.payments
	if (!payments) return null
	return (
		<>
			<Section title="Products">
				{payments.products.map((product) => (
					<Line
						key={product.sku}
						data-sku={product.sku}
						lead={product.icon ? <img className="size-8 flex-none rounded-md object-cover" src={product.icon} alt="" /> : undefined}
						title={product.displayName}
						under={product.sku}
						aside={`${product.price} gold`}
					/>
				))}
			</Section>
			<Section title="Orders">
				{payments.orders.length ? (
					payments.orders.map((order) => (
						<Line key={order.id} data-order={order.id} title={order.displayName || order.sku} under={`u/${order.buyer} · ${STANDING[order.status] ?? order.status.toLowerCase()} · ${since(order.createdAt)}`}>
							{order.status === "DELIVERED" && (
								<StandardTooltip text={payments.refunds ? "Gives the money back, and tells the app" : "Gives the money back. devvit.json names no refundOrder, so the app isn't told"}>
									<PillButton aria-label={`Refund ${order.sku} for ${order.buyer}`} onClick={() => void act("refund", { orderId: order.id })}>
										Refund
									</PillButton>
								</StandardTooltip>
							)}
						</Line>
					))
				) : (
					<Nothing>Nothing bought yet</Nothing>
				)}
			</Section>
		</>
	)
}
