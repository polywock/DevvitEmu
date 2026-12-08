/**
 * What someone wrote, as the shell draws it: Reddit's Markdown, or the rich text Devvit's builder makes, turned into
 * the few shapes Reddit's own page gives them. It's for showing a comment or a post's text as Reddit would, so that
 * an app that says something in bold, in a table, or with a picture of a score can be seen saying it.
 *
 * This is the shell's reading of Reddit's page and isn't recorded from it. What the app is handed back as `body`
 * and `bodyHtml` is another matter, and is html.ts's.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// Markdown, as Reddit reads it
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decoded = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] !== "#")
        return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
});
/** Where a link written in a comment goes: a whole address as it is, and one that starts at Reddit's root on Reddit. */
const address = (to) => (to.startsWith("/") ? `https://www.reddit.com${to}` : to);
/** A link to somewhere on Reddit, keeping how it was written. */
const within = (to) => (to.startsWith("/") ? { href: address(to), written: to } : { href: to });
/** What's read inside a line, most particular first: where two begin at the same place, the earlier one is it. */
const RULES = [
    // A backslash before a mark is the mark itself.
    [/\\([\\`*_{}[\]()#+\-.!~^>|&])/, (found) => found[1]],
    // Two spaces or a backslash at the end of a line is a break. A line's end alone is only a space.
    [/(?: {2,}|\\)\n/, (found) => (found[0].startsWith("\\") ? { kind: "break", written: "\\" } : { kind: "break" })],
    [/(`+)([\s\S]*?[^`])\1(?!`)/, (found) => ({ kind: "code", text: found[2].replace(/\n/g, " ").trim() })],
    // A picture written as Markdown is a link to it: Reddit shows only what was uploaded to it, which comes as rich text.
    [/!?\[((?:[^[\]\\]|\\.)*)\]\(\s*<?([^\s)>]+)>?(?:\s+"([^"]*)")?\s*\)/, (found) => ({ kind: "link", ...within(found[2]), children: inline(found[1]), ...(found[3] ? { title: found[3] } : {}) })],
    [/>!([\s\S]+?)!</, (found) => ({ kind: "spoiler", children: inline(found[1]) })],
    // To the last of a run of stars, so that italics ending where the bold does are inside it.
    [/\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*(?!\*)/, (found) => ({ kind: "bold", children: inline(found[1]) })],
    [/__(?=\S)([\s\S]+?)(?<=\S)__/, (found) => ({ kind: "bold", children: inline(found[1]) })],
    [/~~(?=\S)([\s\S]+?)(?<=\S)~~/, (found) => ({ kind: "strike", children: inline(found[1]) })],
    [/\*(?=\S)([^*]+?)(?<=\S)\*/, (found) => ({ kind: "italic", children: inline(found[1]) })],
    [/(?<![A-Za-z0-9])_(?=\S)([^_]+?)(?<=\S)_(?![A-Za-z0-9])/, (found) => ({ kind: "italic", children: inline(found[1]) })],
    [/\^\(([^)]+)\)/, (found) => ({ kind: "super", children: inline(found[1]) })],
    [/\^([^\s^]+)/, (found) => ({ kind: "super", children: inline(found[1]) })],
    [/<(https?:\/\/[^>\s]+)>/, (found) => ({ kind: "link", href: found[1], children: [found[1]] })],
    [/https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,!?:;'"*_~]/, (found) => ({ kind: "link", href: found[0], children: [found[0]] })],
    // A subreddit or a person named in passing is a link to them.
    [/(?<![\w/])\/?(r|u)\/([A-Za-z0-9_-]{2,21})(?![\w-])/, (found) => ({ kind: "link", href: `https://www.reddit.com/${found[1] === "u" ? "user" : "r"}/${found[2]}`, written: `/${found[1]}/${found[2]}`, children: [`${found[1]}/${found[2]}`] })],
];
/** A line or a few of text, with what's written into it read: bold, links, and the rest. */
export function inline(text) {
    const out = [];
    const say = (plain) => {
        // A line's end is kept as one. It reads as a space, and Reddit's own HTML has it where it was.
        const told = decoded(plain);
        if (!told)
            return;
        if (typeof out.at(-1) === "string")
            out[out.length - 1] = `${out.at(-1)}${told}`;
        else
            out.push(told);
    };
    let rest = text;
    while (rest) {
        let first;
        for (const [pattern, made] of RULES) {
            const found = pattern.exec(rest);
            if (found && (!first || found.index < first.at))
                first = { at: found.index, found, made };
        }
        if (!first)
            break;
        say(rest.slice(0, first.at));
        const made = first.made(first.found);
        if (typeof made === "string")
            say(made);
        else
            out.push(made);
        rest = rest.slice(first.at + first.found[0].length);
    }
    say(rest);
    return out;
}
const RULE_LINE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ITEM = /^( {0,3})([*+-]|\d{1,9}[.)])( +)(.*)$/;
const DIVIDER = /^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/;
const cells = (line) => line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
/** Markdown, as the blocks Reddit makes of it. */
export function fromMarkdown(text) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let at = 0;
    const blank = (line) => line === undefined || !line.trim();
    while (at < lines.length) {
        const line = lines[at];
        if (blank(line)) {
            at++;
            continue;
        }
        const fence = FENCE.exec(line);
        if (fence) {
            const body = [];
            for (at++; at < lines.length && !lines[at].trim().startsWith(fence[1]); at++)
                body.push(lines[at]);
            at++;
            blocks.push({ kind: "code", text: body.join("\n"), fenced: true });
            continue;
        }
        // Four spaces or a tab in front, after a gap, is code as it was typed.
        if (/^(?: {4}|\t)/.test(line) && (blank(lines[at - 1]) || blocks.at(-1)?.kind === "code")) {
            const body = [];
            for (; at < lines.length && (/^(?: {4}|\t)/.test(lines[at]) || (blank(lines[at]) && /^(?: {4}|\t)/.test(lines[at + 1] ?? ""))); at++)
                body.push(lines[at].replace(/^(?: {4}|\t)/, ""));
            blocks.push({ kind: "code", text: body.join("\n") });
            continue;
        }
        const heading = /^ {0,3}(#{1,6})\s*(.*?)\s*#*\s*$/.exec(line);
        if (heading && heading[2]) {
            blocks.push({ kind: "heading", level: heading[1].length, children: inline(heading[2]) });
            at++;
            continue;
        }
        if (RULE_LINE.test(line)) {
            blocks.push({ kind: "rule" });
            at++;
            continue;
        }
        // A quote: every line with a `>` in front, and what's in it read as its own text. `>!` begins a spoiler.
        if (/^ {0,3}>(?!!)/.test(line)) {
            const body = [];
            for (; at < lines.length && !blank(lines[at]) && (/^ {0,3}>(?!!)/.test(lines[at]) || body.length > 0); at++)
                body.push(lines[at].replace(/^ {0,3}> ?/, ""));
            blocks.push({ kind: "quote", children: fromMarkdown(body.join("\n")) });
            continue;
        }
        if (line.includes("|") && DIVIDER.test(lines[at + 1] ?? "") && (lines[at + 1] ?? "").includes("-")) {
            const align = cells(lines[at + 1]).map((cell) => (cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "left"));
            const head = cells(line).map((cell) => inline(cell));
            const rows = [];
            for (at += 2; at < lines.length && !blank(lines[at]) && lines[at].includes("|"); at++)
                rows.push(cells(lines[at]).map((cell) => inline(cell)));
            blocks.push({ kind: "table", head, rows, align });
            continue;
        }
        const item = ITEM.exec(line);
        if (item) {
            const ordered = /\d/.test(item[2]);
            const items = [];
            while (at < lines.length) {
                const begun = ITEM.exec(lines[at]);
                if (!begun || /\d/.test(begun[2]) !== ordered)
                    break;
                // What's the item's own: its first line, and every line after it that's set in under it, or follows on.
                const inset = begun[1].length + begun[2].length + begun[3].length;
                const body = [begun[4]];
                for (at++; at < lines.length; at++) {
                    const next = lines[at];
                    if (blank(next)) {
                        // A gap ends the list unless what follows is set in under the item, or is another item.
                        if (/^ {2,}\S/.test(lines[at + 1] ?? ""))
                            body.push("");
                        else
                            break;
                    }
                    else if (/^ {2,}/.test(next))
                        body.push(next.replace(new RegExp(`^ {1,${inset}}`), ""));
                    else if (ITEM.test(next) || RULE_LINE.test(next) || FENCE.test(next))
                        break;
                    else
                        body.push(next);
                }
                items.push(fromMarkdown(body.join("\n")));
                while (at < lines.length && blank(lines[at]) && ITEM.test(lines[at + 1] ?? ""))
                    at++;
            }
            blocks.push({ kind: "list", ordered, items });
            continue;
        }
        // A paragraph: every line until a gap, or until something that begins a block of its own.
        const body = [];
        for (; at < lines.length && !blank(lines[at]); at++) {
            const next = lines[at];
            if (body.length && (FENCE.test(next) || RULE_LINE.test(next) || /^ {0,3}#{1,6}\s*\S/.test(next) || /^ {0,3}>(?!!)/.test(next) || ITEM.test(next)))
                break;
            body.push(next.replace(/^ {1,3}(?=\S)/, ""));
        }
        blocks.push({ kind: "paragraph", children: inline(body.join("\n").replace(/ +$/, "")) });
    }
    return blocks;
}
// Rich text, as Devvit's RichTextBuilder writes it
const FLAGS = [
    [1, "bold"],
    [2, "italic"],
    [4, "underline"],
    [8, "strike"],
    [16, "sub"],
    [32, "super"],
];
const MONOSPACE = 64;
/** Text with what's said of stretches of it, each a set of flags, where it starts and how long it runs. */
function formatted(text, formats) {
    if (!Array.isArray(formats) || !formats.length)
        return text ? [text] : [];
    const flags = new Array(text.length).fill(0);
    for (const format of formats)
        for (let index = format[1] ?? 0; index < Math.min(text.length, (format[1] ?? 0) + (format[2] ?? 0)); index++)
            flags[index] |= format[0] ?? 0;
    const out = [];
    for (let from = 0; from < text.length;) {
        let to = from + 1;
        while (to < text.length && flags[to] === flags[from])
            to++;
        const run = text.slice(from, to);
        let made = flags[from] & MONOSPACE ? { kind: "code", text: run } : run;
        for (const [flag, kind] of FLAGS)
            if (flags[from] & flag)
                made = { kind, children: [made] };
        out.push(made);
        from = to;
    }
    return out;
}
const MEDIA = new Set(["img", "gif", "video"]);
/**
 * Rich text, as the blocks Reddit makes of it. `mediaAt` says where the shell finds a picture or a video by the
 * address the app gave for it, which for one uploaded here is the emulator's own copy.
 */
export function fromRichtext(richtext, mediaAt = (url) => url) {
    let parsed = richtext;
    if (typeof richtext === "string") {
        try {
            parsed = JSON.parse(richtext);
        }
        catch {
            return fromMarkdown(richtext);
        }
    }
    const document = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.document) ? parsed.document : [];
    const media = (node) => {
        const src = mediaAt(String(node.mediaUrl ?? node.id ?? ""));
        const caption = typeof node.c === "string" ? node.c : "";
        return node.e === "video" && !node.gifify ? { kind: "video", src, caption } : { kind: "image", src, caption };
    };
    const within = (nodes) => (nodes ?? []).flatMap((node) => {
        switch (node?.e) {
            case "text":
                return formatted(String(node.t ?? ""), node.f);
            case "raw":
                return node.t ? [String(node.t)] : [];
            case "br":
                return [{ kind: "break" }];
            case "link":
                return [{ kind: "link", href: address(String(node.u ?? "")), children: formatted(String(node.t ?? node.u ?? ""), node.f) }];
            case "spoilertext":
                return [{ kind: "spoiler", children: within(node.c) }];
            case "u/":
            case "@":
                return [{ kind: "link", href: `https://www.reddit.com/user/${node.t}`, children: [`${node.l === false ? "" : "u/"}${node.t}`] }];
            case "r/":
                return [{ kind: "link", href: `https://www.reddit.com/r/${node.t}`, children: [`${node.l === false ? "" : "r/"}${node.t}`] }];
            case "c/":
            case "p/":
                return [{ kind: "link", href: address(String(node.t ?? "")), children: [String(node.t ?? "")] }];
            default:
                return [];
        }
    });
    const blocksOf = (nodes) => (nodes ?? []).flatMap((node) => {
        switch (node?.e) {
            case "par": {
                // A picture set in a paragraph stands by itself, as Reddit shows it, with the text around it either side.
                const out = [];
                let run = [];
                const flush = () => {
                    const children = within(run);
                    if (children.length)
                        out.push({ kind: "paragraph", children });
                    run = [];
                };
                for (const child of node.c ?? []) {
                    if (MEDIA.has(child?.e)) {
                        flush();
                        out.push(media(child));
                    }
                    else
                        run.push(child);
                }
                flush();
                return out;
            }
            case "h":
                return [{ kind: "heading", level: Math.min(6, Math.max(1, Number(node.l) || 1)), children: within(node.c) }];
            case "hr":
                return [{ kind: "rule" }];
            case "blockquote":
                return [{ kind: "quote", children: blocksOf(node.c) }];
            case "code":
                return [{ kind: "code", text: (node.c ?? []).map((line) => String(line?.t ?? "")).join("\n") }];
            case "list":
                return [{ kind: "list", ordered: !!node.o, items: (node.c ?? []).map((item) => blocksOf(item?.c)) }];
            case "table":
                return [
                    {
                        kind: "table",
                        head: (node.h ?? []).map((cell) => within(cell?.c)),
                        rows: (node.c ?? []).map((row) => (row ?? []).map((cell) => within(cell?.c))),
                        align: (node.h ?? []).map((cell) => (cell?.a === "C" ? "center" : cell?.a === "R" ? "right" : "left")),
                    },
                ];
            case "embed":
                return [{ kind: "paragraph", children: [{ kind: "link", href: String(node.u ?? ""), children: [String(node.u ?? "")] }] }];
            default:
                return MEDIA.has(node?.e) ? [media(node)] : [];
        }
    });
    return blocksOf(document);
}
// As HTML, which is how Reddit hands the same text back beside itself
const escaped = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const inlineHtml = (parts) => parts
    .map((part) => {
    if (typeof part === "string")
        return escaped(part);
    switch (part.kind) {
        case "bold":
            return `<strong>${inlineHtml(part.children)}</strong>`;
        case "italic":
            return `<em>${inlineHtml(part.children)}</em>`;
        case "underline":
            return `<u>${inlineHtml(part.children)}</u>`;
        case "strike":
            return `<del>${inlineHtml(part.children)}</del>`;
        case "sub":
            return `<sub>${inlineHtml(part.children)}</sub>`;
        case "super":
            return `<sup>${inlineHtml(part.children)}</sup>`;
        case "spoiler":
            return `<span class="md-spoiler-text">${inlineHtml(part.children)}</span>`;
        case "code":
            return `<code>${escaped(part.text)}</code>`;
        case "link":
            return `<a href="${escaped(part.written ?? part.href)}"${part.title ? ` title="${escaped(part.title)}"` : ""}>${inlineHtml(part.children)}</a>`;
        // A backslash at a line's end is a break on Reddit's page, and in this HTML it's only itself.
        case "break":
            return part.written ? `${escaped(part.written)}\n` : "<br/>\n";
    }
})
    .join("");
/**
 * Blocks as the HTML Reddit hands back in `bodyHtml`, which is its older renderer's and not what its page shows:
 * code between backticks is a span of code and not a block, a backslash doesn't break a line, and a list never
 * starts anywhere but one. Each kind of block here was recorded from Reddit. A list item of several paragraphs
 * wasn't, and of a wiki page only its paragraphs were.
 */
export function toHtml(blocks, wiki = false) {
    return blocks
        .map((block) => {
        switch (block.kind) {
            case "paragraph":
                return `<p>${inlineHtml(block.children)}</p>\n`;
            case "heading":
                return `<h${block.level}>${inlineHtml(block.children)}</h${block.level}>\n`;
            case "quote":
                return `<blockquote>\n${toHtml(block.children, wiki)}</blockquote>\n`;
            case "list": {
                const tag = block.ordered ? "ol" : "ul";
                // An item that begins with a paragraph is its text, and whatever's under it comes after a gap.
                const item = ([first, ...rest]) => (first?.kind === "paragraph" ? `${inlineHtml(first.children)}${rest.length ? `\n\n${toHtml(rest, wiki).trimEnd()}` : ""}` : toHtml(first ? [first, ...rest] : [], wiki).trimEnd());
                return `<${tag}>\n${block.items.map((one) => `<li>${item(one)}</li>\n`).join("")}</${tag}>\n`;
            }
            case "code":
                return block.fenced ? `<p><code>\n${escaped(block.text)}\n</code></p>\n` : `<pre><code>${escaped(block.text)}\n</code></pre>\n`;
            case "rule":
                return "<hr/>\n";
            case "table": {
                const cell = (tag, parts, at) => `<${tag}${block.align[at] ? ` align="${block.align[at]}"` : ""}>${inlineHtml(parts)}</${tag}>\n`;
                return `<table><thead>\n<tr>\n${block.head.map((one, at) => cell("th", one, at)).join("")}</tr>\n</thead><tbody>\n${block.rows.map((row) => `<tr>\n${row.map((one, at) => cell("td", one, at)).join("")}</tr>\n`).join("")}</tbody></table>\n`;
            }
            // A picture is shown where it was uploaded to, which isn't something this HTML has.
            case "image":
            case "video":
                return "";
        }
    })
        .filter(Boolean)
        // A gap between one block and the next, but in a wiki page, where Reddit leaves none.
        .join(wiki ? "" : "\n");
}
