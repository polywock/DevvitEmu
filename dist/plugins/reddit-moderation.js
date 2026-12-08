import { randomUUID } from "node:crypto";
const seconds = (ms) => Math.floor(ms / 1000);
/** `AboutWhere` asks for some lists by a plural the rest of the API doesn't use. */
const LISTS = { banned: "banned", muted: "muted", contributors: "contributor", wikicontributors: "wikicontributor", wikibanned: "wikibanned" };
export function createModeration({ world, postThing, commentThing, listing, target }) {
    const userNamed = (name) => world.userNamed(String(name ?? ""));
    const thing = (found) => ("postId" in found ? { kind: "t1", data: commentThing(found) } : { kind: "t3", data: postThing(found) });
    /** The queues, each a question about a post or comment. Deleted things are in none of them. */
    const QUEUES = {
        // Waiting on a moderator: held back by AutoModerator, or reported and not yet dealt with.
        modqueue: (found) => found.filtered || (found.reports.length > 0 && !found.approved && !found.removed),
        reports: (found) => found.reports.length > 0 && !found.approved && !found.removed,
        spam: (found) => found.removed,
        // Posts nobody has approved or removed. Comments aren't in this one.
        unmoderated: (found) => !("postId" in found) && !found.approved && !found.removed,
        edited: (found) => found.edited && !found.removed,
    };
    const Moderation = {
        async AboutLocation(req) {
            if (req.after || req.before)
                return listing([]);
            const belongs = QUEUES[String(req.location)];
            if (!belongs)
                throw new Error(`devvit-emu: there's no "${req.location}" queue`);
            const things = [...(req.only === "comments" ? [] : world.posts.values()), ...(req.only === "links" ? [] : world.comments.values())];
            return listing(things
                .filter((found) => !found.deleted && belongs(found))
                .sort((a, b) => b.createdAt - a.createdAt)
                .map(thing));
        },
        /** The moderation log, newest first, for some moderators or one kind of action if asked. */
        async AboutLog(req) {
            if (req.after || req.before)
                return listing([]);
            const mods = req.mod ? String(req.mod).toLowerCase().split(",") : undefined;
            const entries = world.modLog.filter((entry) => (!mods || mods.includes(entry.moderator.name.toLowerCase())) && (!req.type || entry.action === req.type));
            return listing(entries.reverse().map((entry) => {
                const about = entry.comment ?? entry.post;
                return {
                    kind: "modaction",
                    data: {
                        id: entry.id,
                        mod: entry.moderator.name,
                        modId36: entry.moderator.id.slice(3),
                        createdUtc: seconds(entry.at),
                        subreddit: world.subreddit.name,
                        subredditNamePrefixed: `r/${world.subreddit.name}`,
                        srId36: world.subreddit.id.slice(3),
                        action: entry.action,
                        description: "",
                        details: entry.details ?? "",
                        targetAuthor: entry.user?.name ?? about?.authorName ?? "",
                        targetBody: about?.body ?? "",
                        targetFullname: about?.id ?? entry.user?.id ?? "",
                        targetPermalink: entry.comment ? world.commentPermalink(entry.comment) : entry.post ? world.permalink(entry.post) : "",
                        targetTitle: entry.post?.title ?? "",
                    },
                };
            }));
        },
    };
    const Users = {
        /** Puts someone on one of the moderators' lists: banned, muted, approved to post, and the rest. */
        async Friend(req) {
            const user = userNamed(req.name);
            if (req.type === "moderator")
                world.setStanding("moderator", user, true, world.appUser);
            else {
                world.setStanding(req.type, user, true, world.appUser, {
                    note: req.note || undefined,
                    reason: req.banReason || undefined,
                    until: req.duration ? Date.now() + Number(req.duration) * 86_400_000 : undefined,
                    permissions: typeof req.permissions === "string" ? req.permissions.split(",").filter((part) => part.startsWith("+")).map((part) => part.slice(1)) : undefined,
                });
                // The message that goes with a ban is a private message from the subreddit.
                if (req.type === "banned" && req.banMessage)
                    world.sendMessage({ from: `r/${world.subreddit.name}`, to: user.name, subject: `You've been banned from r/${world.subreddit.name}`, body: String(req.banMessage) });
            }
            return { json: { errors: [] } };
        },
        async Unfriend(req) {
            world.setStanding(req.type, userNamed(req.name), false, world.appUser);
            return {};
        },
        async SetPermissions(req) {
            const user = userNamed(req.name);
            const permissions = String(req.permissions ?? "").split(",").filter((part) => part.startsWith("+")).map((part) => part.slice(1));
            moderatorPermissions.set(user.id, permissions);
            world.changed();
            return { json: { errors: [] } };
        },
    };
    /** What each moderator may do, where it's been narrowed from everything. */
    const moderatorPermissions = new Map();
    const Subreddits = {
        /** One of the lists of people moderators keep, or the moderators themselves. Everyone comes in one page. */
        async AboutWhere(req) {
            if (req.after || req.before)
                return listing([]);
            const wanted = req.user ? String(req.user).toLowerCase() : undefined;
            const named = (user) => !!user && (!wanted || user.name.toLowerCase() === wanted);
            if (req.where === "moderators") {
                // Any subreddit's can be asked for, as anything of another's can be read.
                return listing((world.place(String(req.subreddit ?? "")) ?? world).moderators.filter(named).map((user) => ({ kind: "t2", data: { id: user.id, name: user.name, date: seconds(user.createdAt), modPermissions: moderatorPermissions.get(user.id) ?? ["all"] } })));
            }
            const kind = LISTS[String(req.where)];
            if (!kind)
                throw new Error(`devvit-emu: there's no list of "${req.where}" users`);
            const entries = [...(world.standings.get(kind) ?? [])].filter(([id]) => world.standing(kind, world.userById(id)) && named(world.userById(id)));
            return listing(entries.map(([id, details]) => ({
                kind: "t2",
                data: {
                    id,
                    name: world.userById(id).name,
                    date: seconds(details.at),
                    note: details.note ?? details.reason,
                    daysLeft: details.until === undefined ? undefined : Math.max(Math.ceil((details.until - Date.now()) / 86_400_000), 0),
                    modPermissions: [],
                },
            })));
        },
        async SubredditGetRemovalReasons() {
            return { order: [...world.removalReasons.keys()], data: Object.fromEntries(world.removalReasons) };
        },
        async SubredditAddRemovalReason(req) {
            const id = `reason_${world.nextId("reason")}`;
            world.removalReasons.set(id, { id, title: String(req.title ?? ""), message: String(req.message ?? "") });
            world.changed();
            return { id };
        },
        async SubredditUpdateRemovalReason(req) {
            const reason = world.removalReasons.get(req.reasonId);
            if (!reason)
                throw new Error(`devvit-emu: no removal reason ${req.reasonId}`);
            world.removalReasons.set(reason.id, { id: reason.id, title: req.title ?? reason.title, message: req.message ?? reason.message });
            world.changed();
            return {};
        },
        async SubredditDeleteRemovalReason(req) {
            if (!world.removalReasons.delete(req.reasonId))
                throw new Error(`devvit-emu: no removal reason ${req.reasonId}`);
            world.changed();
            return {};
        },
    };
    const noteThing = (note) => {
        const user = world.userById(note.userId);
        const operator = world.userById(note.operatorId);
        return {
            id: note.id,
            createdAt: seconds(note.at),
            type: note.type,
            subreddit: world.subreddit.name,
            subredditId: world.subreddit.id,
            operator: operator?.name ?? "",
            operatorId: note.operatorId,
            user: user?.name ?? "",
            userId: note.userId,
            userNoteData: { note: note.note, redditId: note.redditId, label: note.label },
            modActionData: {},
        };
    };
    const addNote = (input) => {
        const note = { id: `ModNote_${randomUUID()}`, at: Date.now(), type: input.type, userId: input.user.id, operatorId: world.appUser.id, note: input.note, label: input.label, redditId: input.redditId };
        world.modNotes.push(note);
        world.changed();
        return note;
    };
    const ModNote = {
        /** The notes about a user, newest first, of one kind if asked. */
        async GetNotes(req) {
            if (req.before)
                return { modNotes: [], hasNextPage: false };
            const user = userNamed(req.user);
            const notes = world.modNotes.filter((note) => note.userId === user.id && (!req.filter || req.filter === "ALL" || note.type === req.filter));
            return { modNotes: notes.reverse().map(noteThing), hasNextPage: false };
        },
        async PostNotes(req) {
            return { created: noteThing(addNote({ type: "NOTE", user: userNamed(req.user), note: String(req.note ?? ""), label: req.label || undefined, redditId: req.redditId || undefined })) };
        },
        async DeleteNotes(req) {
            const at = world.modNotes.findIndex((note) => note.id === req.noteId);
            if (at >= 0)
                world.modNotes.splice(at, 1);
            world.changed();
            return { deleted: at >= 0 };
        },
        /** Says why something was removed: the reason goes on the post or comment, and a note about it on its author. */
        async PostRemovalNote(req) {
            if (req.reasonId && !world.removalReasons.has(req.reasonId))
                throw new Error(`devvit-emu: no removal reason ${req.reasonId}`);
            for (const id of (req.itemIds ?? [])) {
                const found = target(id);
                found.removalReason = req.reasonId || undefined;
                const author = world.userById(found.authorId);
                if (author)
                    addNote({ type: "REMOVAL", user: author, note: String(req.modNote ?? ""), redditId: found.id });
            }
            world.changed();
            return {};
        },
    };
    return { Moderation, Users, Subreddits, ModNote };
}
