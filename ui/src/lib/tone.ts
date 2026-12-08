/**
 * The colours Reddit gives a subreddit's page, from the three its moderators set, worked out as Reddit's own page
 * does when they're picked. Reddit has a default for each part of the page, in light and dark. A subreddit's colour
 * takes that default's lightness, in HSLuv, keeping its own hue and saturation: Key for the parts named `primary`,
 * Base for the rest, and Pinned instead of Base on a pinned post, or Base again where Pinned isn't set. A part whose
 * colour isn't set keeps its default. In light, every lightness is a point and a half below the default's.
 */

type Theme = "dark" | "light"
type Part = (typeof PARTS)[number]

const PARTS = ["neutral-content", "neutral-content-weak", "neutral-content-strong", "neutral-background", "neutral-background-weak", "neutral-background-medium", "neutral-background-strong", "neutral-background-hover", "tone-3", "secondary-background", "secondary-background-hover", "secondary-background-selected", "primary", "primary-background", "primary-background-hover"] as const

/** Reddit's defaults for the parts the stage uses, as its page has them. */
const DEFAULTS: Record<Theme, Record<Part, string>> = {
	dark: {
		"neutral-content": "#B8C5C9",
		"neutral-content-weak": "#82959B",
		"neutral-content-strong": "#F2F4F5",
		"neutral-background": "#0B1416",
		"neutral-background-weak": "#04090A",
		"neutral-background-medium": "#131313",
		"neutral-background-strong": "#0F1A1C",
		"neutral-background-hover": "#131F23",
		"tone-3": "#434343",
		"secondary-background": "#1A282D",
		"secondary-background-hover": "#223237",
		"secondary-background-selected": "#33464C",
		primary: "#629FFF",
		"primary-background": "#0045AC",
		"primary-background-hover": "#1870F4",
	},
	light: {
		"neutral-content": "#2A3C42",
		"neutral-content-weak": "#576F76",
		"neutral-content-strong": "#0F1A1C",
		"neutral-background": "#ffffff",
		"neutral-background-weak": "#F9FAFA",
		"neutral-background-medium": "#F8F8F8",
		"neutral-background-strong": "#ffffff",
		"neutral-background-hover": "#F2F4F5",
		"tone-3": "#ACACAC",
		"secondary-background": "#EAEDEF",
		"secondary-background-hover": "#E2E7E9",
		"secondary-background-selected": "#D2DADD",
		primary: "#0045AC",
		"primary-background": "#0045AC",
		"primary-background-hover": "#003584",
	},
}

/** Which of the stage's variables each part is. */
const STAGE: Record<string, Part> = {
	"--bg": "neutral-background",
	"--sidebar": "neutral-background-weak",
	"--surface": "neutral-background-medium",
	"--surface-hover": "neutral-background-hover",
	"--surface-2": "secondary-background",
	"--surface-2-hover": "secondary-background-hover",
	"--surface-2-selected": "secondary-background-selected",
	"--muted": "neutral-content-weak",
	"--text": "neutral-content-strong",
	"--body": "neutral-content",
	"--sub-strong": "neutral-content",
	"--menu-bg": "neutral-background-strong",
	"--menu-line": "tone-3",
	"--link": "primary",
	"--button-blue": "primary-background",
	"--button-blue-hover": "primary-background-hover",
}

// HSLuv, as hsluv.org gives it, which Reddit's page carries.
const M = [
	[3.240969941904521, -1.537383177570093, -0.498610760293],
	[-0.96924363628087, 1.87596750150772, 0.041555057407175],
	[0.055630079696993, -0.20397695888897, 1.056971514242878],
] as const
const M_INVERSE = [
	[0.41239079926595, 0.35758433938387, 0.18048078840183],
	[0.21263900587151, 0.71516867876775, 0.072192315360733],
	[0.019330818715591, 0.11919477979462, 0.95053215224966],
] as const
const REF_U = 0.19783000664283
const REF_V = 0.46831999493879
const KAPPA = 903.2962962
const EPSILON = 0.0088564516

const toLinear = (channel: number) => (channel > 0.04045 ? ((channel + 0.055) / 1.055) ** 2.4 : channel / 12.92)
const fromLinear = (channel: number) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055)
const times = (matrix: typeof M | typeof M_INVERSE, [a, b, c]: [number, number, number]) => matrix.map(([x, y, z]) => x * a + y * b + z * c) as [number, number, number]

