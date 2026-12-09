import { refusal, tried, type Suite } from "./run.ts"

/**
 * Redis, from an app whose devvit.json doesn't ask for it by name and has no post and no menu, which are what have
 * Devvit's own reading of devvit.json ask for it unasked. Automod Neo, a published app, is such an app, and keeps
 * what it's worked out in Redis on every trigger. `node tools/record.ts --unasked` uploads the probe so, asking only
 * for the Reddit API, and runs this suite alone. The probe keeps its own account of a run in Redis, so where Reddit
 * refused Redis the run wouldn't get as far as this, and the playtest's log would say why.
 */
export const unasked: Suite = {
	subject: (sdk) => sdk,
	atOnce: 1,
	cases: {
		"redis, a key set and read back": async ({ redis }, k) => {
			const key = `${k}:unasked`
			try {
				return { set: await tried(() => redis.set(key, "kept")), read: await redis.get(key).catch(refusal) }
			} finally {
				await redis.del(key).catch(() => {})
			}
		},
	},
}
