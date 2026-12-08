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
/** Whether one release came before another, by its three numbers. */
const before = (one: string, other: string): boolean => {
	const [a, b] = [one, other].map((version) => version.split("-")[0]!.split(".").map(Number))
	for (let index = 0; index < 3; index++) if (a![index] !== b![index]) return a![index]! < b![index]!
	return false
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
	const record = JSON.parse(fs.readFileSync(path.join(here, "fixtures/on-reddit", `${suite}.json`), "utf8")) as { devvit: string; answers: Record<string, string> }
	const recorded = record.answers
	// An older Devvit's client has fewer commands than the one the record was made with. Only an older one is let
	// off: on the record's own Devvit, something that isn't a function is the emulator's mistake.
	const older = before(installed, record.devvit)

	test(`${suite}: every case has a record of what Reddit answered`, () => {
		assert.deepEqual(Object.keys(recorded).sort(), Object.keys(cases).sort(), `test/cases and the record list different ${suite} cases. Record again with "npm run record".`)
		for (const [name, { answer }] of Object.entries(apart)) {
			assert.ok(name in cases, `"${name}" is set apart but isn't a case any more`)
			assert.notEqual(answer, recorded[name], `"${name}" is set apart, but Reddit answers the same now. Take it out.`)
		}
	})
	for (const name of Object.keys(cases)) {
		const missing = older && /(?:THROWS|REFUSED) [^"]*is not a function/.test(answers[name] ?? "")
		test(`${suite}: ${name}`, { skip: missing && "this Devvit's client doesn't have the command" }, () => {
			const ours = leavingOut(name, withoutNotes(answers[name] ?? "(no answer)"))
			if (apart[name]) assert.equal(ours, apart[name]!.answer, apart[name]!.why)
			else assert.equal(ours, leavingOut(name, recorded[name]!))
		})
	}
}
