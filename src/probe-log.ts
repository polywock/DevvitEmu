// How a probe says what Reddit answered: a line of the app's log for each piece of an answer, which whoever uploaded
// it reads back out of what `devvit playtest` prints. devvit-emu's own probe (probe/) and the one `devvit-emu probe`
// makes for a project both write these. It's bundled into both, so it imports nothing.

/** An answer as text, with what JSON would lose kept: `undefined` apart from `null`, and bytes. */
export const shown = (value: unknown): string =>
	JSON.stringify(value, (_key, held) => {
		if (held === undefined) return "<undefined>"
		if (typeof held === "bigint") return `${held}n`
		if (held instanceof Uint8Array) return { bytes: [...held] }
		if (held && typeof held === "object" && held.type === "Buffer" && Array.isArray(held.data)) return { bytes: held.data }
		// Keys in order, so two objects that say the same thing read the same.
		if (held && typeof held === "object" && !Array.isArray(held)) return Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
		return held
	}) ?? "<undefined>"

/**
 * What something threw, on one line, which is what a case answers with when it's the refusal that's being asked about.
 * The records keep the first 400 characters. Reddit can put its reason after far more than that.
 */
export const refusal = (error: unknown, most = 400): string =>
	String((error as Error)?.message ?? error)
		.trim()
		// What the emulator adds to Reddit's words, to say what to change, isn't Reddit's.
		.replace(/ \(devvit-emu: [^]*\)$/, "")
		// On one line, whatever it came on: Reddit sometimes puts the heart of it on the second.
		.replace(/\s*\n\s*/g, " / ")
		.slice(0, most)

/** How much of an answer goes on one line of the log. */
const PIECE = 300

/** The lines that say one case's answer. A long line doesn't always make it through Reddit's logs, so a long answer goes in pieces. */
export function answerLines(run: string, name: string, answer: string): string[] {
	const pieces = Math.max(1, Math.ceil(answer.length / PIECE))
	return Array.from({ length: pieces }, (_, piece) => `@@PROBE ${JSON.stringify({ run, name, piece: piece + 1, of: pieces, answer: answer.slice(piece * PIECE, (piece + 1) * PIECE) })}`)
}

/** What a terminal's output says, without its colours and spinners. */
// eslint-disable-next-line no-control-regex
export const plainText = (output: string): string => output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")

export type ProbeLine = { kind: string; data: Record<string, any> }

/** The probe's lines in a playtest's output: `kind` is what follows `@@PROBE`, "" for an answer, "-END" for a run's end. */
export const probeLines = (output: string): ProbeLine[] =>
	[...plainText(output).matchAll(/@@PROBE(-[A-Z]+)? (\{.*\})/g)].flatMap((match) => {
		try {
			return [{ kind: match[1] ?? "", data: JSON.parse(match[2]!) as Record<string, any> }]
		} catch {
			// A line that's still arriving, or came in two halves. One that never comes whole is an answer that's missing.
			return []
		}
	})

/** The answers of one run that have every piece there. Pieces come in any order, and may be said more than once. */
export function wholeAnswers(lines: ProbeLine[], run: string): Record<string, string> {
	const pieces = new Map<string, { of: number; held: Map<number, string> }>()
	for (const { kind, data } of lines) {
		if (kind !== "" || data.run !== run) continue
		const answer = pieces.get(data.name) ?? { of: data.of ?? 1, held: new Map<number, string>() }
		answer.held.set(data.piece ?? 1, data.answer)
		pieces.set(data.name, answer)
	}
	return Object.fromEntries([...pieces].filter(([, { of, held }]) => held.size === of).map(([name, { of, held }]) => [name, Array.from({ length: of }, (_, index) => held.get(index + 1)!).join("")]))
}
