import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { whenOf } from "./clock.js";
import { clearRuns, didThis, newRuns, runNow } from "./runs.js";
const PROFILE_KEYS = ["linkKarma", "commentKarma", "displayName", "about", "nsfw", "socialLinks", "verifiedEmail", "premium", "admin", "suspended", "shadowbanned", "deleted"];
/**
 * The removal reason Reddit offers every subreddit's moderators beside their own, whether the subreddit has any or
 * not. It isn't one of the subreddit's: the app doesn't find it with `getSubredditRemovalReasons`.
 */
export const PLATFORM_RULES = { id: "breaking-platform-rules", title: "Breaking platform rules", message: "" };
/**
 * How a subreddit is set up, by the names Reddit's API has for each part, as one that nobody had changed much was
 * found: a private one, which is why posting is kept to those approved and video isn't taken.
 */
export const SUBREDDIT_SETTINGS = {
    acceptFollowers: true,
    allOriginalContent: false,
    allowChatPostCreation: false,
    allowDiscovery: true,
    allowGalleries: true,
    allowImages: true,
    allowPolls: true,
    allowPredictionContributors: false,
    allowPredictions: false,
    allowPredictionsTournament: false,
    allowTalks: false,
    allowVideogifs: true,
    allowVideos: false,
    isChatPostFeatureEnabled: false,
    collectionsEnabled: false,
    isCrosspostableSubreddit: true,
    emojisEnabled: false,
    eventPostsEnabled: false,
    linkFlairEnabled: false,
    originalContentTagEnabled: false,
    restrictCommenting: false,
    restrictPosting: true,
    shouldArchivePosts: false,
    spoilersEnabled: true,
    wikiEnabled: true,
    submissionType: "any",
    allowedMediaInComments: ["giphy", "static", "animated", "expression", "video"],
    userFlairEnabledInSr: true,
    canAssignUserFlair: false,
    canAssignLinkFlair: false,
};
/** A modmail conversation's state, as Reddit numbers it. */
export const MODMAIL_STATE = { new: 0, inprogress: 1, archived: 2 };
const LOG_KEPT = 2000;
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
    .replace(/^_+|_+$/g, "")}`;
/** The version an app is in a Reddit that started empty. */
export const FIRST_VERSION = "0.0.0-emu";
export const newReddit = () => ({ seq: { post: 0, comment: 0, media: 0, log: 0 }, ids: new Map(), log: [], runs: newRuns(), wikis: new Map(), places: new Map(), version: FIRST_VERSION });
/** What subreddits share, as it's held: everything but which subreddits there are, which is what holds it. */
export const redditState = (reddit) => ({ seq: reddit.seq, ids: reddit.ids, log: reddit.log, runs: reddit.runs, wikis: reddit.wikis, version: reddit.version });
/** Empties what subreddits share, and then each of them, in the order they were made, which is the order they're dressed in. */
export function resetReddit(reddit) {
    reddit.log.length = 0;
    clearRuns(reddit.runs);
    reddit.wikis.clear();
    reddit.ids.clear();
    Object.assign(reddit.seq, { post: 0, comment: 0, media: 0, log: 0 });
    reddit.version = FIRST_VERSION;
    for (const world of reddit.places.values())
        world.empty();
}
/** Makes `reddit` hold a copy of what `redditState` gave, made by whoever copied it. */
export const loadReddit = (reddit, state) => {
    for (const [key, value] of Object.entries(state))
        reddit[key] = fillInto(reddit[key], value);
};
/**
 * Makes `target` hold what `value` does, and gives back what the field should be: `target` itself where it's a Map,
 * a Set, a list or an object, which others may hold on to, and `value` where it's a number, a string or nothing.
 */
export function fillInto(target, value) {
    if (target instanceof Map) {
        target.clear();
        for (const [key, item] of value)
            target.set(key, item);
    }
    else if (target instanceof Set) {
        target.clear();
        for (const item of value)
            target.add(item);
    }
    else if (Array.isArray(target)) {
        target.length = 0;
        for (const item of value)
            target.push(item);
    }
    else if (target && typeof target === "object" && value && typeof value === "object") {
        for (const key of Object.keys(target))
            delete target[key];
        Object.assign(target, value);
    }
    else
        return value;
    return target;
}
/** EventEmitter's own fields, what a world is made as, and what it shares with other subreddits through its `Reddit`. */
const NOT_STATE = new Set(["_events", "_eventsCount", "_maxListeners", "appName", "appVersion", "app", "log", "runs", "wikis"]);
/** Where Reddit keeps a subreddit's pictures. */
export const STYLES_HOST = "styles.redditmedia.com";
/** AutoModerator's account, as Reddit has it. Made in 2012; the record keeps only that it's a date. */
export const AUTOMODERATOR = { name: "AutoModerator", id: "t2_6l4z3", createdAt: Date.UTC(2012, 0, 5), linkKarma: 1_000, commentKarma: 1_000_000 };
/** Reddit's state, as much of it as a Devvit app can see or change: one subreddit, its users, posts and comments. */
export class World extends EventEmitter {
    /** Changes whenever the world is rebuilt, so pages can tell their saved state belongs to an older one. */
    runId = Date.now().toString(36);
    appName;
    /** The app's version, which every subreddit shares. */
    get appVersion() {
        return this.#reddit.version;
    }
    /** Whether the app is installed on this subreddit. Where it isn't, the subreddit is only there to be read. */
    app;
    /**
     * `type` is who Reddit lets in. A test may change it, and `reset` puts back what the subreddit was made as, and
     * how it was dressed: its title, its description, and the addresses of its icon and banner, and its colours,
     * each empty where it isn't.
     */
    subreddit;
    /** How the subreddit is set up, which `subreddit.updateSettings` changes a little of. */
    settings = structuredClone(SUBREDDIT_SETTINGS);
    users = new Map();
    posts = new Map();
    comments = new Map();
    media = new Map();
    subscribers = new Set();
    notificationOptIns = new Set();
    /** What the app sent with `notifications.enqueue`, to each, and whether they'd opted in then, which Reddit delivers only to. */
    notifications = [];
    /** The post the app has badged in Reddit's games drawer, and until when, where it has: one at a time. */
    gameBadge;
    /**
     * What the app has said of the subreddit beside its name, where it has: an emoji's name, and a few words as rich
     * text, until `expiresAt`, in milliseconds. `subreddit.setCommunityStatus` sets it.
     */
    communityStatus;
    /** The activity log: the app's, so one for every subreddit it's installed on. */
    log;
    /** The runs of the app's server, which are the app's too. */
    runs;
    /** Who's banned, muted, approved to post and so on: for each list, the users on it. */
    standings = new Map();
    removalReasons = new Map();
    /** What each moderator may do, by id, where an app has narrowed it from everything. */
    modPermissions = new Map();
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
    /** The sidebar's widgets, top to bottom. A subreddit starts with the one that shows its rules. */
    widgets = [];
    /** The subreddit's modmail, oldest first. */
    modmail = [];
    /** What's been bought from the app here, oldest first. */
    orders = [];
    flairTemplates = new Map();
    /** When the app last commented on each post or comment, by its id, for Reddit's limit on how often it may. */
    appCommented = new Map();
    /** Each user's flair in the subreddit. */
    userFlair = new Map();
    /** Every private message sent, oldest first. */
    messages = [];
    /**
     * Who has voted on what, and which way: 1 up, -1 down, 0 a vote taken back, by the post's or comment's id and the
     * voter's, as `<thing> <user>`. Its author has upvoted it unless this says otherwise.
     */
    votes = new Map();
    /** Every message the app has sent with `realtime.send`, oldest first, for a test to look at. */
    realtime = [];
    #reddit;
    #seq;
    #ids;
    #changeQueued = false;
    #changes = new Set();
    #type;
    #places;
    #look;
    constructor(options) {
        super();
        const reddit = options.reddit ?? newReddit();
        this.#reddit = reddit;
        this.log = reddit.log;
        this.runs = reddit.runs;
        this.wikis = reddit.wikis;
        this.#seq = reddit.seq;
        this.#ids = reddit.ids;
        this.#places = reddit.places;
        // Redis, the request's context and the shell all tell subreddits apart by id, so two can't have one.
        const twin = [...reddit.places.values()].find((other) => other.subreddit.id === subredditIdFor(options.subreddit) && other.subreddit.name.toLowerCase() !== options.subreddit.toLowerCase());
        if (twin)
            throw new Error(`r/${options.subreddit} and r/${twin.subreddit.name} would be given the same id here, ${twin.subreddit.id}, since an id is made from a name's letters and digits. Name one of them otherwise.`);
        reddit.places.set(options.subreddit.toLowerCase(), this);
        this.app = options.app ?? true;
        this.appName = options.appName;
        // It was there before the app was: a month, say.
        // Private unless it's said, as the subreddit a playtest makes is.
        this.#type = options.type ?? "private";
        this.#look = options.look ?? {};
        this.subreddit = { id: subredditIdFor(options.subreddit), name: options.subreddit, createdAt: Date.now() - 30 * 86_400_000, type: this.#type, description: "", title: "", icon: "", banner: "", mobileBanner: "", baseColor: "", keyColor: "", pinnedColor: "", bannerBackgroundColor: "" };
        this.#dress();
        this.#ownAccounts();
        this.widgets.push(this.#rulesWidget());
        this.setMaxListeners(100);
        // Whatever a moderator does is in the log, whoever asks for it to be done.
        this.on("moderated", (done) => {
            this.modLog.push({ id: `ModAction_${randomUUID()}`, at: Date.now(), action: done.action, moderator: done.moderator, post: done.post, comment: done.comment, user: done.user, details: done.details });
            // Done in a run of the app's server, it's the app's doing, and part of what that run did. A moderator's
            // own is in the moderation log, where Reddit shows it.
            if (!runNow(this.runs))
                return;
            const to = done.user ? `u/${done.user.name}` : done.comment ? `a comment by u/${done.comment.authorName} (${done.comment.id})` : done.post ? `"${done.post.title}" (${done.post.id})` : `r/${this.subreddit.name}`;
            this.record("reddit", `u/${done.moderator.name} moderated ${to}: ${done.action}${done.details ? `, ${done.details}` : ""}`);
        });
    }
    #rulesWidget() {
        return { id: `widget_rules-${this.subreddit.id.slice(3)}`, kind: "subreddit-rules", shortName: "Rules", styles: { backgroundColor: "", headerColor: "" } };
    }
    /**
     * What the world holds, as it holds it: every field of its own, so one added later is in it without being listed
     * here. A copy of it is for `load`, on another world made the same way.
     */
    state() {
        // A function put on it, as the emulator puts its own `emit` to run each event in its subreddit, is how it works, not what it holds.
        return Object.fromEntries(Object.entries(this).filter(([key, value]) => !NOT_STATE.has(key) && typeof value !== "function"));
    }
    /** Makes the world hold a copy of what `state` gave, made by whoever copied it. */
    load(state) {
        const fields = this;
        for (const [key, value] of Object.entries(state))
            fields[key] = fillInto(fields[key], value);
        // A copy of a file's bytes is a Uint8Array, which has to be a Buffer again to be read as one.
        for (const item of this.media.values())
            if (item.bytes && !Buffer.isBuffer(item.bytes))
                item.bytes = Buffer.from(item.bytes);
        // A snapshot saved before Reddit's own accounts were here doesn't have them.
        this.#ownAccounts();
        this.changed();
    }
    /**
     * The accounts that are on every Reddit, whoever the config names: AutoModerator, which apps read and name, as
     * the author of a task with nobody behind it or a comment to pass over. As Reddit answered for it in the `api`
     * suite: its id, years old, with karma, and moderating nothing until a subreddit makes it a moderator.
     */
    #ownAccounts() {
        if (!this.userById(AUTOMODERATOR.id))
            this.addUser({ ...AUTOMODERATOR });
    }
    /**
     * Empties Reddit: this subreddit, every other there is on the same Reddit, and what they share. They're emptied
     * together because they're dressed together afterwards, each picture taking the next id in line. Whoever built
     * them adds the users back.
     */
    reset() {
        resetReddit(this.#reddit);
    }
    /** The next id in line for a post, past any a seed gave a post of its own. */
    #nextPostId() {
        for (;;) {
            const id = `t3_emu${(++this.#seq.post).toString(36).padStart(3, "0")}`;
            if (![...this.#places.values()].some((place) => place.posts.has(id)))
                return id;
        }
    }
    /** Empties this subreddit alone, and dresses it again. What it shares with the others is `resetReddit`'s to empty first. */
    empty() {
        this.runId = Date.now().toString(36);
        this.subreddit.type = this.#type;
        Object.assign(this.settings, structuredClone(SUBREDDIT_SETTINGS));
        for (const store of [this.users, this.posts, this.comments, this.media, this.subscribers, this.notificationOptIns, this.flairTemplates, this.userFlair, this.standings, this.removalReasons, this.votes, this.modPermissions])
            store.clear();
        this.messages.length = 0;
        this.highlights.length = 0;
        this.rules.length = 0;
        this.widgets.splice(0, this.widgets.length, this.#rulesWidget());
        this.modmail.length = 0;
        this.orders.length = 0;
        this.modNotes.length = 0;
        this.modLog.length = 0;
        this.notifications.length = 0;
        this.gameBadge = undefined;
        this.communityStatus = undefined;
        this.realtime.length = 0;
        this.#dress();
        this.#ownAccounts();
        this.changed();
    }
    /**
     * Dresses the subreddit as it was made to be, again after a reset. A picture given as a file is kept as an upload
     * is, at an address of the shape Reddit gave a subreddit's pictures, on its styles host:
     * `https://styles.redditmedia.com/<subreddit id>/styles/communityIcon_<id>.png`. The emulator answers for that
     * host, to an app's page and server and the shell alike.
     */
    #dress() {
        const look = this.#look;
        const address = (picture, field) => {
            if (!picture)
                return "";
            if (typeof picture === "string")
                return picture;
            const kept = this.addMedia({ type: "image", contentType: picture.contentType, bytes: picture.bytes, source: "subreddit" });
            const extension = { "image/jpeg": "jpg", "image/svg+xml": "svg" }[picture.contentType] ?? picture.contentType.split("/")[1] ?? "png";
            return `https://${STYLES_HOST}/${this.subreddit.id}/styles/${field}_${kept.id}.${extension}`;
        };
        Object.assign(this.subreddit, {
            title: look.title ?? "",
            description: look.description ?? "",
            icon: address(look.icon, "communityIcon"),
            banner: address(look.banner, "bannerBackgroundImage"),
            mobileBanner: address(look.mobileBanner, "mobileBannerImage"),
            baseColor: look.baseColor ?? "",
            keyColor: look.keyColor ?? "",
            pinnedColor: look.pinnedColor ?? "",
            bannerBackgroundColor: look.bannerBackgroundColor ?? "",
        });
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
    /**
     * Puts a line in the activity log. It's the doing of whichever run of the app's server is going on, if one is.
     * `answered` is the run a line is only the answer of, which is that run's and isn't counted as something it did.
     */
    record(kind, text, detail, answered) {
        const shown = detail === undefined ? undefined : typeof detail === "string" ? detail : JSON.stringify(detail, null, 2);
        const run = answered ?? runNow(this.runs);
        if (run && !answered)
            didThis(run, text);
        this.log.push({ id: ++this.#seq.log, at: Date.now(), kind, text, detail: shown, run: run?.id });
        if (answered)
            answered.answer = this.#seq.log;
        // Enough to hold what the runs that are kept did: a line or two to a run.
        if (this.log.length > LOG_KEPT)
            this.log.splice(0, this.log.length - LOG_KEPT);
        this.changed("log");
    }
    // Users
    /** A user's id as Reddit writes one, from one given with or without its `t2_`, or made from a name. */
    userId(idOrName) {
        return (idOrName.startsWith("t2_") ? idOrName : `t2_${idOrName.toLowerCase().replace(/[^a-z0-9_]/g, "")}`);
    }
    addUser(input) {
        let id = this.userId(input.id ?? input.name);
        // An id is made of a name's letters, digits and underscores, so two names Reddit tells apart, `some-user` and
        // `someuser`, would come to one. The second is given the next that's free.
        const named = (other) => !other || input.id !== undefined || other.name.toLowerCase() === input.name.toLowerCase();
        for (let twin = 2; !named(this.users.get(id)); twin++)
            id = `${this.userId(input.name)}_${twin}`;
        // A name is one account, whatever id it was first given: AutoModerator's, say, which is no id made from a name.
        const existing = this.users.get(id) ?? (input.id === undefined ? this.userByName(input.name) : undefined);
        if (existing) {
            if (input.listed && !existing.listed) {
                // Listed now, so it comes after whoever was listed before it, as the first named is who the shell views as.
                existing.listed = true;
                this.users.delete(existing.id);
                this.users.set(existing.id, existing);
            }
            if (input.moderator !== undefined)
                existing.moderator = input.moderator;
            return existing;
        }
        const user = {
            id,
            name: input.name,
            moderator: input.moderator ?? false,
            snoovatar: input.snoovatar,
            createdAt: input.createdAt === undefined ? Date.now() - 400 * 86_400_000 : whenOf(input.createdAt, `u/${input.name}'s createdAt`),
            loid: `emu${id.slice(3)}loid`,
            app: input.app ?? false,
            listed: input.listed ?? false,
        };
        const profile = Object.fromEntries(PROFILE_KEYS.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
        // An app's account has a profile with the app's title on it, which is what its `displayName` reads. Here that's its name.
        if (input.app)
            profile.displayName ??= input.name;
        if (Object.keys(profile).length)
            user.profile = profile;
        this.users.set(id, user);
        if (user.listed)
            this.changed();
        return user;
    }
    /**
     * Changes what someone's profile says, as Reddit would answer from then on. A field given as `undefined` goes back
     * to what an account nobody dressed up has. Fields not given are left as they are.
     */
    updateUser(user, changes) {
        if (changes.createdAt !== undefined)
            user.createdAt = +changes.createdAt;
        const profile = { ...user.profile };
        for (const key of PROFILE_KEYS) {
            if (!(key in changes))
                continue;
            if (changes[key] === undefined)
                delete profile[key];
            else
                profile[key] = changes[key];
        }
        if (Object.keys(profile).length)
            user.profile = profile;
        else
            delete user.profile;
        this.changed();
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
    createPost(input, making = {}) {
        const { author, ...rest } = input;
        if (rest.id && this.posts.has(rest.id))
            throw new Error(`There's already a post with the id ${rest.id}`);
        const post = {
            id: rest.id ?? this.#nextPostId(),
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
            ...rest,
        };
        this.posts.set(post.id, post);
        this.changed();
        if (!making.quietly)
            this.emit("post:created", post);
        return post;
    }
    post(id) {
        if (!id)
            return undefined;
        return this.posts.get((id.startsWith("t3_") ? id : `t3_${id}`));
    }
    /** A post by its id, with or without `t3_`. */
    findPost(id) {
        return id ? this.post(id) : undefined;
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
    createComment(input, making = {}) {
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
            score: input.score ?? 1,
            reports: [],
            approved: false,
            spam: false,
            edited: input.edited ?? false,
            filtered: false,
            removalReason: undefined,
        };
        this.comments.set(comment.id, comment);
        this.changed();
        if (!making.quietly)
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
    /**
     * Reports something. A moderator's report, which is what the app's own is, is said apart from everybody else's,
     * and a second from the same moderator adds nothing: on Reddit the app reported a post twice and it read back
     * with one report, the first reason, among the moderators'. Whether somebody else's second counts wasn't asked.
     */
    report(thing, reason, by) {
        if (by?.moderator) {
            const made = (thing.modReports ??= []);
            if (!made.some((one) => one.by === by.name))
                made.push({ reason, by: by.name });
        }
        else
            thing.reports.push(reason);
        this.changed();
        if ("postId" in thing)
            this.emit("comment:reported", thing, reason);
        else
            this.emit("post:reported", thing, reason);
    }
    /**
     * Votes on a post or a comment as somebody: up, down, or with 0 taking their vote back. The score moves by the
     * difference, as Reddit's does. Nothing is sent to the app: Reddit has no trigger for a vote.
     */
    vote(thing, user, direction) {
        const was = this.voteOf(thing, user.id);
        if (was === direction)
            return;
        this.votes.set(`${thing.id} ${user.id}`, direction);
        thing.score += direction - was;
        this.changed();
    }
    /** How somebody has voted on something. Its author upvoted it from the start, which is the score of 1 it's made with. */
    voteOf(thing, userId) {
        return this.votes.get(`${thing.id} ${userId}`) ?? (userId === thing.authorId ? 1 : 0);
    }
    /** How many reports there are of something: everybody's and the moderators'. */
    reportCount(thing) {
        return thing.reports.length + (thing.modReports?.length ?? 0);
    }
    /** Whether something is waiting on a moderator: held back by AutoModerator, or reported and not yet dealt with. */
    inModQueue(thing) {
        return this.inQueue("modqueue", thing);
    }
    /**
     * Whether something is in one of the mod queues, as Reddit has them and `getModQueue` and the rest read them:
     * waiting on a moderator, reported, removed, edited, or a post nobody has approved or removed. Deleted things are
     * in none of them.
     */
    inQueue(queue, thing) {
        if (thing.deleted)
            return false;
        const reported = this.reportCount(thing) > 0 && !thing.approved && !thing.removed;
        if (queue === "modqueue")
            return thing.filtered || reported;
        if (queue === "reports")
            return reported;
        if (queue === "spam")
            return thing.removed;
        if (queue === "edited")
            return thing.edited && !thing.removed;
        return !("postId" in thing) && !thing.approved && !thing.removed;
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
            thing.removedAt = Date.now();
            thing.spam = kind === "spam";
            thing.approved = false;
            thing.approvedAt = undefined;
            thing.approvedById = undefined;
            thing.filtered = false;
        }
        else if (kind === "approve") {
            thing.removed = false;
            thing.removedById = undefined;
            thing.removedAt = undefined;
            thing.approved = true;
            thing.approvedAt = Date.now();
            thing.approvedById = moderator.id;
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
    /** Makes a flair template, with its own id if it's given one. */
    addFlairTemplate(input) {
        const template = {
            id: input.id || randomUUID(),
            type: input.type === "user" ? "USER_FLAIR" : "LINK_FLAIR",
            text: input.text,
            textColor: input.textColor || "dark",
            backgroundColor: input.backgroundColor || "transparent",
            allowableContent: input.allowableContent || "all",
            modOnly: !!input.modOnly,
            maxEmojis: input.maxEmojis ?? 10,
            textEditable: !!input.textEditable,
        };
        this.flairTemplates.set(template.id, template);
        this.changed();
        return template;
    }
    /**
     * A flair from one of the subreddit's templates, or spelled out, or with nothing given, none. A template the
     * subreddit doesn't have is refused. That wasn't asked of Reddit, but a template id is a subreddit's own: one an
     * app names in its code is one somebody made there, and here it has to be made too.
     */
    flairFrom(templateId, given = {}) {
        const template = templateId ? this.flairTemplates.get(templateId) : undefined;
        if (templateId && !template)
            throw new Error(`devvit-emu: r/${this.subreddit.name} has no flair template ${templateId}. If it's one the subreddit has on Reddit, make it here too: emu.createFlairTemplate({ id: "${templateId}", text: "…" }) in the seed.`);
        const text = given.text || template?.text || "";
        if (!text && !given.cssClass && !template)
            return undefined;
        return { text, cssClass: given.cssClass || "", templateId: template?.id ?? "", backgroundColor: given.backgroundColor || template?.backgroundColor || "", textColor: given.textColor || template?.textColor || "dark" };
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
    /**
     * A user's flair as somebody gives it with only its text and CSS class: the colours it had are kept, and with
     * neither, it's taken away.
     */
    flairGiven(user, given) {
        const text = String(given?.text ?? "").trim();
        const cssClass = String(given?.cssClass ?? "").trim();
        if (!text && !cssClass)
            return undefined;
        return { templateId: "", backgroundColor: "transparent", textColor: "dark", ...this.userFlair.get(user.id), text, cssClass };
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
    // The rest of Reddit: the other subreddits there are, which an app reads much of from this one and can't post in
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
        const message = { id: `t4_${this.nextId("message")}`, from: input.from, fromId: input.fromId, to: input.to, subject: input.subject, body: input.body, at: Date.now(), read: false, ...(input.conversationId ? { conversationId: input.conversationId } : {}) };
        this.messages.push(message);
        this.record("reddit", `${input.from.startsWith("r/") ? input.from : `u/${input.from}`} messaged u/${input.to}: ${input.subject}`, input.body);
        return message;
    }
    // Modmail, as a person writes it. What the app writes is the modmail plugin's.
    /** Somebody who isn't a moderator writes to the subreddit's moderators, which starts a conversation with them. */
    writeToModerators(user, subject, body) {
        const now = Date.now();
        const id = this.nextId("modmail");
        const message = { id: this.nextId("modmail"), authorId: user.id, body, at: now, internal: false, as: "participant_user", hidden: false };
        const conversation = { id, subject, type: "sr_user", auto: false, participantId: user.id, messages: [message], actions: [], state: MODMAIL_STATE.new, highlighted: false, unreadSince: now, updatedAt: now, lastUserAt: now, lastModAt: undefined };
        this.modmail.push(conversation);
        this.record("info", `u/${user.name} wrote to the moderators: ${subject}`, body);
        this.changed();
        this.emit("modmail", conversation, message);
        return conversation;
    }
    /**
     * Writes in a conversation: as whoever it's with, or as a moderator, who can write a note only moderators see. A
     * moderator's answer reaches whoever it's with as a message from the subreddit, as the app's does. What Reddit does
     * to an archived conversation that's answered wasn't asked: here it's back in progress.
     */
    answerModmail(conversation, by, body, internal = false) {
        const now = Date.now();
        const theirs = conversation.participantId === by.id;
        // Among the moderators, everything is for moderators only.
        const note = !theirs && (conversation.type === "internal" || internal);
        const message = { id: this.nextId("modmail"), authorId: by.id, body, at: now, internal: note, as: theirs ? "participant_user" : "moderator", hidden: false };
        conversation.messages.push(message);
        conversation.updatedAt = now;
        if (theirs) {
            conversation.lastUserAt = conversation.unreadSince = now;
            if (conversation.state === MODMAIL_STATE.archived)
                conversation.state = MODMAIL_STATE.inprogress;
        }
        else {
            conversation.lastModAt = now;
            if (conversation.state === MODMAIL_STATE.new && conversation.type !== "internal")
                conversation.state = MODMAIL_STATE.inprogress;
            const to = this.userById(conversation.participantId);
            if (to && !note)
                this.sendMessage({ from: `r/${this.subreddit.name}`, to: to.name, subject: `re: ${conversation.subject}`, body, conversationId: conversation.id });
        }
        this.record("info", `u/${by.name} ${note ? "wrote a moderators' note" : "answered"} in modmail: ${conversation.subject}`, body);
        this.changed();
        this.emit("modmail", conversation, message);
        return message;
    }
    /**
     * The moderators write to somebody, as one does from Mod Mail or with a removal reason: a conversation with them,
     * which they find in their inbox. `hidden` is sent as the subreddit, with nobody's name on it.
     */
    writeAsModerators(by, to, subject, body, hidden) {
        const now = Date.now();
        const message = { id: this.nextId("modmail"), authorId: by.id, body, at: now, internal: false, as: "moderator", hidden };
        const conversation = { id: this.nextId("modmail"), subject, type: "sr_user", auto: false, participantId: to.id, messages: [message], actions: [], state: MODMAIL_STATE.inprogress, highlighted: false, unreadSince: undefined, updatedAt: now, lastUserAt: undefined, lastModAt: now };
        this.modmail.push(conversation);
        this.sendMessage({ from: `r/${this.subreddit.name}`, to: to.name, subject, body, conversationId: conversation.id });
        this.changed();
        return conversation;
    }
    /**
     * The account a subreddit's moderators speak for the subreddit as, which Reddit names for it: a removal reason
     * sent as the Mod Team is said by it.
     */
    get modTeam() {
        const name = `${this.subreddit.name}-ModTeam`;
        return this.userByName(name) ?? this.addUser({ name, moderator: true });
    }
    /**
     * Says why something was removed: the reason goes on it, and a note about it on its author, as the SDK's
     * `addRemovalNote` and a moderator's "Add removal reason" both do.
     */
    /** One of the subreddit's removal reasons by its id, or Reddit's own, which every subreddit has. */
    removalReasonNamed(id) {
        return this.removalReasons.get(id) ?? (id === PLATFORM_RULES.id ? PLATFORM_RULES : undefined);
    }
    giveRemovalReason(thing, reasonId, note, by) {
        if (reasonId && !this.removalReasonNamed(reasonId))
            throw new Error(`devvit-emu: r/${this.subreddit.name} has no removal reason ${reasonId}`);
        thing.removalReason = reasonId || undefined;
        const author = this.userById(thing.authorId);
        if (author)
            this.addModNote({ type: "REMOVAL", user: author, note, redditId: thing.id, by });
        this.record("reddit", `u/${by.name} gave a removal reason for ${"kind" in thing ? `"${thing.title}"` : thing.id}: ${(reasonId && this.removalReasonNamed(reasonId)?.title) || "none"}`, note || undefined);
        this.changed();
    }
    /** Keeps a note about somebody, as moderators do: what `getModNotes` reads. `NOTE` is one written by hand. */
    addModNote(input) {
        const note = { id: `ModNote_${randomUUID()}`, at: Date.now(), type: input.type, userId: input.user.id, operatorId: input.by.id, note: input.note, label: input.label, redditId: input.redditId };
        this.modNotes.push(note);
        this.changed();
        return note;
    }
    /**
     * Files a conversation away in the archive, as a moderator does, or takes it out, back in progress. The
     * moderators' own aren't archived: Reddit refused the app that.
     */
    archiveModmail(conversation, archived, by) {
        if (conversation.type === "internal")
            throw new Error("The moderators' own conversations aren't archived, as Reddit refused the app");
        conversation.state = archived ? MODMAIL_STATE.archived : MODMAIL_STATE.inprogress;
        conversation.actions.push({ id: this.nextId("modmail"), at: Date.now(), type: archived ? 2 : 3, authorId: by.id });
        conversation.updatedAt = Date.now();
        this.changed();
    }
    /** Holds a post or comment back as AutoModerator would: removed, and waiting for a moderator. */
    filter(thing, reason) {
        thing.removed = true;
        thing.removedAt = Date.now();
        thing.filtered = true;
        thing.heldFor = reason;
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
    /** The subreddit's community status, while it lasts. */
    statusNow() {
        const status = this.communityStatus;
        return status && (status.expiresAt === undefined || status.expiresAt > Date.now()) ? status : undefined;
    }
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
        thing.approvedAt = undefined;
        thing.approvedById = undefined;
        if (!keep) {
            thing.removed = true;
            thing.removedById = by.id;
            thing.removedAt = Date.now();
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
