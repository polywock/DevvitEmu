import { fromMarkdown, toHtml } from "./rich.ts"

/**
 * Text as Reddit hands it back beside itself, in HTML, inside the wrapper Reddit's own pages style: Markdown read
 * as Reddit reads it. A paragraph and bold in one were recorded from Reddit. The rest of Markdown is written as
 * Reddit's renderer is known to write it, and wasn't recorded.
 */
export function rendered(text: string, wiki = false): string {
	return `<!-- SC_OFF --><div class="md${wiki ? " wiki" : ""}">${toHtml(fromMarkdown(text), wiki)}</div><!-- SC_ON -->`
}
