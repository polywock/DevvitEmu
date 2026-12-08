import { randomUUID } from "node:crypto";
import { checkSize, LimitError, REDDIT_LIMITS } from "../limits.js";
import { nativeFetch } from "../runtime.js";
const header = (metadata, name) => metadata?.[name]?.values[0];
// Media
export const EXTENSIONS = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/avif": "avif",
    "video/mp4": "mp4",
    "video/webm": "webm",
};
/** Where Reddit hosts uploaded media. Emulated uploads get addresses here too. */
export const MEDIA_HOST = "i.redd.it";
/**
 * `media.upload`. Reddit copies the file to its own host and hands back that address. This keeps the bytes in memory
 * and hands back an address on the same host, since apps check for it. The emulator answers requests for it itself:
 * the server's `fetch` is intercepted in-process, and the pages' by a service worker.
 */
export function createMedia(world, limits = REDDIT_LIMITS) {
    return {
        async Upload(req) {
            const source = String(req.url ?? "");
            let bytes;
            let contentType = req.type === "video" ? "video/mp4" : req.type === "gif" ? "image/gif" : "image/png";
            const data = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(source);
            if (data) {
                contentType = data[1] || contentType;
                bytes = data[2] ? Buffer.from(data[3], "base64") : Buffer.from(decodeURIComponent(data[3]), "utf8");
            }
            else {
                try {
                    const response = await nativeFetch(source, { signal: AbortSignal.timeout(15_000) });
                    if (!response.ok)
                        throw new Error(`${response.status} ${response.statusText}`);
                    contentType = response.headers.get("content-type")?.split(";")[0] || contentType;
                    bytes = Buffer.from(await response.arrayBuffer());
                }
                catch (error) {
                    // Reddit would refuse the upload. Keep going with the original address so the page still shows a picture.
                    world.record("error", `media.upload couldn't fetch ${source.slice(0, 80)}`, String(error));
                }
            }
            try {
                checkSize(limits, "mediaUpload", bytes?.length ?? 0, "This upload");
            }
            catch (error) {
                world.record("error", error.message);
                throw error;
            }
            const item = world.addMedia({ type: String(req.type ?? "image"), contentType, bytes, source });
            return { mediaId: item.id, mediaUrl: `https://${MEDIA_HOST}/${item.id}.${EXTENSIONS[contentType] ?? "bin"}` };
        },
    };
}
// Settings
const FIELD_TYPE = { string: 0, number: 2, boolean: 3, selection: 5 };
function fieldValue(value) {
    if (typeof value === "string")
        return { fieldType: FIELD_TYPE.string, stringValue: value };
    if (typeof value === "number")
        return { fieldType: FIELD_TYPE.number, numberValue: value };
    if (typeof value === "boolean")
        return { fieldType: FIELD_TYPE.boolean, boolValue: value };
    if (Array.isArray(value))
        return { fieldType: FIELD_TYPE.selection, selectionValue: { values: value.map(String) } };
    return undefined;
}
/** A setting's name as an environment variable: `openaiApiKey` is `OPENAI_API_KEY`. */
export const settingEnvName = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
/**
 * `settings.get`. A value comes from the emulator config's `settings`, else from the environment under the setting's
 * name in capitals (`.env.local` and `.env` are loaded), else it's unset and the SDK applies the declared default.
 */
