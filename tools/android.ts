import { execFileSync, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * A phone, for seeing what Reddit's app on Android does with an app's page: an Android emulator with the Play Store,
 * Reddit's app installed on it from there, and a command for each thing an agent does with a phone. It's for working
 * on devvit-emu, and isn't shipped.
 *
 *   node tools/android.ts setup [--fresh]       install the emulator and an Android with the Play Store, and make
 *                                               the phone. Once. It stops to say what only a person can do. With
 *                                               --fresh, a phone on an older Android is made again on the newest
 *   node tools/android.ts start [--headless] [--cold]
 *                                               start the phone, and wait until it has booted. With a window, unless
 *                                               --headless. Where it was left, unless --cold, which starts it afresh.
 *                                               What's signed in on it stays signed in
 *   node tools/android.ts stop
 *   node tools/android.ts open <url>            open a link in Reddit's app: a post, a subreddit
 *   node tools/android.ts shot [file] [--wait <seconds>]
 *                                               a screenshot, 540 pixels wide, after waiting so long. It says where
 *                                               it put it
 *   node tools/android.ts layout [--all]        what's on the screen, a line each, with where it is in a screenshot's
 *                                               pixels: its text, what it says to a screen reader, its id
 *   node tools/android.ts tap <x> <y>           a press, where a screenshot shows something
 *   node tools/android.ts tap <selector>        a press on what matches, as Google's Android CLI matches:
 *                                               'text=Join', 'desc=More options', 'id=…,clickable=true'
 *   node tools/android.ts swipe <x1> <y1> <x2> <y2> [ms]
 *   node tools/android.ts type <text> [--into <selector>]
 *                                               typing, into whatever has focus, or into what matches. With
 *                                               nothing focused, the letters are keys to the app in front
 *   node tools/android.ts key <back|home|enter|delete|recents|KEYCODE_...>
 *
 * A tap and a swipe are said in a screenshot's pixels, however big the phone's screen is, so that where something is
 * in a screenshot is where to press it, and so is where `layout` says a thing is. The phone is held upright.
 *
 * Google's Android CLI, `android`, does what it can: installing the SDK, starting and stopping the phone, reading
 * what's on the screen and pressing by it. Its own skill is `android init`'s. adb does the rest, and a screenshot is
 * adb's, made small.
 */

const NAME = "devvit-emu-reddit"
const REDDIT = "com.reddit.frontpage"
/** How wide a screenshot is: big enough to read a page's buttons, small enough to look at often. */
const SHOT_WIDTH = 540

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), "Library/Android/sdk")
const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk }

const stop = (why: string): never => {
	console.error(why)
	process.exit(1)
}

/** A program from the SDK, where it's been installed there, or else from the PATH. */
function tool(name: string, ...inSdk: string[]): string | undefined {
	for (const where of inSdk) if (fs.existsSync(path.join(sdk, where, name))) return path.join(sdk, where, name)
	const found = spawnSync("which", [name], { encoding: "utf8" }).stdout.trim()
	return found || undefined
}
/** Google's Android CLI. It counts what it's asked by default, and here it's told not to. */
const cliPath = () => tool("android", "cmdline-tools/latest/bin") ?? stop("Google's command-line tools aren't installed. They're in Homebrew:\n\n  brew install --cask android-commandlinetools\n\nThen run this again.")
const cli = (args: string[], options: { stdio?: "inherit" } = {}) => execFileSync(cliPath(), ["--no-metrics", `--sdk=${sdk}`, ...args], { encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024, ...options })
const adbPath = () => tool("adb", "platform-tools") ?? stop("There's no adb. `npm run android -- setup` installs it.")
const adb = (...args: string[]) => execFileSync(adbPath(), args, { encoding: "utf8", env }).trim()

/** The running phone's serial, where it's running. Other emulators and devices are left alone. */
function phone(): string | undefined {
	const listed = spawnSync(adbPath(), ["devices"], { encoding: "utf8", env }).stdout
	for (const [, serial] of listed.matchAll(/^(emulator-\d+)\s+device$/gm)) {
		const name = spawnSync(adbPath(), ["-s", serial!, "emu", "avd", "name"], { encoding: "utf8", env }).stdout.split(/\r?\n/)[0]?.trim()
		if (name === NAME) return serial
	}
	return undefined
}
const running = () => phone() ?? stop("The phone isn't running: `npm run android -- start`.")
/** Whether Reddit's app is on the phone. `pm path` fails, rather than saying nothing, for one that isn't. */
const hasReddit = (serial: string) => spawnSync(adbPath(), ["-s", serial, "shell", "pm", "path", REDDIT], { encoding: "utf8", env }).stdout.includes("package:")
const shell = (serial: string, ...args: string[]) => adb("-s", serial, "shell", ...args)
/** Quoted for the phone's shell, which is what `adb shell` hands its words to. */
const quoted = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

