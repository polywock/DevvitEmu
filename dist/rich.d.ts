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
 * Blocks as the HTML Reddit makes of them. A paragraph and bold were recorded from Reddit. The rest is written as
 * Reddit's Markdown renderer is known to write it, and wasn't.
 */
export declare function toHtml(blocks: Block[]): string;
