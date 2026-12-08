import { Code } from "@/components/parts"

/** A string, with whether it's a key, or one of JSON's bare words, or a number: everything else is punctuation. */
const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

/** Something as JSON, laid out and coloured by what each part is, so its shape can be seen at a glance. */
export function Json({ value, className }: { value: unknown; className?: string }) {
	const text = JSON.stringify(value, null, 2) ?? "undefined"
	const parts: React.ReactNode[] = []
	let from = 0
	for (const match of text.matchAll(TOKEN)) {
		if (match.index > from) parts.push(text.slice(from, match.index))
		const [whole, string, colon, word] = match
		if (string && colon) parts.push(<span key={match.index} className="json-key">{string}</span>, colon)
		else parts.push(<span key={match.index} className={string ? "json-string" : word ? "json-word" : "json-number"}>{whole}</span>)
		from = match.index + whole.length
	}
	parts.push(text.slice(from))
	return <Code className={className}>{parts}</Code>
}