/** How many of the phone's pixels to one of a screenshot's. */
function scale(serial: string): number {
	const size = shell(serial, "wm", "size")
	const [, width] = /Override size: (\d+)x/.exec(size) ?? /Physical size: (\d+)x/.exec(size) ?? []
	return width ? Number(width) / SHOT_WIDTH : 1
}
const at = (serial: string, ...coordinates: string[]) => {
	const factor = scale(serial)
	return coordinates.map((one) => {
		const value = Number(one)
		if (!Number.isFinite(value)) stop(`"${one}" isn't a number of pixels.`)
		return String(Math.round(value * factor))
	})
}

const sleep = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))

async function setup(fresh: boolean) {
	const android = cliPath()
	// Accepting Google's licence is for a person to do: this only says how. The Android CLI has no way to, so it's
	// sdkmanager's, which comes with it.
	if (!fs.existsSync(path.join(sdk, "licenses/android-sdk-license")))
		stop(`The Android SDK's licence hasn't been accepted. Read it and accept it, if you do:\n\n  ${path.join(path.dirname(fs.realpathSync(android)), "sdkmanager")} --sdk_root=${sdk} --licenses\n\nThen run this again.`)

	// The newest Android with the Play Store, for this Mac's processor, leaving out the canaries.
	const abi = process.arch === "arm64" ? "arm64-v8a" : "x86_64"
	const listed = cli(["sdk", "list", "--all"])
	// Named android-36, android-36.1 or android-37.0: the -ext ones are the same Android with more SDK extensions.
	const levels = [...listed.matchAll(new RegExp(`system-images/android-(\\d+(?:\\.\\d+)?)/google_apis_playstore/${abi}\\s`, "g"))].map((match) => match[1]!)
	if (!levels.length) stop(`The Android CLI offers no Android with the Play Store for ${abi}.`)
	const level = levels.reduce((newest, one) => (Number(one) > Number(newest) ? one : newest))
	const image = `system-images/android-${level}/google_apis_playstore/${abi}`
	console.log(`Installing the emulator, adb, Google's command-line tools and ${image} into ${sdk}. Some 4 GB, the first time.`)
	// The command-line tools again, inside the SDK: avdmanager has no way to be told where the SDK is, and looks for
	// images beside wherever it was installed, which for Homebrew's is somewhere else.
	cli(["sdk", "install", "cmdline-tools/latest", "emulator", "platform-tools", image], { stdio: "inherit" })
	// The Android CLI makes a phone from a profile, with no say in its name or which Android, so avdmanager makes it.
	const avdmanager = path.join(sdk, "cmdline-tools/latest/bin/avdmanager")

	const avd = path.join(os.homedir(), ".android/avd", `${NAME}.avd`)
	const has = fs.existsSync(avd) ? /^image\.sysdir\.1=(.*?)\/?$/m.exec(fs.readFileSync(path.join(avd, "config.ini"), "utf8"))?.[1] : undefined
	if (has && has !== image && fresh) {
		if (phone()) cli(["emulator", "stop", NAME], { stdio: "inherit" })
		execFileSync(avdmanager, ["delete", "avd", "--name", NAME], { stdio: "inherit", env })
	}
	if (fs.existsSync(avd)) console.log(has === image ? `The phone ${NAME} is already made, in ${avd}.` : `The phone ${NAME} has ${has}, and ${image} is newer. \`setup --fresh\` makes it again with that, and it's signed in to again.`)
	else {
		execFileSync(avdmanager, ["create", "avd", "--name", NAME, "--package", image.replaceAll("/", ";"), "--device", "pixel_10"], { input: "no\n", stdio: ["pipe", "inherit", "inherit"], env })
	}
	console.log(`
What's left is for a person, once, in the phone's window:

  npm run android -- start

  1. Sign in to Google in the Play Store, and install Reddit.
  2. Open Reddit, and sign in as the account that's to look at the app's posts.

The phone keeps both from then on.`)
}

function start(headless: boolean, cold: boolean) {
	const already = phone()
	if (already) return console.log(`The phone is running, as ${already}.`)
	// It comes back once the phone has booted.
	cli(["emulator", "start", ...(headless ? ["--headless"] : []), ...(cold ? ["--cold"] : []), NAME], { stdio: "inherit" })
	const serial = running()
	console.log(`The phone is running, as ${serial}.${hasReddit(serial) ? "" : " Reddit isn't installed on it yet: see what setup says is left."}`)
}

/** What's on the screen, from the Android CLI's layout, with where each thing is in a screenshot's pixels. */
function layout(serial: string, all: boolean) {
	const factor = scale(serial)
	const windows = JSON.parse(cli(["layout", "--flat", `--device=${serial}`, ...(all ? ["--full"] : [])]))
	for (const window of windows) {
		console.log(`${window.package}${window["window-title"] ? ` "${window["window-title"]}"` : ""}`)
		for (const one of window.content ?? []) {
			const [x, y] = (/\[(\d+),(\d+)\]/.exec(one.center ?? "") ?? []).slice(1).map((value) => Math.round(Number(value) / factor))
			const said = [one.text && JSON.stringify(one.text), one["content-desc"] && `desc=${JSON.stringify(one["content-desc"])}`, one["resource-id"] && `id=${one["resource-id"]}`]
			const does = (one.interactions ?? []).map((what: string) => what.toLowerCase())
			console.log(`  ${x} ${y}  ${one.class?.split(".").pop() ?? ""}  ${said.filter(Boolean).join("  ")}${does.length ? `  [${does.join(", ")}]` : ""}`)
		}
	}
}

