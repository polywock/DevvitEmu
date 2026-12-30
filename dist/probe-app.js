// The app `devvit-emu probe` uploads: its server, which runs a project's cases on Reddit and says in the log what came
// back. It's bundled with the project's probe file and the project's own @devvit/web, which hands itself over, and the
// emulator runs the same bundle. So it imports nothing but how the log is written.
import { answerLines, refusal, shown } from "./probe-log.js";
/** How long a case has. Reddit gives a request 30 seconds, and what a case came to has to be said inside them. */
export const CASE_SECONDS = 25;
/** How much of a refusal is said. A refused upload quotes over 3,000 characters of what it was doing before it says why. */
const REFUSAL_LENGTH = 10_000;
/** A job started from the upgrade trigger with no delay is run by the version being replaced, so it's given a moment. */
const SETTLE_SECONDS = 5;
/** How long after a case began, or a job was asked for, the cron task takes it that nothing is going to come of it. */
const STALLED_SECONDS = 60;
/** How many times what was found is said again, a minute apart: Reddit's log loses a line now and then. */
const TIMES_SAID = 4;
export function serveProbe(devvit, probe, { run, names }) {
    const { redis, scheduler, createServer, getServerPort } = devvit;
    const key = (what) => `devvit-emu-probe:${run}:${what}`;
    const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    /** Runs one case, and gives what it came to as text. */
    const ask = async (name) => {
        let late;
        try {
            const given = { ...devvit, key: `probe:${run}:${names.indexOf(name)}`, wait: pause };
            const tooLong = new Promise((_resolve, reject) => (late = setTimeout(() => reject(new Error(`(no answer in ${CASE_SECONDS} seconds)`)), CASE_SECONDS * 1000)));
            return shown(await Promise.race([(async () => probe.cases[name](given))(), tooLong]));
        }
        catch (error) {
            return `THROWS ${refusal(error, REFUSAL_LENGTH)}`;
        }
        finally {
            clearTimeout(late);
        }
    };
    const progress = async () => JSON.parse((await redis.get(key("progress"))) ?? "null") ?? undefined;
    const keep = (now) => redis.set(key("progress"), JSON.stringify(now));
    const start = (index, seconds = 0) => scheduler.runJob({ name: "case", data: { run, index }, runAt: new Date(Date.now() + seconds * 1000) });
    /** Says every answer there is, and that the run is over. */
    const sayAll = async () => {
        for (const name of names)
            for (const line of answerLines(run, name, (await redis.hGet(key("answers"), name)) ?? "THROWS (no answer)"))
                console.log(line);
        console.log(`@@PROBE-END ${JSON.stringify({ run, cases: names.length })}`);
    };
    /** A case came to something: it's kept and said, and the next has its turn. */
    const answered = async (index, answer) => {
        // A case that was given up on, and answered after all: the run has gone on without it.
        if ((await progress())?.next !== index)
            return;
        await redis.hSet(key("answers"), { [names[index]]: answer });
        await keep({ next: index + 1, at: Date.now(), said: index + 1 < names.length ? 0 : 1 });
        if (index + 1 >= names.length)
            return sayAll();
        for (const line of answerLines(run, names[index], answer))
            console.log(line);
        await start(index + 1);
    };
    /**
     * Starts the cases, unless they've been started. The install and upgrade triggers ask, and so does the cron task
     * every minute, in case neither came. It also goes on past a case that took the server down with it.
     */
    const go = async () => {
        const first = { next: 0, at: Date.now(), said: 0 };
        if (await redis.set(key("progress"), JSON.stringify(first), { nx: true })) {
            console.log(`@@PROBE-BEGIN ${JSON.stringify({ run, cases: names.length })}`);
            return void (await start(0, SETTLE_SECONDS));
        }
        const now = await progress();
        if (!now)
            return;
        if (now.next >= names.length) {
            if (now.said >= TIMES_SAID)
                return;
            await keep({ ...now, said: now.said + 1 });
            return sayAll();
        }
        // Counted from when the case began, where it has: Reddit may have been a while in starting its job.
        const begun = await redis.get(key(`begun:${now.next}`));
        if (Date.now() - Number(begun ?? now.at) < STALLED_SECONDS * 1000)
            return;
        if (begun)
            return answered(now.next, "THROWS (no answer: the app's server stopped before the case did)");
        await keep({ ...now, at: Date.now() });
        await start(now.next);
    };
    const routes = {
        "/internal/probe/arrived": go,
        "/internal/probe/cron": go,
        "/internal/probe/case": async ({ data }) => {
            const index = data?.index ?? 0;
            // The emulator asks for each case itself, and reads its answer from this one.
            if (data?.alone)
                return { answer: await ask(names[index]) };
            // A job the version before this one left, or one Reddit ran twice.
            if (data?.run !== run || !(await redis.set(key(`begun:${index}`), String(Date.now()), { nx: true })))
                return;
            await answered(index, await ask(names[index]));
        },
    };
    createServer(async (req, res) => {
        let sent = "";
        for await (const chunk of req)
            sent += chunk;
        const say = (status, body) => {
            const text = JSON.stringify(body);
            // Reddit takes an answer from a trigger or a task only if it says how long it is.
            res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }).end(text);
        };
        const route = routes[new URL(req.url ?? "/", "http://probe").pathname];
        if (!route)
            return say(404, { error: "No such route" });
        try {
            say(200, (await route(sent.startsWith("{") ? JSON.parse(sent) : {})) ?? {});
        }
        catch (error) {
            console.error("The probe failed:", error);
            say(500, { error: refusal(error) });
        }
    }).listen(getServerPort());
}
