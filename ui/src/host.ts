// What a page asks of its host. These are the same messages `@devvit/web/client` sends Reddit, and this answers them
// as Reddit does.

import { askForm, askPurchase, navigate, toast } from "./actions"
import { act, bridge, note } from "./emu"
import { closeExpanded, frames, IMMERSIVE, openExpanded, reply, tellDevOptions } from "./frames"
import { get, set, viewerId } from "./store"
import type { FormField } from "./types"

const CONSENT_GRANTED = 2
const REALTIME = { subscribed: 0, unsubscribed: 1 }
const PROTO_FIELD: Record<number, string> = { 0: "string", 1: "paragraph", 2: "number", 3: "boolean", 5: "select", 6: "group", 7: "image" }
const PROTO_TYPE: Record<string, number> = { string: 0, paragraph: 1, number: 2, boolean: 3, select: 5, image: 7 }

// The SDK's own messages, which aren't typed anywhere the shell can read.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Proto = any

/** A field as the page's SDK sends it, turned into the plain shape `devvit.json` forms use. */
function fromProtoField(field: Proto): FormField {
	const type = PROTO_FIELD[field.fieldType] ?? "string"
	const value = field.defaultValue ?? {}
	const config = field.fieldConfig ?? {}
	return {
		name: field.fieldId,
		type,
		label: field.label,
		helpText: field.helpText,
		required: field.required,
		disabled: field.disabled,
		isSecret: field.isSecret,
		defaultValue: type === "number" ? value.numberValue : type === "boolean" ? value.boolValue : type === "select" ? value.selectionValue?.values : value.stringValue,
		placeholder: config.stringConfig?.placeholder ?? config.paragraphConfig?.placeholder,
		options: config.selectionConfig?.choices,
		multiSelect: config.selectionConfig?.multiSelect,
		fields: (config.groupConfig?.fields ?? []).map(fromProtoField),
	}
}

let warnedOfRealtime = false
let warnedOfPlainExpand = false

/** When the feed last moved, by the clock `performance.now()` keeps. Scroll events don't bubble, but they're caught on the way down. */
let feedMoved = -Infinity
addEventListener("scroll", (event) => void ((event.target as Element | null)?.id === "stage" && (feedMoved = performance.now())), { capture: true, passive: true })
/** The posts already said to have kept a scroll, which is said once for each, until the page is loaded again. */
const keptScroll = new Set<string>()

/**
 * A page in the feed says a person scrolled over it, and which way. In the feed a scroll is the feed's: if the feed had
 * room to go that way and didn't, in a moment, the post kept the scroll, which Reddit lets happen and its review
 * turns down. What in the page kept it is for whoever wrote it to find.
 */
function scrolledOver(postId: string, down: boolean) {
	const stage = document.getElementById("stage")
	if (!stage || keptScroll.has(postId)) return
	const room = down ? stage.scrollTop + stage.clientHeight < stage.scrollHeight - 1 : stage.scrollTop > 0
	if (!room) return
	const asked = performance.now()
	setTimeout(() => {
		// The feed may have moved just before this was heard, as much as after.
		if (feedMoved >= asked - 250 || keptScroll.has(postId)) return
		keptScroll.add(postId)
		const title = get().data?.posts.find((post) => post.id === postId)?.title ?? postId
		note("error", `"${title}" kept a scroll in the feed: a scroll over it didn't move the feed.`, "Reddit lets a post's page keep a scroll, and its review turns down an app whose post does: in the feed a scroll is the feed's. Keep scrolling inside a post for the expanded view.")
	}, 300)
}

