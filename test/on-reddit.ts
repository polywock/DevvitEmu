import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { every } from "./cases/index.ts"

/**
 * Holding the emulator to Reddit. Every case in test/cases was run on Reddit by the probe app, and what Reddit
 * answered is in fixtures/on-reddit, a file to a suite. The emulator has to answer each case the same, word for
 * word, errors included. AGENTS.md says how to record them again.
 */
const here = path.dirname(fileURLToPath(import.meta.url))

/** The Devvit the tests are running on, which CI swaps for each release the emulator supports. */
const installed: string = JSON.parse(fs.readFileSync(createRequire(path.join(here, "../package.json")).resolve("@devvit/web/package.json"), "utf8")).version
/** Whether the Devvit the tests are running on came before a release. */
export const installedBefore = (release: string): boolean => before(installed, release)
/** Whether one release came before another, by its three numbers. */
const before = (one: string, other: string): boolean => {
	const [a, b] = [one, other].map((version) => version.split("-")[0]!.split(".").map(Number))
	for (let index = 0; index < 3; index++) if (a![index] !== b![index]) return a![index]! < b![index]!
	return false
}

/**
 * The record a suite is held to on the Devvit that's installed. Where Devvit's client changed what Reddit answers,
 * as `updateSettings` did after 0.15.8, calling Reddit another way, what Reddit answered the client before is kept in
 * `fixtures/on-reddit/before-<release>`, and holds a Devvit before that release. The nearest such release is taken.
 * `asked` is what that client was asked: a case added since wasn't, and isn't held.
 */
export function recordFor(suite: string): { devvit: string; answers: Record<string, string>; before?: string } {
	const records = path.join(here, "fixtures/on-reddit")
	const earlier = fs
		.readdirSync(records)
		.filter((name) => name.startsWith("before-") && fs.existsSync(path.join(records, name, `${suite}.json`)))
		.map((name) => name.slice("before-".length))
		.filter((release) => before(installed, release))
		.sort((a, b) => (before(a, b) ? -1 : 1))[0]
	const file = earlier ? path.join(records, `before-${earlier}`, `${suite}.json`) : path.join(records, `${suite}.json`)
	return { ...(JSON.parse(fs.readFileSync(file, "utf8")) as { devvit: string; answers: Record<string, string> }), ...(earlier ? { before: earlier } : {}) }
}

/** Where the emulator answers differently on purpose: what it says instead, and why. */
export type Apart = Record<string, { answer: string; why: string }>

/**
 * The emulator ends some refusals with a note of its own, in brackets, on what in its config changes what it
 * enforces. Reddit's words are what's compared, so the notes come off first.
 */
export const withoutNotes = (answer: string): string => answer.replace(/ \(devvit-emu[^)]*\)/g, "")

/**
 * Makes a test of each case in a suite: that the emulator's answer is Reddit's, or what `apart` says it is instead.
 * `leavingOut` takes from both answers what Reddit doesn't do the same way twice, before they're compared.
 */
export function heldToReddit(suite: string, answers: Record<string, string>, apart: Apart = {}, leavingOut: (name: string, answer: string) => string = (_name, answer) => answer): void {
	const cases = every[suite]!.cases
	const record = recordFor(suite)
	const recorded = record.answers
	// An older Devvit's client has fewer commands than the one the record was made with. Only an older one is let
	// off: on the record's own Devvit, something that isn't a function is the emulator's mistake.
	const older = before(installed, record.devvit)

	test(`${suite}: every case has a record of what Reddit answered`, () => {
		// A record kept for an older client has no case added since, which nobody can ask that client now.
		if (record.before) assert.deepEqual(Object.keys(recorded).filter((name) => !(name in cases)), [], `the record of ${suite} before ${record.before} has cases test/cases doesn't any more`)
		else assert.deepEqual(Object.keys(recorded).sort(), Object.keys(cases).sort(), `test/cases and the record list different ${suite} cases. Record again with "npm run record".`)
		for (const [name, { answer }] of Object.entries(apart)) {
			assert.ok(name in cases, `"${name}" is set apart but isn't a case any more`)
			assert.notEqual(answer, recorded[name], `"${name}" is set apart, but Reddit answers the same now. Take it out.`)
		}
	})
	for (const name of Object.keys(cases)) {
		const missing = older && /(?:THROWS|REFUSED) [^"]*is not a function/.test(answers[name] ?? "")
		const unasked = !(name in recorded) && record.before ? `not asked of Reddit with the client before ${record.before}` : undefined
		test(`${suite}: ${name}`, { skip: unasked ?? (missing && "this Devvit's client doesn't have the command") }, () => {
			const ours = leavingOut(name, withoutNotes(answers[name] ?? "(no answer)"))
			if (apart[name]) assert.equal(ours, apart[name]!.answer, apart[name]!.why)
			else assert.equal(ours, leavingOut(name, recorded[name]!))
		})
	}
}
