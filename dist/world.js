import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
/**
 * The part of a post's address that's made from its title, as Reddit makes it: spaces become underscores, whatever
 * else isn't a letter or a digit is dropped, and past fifty characters it's cut at a word. "A probe's post: made!"
 * is `a_probes_post_made`.
 */
const slug = (title) => {
    const whole = title
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^\p{L}\p{N}_]/gu, "")
        .replace(/_+/g, "_")
        .replace(/^_+|_+$/g, "");
    if (whole.length <= 50)
        return whole || "_";
    const cut = whole.slice(0, 50);
    return cut.includes("_") ? cut.slice(0, cut.lastIndexOf("_")) : cut;
};
/** A stand-in id for a subreddit, made from its name, so the same name always gets the same id. */
export const subredditIdFor = (name) => `t5_emu${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 12)}`;
export const newReddit = () => ({ seq: { post: 0, comment: 0, media: 0, log: 0 }, ids: new Map(), log: [], wikis: new Map(), places: new Map() });
/** Reddit's state, as much of it as a Devvit app can see or change: one subreddit, its users, posts and comments. */
export class World extends EventEmitter {
    /** Changes whenever the world is rebuilt, so pages can tell their saved state belongs to an older one. */
    runId = Date.now().toString(36);
    appName;
    appVersion = "0.0.0-emu";
    /** Whether the app is installed on this subreddit. Where it isn't, the subreddit is only there to be read. */
    app;
    /** `type` is who Reddit lets in. A test may change it, and `reset` puts back what the subreddit was made as. */
    subreddit;
    users = new Map();
    posts = new Map();
    comments = new Map();
    media = new Map();
    subscribers = new Set();
    notificationOptIns = new Set();
    notifications = [];
    /** The activity log: the app's, so one for every subreddit it's installed on. */
    log;
    /** Who's banned, muted, approved to post and so on: for each list, the users on it. */
    standings = new Map();
    removalReasons = new Map();
    /**
     * Every subreddit's wiki there's any of, by the subreddit's name in small letters. Each is its pages, a page
     * under which wiki it's in and its name: `v1:config/automod`. This subreddit's is `wiki`. Another's is there
     * for the app to read, as an app can on Reddit, and holds what the seed put in it.
     */
    wikis;
    modNotes = [];
    /** Everything moderators have done, oldest first. */
    modLog = [];
    /**
     * The posts moderators have put at the top of the subreddit, first first, which is what a stickied post is: on
     * Reddit, highlighting a post stickies it and stickying one highlights it. Reddit keeps six at most: one more
     * and the last goes. `expiresAt` is in seconds, as it's given.
     */
    highlights = [];
    /** The subreddit's rules, in the order moderators have them, which is each one's `priority`. */
    rules = [];
    flairTemplates = new Map();
    /** Each user's flair in the subreddit. */
    userFlair = new Map();
    /** Every private message sent, oldest first. */
    messages = [];
    /** Every message the app has sent with `realtime.send`, oldest first, for a test to look at. */
    realtime = [];
    #seq;
    #ids;
    #changeQueued = false;
    #changes = new Set();
    #type;
    #places;
    constructor(options) {
        super();
        const reddit = options.reddit ?? newReddit();
        this.log = reddit.log;
        this.wikis = reddit.wikis;
        this.#seq = reddit.seq;
        this.#ids = reddit.ids;
        this.#places = reddit.places;
        reddit.places.set(options.subreddit.toLowerCase(), this);
        this.app = options.app ?? true;
        this.appName = options.appName;
        // It was there before the app was: a month, say.
        // Private unless it's said, as the subreddit a playtest makes is.
        this.#type = options.type ?? "private";
        this.subreddit = { id: subredditIdFor(options.subreddit), name: options.subreddit, createdAt: Date.now() - 30 * 86_400_000, type: this.#type };
        this.setMaxListeners(100);
        // Whatever a moderator does is in the log, whoever asks for it to be done.
        this.on("moderated", (done) => {
            this.modLog.push({ id: `ModAction_${randomUUID()}`, at: Date.now(), action: done.action, moderator: done.moderator, post: done.post, comment: done.comment, user: done.user, details: done.details });
        });
    }
    /** Empties the world. Whoever built it adds the users back. */
    reset() {
        this.runId = Date.now().toString(36);
        this.subreddit.type = this.#type;
        for (const store of [this.users, this.posts, this.comments, this.media, this.subscribers, this.notificationOptIns, this.flairTemplates, this.userFlair, this.standings, this.removalReasons, this.wikis, this.#ids])
            store.clear();
        this.messages.length = 0;
        this.highlights.length = 0;
        this.rules.length = 0;
        this.modNotes.length = 0;
        this.modLog.length = 0;
        this.notifications.length = 0;
        this.realtime.length = 0;
        this.log.length = 0;
        Object.assign(this.#seq, { post: 0, comment: 0, media: 0, log: 0 });
        this.changed();
    }
    /** Tells the shell to refresh, and which part of what it shows. Many changes in one tick make one event. */
    changed(what = "state") {
        this.#changes.add(what);
        if (this.#changeQueued)
            return;
        this.#changeQueued = true;
        setImmediate(() => {
            this.#changeQueued = false;
            const changes = [...this.#changes];
            this.#changes.clear();
            this.emit("change", changes);
        });
    }
    record(kind, text, detail) {
        const shown = detail === undefined ? undefined : typeof detail === "string" ? detail : JSON.stringify(detail, null, 2);
        this.log.push({ id: ++this.#seq.log, at: Date.now(), kind, text, detail: shown });
        if (this.log.length > 300)
            this.log.splice(0, this.log.length - 300);
        this.changed("log");
    }
    // Users
    /** A user's id as Reddit writes one, from one given with or without its `t2_`, or made from a name. */
    userId(idOrName) {
        return (idOrName.startsWith("t2_") ? idOrName : `t2_${idOrName.toLowerCase().replace(/[^a-z0-9_]/g, "")}`);
    }
    addUser(input) {
        const id = this.userId(input.id ?? input.name);
        const existing = this.users.get(id);
        if (existing) {
            if (input.listed)
                existing.listed = true;
            if (input.moderator !== undefined)
                existing.moderator = input.moderator;
            return existing;
        }
        const user = {
            id,
            name: input.name,
            moderator: input.moderator ?? false,
            snoovatar: input.snoovatar,
            createdAt: Date.now() - 400 * 86_400_000,
            loid: `emu${id.slice(3)}loid`,
            app: input.app ?? false,
            listed: input.listed ?? false,
        };
        this.users.set(id, user);
        if (user.listed)
            this.changed();
        return user;
    }
    get appUser() {
        for (const user of this.users.values())
            if (user.app)
                return user;
        return this.addUser({ name: this.appName, app: true, moderator: true });
    }
    userById(id) {
        return id ? this.users.get((id.startsWith("t2_") ? id : `t2_${id}`)) : undefined;
    }
    userByName(name) {
        const wanted = name.toLowerCase();
        for (const user of this.users.values())
            if (user.name.toLowerCase() === wanted)
                return user;
        return undefined;
    }
    /** Any name is somebody on this Reddit: an unknown one becomes a user nobody has listed. */
    userNamed(name) {
        return this.userByName(name) ?? this.addUser({ name });
    }
    get moderators() {
        return [...this.users.values()].filter((user) => user.moderator);
    }
    // Posts
    permalink(post) {
        return `/r/${post.subredditName}/comments/${post.id.slice(3)}/${slug(post.title)}/`;
    }
    commentPermalink(comment) {
        const post = this.posts.get(comment.postId);
        return `${post ? this.permalink(post) : `/r/${this.subreddit.name}/comments/${comment.postId.slice(3)}/_/`}${comment.id.slice(3)}/`;
    }
    createPost(input) {
        const { author, ...rest } = input;
        if (rest.id && this.posts.has(rest.id))
            throw new Error(`There's already a post with the id ${rest.id}`);
        const post = {
            id: rest.id ?? `t3_emu${(++this.#seq.post).toString(36).padStart(3, "0")}`,
            authorId: author.id,
            authorName: author.name,
            createdAt: Date.now(),
            kind: "custom",
            body: "",
            link: undefined,
            postData: undefined,
            entry: "default",
            styles: undefined,
            nsfw: false,
            spoiler: false,
            locked: false,
            archived: false,
            stickied: false,
            approved: false,
            removed: false,
            spam: false,
            deleted: false,
            distinguished: "",
            score: 1,
            reports: [],
            flair: undefined,
            edited: false,
            filtered: false,
            removalReason: undefined,
            subredditName: this.subreddit.name,
            subredditId: this.subreddit.id,
            label: undefined,
            ...rest,
        };
        this.posts.set(post.id, post);
        this.changed();
        this.emit("post:created", post);
        return post;
    }
    post(id) {
        if (!id)
            return undefined;
        return this.posts.get((id.startsWith("t3_") ? id : `t3_${id}`));
    }
    /** A post by its id, with or without `t3_`, or by the label a seed gave it. */
    findPost(idOrLabel) {
        if (!idOrLabel)
            return undefined;
        const byId = this.post(idOrLabel);
        if (byId)
            return byId;
        const wanted = idOrLabel.toLowerCase();
        for (const post of this.posts.values())
            if (post.label?.toLowerCase() === wanted)
                return post;
        return undefined;
    }
    deletePost(post) {
        if (post.deleted)
            return;
        post.deleted = true;
        this.changed();
        this.emit("post:deleted", post);
    }
    /**
     * Newest first, as a subreddit's "new" feed, with stickied posts on top. Deleted posts are left out, and so are
     * removed ones unless asked for, as a moderator still sees them.
     */
    feed(withRemoved = false) {
        // One whose time at the top has run out is no longer there.
        const order = this.highlighted().map((one) => one.postId);
        const top = (post) => (order.includes(post.id) ? order.indexOf(post.id) : order.length);
        return [...this.posts.values()]
            .filter((post) => !post.deleted && (withRemoved || !post.removed))
            // Those at the top first, in the order moderators have them there, and then the newest.
            .sort((a, b) => Number(b.stickied) - Number(a.stickied) || (a.stickied && b.stickied ? top(a) - top(b) : 0) || b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
    }
    // Comments
    createComment(input) {
        const parent = input.parentId.startsWith("t1_") ? this.comments.get(input.parentId) : undefined;
        const postId = input.postId ?? parent?.postId ?? input.parentId;
        const comment = {
            id: `t1_emu${(++this.#seq.comment).toString(36).padStart(3, "0")}`,
            postId,
            parentId: input.parentId,
            authorId: input.author.id,
            authorName: input.author.name,
            body: input.body,
            ...(input.richtext !== undefined ? { richtext: input.richtext } : {}),
            createdAt: input.createdAt ?? Date.now(),
            distinguished: "",
            stickied: false,
            locked: false,
            removed: false,
            deleted: false,
            score: 1,
            reports: [],
            approved: false,
            spam: false,
            edited: false,
            filtered: false,
            removalReason: undefined,
        };
        this.comments.set(comment.id, comment);
        this.changed();
        this.emit("comment:created", comment);
        return comment;
    }
    comment(id) {
        if (!id)
            return undefined;
        return this.comments.get((id.startsWith("t1_") ? id : `t1_${id}`));
    }
    deleteComment(comment) {
        if (comment.deleted)
            return;
        comment.deleted = true;
        this.changed();
        this.emit("comment:deleted", comment);
    }
    // What happens to a post or comment after it's made. Each of these is something Reddit sends a trigger for.
    /** Changes a post's or comment's text. */
    edit(thing, body, richtext) {
        if (thing.body === body && thing.richtext === richtext)
            return;
        thing.body = body;
        // What it was written as goes with it: Markdown over rich text leaves no rich text behind.
        if (richtext === undefined)
            delete thing.richtext;
        else
            thing.richtext = richtext;
        // Reddit doesn't mark an edit made in the first three minutes: a "ninja edit".
        if (Date.now() - thing.createdAt >= 180_000)
            thing.edited = true;
        this.changed();
        if ("postId" in thing)
            this.emit("comment:edited", thing);
        else
            this.emit("post:edited", thing);
    }
    /** Marks or unmarks a post as NSFW or a spoiler. */
    mark(post, what, value, by) {
        if (post[what] === value)
            return;
        post[what] = value;
        this.changed();
        this.emit("post:marked", post, what, by);
    }
    /** Reports a post or comment. Reddit doesn't say who reported, so neither does this. */
    report(thing, reason) {
        thing.reports.push(reason);
        this.changed();
        if ("postId" in thing)
            this.emit("comment:reported", thing, reason);
        else
            this.emit("post:reported", thing, reason);
    }
    /**
     * Does something only a moderator can, and puts it in the moderation log. The actions are the log's own names
     * for them: `removelink` and `removecomment`, `approvelink`, `spamlink`, `lock`, `sticky`, `distinguish` and so on.
     */
    moderate(kind, thing, moderator, highlight = {}) {
        const isComment = "postId" in thing;
        if (kind === "remove" || kind === "spam") {
            thing.removed = true;
            thing.removedById = moderator.id;
            thing.spam = kind === "spam";
            thing.approved = false;
            thing.filtered = false;
        }
        else if (kind === "approve") {
            thing.removed = false;
            thing.removedById = undefined;
            thing.approved = true;
            thing.spam = false;
            thing.filtered = false;
        }
        else if (kind === "lock" || kind === "unlock")
            thing.locked = kind === "lock";
        else if (kind === "sticky" || kind === "unsticky") {
            thing.stickied = kind === "sticky";
            // A stickied post is a highlight, and the other way about: they're one list.
            if (!isComment) {
                const kept = this.highlights.filter((one) => one.postId !== thing.id);
                const pushedOut = kind === "sticky" ? kept.slice(5) : [];
                this.highlights.splice(0, this.highlights.length, ...(kind === "sticky" ? [{ postId: thing.id, ...highlight }] : []), ...kept.slice(0, kind === "sticky" ? 5 : kept.length));
                for (const one of pushedOut)
                    if (this.posts.get(one.postId))
                        this.posts.get(one.postId).stickied = false;
            }
        }
        const suffix = isComment ? "comment" : "link";
        const action = kind === "remove" || kind === "spam" || kind === "approve" ? `${kind}${suffix}` : kind;
        this.changed();
        this.emit("moderated", isComment ? { action, moderator, comment: thing } : { action, moderator, post: thing });
    }
    /** The next id of a kind, in the emulator's style: `emu001`, `emu002`. */
    nextId(kind) {
        const next = (this.#ids.get(kind) ?? 0) + 1;
        this.#ids.set(kind, next);
        return `emu${next.toString(36).padStart(3, "0")}`;
    }
    /** Sets, changes or clears a post's flair. Moderators' doing, so it's in the moderation log too. */
    setPostFlair(post, flair, by) {
        post.flair = flair;
        this.changed();
        this.emit("post:flaired", post, by);
        // Flair on one's own post isn't moderation, and Reddit sends no word of it as such.
        if (by.id !== post.authorId)
            this.emit("moderated", { action: "editflair", moderator: by, post });
    }
    /** Sets, changes or clears a user's flair in the subreddit. */
    setUserFlair(user, flair, by) {
        if (flair)
            this.userFlair.set(user.id, flair);
        else
            this.userFlair.delete(user.id);
        this.changed();
        this.emit("moderated", { action: "editflair", moderator: by, user });
    }
    /** How a user stands on one of the moderators' lists, if they're on it. A ban that has run out isn't one. */
    standing(kind, user) {
        const found = user && this.standings.get(kind)?.get(user.id);
        if (found?.until !== undefined && Date.now() >= found.until) {
            this.standings.get(kind)?.delete(user.id);
            return undefined;
        }
        return found;
    }
    /** Puts a user on one of the moderators' lists, or takes them off it, and logs it. */
    setStanding(kind, user, on, by, details = {}) {
        const names = {
            banned: ["banuser", "unbanuser"],
            muted: ["muteuser", "unmuteuser"],
            contributor: ["addcontributor", "removecontributor"],
            wikicontributor: ["wikicontributor", "removewikicontributor"],
            wikibanned: ["wikibanned", "wikiunbanned"],
            moderator_invite: ["invitemoderator", "uninvitemoderator"],
            moderator: ["addmoderator", "removemoderator"],
        };
        if (kind === "moderator")
            user.moderator = on;
        else {
            if (!this.standings.has(kind))
                this.standings.set(kind, new Map());
            if (on)
                this.standings.get(kind).set(user.id, { at: Date.now(), note: details.note, reason: details.reason, until: details.until, permissions: details.permissions });
            else
                this.standings.get(kind).delete(user.id);
        }
        this.changed();
        this.emit("moderated", { action: names[kind][on ? 0 : 1], moderator: by, user, details: details.reason ?? details.note });
    }
    /** This subreddit's wiki. */
    get wiki() {
        return this.wikiOf(this.subreddit.name);
    }
    /** A subreddit's wiki, by the subreddit's name, however it's capitalised. */
    wikiOf(subreddit) {
        const name = subreddit.toLowerCase();
        let wiki = this.wikis.get(name);
        if (!wiki)
            this.wikis.set(name, (wiki = new Map()));
        return wiki;
    }
    /** Whether a subreddit, by its name, is the one the app is installed on. */
    isHome(subreddit) {
        return subreddit.toLowerCase() === this.subreddit.name.toLowerCase();
    }
    // The rest of Reddit: the other subreddits there are, which an app reads from this one and can't post in
    /** A subreddit on the same Reddit, this one included, by its name however it's capitalised. */
    place(subreddit) {
        return this.#places.get(subreddit.toLowerCase());
    }
    /** Every subreddit there is on the same Reddit. */
    places() {
        return [...this.#places.values()];
    }
    /** A subreddit on the same Reddit by its `t5_` id. */
    placeById(id) {
        return [...this.#places.values()].find((place) => place.subreddit.id === id);
    }
    /** A post or a comment by its id, on whichever subreddit it is, and which that is. This one is looked in first. */
    anywhere(id) {
        if (!id)
            return undefined;
        const look = (place) => (id.startsWith("t1_") ? place.comment(id) : place.post(id));
        for (const place of new Set([this, ...this.#places.values()])) {
            const found = look(place);
            if (found)
                return { place, found };
        }
        return undefined;
    }
    /**
     * Writes a wiki page, making it if need be. Every write that changes it is a revision: writing a page what it
     * already holds leaves it as it was, with the revision it had, which is what Reddit was seen to do. In this
     * subreddit's wiki a revision goes in the moderation log, as something its moderators did. In another's it's
     * that subreddit's business.
     */
    editWiki(key, name, content, reason, by, subreddit = this.subreddit.name) {
        const wiki = this.wikiOf(subreddit);
        let page = wiki.get(key);
        if (!page)
            wiki.set(key, (page = { name, revisions: [], listed: true, permLevel: 0, editors: new Set() }));
        if (page.revisions.at(-1)?.content === content)
            return page;
        page.revisions.push({ id: randomUUID(), at: Date.now(), authorId: by.id, content, reason });
        this.changed("wiki");
        if (this.isHome(subreddit))
            this.emit("moderated", { action: "wikirevise", moderator: by, details: `Page ${name} edited` });
        return page;
    }
    /** Sends a private message. Nobody is told; it's in the recipient's inbox, and the activity log. */
    sendMessage(input) {
        const message = { id: `t4_${this.nextId("message")}`, from: input.from, fromId: input.fromId, to: input.to, subject: input.subject, body: input.body, at: Date.now(), read: false };
        this.messages.push(message);
        this.record("reddit", `${input.from.startsWith("r/") ? input.from : `u/${input.from}`} messaged u/${input.to}: ${input.subject}`, input.body);
        return message;
    }
    /** Holds a post or comment back as AutoModerator would: removed, and waiting for a moderator. */
    filter(thing, reason) {
        thing.removed = true;
        thing.filtered = true;
        this.changed();
        if ("postId" in thing)
            this.emit("comment:filtered", thing, reason);
        else
            this.emit("post:filtered", thing, reason);
    }
    commentsOf(postId) {
        return [...this.comments.values()].filter((comment) => comment.postId === postId && !comment.deleted);
    }
    // Highlights
    /**
     * The posts that are highlighted now, which are the stickied ones. One whose time has run out, or that's gone,
     * isn't any more, and stops being stickied here.
     */
    highlighted() {
        const still = this.highlights.filter((one) => (one.expiresAt === undefined || one.expiresAt * 1000 > Date.now()) && this.posts.get(one.postId) && !this.posts.get(one.postId).deleted);
        if (still.length !== this.highlights.length) {
            for (const one of this.highlights)
                if (!still.includes(one) && this.posts.get(one.postId))
                    this.posts.get(one.postId).stickied = false;
            this.highlights.splice(0, this.highlights.length, ...still);
        }
        return still;
    }
    // Rules
    /** A rule by its name, which is how Reddit knows one. */
    rule(shortName) {
        return this.rules.find((rule) => rule.shortName === shortName);
    }
    /**
     * Holds a post or a comment for moderators to look at, as an app does with `filter`: it's in the queue, and
     * taken down meanwhile unless it's to be kept up. Nobody is told, as far as was seen.
     */
    hold(thing, by, keep = false) {
        thing.filtered = true;
        thing.approved = false;
        if (!keep) {
            thing.removed = true;
            thing.removedById = by.id;
            thing.spam = false;
        }
        this.changed();
    }
    // Media
    addMedia(item) {
        // Shaped like Reddit's own media ids, so an app that checks what an upload gave back is satisfied.
        const stored = { ...item, at: Date.now(), id: `emu${(++this.#seq.media).toString(36).padStart(10, "0")}` };
        this.media.set(stored.id, stored);
        this.changed("media");
        return stored;
    }
}
