import { Box, OctagonAlert, X } from "lucide-react"
import { useRef } from "react"
import { Field } from "@/components/fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { closeDialog } from "@/actions"
import { readFields } from "@/lib/fields"
import { useShell, type DialogState } from "@/store"

/** A form over the page: one the app's page asked for with showForm, one a menu item answered with, or the shell's own. */
function FormDialog({ dialog }: { dialog: Extract<DialogState, { kind: "form" }> }) {
	const { form, initial, answer } = dialog
	const element = useRef<HTMLFormElement>(null)
	const description = form.description ?? form.shortDescription
	return (
		<Dialog open onOpenChange={(open) => !open && answer(undefined)}>
			<DialogContent showCloseButton={false} className="max-h-[calc(100vh-3rem)] overflow-y-auto sm:max-w-lg">
				<form
					ref={element}
					onSubmit={(event) => {
						event.preventDefault()
						answer(readFields(element.current!, form.fields ?? []))
					}}
				>
					<DialogHeader>
						<DialogTitle>{form.title ?? "Form"}</DialogTitle>
						{description && <DialogDescription>{description}</DialogDescription>}
					</DialogHeader>
					{(form.fields ?? []).map((field) => (
						<Field key={field.name ?? field.label} field={field} initial={initial} />
					))}
					<DialogFooter className="mt-4">
						<Button type="button" variant="outline" onClick={() => answer(undefined)}>
							{form.cancelLabel ?? "Cancel"}
						</Button>
						<Button type="submit">{form.acceptLabel ?? "OK"}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

function ContentDialog({ dialog }: { dialog: Extract<DialogState, { kind: "content" }> }) {
	return (
		<Dialog open onOpenChange={(open) => !open && closeDialog()}>
			<DialogContent className={dialog.wide ? "sm:max-w-3xl" : "sm:max-w-lg"}>
				<DialogHeader>
					<DialogTitle>{dialog.title}</DialogTitle>
					{dialog.description && <DialogDescription>{dialog.description}</DialogDescription>}
				</DialogHeader>
				{dialog.content}
			</DialogContent>
		</Dialog>
	)
}

/** What Reddit shows for a product with no picture of its own: its own tile. This one is the shell's, a star on a warm ground. */
export function ProductPicture({ icon }: { icon: string | undefined }) {
	if (icon) return <img className="buy-picture" src={icon} alt="" />
	return (
		<svg className="buy-picture" viewBox="0 0 64 64" aria-hidden="true">
			<rect width="64" height="64" fill="#e2591b" />
			<path d="M0 44 32 64H0ZM64 44 32 64h32ZM0 0h64L32 20Z" fill="#fff" opacity="0.08" />
			<path d="M32 13 50 26 43 48H21L14 26Z" fill="#f6c453" stroke="#fde9a8" strokeWidth="2.5" strokeLinejoin="round" />
			<path d="m32 22 3.2 6.6 7.2 1-5.2 5.1 1.2 7.2-6.4-3.4-6.4 3.4 1.2-7.2-5.2-5.1 7.2-1Z" fill="#fff6d8" />
		</svg>
	)
}

/** Gold, as a price is marked with. */
function Gold() {
	return (
		<svg viewBox="0 0 20 20" aria-hidden="true">
			<path d="M10 2 17.6 7.5 14.7 16.5H5.3L2.4 7.5Z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
		</svg>
	)
}

/**
 * Reddit's sheet for buying something, as a playtest shows it: what it is and what it costs, and the three ways out
 * of it, Test success, Test failure and the X. Nothing is paid, which its banner says. For something the app doesn't
 * sell Reddit's says "Server error" and can only be closed. Its looks are stage.css's, with what else is made to
 * look like Reddit.
 */
function PurchaseDialog({ dialog }: { dialog: Extract<DialogState, { kind: "purchase" }> }) {
	const { sku, product, answer } = dialog
	const close = (
		<button type="button" className="buy-close" aria-label="Close" onClick={() => answer("cancel")}>
			<X />
		</button>
	)
	return (
		<Dialog open onOpenChange={(open) => !open && answer("cancel")}>
			<DialogContent showCloseButton={false} className="buy-sheet sm:max-w-[520px]">
				{product ? (
					<>
						<div className="buy-banner">
							<Box />
							<span>Test Actions - No payments will be made</span>
							{close}
						</div>
						<DialogTitle className="buy-title">Spend gold</DialogTitle>
						<div className="buy-product" data-sku={product.sku}>
							<ProductPicture icon={product.icon} />
							<div className="buy-about">
								<strong>{product.displayName}</strong>
								{product.description && <DialogDescription className="text-[13px]">{product.description}</DialogDescription>}
								{/* Where Reddit's has a link to the app's details, which there are none of here. */}
								<span className="buy-sku">{product.sku}</span>
							</div>
							<span className="buy-price" aria-label={`${product.price} gold`}>
								<Gold />
								{product.price}
							</span>
						</div>
						<div className="buy-ways">
							<button type="button" onClick={() => answer("buy")}>
								Test success
							</button>
							<button type="button" onClick={() => answer("fail")}>
								Test failure
							</button>
						</div>
						<p className="buy-note">The app's server is told of the order on Test success, and of nothing otherwise.</p>
					</>
				) : (
					<>
						{close}
						<div className="buy-error">
							<OctagonAlert />
							<DialogTitle className="buy-title">Server error</DialogTitle>
							<DialogDescription className="text-[13px]">We have encountered an error. Please try again later.</DialogDescription>
						</div>
						<p className="buy-note">
							That's all Reddit's sheet says when a page asks to buy something the app doesn't sell. devvit.json has no product with the sku <span className="font-mono">{sku}</span>.
						</p>
					</>
				)}
			</DialogContent>
		</Dialog>
	)
}

/** Whatever dialog is open, if one is. */
export function Dialogs() {
	const { dialog } = useShell()
	if (!dialog) return null
	if (dialog.kind === "purchase") return <PurchaseDialog key={dialog.key} dialog={dialog} />
	return dialog.kind === "form" ? <FormDialog key={dialog.key} dialog={dialog} /> : <ContentDialog key={dialog.key} dialog={dialog} />
}