/** The most chroma a hue can have at a lightness, in CIELUV, and still be on screen. */
function mostChroma(lightness: number, hue: number): number {
	const cubed = (lightness + 16) ** 3 / 1560896
	const sub = cubed > EPSILON ? cubed : lightness / KAPPA
	const angle = (hue / 180) * Math.PI
	let most = Infinity
	for (const [m1, m2, m3] of M) {
		for (const t of [0, 1]) {
			const bottom = (632260 * m3 - 126452 * m2) * sub + 126452 * t
			const slope = ((284517 * m1 - 94839 * m3) * sub) / bottom
			const intercept = ((838422 * m3 + 769860 * m2 + 731718 * m1) * lightness * sub - 769860 * t * lightness) / bottom
			const length = intercept / (Math.sin(angle) - slope * Math.cos(angle))
			if (length >= 0) most = Math.min(most, length)
		}
	}
	return most
}

/** A `#rrggbb` colour as HSLuv: hue, saturation and lightness. */
function hsluv(hex: string): [number, number, number] {
	const channel = (at: number) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255)
	const [x, y, z] = times(M_INVERSE, [channel(1), channel(3), channel(5)])
	const lightness = y <= EPSILON ? y * KAPPA : 116 * Math.cbrt(y) - 16
	if (lightness > 99.9999999) return [0, 0, 100]
	if (lightness < 1e-8) return [0, 0, 0]
	const divider = x + 15 * y + 3 * z
	const u = 13 * lightness * ((4 * x) / divider - REF_U)
	const v = 13 * lightness * ((9 * y) / divider - REF_V)
	const chroma = Math.hypot(u, v)
	const hue = chroma < 1e-8 ? 0 : ((Math.atan2(v, u) * 180) / Math.PI + 360) % 360
	return [hue, (chroma / mostChroma(lightness, hue)) * 100, lightness]
}

/** HSLuv as `#rrggbb`. */
function hex([hue, saturation, lightness]: [number, number, number]): string {
	let rgb: [number, number, number] = [0, 0, 0]
	if (lightness > 99.9999999) rgb = [1, 1, 1]
	else if (lightness >= 1e-8) {
		const chroma = (mostChroma(lightness, hue) / 100) * saturation
		const angle = (hue / 180) * Math.PI
		const u = (Math.cos(angle) * chroma) / (13 * lightness) + REF_U
		const v = (Math.sin(angle) * chroma) / (13 * lightness) + REF_V
		const y = lightness <= 8 ? lightness / KAPPA : ((lightness + 16) / 116) ** 3
		const x = -(9 * y * u) / ((u - 4) * v - u * v)
		const z = (9 * y - 15 * v * y - v * x) / (3 * v)
		rgb = times(M, [x, y, z]).map(fromLinear) as [number, number, number]
	}
	// Cut short, not rounded, as Reddit's are.
	return `#${rgb.map((channel) => Math.floor(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, "0")).join("")}`
}

/** One part, in a colour, or its default where there's no colour. */
function part(name: Part, theme: Theme, color: string): string {
	const fallback = DEFAULTS[theme][name]
	if (!color) return fallback
	const [hue, saturation] = hsluv(color)
	const lightness = theme === "light" ? Math.max(0, hsluv(fallback)[2] - 1.5) : hsluv(fallback)[2]
	return hex([hue, saturation, lightness])
}

/**
 * The variables stage.css tones a subreddit's page by: the stage's own, and the same again with `--pinned` before
 * them for a pinned post. Reddit's defaults where it has no colours.
 */
export function subredditTones(colors: { baseColor: string; keyColor: string; pinnedColor: string }, theme: Theme): Record<string, string> {
	const page: Record<string, string> = {}
	for (const [variable, name] of Object.entries(STAGE)) {
		const primary = name.startsWith("primary")
		page[variable] = part(name, theme, primary ? colors.keyColor : colors.baseColor)
		if (!primary) page[`--pinned${variable.slice(1)}`] = part(name, theme, colors.pinnedColor || colors.baseColor)
	}
	// A menu's line is the shell's own where the subreddit has no Base, as everything outside the stage is.
	if (!colors.baseColor) delete page["--menu-line"]
	// What's written on Key isn't one of the parts. White, as on Reddit's own blue, and black on a subreddit's own
	// Key in the dark, as Reddit was seen to have it.
	page["--button-blue-text"] = colors.keyColor && theme === "dark" ? "#000" : "#fff"
	return page
}
