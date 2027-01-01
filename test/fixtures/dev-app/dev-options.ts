import { defineDevOptions } from "../../../src/dev.ts"

export const devOptions = defineDevOptions({
	panel: { type: "boolean", label: "Debug panel", helpText: "The panel over the game.", defaultValue: true },
	lab: { type: "boolean", label: "Font lab" },
	look: {
		type: "select",
		label: "Look",
		options: [
			{ label: "Own look", value: "own" },
			{ label: "Snow", value: "snow" },
			{ label: "Embers", value: "embers" },
		],
	},
	greeting: { type: "string", label: "Greeting", defaultValue: "Hello" },
	audit: { type: "action", label: "Audit" },
})

declare module "../../../src/dev.ts" {
	interface Register {
		devOptions: typeof devOptions
	}
}
