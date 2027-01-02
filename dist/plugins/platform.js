import { randomUUID } from "node:crypto";
import { clock } from "../clock.js";
import { checkSize, LimitError, REDDIT_LIMITS } from "../limits.js";
import { nativeFetch } from "../runtime.js";
import { outside, runNow } from "../runs.js";
const header = (metadata, name) => metadata?.[name]?.values[0];
// Media
export const EXTENSIONS = {
    "image/png": "png",
    "image/jpeg": "jpeg",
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
 * `settings.get`. A value comes from the emulator config's `settings`, else, where `env` says, from the environment
 * under the setting's name in capitals (`.env.local` and `.env` are loaded), else it's unset and the SDK applies the
 * declared default.
 */
export function createSettings(declared, configured, env) {
    // Reddit keeps what's chosen in a select as a list, of one where only one can be chosen, however it's given here.
    const selects = new Set(declared.selects);
    const read = (names) => {
        const settings = {};
        const values = configured();
        for (const name of names) {
            const given = name in values ? values[name] : env ? process.env[settingEnvName(name)] || undefined : undefined;
            const value = fieldValue(selects.has(name) && typeof given === "string" ? [given] : given);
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
/** The longest a timer can be set for, in milliseconds. */
const LONGEST_TIMER = 2 ** 31 - 1;
/** Whether a cron line is one the emulator can follow: five or six fields, each of numbers, `*`, ranges, lists and steps. */
const readable = (cron) => {
    const fields = cron.trim().split(/\s+/);
    return (fields.length === 5 || fields.length === 6) && fields.every((field) => field.split(",").every((part) => /^(\*|\d+(-\d+)?)(\/\d+)?$/.test(part)));
};
/** Whether a cron line says which seconds: six fields, where five say only which minutes. */
const bySeconds = (cron) => cron.trim().split(/\s+/).length >= 6;
/** Whether a cron line fires in the second `date` is in. One of five fields fires as its minute begins. */
export function cronFires(cron, date) {
    const seconds = bySeconds(cron) ? cron.trim().split(/\s+/)[0] : "0";
    return fieldMatches(seconds, date.getUTCSeconds(), 0, 59) && cronMatches(cron, date);
}
/** The one second of a minute a cron line fires in, where there's only one: the first, for five fields. Nothing, where it names several. */
const secondOf = (cron) => {
    if (!bySeconds(cron))
        return 0;
    const seconds = cron.trim().split(/\s+/)[0];
    return /^\d+$/.test(seconds) ? Number(seconds) : undefined;
};
/**
 * Runs `devvit.json`'s cron tasks on their schedule and the one-off jobs the app queues with `scheduler.runJob`.
 * `run` calls the task's endpoint, and is told which job it's for. With `timers` off nothing comes due by itself: a
 * job waits until it's cancelled, or the clock is moved to it.
 */
export function createScheduler(world, run, limits = REDDIT_LIMITS, { timers = true } = {}) {
    const jobs = new Map();
    /** When the app last called `runJob`, for the limit on how often it may. */
    let created = [];
    const refuse = (limit, text) => {
        const error = new LimitError(limit, text);
        world.record("error", error.message);
        throw error;
    };
    const waiting = new Map();
    /** The one-off jobs being run now, which Reddit still lists until they're done (the `upgrading` suite). */
    const running = new Set();
    /** Every run under way, one-off or recurring, for a move of the clock to wait for. */
    const underWay = new Set();
    const track = (run) => {
        underWay.add(run);
        void run.finally(() => underWay.delete(run));
        return run;
    };
    let ticker;
    let enabled = true;
    // A job's timer is set during the run that queued it, and would fire as part of that run. It's a run of its own.
    const fire = (job) => {
        void track(outside(() => run(job.name, job.data, job)).catch((error) => world.record("error", `Scheduled task ${job.name} failed`, String(error))));
    };
    const cancel = (id) => {
        clearTimeout(waiting.get(id));
        waiting.delete(id);
        if (jobs.delete(id))
            world.changed();
    };
    /** Runs a one-off job that has come due. It's listed while it runs, and goes once it's done, however it went. */
    const runOnce = (job) => {
        running.add(job.id);
        clearTimeout(waiting.get(job.id));
        waiting.delete(job.id);
        return track(outside(() => run(job.name, job.data, job))
            .catch((error) => world.record("error", `Scheduled task ${job.name} failed`, String(error)))
            .finally(() => {
            running.delete(job.id);
            cancel(job.id);
        }));
    };
    /** Sets a one-off job to run when its time comes, going by the clock as it is now. */
    const arm = (job) => {
        if (!timers || running.has(job.id))
            return;
        clearTimeout(waiting.get(job.id));
        // A timer can't be set for more than 24.8 days: Node makes a longer one a millisecond. One that far off is
        // looked at again when the longest timer there is runs out.
        const timer = setTimeout(() => {
            if (job.runAt > Date.now())
                return arm(job);
            void runOnce(job);
        }, Math.min(LONGEST_TIMER, Math.max(0, job.runAt - Date.now())));
        timer.unref();
        waiting.set(job.id, timer);
    };
    const add = (job) => {
        if (job.cron && !readable(job.cron))
            world.record("error", `The cron line "${job.cron}" of the job ${job.name} isn't one devvit-emu can read, so the job never runs here.`, 'It reads five fields, or six where the first is seconds, each of numbers, "*", ranges (1-5), lists (1,15) and steps (*/10). What Reddit makes of anything else, a name like MON or "@daily", wasn\'t asked.');
        jobs.set(job.id, job);
        if (job.runAt !== undefined)
            arm(job);
        world.changed();
        return job;
    };
    /** Whether a recurring job runs by itself: `cron: false` is for devvit.json's own, and what the app starts still runs. */
    const runs = (job) => Boolean(job.cron) && (enabled || job.source === "app");
    // The last second whose recurring jobs have run, and whether the clock is being moved, which runs them itself.
    let ticked = Math.floor(Date.now() / 1000);
    let held = false;
    const tick = () => {
        if (held)
            return;
        const now = Math.floor(Date.now() / 1000);
        // Each second once. A process that slept doesn't run a minute's worth at once when it wakes.
        for (let second = Math.max(ticked + 1, now - 5); second <= now; second++) {
            const at = new Date(second * 1000);
            for (const job of [...jobs.values()])
                if (runs(job) && cronFires(job.cron, at))
                    fire(job);
        }
        ticked = Math.max(ticked, now);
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
            const by = runNow(world.runs);
            if (by)
                by.led = true;
            return { id: add({ id: randomUUID(), name: req.action?.type, data: req.action?.data, cron: req.cron || undefined, runAt: when, source: "app", by: by?.id }).id };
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
        /** Settles once the runs under way now have ended. Not those that start meanwhile, which a job every second always would. */
        async idle() {
            await Promise.allSettled([...underWay]);
        },
        /**
         * Registers `devvit.json`'s tasks that have a cron line, and starts the clock. A new version's are listed once,
         * under the same id as the version before's (the `upgraded` suite).
         */
        start(tasks, runCron) {
            enabled = runCron;
            for (const [name, task] of Object.entries(tasks)) {
                if (task.cron)
                    add({ id: `cron:${name}`, name, data: task.data, cron: task.cron, runAt: undefined, source: "config" });
            }
            // A cron line may say which seconds, so each second is looked at, as it begins.
            ticked = Math.floor(Date.now() / 1000);
            ticker = setTimeout(() => {
                tick();
                ticker = setInterval(tick, 1000);
                ticker.unref();
            }, 1000 - (Date.now() % 1000));
            ticker.unref();
        },
        /**
         * When something here next comes due, no earlier than `now` and no later than `until`: a one-off job's time,
         * or a job already late, which is due `now`, or the start of a second after `cronsThrough` that a recurring
         * job's schedule has. Nothing, if nothing does. The clock is moved to each in turn, so that what runs at one time
         * sees that time, and what it starts for later runs later.
         */
        nextDue(now, cronsThrough, until) {
            let next;
            for (const job of jobs.values())
                if (job.runAt !== undefined && job.runAt <= until && !running.has(job.id))
                    next = Math.min(next ?? Infinity, Math.max(job.runAt, now));
            const recurring = [...jobs.values()].filter(runs);
            // Most run in one second of a minute: as it begins, or the one second a six-field line names. Those are
            // looked for a minute at a time, so a clock moved a year on isn't stepped through second by second.
            const once = recurring.filter((job) => secondOf(job.cron) !== undefined);
            for (let minute = Math.floor(cronsThrough / 60_000) * 60_000; once.length && minute <= until && minute < (next ?? Infinity); minute += 60_000) {
                const times = once.map((job) => minute + secondOf(job.cron) * 1000).filter((at, index) => at > cronsThrough && at <= until && cronFires(once[index].cron, new Date(at)));
                if (!times.length)
                    continue;
                next = Math.min(next ?? Infinity, ...times);
                break;
            }
            // The rest say several seconds, `*/10` say, and are looked for a second at a time.
            const often = recurring.filter((job) => secondOf(job.cron) === undefined);
            for (let at = (Math.floor(cronsThrough / 1000) + 1) * 1000; often.length && at <= until && at < (next ?? Infinity); at += 1000)
                if (often.some((job) => cronFires(job.cron, new Date(at)))) {
                    next = at;
                    break;
                }
            return next;
        },
        /**
         * Runs what's due now the clock is at `at`: one-off jobs set for then or before, in the order they were due,
         * and with `crons`, each recurring job whose schedule has the second `at` begins. Every one, however many
         * times the clock's move has it run: a job that goes every minute runs 1,440 times in a day's move, each
         * at its own time, which is what it would have done and is where running too often shows.
         */
        async runDue(at, crons) {
            held = true;
            const due = [...jobs.values()].filter((job) => job.runAt !== undefined && job.runAt <= at && !running.has(job.id)).sort((a, b) => a.runAt - b.runAt);
            for (const job of due)
                await runOnce(job);
            if (!crons)
                return;
            for (const job of [...jobs.values()].filter((one) => runs(one) && cronFires(one.cron, new Date(at))))
                await outside(() => run(job.name, job.data, job)).catch((error) => world.record("error", `Scheduled task ${job.name} failed`, String(error)));
        },
        /** Sets the one-off jobs still to come by the clock as it is now, once it has stopped moving. */
        rearm() {
            // What the clock passed on its way ran as it passed, and isn't run again.
            ticked = Math.floor(Date.now() / 1000);
            held = false;
            for (const job of jobs.values())
                if (job.runAt !== undefined)
                    arm(job);
        },
        /** The jobs there are, and when the app last started one, for the limit on how often. A copy of it is for `load`. */
        state: () => ({ jobs: [...jobs.values()], created }),
        /** Makes the scheduler hold a copy of what `state` gave, each one-off job set to run when its time comes. */
        load(state) {
            for (const timer of waiting.values())
                clearTimeout(timer);
            waiting.clear();
            running.clear();
            jobs.clear();
            created = [...state.created];
            for (const job of state.jobs)
                add(job);
        },
        clear() {
            created = [];
            running.clear();
            // Emptied in the middle of a move of the clock, it isn't left waiting for the move to end.
            held = false;
            for (const timer of waiting.values())
                clearTimeout(timer);
            waiting.clear();
            jobs.clear();
            clearTimeout(ticker);
            clearInterval(ticker);
        },
    };
}
export function createNotifications(world, gates) {
    const current = (metadata) => header(metadata, "devvit-user");
    /**
     * Why a notification to somebody isn't sent: what Reddit tells the app, and what the shell says of it. Reddit asks
     * whether they've opted in first: an id nobody has, which is no owner, was told that.
     */
    const refusal = (userId) => {
        if (!world.notificationOptIns.has(userId))
            return { message: "user has not opted in to receive push notifications", why: "they hadn't opted in" };
        if (userId === gates.owner())
            return undefined;
        // As Reddit answered a playtest's notification to somebody else.
        if (!gates.approved())
            return { message: "prerelease apps can only send push notifications to their owner", why: "the app isn't approved, and they aren't its owner" };
        // What Reddit says here wasn't asked: no approved app without notifications has sent one.
        if (!gates.granted())
            return { message: "devvit-emu: Reddit hasn't granted this app notifications, so they reach only its owner. What Reddit says here hasn't been recorded.", why: "Reddit hasn't granted the app notifications" };
        return undefined;
    };
    return {
        // Reddit sends to whoever may be sent to, and counts everybody else, an id nobody has among them, a failure. A
        // notification is kept either way, so the shell can show what the app tried to send and that it wasn't.
        async Enqueue(req) {
            const recipients = (req.recipients ?? []);
            if (!recipients.length)
                throw new Error("3 INVALID_ARGUMENT: grpc invocation failed with status 3; recipients list cannot be empty");
            const errors = [];
            for (const recipient of recipients) {
                const link = recipient.post ?? recipient.comment;
                const user = world.userById(recipient.userId);
                const optedIn = world.notificationOptIns.has(recipient.userId);
                const refused = refusal(recipient.userId);
                if (refused)
                    errors.push({ userId: recipient.userId, message: refused.message });
                world.notifications.push({ at: Date.now(), title: req.title, body: req.body, userId: recipient.userId, link, optedIn, ...(refused ? { undelivered: refused.why } : {}) });
                world.record("notification", `${refused ? "Not sent to" : "To"} u/${user?.name ?? recipient.userId}: ${req.title}`, `${req.body}${link ? `\n→ ${link}` : ""}${refused ? `\n(${refused.why}${refused.why.startsWith("the app isn't approved") ? '. If this version is, say so in the config with "approved: true".' : refused.why.startsWith("Reddit hasn't") ? '. If it has, say so in the config with "granted: { notifications: true }".' : ""})` : ""}`);
            }
            world.changed();
            // Reddit gave the failures back last first.
            return { successCount: recipients.length - errors.length, failureCount: errors.length, errors: errors.reverse() };
        },
        async OptInCurrentUser(_req, metadata) {
            const id = current(metadata);
            if (!id)
                return { success: false, message: "Nobody is signed in" };
            world.notificationOptIns.add(id);
            world.changed();
            return { success: true, message: "User opted in successfully" };
        },
        async OptOutCurrentUser(_req, metadata) {
            const id = current(metadata);
            if (!id)
                return { success: false, message: "Nobody is signed in" };
            world.notificationOptIns.delete(id);
            world.changed();
            return { success: true, message: "User opted out successfully" };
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
        // The games drawer's badge: one post at a time, which a newer request takes the place of. Reddit refuses it to
        // an app whose version it hasn't approved, as it did a playtest's. What an approved app is answered is
        // Devvit's own types', since no approved app has asked.
        async ShowGameBadge(req) {
            if (!gates.approved())
                throw new Error('7 PERMISSION_DENIED: grpc invocation failed with status 7; app is not authorized to show game badges (devvit-emu: Reddit badges posts in the games drawer only for an app whose version it has approved. If this one is, say so in the config with "approved: true".)');
            const post = String(req.post ?? "");
            if (!/^t3_[a-z0-9]+$/i.test(post))
                return { success: false, message: `"${post}" isn't a post's id, like t3_abc123` };
            const expiresAt = req.expiresAt === undefined || req.expiresAt === null ? undefined : new Date(req.expiresAt).getTime();
            world.gameBadge = { post, expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined };
            world.record("notification", `The app badged ${world.post(post)?.title ? `"${world.post(post).title}"` : post} in the games drawer`, world.gameBadge.expiresAt ? `Until ${new Date(world.gameBadge.expiresAt).toLocaleString()}` : undefined);
            world.changed();
            return { success: true };
        },
        async DismissGameBadge() {
            if (world.gameBadge)
                world.record("notification", "The app took its badge out of the games drawer");
            world.gameBadge = undefined;
            world.changed();
            return { success: true };
        },
        async GetGameBadgeStatus() {
            const badge = world.gameBadge;
            if (!badge || (badge.expiresAt !== undefined && badge.expiresAt <= Date.now()))
                return { hasActiveBadge: false, post: undefined, expiresAt: undefined };
            return { hasActiveBadge: true, post: badge.post, ...(badge.expiresAt === undefined ? {} : { expiresAt: new Date(badge.expiresAt) }) };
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
/**
 * Which side of an experiment whoever's asking is on, for the server's `experiments` (in @devvit/server since the
 * release after 0.15.6). Reddit decides the variant, and here `variants` does, which is already only the experiments
 * devvit.json names. Not asked of Reddit: what's here is Devvit's protos, which say there's no variant for somebody
 * who isn't signed in, and that exposure is only ever noted.
 */
export function createExperiments(world, variants) {
    const exposed = (name) => world.record("info", `The app said it showed the "${name}" experiment`);
    return {
        async GetVariant(req, metadata) {
            const variant = header(metadata, "devvit-user") ? variants()[req.name] : undefined;
            if (variant !== undefined && req.expose)
                exposed(req.name);
            return variant === undefined ? {} : { variant };
        },
        async ExposeExperiment(req) {
            exposed(req.name);
            return {};
        },
    };
}
/**
 * Moves the clock on for every subreddit's scheduler, stopping at each time something comes due on the way, on any
 * of them, and running it there and then: one-off jobs, and recurring ones each time their schedule comes round. So
 * what one job leaves for another, or one subreddit for another, is there when the other runs, as it would be had
 * the time passed. `settled` waits for what a job's run sent to be answered, and `note` says what's worth saying.
 */
export function clockMover(d) {
    /** Waits for what's under way: triggers being answered, and jobs that were already running when it was asked. */
    const quiet = async () => {
        await d.settled();
        for (const one of d.schedulers())
            await one.idle();
        await d.settled();
    };
    const move = async (ms) => {
        // A job that its own timer started is part of the time before the move, and is let finish first.
        await quiet();
        // Real time passes while the clock steps, so where it ends is said as how far ahead of real time it is.
        const ahead = clock.offset + ms;
        const until = Date.now() + ms;
        // The second the clock is in has had its recurring jobs already, or will by the ordinary clock.
        let cronsThrough = Math.floor(Date.now() / 1000) * 1000;
        try {
            for (let steps = 0;; steps++) {
                if (steps === 100_000) {
                    d.note("The clock stopped stepping through what came due after 100,000 stops, and jumped the rest of the way. Something may be scheduling itself over and over, or a job that runs every second has been moved more than a day on: move the clock in shorter steps.");
                    break;
                }
                const now = Date.now();
                const due = d
                    .schedulers()
                    .map((one) => one.nextDue(now, cronsThrough, until))
                    .filter((at) => at !== undefined);
                if (!due.length)
                    break;
                const next = Math.min(...due);
                if (next > now)
                    clock.advance(next - now);
                const crons = next % 1000 === 0 && next > cronsThrough;
                if (crons)
                    cronsThrough = next;
                for (const one of d.schedulers())
                    await one.runDue(next, crons);
                await quiet();
            }
            if (ahead > clock.offset)
                clock.advance(ahead - clock.offset);
        }
        finally {
            // Whatever stopped it, the schedulers go back to keeping time by themselves.
            for (const one of d.schedulers())
                one.rearm();
        }
        await quiet();
        d.note(`The clock moved on. It's now ${new Date().toLocaleString()}.`);
    };
    /** One move at a time: two at once would each run what came due on the way. */
    let moving = Promise.resolve();
    return (ms) => {
        if (!(ms > 0))
            return Promise.reject(new Error("The clock only moves forward"));
        const moved = moving.then(() => move(ms));
        moving = moved.catch(() => { });
        return moved;
    };
}
