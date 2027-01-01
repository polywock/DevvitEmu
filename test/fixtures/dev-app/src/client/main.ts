import { createElement as h, lazy, Suspense, useState } from "react"
import { createRoot } from "react-dom/client"
import { useDevAction, useDevOption } from "../../../../../src/dev-react.ts"

declare global {
	interface ImportMeta {
		readonly env: { readonly DEV: boolean }
	}
}

/**
 * An app with tools of its own, for devvit-emu's tests: a panel that's there or not, one that's loaded when it's
 * turned on, and something to do while the panel is there.
 */

// A tool loaded as the docs say: only where it's being worked on, and only once it's turned on.
const Lab = import.meta.env.DEV ? lazy(() => import("./tools/lab.ts")) : undefined
// And one with the switch alone in its way, as they say not to. A build can't know it's never turned on.
const Shipped = lazy(() => import("./tools/shipped.ts"))

function Panel() {
	const [audits, setAudits] = useState(0)
	useDevAction("audit", () => setAudits(audits + 1))
	return h("p", { id: "panel" }, `audited ${audits}`)
}

function App() {
	// How many times it's been pressed, which a page that's loaded again has forgotten.
	const [pressed, setPressed] = useState(0)
	const panel = useDevOption("panel")
	const lab = useDevOption("lab")
	const look = useDevOption("look")
	const greeting = useDevOption("greeting")
	return h(
		"main",
		null,
		h("button", { id: "press", onClick: () => setPressed(pressed + 1) }, `pressed ${pressed}`),
		h("p", { id: "look" }, look ?? "no look"),
		h("p", { id: "greeting" }, greeting),
		panel && h(Panel),
		h(Suspense, null, Lab && lab && h(Lab), (look as string) === "never" && h(Shipped)),
	)
}

createRoot(document.getElementById("root")!).render(h(App))

// What isn't one of the project's is an error as it's typed.
export const mistyped = () => {
	// @ts-expect-error There's no such option.
	useDevOption("pannel")
	// @ts-expect-error An action has no value.
	useDevOption("audit")
	// @ts-expect-error And an option isn't something to do.
	useDevAction("panel", () => {})
	// @ts-expect-error Nor is this one of its looks.
	return useDevOption("look") === "sunny"
}
