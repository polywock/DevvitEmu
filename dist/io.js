// The small things every part of the emulator needs: saying something in the terminal, reading what a request sent,
// and answering one in JSON.
const tty = process.stdout.isTTY;
export const paint = (code, text) => (tty ? `\x1b[${code}m${text}\x1b[0m` : text);
export const say = (text) => console.log(`${paint(36, "emu")} ${text}`);
export const complain = (text, error) => console.error(`${paint(31, "emu")} ${text}`, error ?? "");
export const describe = (error) => (error instanceof Error ? (error.stack ?? error.message) : String(error));
export function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
    });
}
export function sendJson(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(text);
}
