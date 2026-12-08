import { asked } from "./api.ts"
import { setting, type Suite } from "./run.ts"

/**
 * External endpoints, from an app whose devvit.json names one under `server.externalEndpoints`, for callers outside
 * Reddit. devvit.json's own schema calls them experimental, and Devvit's build adds the plugin they need to any app
 * that names one, as it does blob storage's for an app that asks for that. `node tools/record.ts --external` uploads
 * the probe naming one, `probe` at `/external/probe`, and runs this suite alone.
 */

/** A URL as it comes back, said by its parts, with what's the installation's or the moment's said to be there. */
const shape = (url: string) => {
	const parsed = new URL(url)
	const token = parsed.searchParams.get("externalToken")
	return {
		host: /^[a-z0-9-]+-external\.devvit\.net$/.test(parsed.host) ? "<app>-<installation>-external.devvit.net" : parsed.host,
		path: parsed.pathname,
		...(token ? { token: token.startsWith("devvit_at_") ? "devvit_at_<a token>" : "<another kind of token>" } : {}),
	}
}

export const external: Suite = {
	subject: (sdk) => sdk,
	atOnce: 3,
	cases: {
		"a callback URL for the endpoint": async (sdk) => asked(async () => shape(await sdk.externalEndpoints.getCallbackUrl("probe")), await setting(sdk)),
		"a callback URL for an endpoint devvit.json doesn't name": async (sdk) => asked(async () => shape(await sdk.externalEndpoints.getCallbackUrl("nothing")), await setting(sdk)),
		"the installation's address": async (sdk) =>
			asked(async () => shape(await sdk.externalEndpoints.getExternalUrl({ appSlug: sdk.context.appName, locationId: sdk.context.subredditId })), await setting(sdk)),
	},
}