export function createSettings(declared, configured) {
    const read = (names) => {
        const settings = {};
        const values = configured();
        for (const name of names) {
            const value = fieldValue(name in values ? values[name] : process.env[settingEnvName(name)] || undefined);
            if (value)
                settings[name] = value;
        }
        return settings;
    };
    return {
        async GetSettings() {
            const values = configured();
            // Anything configured that devvit.json doesn't declare is still served, as an app-wide setting.
            const extra = Object.keys(values).filter((name) => !declared.global.includes(name) && !declared.subreddit.includes(name));
            return {
                installationSettings: { settings: read(declared.subreddit) },
                appSettings: { settings: read([...declared.global, ...extra]) },
            };
        },
    };
}
// Scheduler
/** Who a job belongs to, as Devvit's scheduler numbers them: devvit.json's cron tasks, and what the app started. */
const DEVVIT_JSONS = 1;
const THE_APPS = 2;
const fieldMatches = (field, value, min, max) => field.split(",").some((part) => {
    const [range = "*", stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    let [from, to] = range === "*" ? [min, max] : range.split("-").map(Number);
    if (from === undefined || Number.isNaN(from))
        return false;
    if (to === undefined)
        to = stepText ? max : from;
    return value >= from && value <= to && (value - from) % step === 0;
});
/** Whether a five-field cron line fires in the minute of `date`. A leading seconds field is ignored. */
export function cronMatches(cron, date) {
    const fields = cron.trim().split(/\s+/);
    const [minute, hour, day, month, weekday] = fields.length >= 6 ? fields.slice(1) : fields;
    if (!minute || !hour || !day || !month || !weekday)
        return false;
    const dow = date.getUTCDay();
    return (fieldMatches(minute, date.getUTCMinutes(), 0, 59) &&
        fieldMatches(hour, date.getUTCHours(), 0, 23) &&
        fieldMatches(day, date.getUTCDate(), 1, 31) &&
        fieldMatches(month, date.getUTCMonth() + 1, 1, 12) &&
        (fieldMatches(weekday, dow, 0, 7) || (dow === 0 && fieldMatches(weekday, 7, 0, 7))));
}
/**
 * Runs `devvit.json`'s cron tasks on their schedule and the one-off jobs the app queues with `scheduler.runJob`.
 * `run` calls the task's endpoint.
 */
export function createScheduler(world, run, limits = REDDIT_LIMITS) {
    const jobs = new Map();
    /** When the app last called `runJob`, for the limit on how often it may. */
    let created = [];
    const refuse = (limit, text) => {
        const error = new LimitError(limit, text);
        world.record("error", error.message);
        throw error;
    };
    const timers = new Map();
    let ticker;
    let enabled = true;
    const fire = (job) => {
        run(job.name, job.data).catch((error) => world.record("error", `Scheduled task ${job.name} failed`, String(error)));
    };
    const cancel = (id) => {
        clearTimeout(timers.get(id));
        timers.delete(id);
        if (jobs.delete(id))
            world.changed();
    };
    /** Sets a one-off job to run when its time comes, going by the clock as it is now. */
    const arm = (job) => {
        clearTimeout(timers.get(job.id));
        const timer = setTimeout(() => {
            cancel(job.id);
            fire(job);
        }, Math.max(0, job.runAt - Date.now()));
        timer.unref();
        timers.set(job.id, timer);
    };
    const add = (job) => {
        jobs.set(job.id, job);
        if (job.runAt !== undefined)
            arm(job);
        world.changed();
        return job;
    };
    const tick = () => {
        if (!enabled)
            return;
        const now = new Date();
        for (const job of jobs.values())
            if (job.cron && cronMatches(job.cron, now))
                fire(job);
    };
    const plugin = {
        async Schedule(req) {
            const now = Date.now();
            created = created.filter((at) => now - at < 60_000);
            if (created.length >= limits.runJobsPerMinute)
                refuse("runJobsPerMinute", "2 UNKNOWN: grpc invocation failed with status 2; limit exceeded: new action rate");
            const recurring = [...jobs.values()].filter((job) => job.cron).length;
            if (req.cron && recurring >= limits.recurringJobs)
                refuse("recurringJobs", "2 UNKNOWN: grpc invocation failed with status 2; limit exceeded: cron actions");
            created.push(now);
            const when = req.when ? new Date(req.when).getTime() : undefined;
            return { id: add({ id: randomUUID(), name: req.action?.type, data: req.action?.data, cron: req.cron || undefined, runAt: when, source: "app" }).id };
        },
        async Cancel(req) {
            cancel(req.id);
            return {};
        },
        async List(req) {
            // Devvit keeps devvit.json's own cron tasks in the same list as the jobs an app starts, each marked with
            // whose it is. Asked for no one's in particular, which is what `listJobs()` does, Reddit gives both.
            const wanted = new Set(req?.managers ?? []);
            const whose = (job) => (job.source === "config" ? DEVVIT_JSONS : THE_APPS);
            return {
                actions: [...jobs.values()]
                    .filter((job) => !wanted.size || wanted.has(whose(job)))
                    .map((job) => ({
                    id: job.id,
                    request: { action: { type: job.name, data: job.data }, cron: job.cron, when: job.runAt === undefined ? undefined : new Date(job.runAt) },
                })),
            };
        },
    };
    return {
        plugin,
        jobs: () => [...jobs.values()],
        /** Registers `devvit.json`'s tasks that have a cron line, and starts the clock. */
        start(tasks, runCron) {
            enabled = runCron;
            for (const [name, task] of Object.entries(tasks)) {
                if (task.cron)
                    add({ id: `cron:${name}`, name, data: task.data, cron: task.cron, runAt: undefined, source: "config" });
            }
            // Cron fires on the minute, so line the first tick up with the next one.
            const untilNextMinute = 60_000 - (Date.now() % 60_000);
            ticker = setTimeout(() => {
                tick();
                ticker = setInterval(tick, 60_000);
                ticker.unref();
            }, untilNextMinute);
            ticker.unref();
        },
        /**
         * Catches up after the clock has jumped from one time to another: one-off jobs that came due run now, in the
         * order they were due, and each cron task runs for every minute of its schedule that went by. A task that
         * would have run more than `most` times runs that many, and the log says how many it was spared.
         */
        async moved(from, to, most = 60) {
            const due = [...jobs.values()].filter((job) => job.runAt !== undefined && job.runAt <= to).sort((a, b) => a.runAt - b.runAt);
            for (const job of jobs.values())
                if (job.runAt !== undefined && job.runAt > to)
                    arm(job);
            for (const job of due) {
                cancel(job.id);
                await run(job.name, job.data).catch((error) => world.record("error", `Scheduled task ${job.name} failed`, String(error)));
            }
            if (!enabled)
                return;
            const recurring = [...jobs.values()].filter((job) => job.cron);
            for (const job of recurring) {
                let runs = 0;
                for (let minute = Math.floor(from / 60_000) + 1; minute <= Math.floor(to / 60_000); minute++)
                    if (cronMatches(job.cron, new Date(minute * 60_000)))
                        runs++;
                for (let i = 0; i < Math.min(runs, most); i++)
                    await run(job.name, job.data).catch((error) => world.record("error", `Scheduled task ${job.name} failed`, String(error)));
                if (runs > most)
                    world.record("info", `${job.name} would have run ${runs} times in the time the clock skipped. It ran ${most}.`);
            }
        },
        clear() {
            created = [];
            for (const timer of timers.values())
                clearTimeout(timer);
            timers.clear();
            jobs.clear();
            clearTimeout(ticker);
            clearInterval(ticker);
        },
    };
}
// Notifications
/** `@devvit/notifications`. Nothing is sent anywhere: each notification lands in the shell's activity log. */
export function createNotifications(world) {
    const current = (metadata) => header(metadata, "devvit-user");
    return {
        async Enqueue(req) {
            const recipients = (req.recipients ?? []);
            for (const recipient of recipients) {
                const link = recipient.post ?? recipient.comment;
                world.notifications.push({ at: Date.now(), title: req.title, body: req.body, userId: recipient.userId, link });
                const user = world.userById(recipient.userId);
                const optedIn = world.notificationOptIns.has(recipient.userId);
                world.record("notification", `To u/${user?.name ?? recipient.userId}: ${req.title}`, `${req.body}${link ? `\n→ ${link}` : ""}${optedIn ? "" : "\n(this user has not opted in)"}`);
            }
            return { successCount: recipients.length, failureCount: 0, errors: [] };
        },
        async OptInCurrentUser(_req, metadata) {
            const id = current(metadata);
            if (!id)
                return { success: false, message: "Nobody is signed in" };
            world.notificationOptIns.add(id);
            world.changed();
            return { success: true, message: "" };
        },
        async OptOutCurrentUser(_req, metadata) {
            const id = current(metadata);
            if (!id)
                return { success: false, message: "Nobody is signed in" };
            world.notificationOptIns.delete(id);
            world.changed();
            return { success: true, message: "" };
        },
        async IsOptedIn(req) {
            return { optedIn: world.notificationOptIns.has(req.userId) };
        },
        async ListOptedInUsers(req) {
            const all = [...world.notificationOptIns];
            const start = req?.after ? all.indexOf(req.after) + 1 : 0;
            const limit = Number(req?.limit) || 250;
            const userIds = all.slice(start, start + limit);
            return { userIds, next: start + limit < all.length ? userIds.at(-1) : undefined };
        },
        async ShowGameBadge(req) {
            world.record("notification", "Game badge requested", req);
            return {};
        },
        async DismissGameBadge() {
            return {};
        },
        async GetGameBadgeStatus() {
            return {};
        },
    };
}
// Realtime
/**
 * `realtime.send`. Each message is kept on the world and announced, and it's the shell that hands it to whichever
 * pages are connected to its channel. In the log a busy channel gets a line every couple of seconds, not one a message.
 */
export function createRealtime(world) {
    const logged = new Map();
    return {
        async Send(req) {
            const channel = String(req.channel ?? "");
            // A page can only connect to a name like this, so nothing would ever hear anything else.
            if (!/^[a-zA-Z0-9_]+$/.test(channel)) {
                world.record("error", `realtime.send to "${channel}": no page can connect to that. A channel's name may only have letters, numbers and underscores.`);
            }
            world.realtime.push({ at: Date.now(), channel, msg: req.data?.msg });
            if (world.realtime.length > 1000)
                world.realtime.splice(0, world.realtime.length - 1000);
            const last = logged.get(channel);
            if (!last || Date.now() - last.at > 2000) {
                world.record("realtime", `"${channel}"${last?.since ? ` (and ${last.since} more since the last one shown)` : ""}`, req.data?.msg);
                logged.set(channel, { at: Date.now(), since: 0 });
            }
            else
                last.since++;
            world.emit("realtime", channel, req.data);
            return {};
        },
    };
}
