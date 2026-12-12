// Which Devvit the emulator is tested with, which the emulator and the test platform both say when it isn't.

import { complain } from "./io.ts"

/**
 * The Devvit releases the emulator's own tests pass on: from the first, through every release of the last minor.
 * The emulator stands in for parts of Devvit that aren't public and change between releases, so outside this range
 * it may work or may not, and says so when it starts. `from` is also the floor of the `@devvit/web` peer dependency
 * in package.json, which is what stops an install on anything older. Raise the two together.
 */
export const TESTED_DEVVIT = { from: "0.14.0", through: "0.15" }

/** Whether a Devvit version is one the emulator is tested with. Pre-releases count as the release they lead to. */
export function devvitTested(version: string): boolean {
	const parts = (text: string) => text.split("-")[0]!.split(".").map(Number)
	const compare = (a: number[], b: number[]) => a.map((part, index) => part - (b[index] ?? 0)).find((difference) => difference !== 0) ?? 0
	const through = parts(TESTED_DEVVIT.through)
	return compare(parts(version), parts(TESTED_DEVVIT.from)) >= 0 && compare(parts(version).slice(0, through.length), through) <= 0
}

const warned = new Set<string>()
/** Says that a project's Devvit isn't one the emulator is tested with, once a process, however many start on it. */
export function warnIfUntested(version: string | undefined) {
	if (!version || devvitTested(version) || warned.has(version)) return
	warned.add(version)
	complain(`This project has Devvit ${version}. devvit-emu is tested with ${TESTED_DEVVIT.from} through ${TESTED_DEVVIT.through}.x, so some of it may not work here. If something doesn't, check for a newer devvit-emu.`)
}
