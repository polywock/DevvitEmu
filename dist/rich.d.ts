import type { Block, Inline } from "./shell-api.ts";
/** A line or a few of text, with what's written into it read: bold, links, and the rest. */
export declare function inline(text: string): Inline[];
/** Markdown, as the blocks Reddit makes of it. */
export declare function fromMarkdown(text: string): Block[];
/**
 * Rich text, as the blocks Reddit makes of it. `mediaAt` says where the shell finds a picture or a video by the
 * address the app gave for it, which for one uploaded here is the emulator's own copy.
 */
export declare function fromRichtext(richtext: unknown, mediaAt?: (url: string) => string): Block[];
/**
 * Blocks as the HTML Reddit hands back in `bodyHtml`, which is its older renderer's and not what its page shows:
 * code between backticks is a span of code and not a block, a backslash doesn't break a line, and a list never
 * starts anywhere but one. Each kind of block here was recorded from Reddit. A list item of several paragraphs
 * wasn't, and of a wiki page only its paragraphs were.
 */
export declare function toHtml(blocks: Block[], wiki?: boolean): string;