async function onMessage(event: MessageEvent) {
	const frame = [...frames.keys()].find((candidate) => candidate.contentWindow === event.source)
	const message: Proto = event.data
	const { data, way } = get()
	if (frame && data && event.origin === data.webviewOrigin && (event.data as { type?: unknown })?.type === "devvit-emu-scrolled-over") {
		const live = frames.get(frame)!
		if (live.mode === "inline") scrolledOver(live.postId, Boolean((event.data as { down?: unknown }).down))
		return
	}
	if (frame && data && event.origin === data.webviewOrigin && (event.data as { type?: unknown })?.type === "devvit-emu-typing") {
		const said = event.data as { on?: unknown; top?: unknown; bottom?: unknown }
		if (said.on) set({ typing: { frame, top: Number(said.top) || 0, bottom: Number(said.bottom) || 0 } })
		else if (get().typing?.frame === frame) set({ typing: undefined })
		return
	}
	// Which of the app's own actions something in the page is listening for, said as it loads and whenever that changes.
	// It's answered with what the options are set to, since they may have changed while it was loading.
	if (frame && data && event.origin === data.webviewOrigin && (event.data as { type?: unknown })?.type === "devvit-emu-dev") {
		const names = (event.data as { listening?: unknown }).listening
		const listening = new Map(get().listening)
		if (Array.isArray(names) && names.length) listening.set(frame, names.map(String))
		else listening.delete(frame)
		set({ listening })
		return tellDevOptions([frame])
	}
	// A frame only speaks for the app while it's still showing one of the app's pages.
	if (!frame || !data || event.origin !== data.webviewOrigin || message?.type !== "devvit-internal") return
	const live = frames.get(frame)!
	const { postId, mode } = live

	if (message.immersiveMode) {
		const wanted = message.immersiveMode.immersiveMode
		if (wanted === IMMERSIVE.expanded && mode === "inline") {
			const asked: Parameters<typeof openExpanded>[1] = { src: message.immersiveMode.entryUrl, title: message.immersiveMode.title, from: frame }
			// With no entry named, Reddit's site expands the page that's showing, its app on Android opens the
			// expanded view with nothing in it, and its app on an iPhone does nothing at all.
			if (!asked.src && way !== "kept") {
				if (!warnedOfPlainExpand) note("error", `A page called requestExpandedMode with no entry. ${way === "stacked" ? "Reddit's app on an iPhone does nothing with that" : "Reddit's app on Android opens the expanded view on a blank page for that"}, though its site expands the page that's showing. Name the entry, as Devvit's types ask, and all three expand: requestExpandedMode(event, "default").`)
				warnedOfPlainExpand = true
				if (way === "stacked") return
				asked.blank = true
			}
			openExpanded(postId, asked)
		} else if (wanted === IMMERSIVE.inline && mode === "expanded") closeExpanded()
	} else if (message.showToast?.toast) {
		toast(message.showToast.toast.text, undefined, message.showToast.toast.appearance === 1 ? "success" : undefined)
		note("toast", message.showToast.toast.text)
	} else if (message.navigateToUrl?.url) {
		note("navigate", `navigateTo ${message.navigateToUrl.url}`)
		void navigate(message.navigateToUrl.url)
	} else if (message.showForm?.form) {
		const form = message.showForm.form
		const fields: FormField[] = (form.fields ?? []).map(fromProtoField)
		const values = await askForm({ ...form, fields })
		if (!values) return reply(frame, { id: message.id, formCanceled: {} })
		const results: Record<string, unknown> = {}
		const flat = (list: FormField[]): FormField[] => list.flatMap((field) => (field.type === "group" ? flat(field.fields ?? []) : [field]))
		for (const field of flat(fields)) {
			const value = values[field.name!]
			if (value === undefined) continue
			const fieldType = PROTO_TYPE[field.type] ?? 0
			results[field.name!] = field.type === "number" ? { fieldType, numberValue: value } : field.type === "boolean" ? { fieldType, boolValue: value } : field.type === "select" ? { fieldType, selectionValue: { values: value } } : { fieldType, stringValue: value }
		}
		reply(frame, { id: message.id, formSubmitted: { results } })
	} else if (message.createOrder) {
		// `purchase()`. Reddit shows its sheet first, and only agreeing to it reaches the app's server. What the page
		// is told of the other ways out is what Reddit told the probe's page in a playtest, word for word.
		const order = { id: String(message.createOrder.id ?? ""), skus: (message.createOrder.skus ?? []) as string[], metadata: (message.createOrder.metadata ?? {}) as Record<string, string> }
		// Asked for two things at once, Reddit's sheet offered the first.
		const sku = order.skus[0]
		if (data.payments && sku && viewerId() !== "none") {
			const product = data.payments.products.find((one) => one.sku === sku)
			// For something that isn't sold the sheet says "Server error", and closing it is all there is to do.
			if (!product) note("error", `A page asked to buy "${sku}", which the app doesn't sell`, `devvit.json has ${data.payments.products.map((one) => one.sku).join(", ") || "no products"}. Reddit's sheet says only "Server error", and the page is told the purchase was cancelled.`)
			const how = await askPurchase(sku, product)
			if (how === "fail") {
				note("info", `The payment for ${product?.displayName ?? sku} was made to fail`)
				return reply(frame, { id: message.id, orderResult: { status: 2, order, errorMessage: "sandbox payment failure" } })
			}
			if (how === "cancel") {
				if (product) note("info", `The viewer decided against buying ${product.displayName}`)
				return reply(frame, { id: message.id, orderResult: { status: 0, order, errorMessage: "Payment cancelled." } })
			}
		}
		const result = await act("purchase", { postId, ...order }).catch((error: Error) => ({ status: 2 as const, order, errorMessage: error.message }))
		reply(frame, { id: message.id, orderResult: result })
	} else if (message.loginPrompt) {
		note("info", "The app asked the visitor to log in")
		toast("The app asked you to log in", "Pick a user under “Viewing as” to be logged in.")
	} else if (message.share) {
		// Reddit's site copies a link, and its apps offer it to share: one that opens the post, carrying what the app
		// gave as `data`, for the page it opens to read with getShareData().
		const { url, userData, title, text } = message.share as { url?: string; userData?: string; title?: string; text?: string }
		const link = url && userData !== undefined ? `${url}?${new URLSearchParams({ devvitshare: JSON.stringify({ userData }) })}` : url
		note("info", "The app opened the share sheet", { ...message.share, link })
		if (link) void navigator.clipboard?.writeText(link).catch(() => {})
		toast("Copied link!", [title, text].filter(Boolean).join(" · ") || undefined, undefined, link ? { label: "Open it", onClick: () => void navigate(link) } : undefined)
	} else if (message.canRunAsUser) {
		reply(frame, { id: message.id, consentStatus: { consentStatus: CONSENT_GRANTED } })
	} else if (message.realtime ?? message.realtimeEffect) {
		// connectRealtime and disconnectRealtime both send the whole list of channels the page wants now.
		const wanted = new Set<string>((message.realtime ?? message.realtimeEffect).subscriptionIds ?? [])
		const { channels } = live
		if (!data.realtime) {
			if (wanted.size && !warnedOfRealtime) note("error", 'A page called connectRealtime, but this app hasn\'t asked for realtime. Add "realtime": true under "permissions" in devvit.json, or it never connects.')
			warnedOfRealtime = true
			return
		}
		for (const channel of wanted) if (!channels.has(channel)) reply(frame, { realtimeEvent: { status: REALTIME.subscribed, event: { channel } } })
		for (const channel of channels) if (!wanted.has(channel)) reply(frame, { realtimeEvent: { status: REALTIME.unsubscribed, event: { channel } } })
		live.channels = wanted
	} else if (message.userProgress) {
		// What a game says of how far someone has got. Reddit takes note of it, and so does the log.
		note("info", `The app reported that the player has ${message.userProgress.state === 2 ? "finished" : "started"}`, message.userProgress)
	} else if (message.exposeExperiment) {
		note("info", `The app said it showed the "${message.exposeExperiment.name}" experiment`)
	} else if (message.updateRequestContext) {
		const answer = await bridge({ post: postId, mode, user: viewerId() }, live.subreddit)
		reply(frame, { id: message.id, updateRequestContext: { signedRequestContext: JSON.parse(answer.name).signedRequestContext } })
	}
}

/** Begins answering the app's pages. Called once, by main.tsx. */
export const hostPages = () => addEventListener("message", (event) => void onMessage(event))
