// The small things every part of the emulator needs: saying something in the terminal, reading what a request sent,
// and answering one in JSON.
import { outside } from "./runs.js";
const tty = process.stdout.isTTY;
export const paint = (code, text) => (tty ? `\x1b[${code}m${text}\x1b[0m` : text);
// What the emulator says is its own, and not the app's, whatever run of the app's server it's said during.
export const say = (text) => outside(() => console.log(`${paint(36, "emu")} ${text}`));
export const complain = (text, error) => outside(() => console.error(`${paint(31, "emu")} ${text}`, error ?? ""));
/** "1 post", "2 posts": a count with its noun, for what the emulator says. */
export const counted = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;
export const describe = (error) => (error instanceof Error ? (error.stack ?? error.message) : String(error));
/** What a request sent, as its bytes. */
export function readBytes(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}
export const readBody = async (req) => (await readBytes(req)).toString("utf8");
export function sendJson(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(text);
}
