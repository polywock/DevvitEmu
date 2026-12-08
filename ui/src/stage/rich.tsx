import { Fragment, useState, type ReactNode } from "react"
import type { Block, Inline } from "@/types"

/** Something hidden until it's pressed, as Reddit hides a spoiler. */
function Spoiler({ children }: { children: ReactNode }) {
	const [shown, setShown] = useState(false)
	return (
		<span className="md-spoiler" data-shown={shown} role="button" tabIndex={0} aria-label={shown ? undefined : "Spoiler: show it"} onClick={() => setShown(true)} onKeyDown={(event) => event.key === "Enter" && setShown(true)}>
			{children}
		</span>
	)
}

const within = (parts: Inline[]): ReactNode =>
	parts.map((part, index) => {
		if (typeof part === "string") return <Fragment key={index}>{part}</Fragment>
		switch (part.kind) {
			case "bold":
				return <strong key={index}>{within(part.children)}</strong>
			case "italic":
				return <em key={index}>{within(part.children)}</em>
			case "underline":
				return <u key={index}>{within(part.children)}</u>
			case "strike":
				return <del key={index}>{within(part.children)}</del>
			case "sub":
				return <sub key={index}>{within(part.children)}</sub>
			case "super":
				return <sup key={index}>{within(part.children)}</sup>
			case "spoiler":
				return <Spoiler key={index}>{within(part.children)}</Spoiler>
			case "code":
				return <code key={index}>{part.text}</code>
			case "link":
				return (
					<a key={index} href={part.href} target="_blank" rel="noopener noreferrer">
						{within(part.children)}
					</a>
				)
			case "break":
				return <br key={index} />
		}
	})

const blocks = (list: Block[]): ReactNode =>
	list.map((block, index) => {
		switch (block.kind) {
			case "paragraph":
				return <p key={index}>{within(block.children)}</p>
			case "heading": {
				const Tag = `h${Math.min(6, block.level)}` as "h1"
				return <Tag key={index}>{within(block.children)}</Tag>
			}
			case "quote":
				return <blockquote key={index}>{blocks(block.children)}</blockquote>
			case "list": {
				const Tag = block.ordered ? "ol" : "ul"
				return (
					<Tag key={index}>
						{block.items.map((item, at) => (
							<li key={at}>{blocks(item)}</li>
						))}
					</Tag>
				)
			}
			case "code":
				return (
					<pre key={index}>
						<code>{block.text}</code>
					</pre>
				)
			case "rule":
				return <hr key={index} />
			case "table":
				return (
					<div className="md-table" key={index}>
						<table>
							<thead>
								<tr>
									{block.head.map((cell, at) => (
										<th key={at} style={{ textAlign: block.align[at] }}>
											{within(cell)}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{block.rows.map((row, at) => (
									<tr key={at}>
										{row.map((cell, column) => (
											<td key={column} style={{ textAlign: block.align[column] }}>
												{within(cell)}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)
			case "image":
			case "video":
				return (
					<figure key={index}>
						{block.kind === "image" ? <img src={block.src} alt={block.caption} loading="lazy" /> : <video src={block.src} controls preload="metadata" />}
						{block.caption && <figcaption>{block.caption}</figcaption>}
					</figure>
				)
		}
	})

/**
 * What someone wrote, drawn as Reddit draws it: its paragraphs, lists, tables and pictures. The emulator has read
 * it into shapes already (`rich` on a comment or a post), so nothing written by anyone is ever put in the page as
 * HTML.
 */
export function Rich({ of }: { of: Block[] }) {
	return <div className="md">{blocks(of)}</div>
}
