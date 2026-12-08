// The probe's page: one button that runs what only a page on Reddit can find out, and the answers selected, ready to
// copy. The server's suites run by themselves when the app is uploaded. The small button runs them from here too.
// Along the bottom, a strip for watching what the page keeps as Reddit moves it about.
import { watchMoves } from "./moves.js"
import { runPageCases, sendOnLeaving, SLOW } from "./page-cases.js"
import { watchPurchases } from "./payments.js"

// From the moment the page is open, so that leaving it at any point is something the next visit can ask about.
sendOnLeaving()

const run = document.getElementById("run")
const quick = document.getElementById("quick")
const server = document.getElementById("server")
const copy = document.getElementById("copy")
const status = document.getElementById("status")
const output = document.getElementById("output")

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const say = (text, failed = false) => {
	status.className = failed ? "failed" : ""
	status.textContent = text
}

function show(reports) {
	const ran = Object.values(reports).filter(Boolean)
	if (!ran.length) return
	output.value = JSON.stringify({ reports }, null, 2)
	say(ran.map((report) => `${report.suite}: ${Object.keys(report.answers).length} in ${report.seconds}s`).join(" · "))
	copy.hidden = false
	copy.textContent = "Copy all"
	output.select()
}

/** Runs something with the buttons out of use, and shows what it found or what went wrong. */
async function busy(button, label, work) {
	run.disabled = quick.disabled = server.disabled = true
	const was = button.textContent
	button.textContent = label
	const reports = {}
	try {
		await work(reports)
		show(reports)
	} catch (problem) {
		show(reports)
		say(`Failed: ${problem instanceof Error ? problem.message : problem}`, true)
	}
	run.disabled = quick.disabled = server.disabled = false
	button.textContent = was
}

// The big button: the page's own checks, one at a time. Some four minutes on Reddit, most of it waiting on purpose:
// for a request that's meant to be too slow, and to see how long a server left alone is kept.
run.addEventListener("click", () =>
	busy(run, "RUNNING…", async (reports) => {
		say("Running the page's checks, one at a time.")
		const { appVersion } = await (await fetch("/api/probe/whoami")).json()
		const found = await runPageCases(say)
		reports.page = { suite: "page", recorded: new Date().toISOString(), appVersion, why: "button", ...found }
	}),
)

// The same without the checks that take minutes or megabytes: half a minute, and fit for a phone. What it leaves
// out keeps the answer it had in the record.
quick.addEventListener("click", () =>
	busy(quick, "Running…", async (reports) => {
		say("Running the page's quick checks.")
		const { appVersion } = await (await fetch("/api/probe/whoami")).json()
		const found = await runPageCases(say, SLOW)
		reports.page = { suite: "page", recorded: new Date().toISOString(), appVersion, why: "the quick button", ...found }
	}),
)

// The small one: the server's suites, a request each. They take a few minutes, two of them waiting.
server.addEventListener("click", () =>
	busy(server, "Running…", async (reports) => {
		const { suites } = await (await fetch("/api/probe/suites")).json()
		for (const suite of suites) {
			// Some count what the whole minute held, so they wait for one nothing else has touched.
			for (let left = suite.waitFirst; left > 0; left--) {
				say(`${suite.name} starts in ${left}s`)
				await wait(1000)
			}
			say(`Running ${suite.name}: ${suite.cases} cases`)
			const res = await fetch(`/api/probe/run?suite=${encodeURIComponent(suite.name)}`, { method: "POST" })
			const data = await res.json()
			if (!data.report) throw new Error(`${suite.name}: ${data.error ?? `the server answered ${res.status}`}`)
			reports[suite.name] = data.report
		}
	}),
)

copy.addEventListener("click", async () => {
	output.select()
	try {
		await navigator.clipboard.writeText(output.value)
	} catch {
		// The frame may not be allowed the clipboard. The old way works on what's selected.
		document.execCommand("copy")
	}
	copy.textContent = "Copied"
})

output.addEventListener("focus", () => output.select())

// The strip along the bottom: what the page keeps as Reddit moves it from the feed to the post and into the
// expanded view and back. Its log is shown where the answers are, to be copied the same way.
watchMoves((text, saying) => {
	output.value = text
	say(saying)
	copy.hidden = false
	copy.textContent = "Copy all"
	output.select()
})

// The row above it, when the app has something to sell: a button to each way a purchase can go, pressed by hand.
// The answers so far are shown where the others are, to be copied the same way.
void watchPurchases(document.getElementById("shop"), say, (report) => show({ payments: report }))
