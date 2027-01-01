const seconds = (ms) => Math.floor(ms / 1000);
/** `AboutWhere` asks for some lists by a plural the rest of the API doesn't use. */
const LISTS = { banned: "banned", muted: "muted", contributors: "contributor", wikicontributors: "wikicontributor", wikibanned: "wikibanned" };
export function createModeration({ world, postThing, commentThing, listing, target, placeNamed, holdHere, moderated }) {
    const userNamed = (name) => world.userNamed(String(name ?? ""));
    const thing = (found) => ("postId" in found ? { kind: "t1", data: commentThing(found) } : { kind: "t3", data: postThing(found) });
    /** The queues, each a question about a post or comment. Deleted things are in none of them. */
    const QUEUES = Object.fromEntries(["modqueue", "reports", "spam", "unmoderated", "edited"].map((queue) => [queue, (found) => world.inQueue(queue, found)]));
    const Moderation = {
        async AboutLocation(req, metadata) {
            holdHere(req.subreddit, metadata);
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
        async AboutLog(req, metadata) {
            holdHere(req.subreddit, metadata);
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
        // Somebody can be banned, let in or made a moderator only in the request's own subreddit, wherever else the app is.
        async Friend(req, metadata) {
            holdHere(req.subreddit, metadata);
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
        async Unfriend(req, metadata) {
            holdHere(req.subreddit, metadata);
            world.setStanding(req.type, userNamed(req.name), false, world.appUser);
            return {};
        },
        async SetPermissions(req, metadata) {
            holdHere(req.subreddit, metadata);
            const user = userNamed(req.name);
            const permissions = String(req.permissions ?? "").split(",").filter((part) => part.startsWith("+")).map((part) => part.slice(1));
            world.modPermissions.set(user.id, permissions);
            world.changed();
            return { json: { errors: [] } };
        },
    };
    const Subreddits = {
        /** One of the lists of people moderators keep, or the moderators themselves. Everyone comes in one page. */
        async AboutWhere(req, metadata) {
            if (req.after || req.before)
                return listing([]);
            const wanted = req.user ? String(req.user).toLowerCase() : undefined;
            const named = (user) => !!user && (!wanted || user.name.toLowerCase() === wanted);
            if (req.where === "moderators") {
                // Any subreddit's can be asked for, as anything of another's can be read.
                return listing(((place) => place.moderators.filter(named).map((user) => ({ kind: "t2", data: { id: user.id, name: user.name, date: seconds(user.createdAt), modPermissions: place.modPermissions.get(user.id) ?? ["all"] } })))(placeNamed(req.subreddit, metadata)));
            }
            const kind = LISTS[String(req.where)];
            if (!kind)
                throw new Error(`devvit-emu: there's no list of "${req.where}" users`);
            // So can another's lists, where the app moderates it, which the rest of what moderators see can't.
            const place = moderated(placeNamed(req.subreddit, metadata));
            const entries = [...(place.standings.get(kind) ?? [])].filter(([id]) => place.standing(kind, place.userById(id)) && named(place.userById(id)));
            return listing(entries.map(([id, details]) => ({
                kind: "t2",
                data: {
                    id,
                    name: place.userById(id).name,
                    date: seconds(details.at),
                    note: details.note ?? details.reason,
                    daysLeft: details.until === undefined ? undefined : Math.max(Math.ceil((details.until - Date.now()) / 86_400_000), 0),
                    modPermissions: [],
                },
            })));
        },
        async SubredditGetRemovalReasons(req, metadata) {
            holdHere(req.subreddit, metadata);
            return { order: [...world.removalReasons.keys()], data: Object.fromEntries(world.removalReasons) };
        },
        async SubredditAddRemovalReason(req, metadata) {
            holdHere(req.subreddit, metadata);
            const id = `reason_${world.nextId("reason")}`;
            world.removalReasons.set(id, { id, title: String(req.title ?? ""), message: String(req.message ?? "") });
            world.changed();
            return { id };
        },
        async SubredditUpdateRemovalReason(req, metadata) {
            holdHere(req.subreddit, metadata);
            const reason = world.removalReasons.get(req.reasonId);
            if (!reason)
                throw new Error(`devvit-emu: no removal reason ${req.reasonId}`);
            world.removalReasons.set(reason.id, { id: reason.id, title: req.title ?? reason.title, message: req.message ?? reason.message });
            world.changed();
            return {};
        },
        async SubredditDeleteRemovalReason(req, metadata) {
            holdHere(req.subreddit, metadata);
            if (!world.removalReasons.delete(req.reasonId))
                throw new Error(`devvit-emu: no removal reason ${req.reasonId}`);
            world.changed();
            return {};
        },
    };
    const noteThing = (note, place) => {
        const user = place.userById(note.userId);
        const operator = place.userById(note.operatorId);
        return {
            id: note.id,
            createdAt: seconds(note.at),
            type: note.type,
            subreddit: place.subreddit.name,
            subredditId: place.subreddit.id,
            operator: operator?.name ?? "",
            operatorId: note.operatorId,
            user: user?.name ?? "",
            userId: note.userId,
            userNoteData: { note: note.note, redditId: note.redditId, label: note.label },
            modActionData: {},
        };
    };
    // Notes cross: an app reads, writes and deletes the notes of any subreddit it moderates, from any other.
    const ModNote = {
        /** The notes about a user, newest first, of one kind if asked. */
        async GetNotes(req, metadata) {
            if (req.before)
                return { modNotes: [], hasNextPage: false };
            const place = moderated(placeNamed(req.subreddit, metadata));
            const user = place.userNamed(String(req.user ?? ""));
            const notes = place.modNotes.filter((note) => note.userId === user.id && (!req.filter || req.filter === "ALL" || note.type === req.filter));
            return { modNotes: notes.reverse().map((note) => noteThing(note, place)), hasNextPage: false };
        },
        async PostNotes(req, metadata) {
            const place = moderated(placeNamed(req.subreddit, metadata));
            return { created: noteThing(place.addModNote({ type: "NOTE", by: place.appUser, user: place.userNamed(String(req.user ?? "")), note: String(req.note ?? ""), label: req.label || undefined, redditId: req.redditId || undefined }), place) };
        },
        async DeleteNotes(req, metadata) {
            const place = moderated(placeNamed(req.subreddit, metadata));
            const at = place.modNotes.findIndex((note) => note.id === req.noteId);
            if (at >= 0)
                place.modNotes.splice(at, 1);
            place.changed();
            return { deleted: at >= 0 };
        },
        /** Says why something was removed: the reason goes on the post or comment, and a note about it on its author. */
        async PostRemovalNote(req) {
            if (req.reasonId && !world.removalReasons.has(req.reasonId))
                throw new Error(`devvit-emu: no removal reason ${req.reasonId}`);
            for (const id of (req.itemIds ?? []))
                world.giveRemovalReason(target(id), req.reasonId, String(req.modNote ?? ""), world.appUser);
            return {};
        },
    };
    return { Moderation, Users, Subreddits, ModNote };
}