async function shot(file: string | undefined, wait: number) {
	const serial = running()
	if (wait) await sleep(wait)
	const where = path.resolve(file ?? path.join(os.tmpdir(), NAME, `shot-${Date.now()}.png`))
	fs.mkdirSync(path.dirname(where), { recursive: true })
	const png = spawnSync(adbPath(), ["-s", serial, "exec-out", "screencap", "-p"], { env, maxBuffer: 64 * 1024 * 1024 })
	if (png.status !== 0 || !png.stdout.length) stop(`The phone gave no screenshot: ${png.stderr.toString().trim()}`)
	fs.writeFileSync(where, png.stdout)
	if (process.platform !== "darwin") stop(`Saved ${where}, at the phone's own size: making it ${SHOT_WIDTH} pixels wide takes macOS's sips.`)
	execFileSync("sips", ["--resampleWidth", String(SHOT_WIDTH), where], { stdio: "ignore" })
	console.log(where)
}

const [command, ...rest] = process.argv.slice(2)
const option = (name: string) => {
	const index = rest.indexOf(name)
	if (index === -1) return undefined
	const [, value] = rest.splice(index, 2)
	return value
}
const keys: Record<string, string> = { back: "KEYCODE_BACK", home: "KEYCODE_HOME", enter: "KEYCODE_ENTER", delete: "KEYCODE_DEL", recents: "KEYCODE_APP_SWITCH" }

switch (command) {
	case "setup":
		await setup(rest.includes("--fresh"))
		break
	case "start":
		start(rest.includes("--headless"), rest.includes("--cold"))
		break
	case "stop":
		if (phone()) cli(["emulator", "stop", NAME], { stdio: "inherit" })
		else console.log("The phone isn't running.")
		break
	case "layout":
		layout(running(), rest.includes("--all"))
		break
	case "open": {
		const [url] = rest
		if (!url) stop("Open what? `npm run android -- open https://www.reddit.com/r/<subreddit>/comments/<id>/`")
		const serial = running()
		if (!hasReddit(serial)) stop("Reddit isn't installed on the phone: install it from the Play Store, in the phone's window.")
		shell(serial, "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", quoted(url!), REDDIT)
		break
	}
	case "shot": {
		const wait = Number(option("--wait") ?? 0)
		await shot(rest[0], Number.isFinite(wait) ? wait : 0)
		break
	}
	case "tap": {
		const serial = running()
		if (rest.length === 2 && rest.every((one) => /^\d+(\.\d+)?$/.test(one))) shell(serial, "input", "tap", ...at(serial, ...rest))
		else if (rest.length) {
			// It says what it pressed, or that nothing or too much matched, as JSON, and fails for the last two.
			const tapped = spawnSync(cliPath(), ["--no-metrics", `--sdk=${sdk}`, "input", "tap", `--device=${serial}`, rest.join(" ")], { stdio: "inherit", env })
			process.exitCode = tapped.status ?? 1
		}
		else stop("Tap where? `npm run android -- tap <x> <y>`, in a screenshot's pixels, or `tap 'text=Join'`.")
		break
	}
	case "swipe": {
		const serial = running()
		if (rest.length !== 4 && rest.length !== 5) stop("Swipe from where to where? `npm run android -- swipe <x1> <y1> <x2> <y2> [ms]`, in a screenshot's pixels.")
		shell(serial, "input", "swipe", ...at(serial, ...rest.slice(0, 4)), rest[4] ?? "300")
		break
	}
	case "type": {
		const serial = running()
		const into = option("--into")
		const text = rest.join(" ")
		if (!text) stop("Type what? `npm run android -- type <text> [--into <selector>]`")
		if (into) {
			const typed = spawnSync(cliPath(), ["--no-metrics", `--sdk=${sdk}`, "input", "text", `--device=${serial}`, text, into], { stdio: "inherit", env })
			process.exitCode = typed.status ?? 1
			break
		}
		// `input text` takes a space as %s.
		shell(serial, "input", "text", quoted(text.replace(/ /g, "%s")))
		break
	}
	case "key": {
		const serial = running()
		const [name] = rest
		const code = name && (keys[name.toLowerCase()] ?? (/^KEYCODE_[A-Z0-9_]+$/.test(name) ? name : undefined))
		if (!code) stop(`Which key? ${Object.keys(keys).join(", ")}, or any of Android's KEYCODE_ names.`)
		shell(serial, "input", "keyevent", code!)
		break
	}
	default:
		stop("npm run android -- <setup | start [--headless] [--cold] | stop | open <url> | shot [file] [--wait <s>] | layout [--all] | tap <x> <y> | tap <selector> | swipe <x1> <y1> <x2> <y2> [ms] | type <text> [--into <selector>] | key <name>>")
}
