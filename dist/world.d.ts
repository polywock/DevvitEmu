import { EventEmitter } from "node:events";
export type T1 = `t1_${string}`;
export type T2 = `t2_${string}`;
export type T3 = `t3_${string}`;
export type T5 = `t5_${string}`;
export type JsonObject = {
    [key: string]: unknown;
};
export type User = {
    id: T2;
    name: string;
    moderator: boolean;
    snoovatar: string | undefined;
    createdAt: number;
    /** The logged-out id Reddit gives every visitor. */
    loid: string;
    /** The app's own account, which posts and comments made with `runAs: "APP"` belong to. */
    app: boolean;
    /** Offered in the shell's "viewing as" list. Users that only a seed script acts as are not. */
    listed: boolean;
};
export type PostStyles = {
    height?: number;
    heightPixels?: number;
    backgroundColor?: string;
    backgroundColorDark?: string;
    shareImageUrl?: string;
    renderStyle?: number;
};
export type Post = {
    id: T3;
    title: string;
    authorId: T2;
    authorName: string;
    createdAt: number;
    kind: "custom" | "self" | "link";
    /** A text post's body, or a custom post's text fallback. */
    body: string;
    /** What it was written as, where that was rich text and not Markdown: the document Devvit's builder made. */
    richtext?: unknown;
    /** Whether the app's account has hidden it from its own listings. */
    hidden?: boolean;
    /** Whether reports of it are passed over, which a moderator can ask for. */
    ignoreReports?: boolean;
    /** A link post's target. */
    link: string | undefined;
    postData: JsonObject | undefined;
    /** Which `devvit.json` `post.entrypoints` entry the post opens inline. */
    entry: string;
    styles: PostStyles | undefined;
    nsfw: boolean;
    spoiler: boolean;
    locked: boolean;
    archived: boolean;
    stickied: boolean;
    approved: boolean;
    removed: boolean;
    /** Who removed it, when someone has. */
    removedById?: T2 | undefined;
    spam: boolean;
    deleted: boolean;
    distinguished: string;
    score: number;
    /** The reason given with each report made of it. */
    reports: string[];
    flair: Flair | undefined;
    /** Whether its text has been changed since it was posted. */
    edited: boolean;
    /** Whether AutoModerator is holding it back for a moderator to look at. */
    filtered: boolean;
    /** The removal reason a moderator attached, by its id. */
    removalReason: string | undefined;
    /** The subreddit it was posted in. The shell has one; a test may act in several. */
    subredditName: string;
    subredditId: T5;
    /** A name a seed gave the post, shown in the feed and usable as `/?post=<label>`. */
    label: string | undefined;
};
export type Comment = {
    id: T1;
    postId: T3;
    parentId: T1 | T3;
    authorId: T2;
    authorName: string;
    body: string;
    /** What it was written as, where that was rich text and not Markdown: the document Devvit's builder made. */
    richtext?: unknown;
    /** Whether reports of it are passed over, which a moderator can ask for. */
    ignoreReports?: boolean;
    createdAt: number;
    distinguished: string;
    stickied: boolean;
    locked: boolean;
    removed: boolean;
    /** Who removed it, when someone has. */
    removedById?: T2 | undefined;
    deleted: boolean;
    score: number;
    /** The reason given with each report made of it. */
    reports: string[];
    approved: boolean;
    spam: boolean;
    edited: boolean;
    filtered: boolean;
    removalReason: string | undefined;
};
/** How a user stands with the subreddit, beyond being a member: each is a list moderators keep. */
export type Standing = "banned" | "muted" | "contributor" | "wikicontributor" | "wikibanned" | "moderator_invite";
export type StandingDetails = {
    at: number;
    note: string | undefined;
    reason: string | undefined;
    until: number | undefined;
    permissions: string[] | undefined;
};
/** A line of the moderation log. */
export type LoggedAction = {
    id: string;
    at: number;
    action: string;
    moderator: User;
    post: Post | undefined;
    comment: Comment | undefined;
    user: User | undefined;
    details: string | undefined;
};
/** A note moderators keep about a user. `type` is `NOTE` for one written by hand, and `REMOVAL` for one left with a removal. */
export type ModNote = {
    id: string;
    at: number;
    type: string;
    userId: T2;
    operatorId: T2;
    note: string;
    label: string | undefined;
    redditId: string | undefined;
};
export type RemovalReason = {
    id: string;
    title: string;
    message: string;
};
/** A page of the subreddit's wiki, with every version it has had, oldest first. */
export type WikiPage = {
    name: string;
    revisions: {
        id: string;
        at: number;
        authorId: T2;
        content: string;
        reason: string;
    }[];
    listed: boolean;
    permLevel: number;
    editors: Set<T2>;
};
/** Something a moderator did, as the moderation log would record it. `action` is the log's own name for it. */
export type Moderation = {
    action: string;
    moderator: User;
    post?: Post | undefined;
    comment?: Comment | undefined;
    user?: User | undefined;
    details?: string | undefined;
};
/** The flair on a post, or a user's in the subreddit. */
export type Flair = {
    text: string;
    cssClass: string;
    templateId: string;
    backgroundColor: string;
    textColor: string;
};
/** A flair moderators have set up for posts (`LINK_FLAIR`) or users (`USER_FLAIR`) to be given. */
export type FlairTemplate = {
    id: string;
    type: "USER_FLAIR" | "LINK_FLAIR";
    text: string;
    textColor: string;
    backgroundColor: string;
    allowableContent: string;
    modOnly: boolean;
    maxEmojis: number;
    textEditable: boolean;
};
/** A private message. `from` is a username, or `r/` and a subreddit when the app sent it as the subreddit. */
export type Message = {
    id: `t4_${string}`;
    from: string;
    fromId: T2 | undefined;
    to: string;
    subject: string;
    body: string;
    at: number;
    read: boolean;
};
/** One of a subreddit's rules, as moderators write them. `kind` is what it's about: everything, posts or comments. */
export type Rule = {
    shortName: string;
    description: string;
    kind: "all" | "link" | "comment";
    violationReason: string;
    createdAt: number;
};
export type MediaItem = {
    id: string;
    type: string;
    contentType: string;
    bytes: Buffer | undefined;
    source: string;
    at: number;
};
export type LogKind = "toast" | "navigate" | "notification" | "trigger" | "task" | "menu" | "form" | "reddit" | "realtime" | "error" | "info";
export type LogEntry = {
    id: number;
    at: number;
    kind: LogKind;
    text: string;
    detail: string | undefined;
};
/** A post to make. `id` is for a test that needs a particular one; left out, the post gets the next id in line. */
export type NewPost = Partial<Omit<Post, "authorId" | "authorName">> & {
    title: string;
    author: User;
};
export type NewComment = {
    postId?: T3;
    parentId: T1 | T3;
    author: User;
    body: string;
    richtext?: unknown;
    createdAt?: number;
};
/**
 * What the shell shows, by what it has to ask for again when it changes: Reddit's own state, the activity log, what
 * the app keeps in Redis, what it keeps in blob storage, and the wikis.
 */
export type Changed = "state" | "log" | "redis" | "blob" | "wiki" | "media";
export type WorldEvents = {
    /** Something the shell shows changed, and which of what it shows. */
    change: [Changed[]];
    "post:created": [Post];
    "post:deleted": [Post];
    "comment:created": [Comment];
    "comment:deleted": [Comment];
    /** A post's or comment's text was edited. */
    "post:edited": [Post];
    "comment:edited": [Comment];
    /** A post was marked or unmarked as NSFW or a spoiler, and by whom. */
    "post:marked": [Post, "nsfw" | "spoiler", User];
    "post:reported": [Post, string];
    "comment:reported": [Comment, string];
    /** A moderator, which the app is, did something that goes in the moderation log. */
    moderated: [Moderation];
    /** The app sent a realtime message: the channel, and what Devvit wraps the message in. */
    realtime: [string, unknown];
    /** A post's flair was set, changed or cleared, and by whom. */
    "post:flaired": [Post, User];
    /** AutoModerator held a post or comment back, and why. */
    "post:filtered": [Post, string];
    "comment:filtered": [Comment, string];
};
/** A stand-in id for a subreddit, made from its name, so the same name always gets the same id. */
export declare const subredditIdFor: (name: string) => T5;
/**
 * What every subreddit has in common, where there's more than one: Reddit gives each post and comment an id no
 * other has, an app has one activity log however many subreddits it's installed on, and any subreddit's wiki can be
 * read from any other. Worlds made with the same one of these share all of that. A world made with none has its own.
 */
export type Reddit = {
    seq: {
        post: number;
        comment: number;
        media: number;
        log: number;
    };
    ids: Map<string, number>;
    log: LogEntry[];
    wikis: Map<string, Map<string, WikiPage>>;
    /** Every subreddit there is on it, by its name in small letters: the app can read any of them from any other. */
    places: Map<string, World>;
};
export declare const newReddit: () => Reddit;
/** Who a subreddit lets in, as Reddit names it in `subreddit.type`. */
export type SubredditType = "public" | "private" | "restricted" | "archived" | "employees_only" | "gold_only" | "gold_restricted" | "user";
/** Reddit's state, as much of it as a Devvit app can see or change: one subreddit, its users, posts and comments. */
export declare class World extends EventEmitter<WorldEvents> {
    #private;
    /** Changes whenever the world is rebuilt, so pages can tell their saved state belongs to an older one. */
    runId: string;
    readonly appName: string;
    readonly appVersion = "0.0.0-emu";
    /** Whether the app is installed on this subreddit. Where it isn't, the subreddit is only there to be read. */
    readonly app: boolean;
    /** `type` is who Reddit lets in. A test may change it, and `reset` puts back what the subreddit was made as. */
    readonly subreddit: {
        id: T5;
        name: string;
        createdAt: number;
        type: SubredditType;
    };
    readonly users: Map<`t2_${string}`, User>;
    readonly posts: Map<`t3_${string}`, Post>;
    readonly comments: Map<`t1_${string}`, Comment>;
    readonly media: Map<string, MediaItem>;
    readonly subscribers: Set<`t2_${string}`>;
    readonly notificationOptIns: Set<`t2_${string}`>;
    readonly notifications: {
        at: number;
        title: string;
        body: string;
        userId: string;
        link: string | undefined;
    }[];
    /** The activity log: the app's, so one for every subreddit it's installed on. */
    readonly log: LogEntry[];
    /** Who's banned, muted, approved to post and so on: for each list, the users on it. */
    readonly standings: Map<Standing, Map<`t2_${string}`, StandingDetails>>;
    readonly removalReasons: Map<string, RemovalReason>;
    /**
     * Every subreddit's wiki there's any of, by the subreddit's name in small letters. Each is its pages, a page
     * under which wiki it's in and its name: `v1:config/automod`. This subreddit's is `wiki`. Another's is there
     * for the app to read, as an app can on Reddit, and holds what the seed put in it.
     */
    readonly wikis: Map<string, Map<string, WikiPage>>;
    readonly modNotes: ModNote[];
    /** Everything moderators have done, oldest first. */
    readonly modLog: LoggedAction[];
    /**
     * The posts moderators have put at the top of the subreddit, first first, which is what a stickied post is: on
     * Reddit, highlighting a post stickies it and stickying one highlights it. Reddit keeps six at most: one more
     * and the last goes. `expiresAt` is in seconds, as it's given.
     */
    readonly highlights: {
        postId: T3;
        expiresAt?: number | undefined;
        label?: unknown;
    }[];
    /** The subreddit's rules, in the order moderators have them, which is each one's `priority`. */
    readonly rules: Rule[];
    readonly flairTemplates: Map<string, FlairTemplate>;
    /** Each user's flair in the subreddit. */
    readonly userFlair: Map<`t2_${string}`, Flair>;
    /** Every private message sent, oldest first. */
    readonly messages: Message[];
    /** Every message the app has sent with `realtime.send`, oldest first, for a test to look at. */
    readonly realtime: {
        at: number;
        channel: string;
        msg: unknown;
    }[];
    constructor(options: {
        appName: string;
        subreddit: string;
        type?: SubredditType | undefined;
        reddit?: Reddit;
        app?: boolean;
    });
    /** Empties the world. Whoever built it adds the users back. */
    reset(): void;
    /** Tells the shell to refresh, and which part of what it shows. Many changes in one tick make one event. */
    changed(what?: Changed): void;
    record(kind: LogKind, text: string, detail?: unknown): void;
    /** A user's id as Reddit writes one, from one given with or without its `t2_`, or made from a name. */
    userId(idOrName: string): T2;
    addUser(input: {
        name: string;
        id?: string;
        moderator?: boolean;
        snoovatar?: string;
        app?: boolean;
        listed?: boolean;
    }): User;
    get appUser(): User;
    userById(id: string | undefined): User | undefined;
    userByName(name: string): User | undefined;
    /** Any name is somebody on this Reddit: an unknown one becomes a user nobody has listed. */
    userNamed(name: string): User;
    get moderators(): User[];
    permalink(post: Post): string;
    commentPermalink(comment: Comment): string;
    createPost(input: NewPost): Post;
    post(id: string | undefined): Post | undefined;
    /** A post by its id, with or without `t3_`, or by the label a seed gave it. */
    findPost(idOrLabel: string | undefined): Post | undefined;
    deletePost(post: Post): void;
    /**
     * Newest first, as a subreddit's "new" feed, with stickied posts on top. Deleted posts are left out, and so are
     * removed ones unless asked for, as a moderator still sees them.
     */
    feed(withRemoved?: boolean): Post[];
    createComment(input: NewComment): Comment;
    comment(id: string | undefined): Comment | undefined;
    deleteComment(comment: Comment): void;
    /** Changes a post's or comment's text. */
    edit(thing: Post | Comment, body: string, richtext?: unknown): void;
    /** Marks or unmarks a post as NSFW or a spoiler. */
    mark(post: Post, what: "nsfw" | "spoiler", value: boolean, by: User): void;
    /** Reports a post or comment. Reddit doesn't say who reported, so neither does this. */
    report(thing: Post | Comment, reason: string): void;
    /**
     * Does something only a moderator can, and puts it in the moderation log. The actions are the log's own names
     * for them: `removelink` and `removecomment`, `approvelink`, `spamlink`, `lock`, `sticky`, `distinguish` and so on.
     */
    moderate(kind: "remove" | "spam" | "approve" | "lock" | "unlock" | "sticky" | "unsticky" | "distinguish", thing: Post | Comment, moderator: User, highlight?: {
        expiresAt?: number | undefined;
        label?: unknown;
    }): void;
    /** The next id of a kind, in the emulator's style: `emu001`, `emu002`. */
    nextId(kind: string): string;
    /** Sets, changes or clears a post's flair. Moderators' doing, so it's in the moderation log too. */
    setPostFlair(post: Post, flair: Flair | undefined, by: User): void;
    /** Sets, changes or clears a user's flair in the subreddit. */
    setUserFlair(user: User, flair: Flair | undefined, by: User): void;
    /** How a user stands on one of the moderators' lists, if they're on it. A ban that has run out isn't one. */
    standing(kind: Standing, user: User | undefined): StandingDetails | undefined;
    /** Puts a user on one of the moderators' lists, or takes them off it, and logs it. */
    setStanding(kind: Standing | "moderator", user: User, on: boolean, by: User, details?: Partial<StandingDetails>): void;
    /** This subreddit's wiki. */
    get wiki(): Map<string, WikiPage>;
    /** A subreddit's wiki, by the subreddit's name, however it's capitalised. */
    wikiOf(subreddit: string): Map<string, WikiPage>;
    /** Whether a subreddit, by its name, is the one the app is installed on. */
    isHome(subreddit: string): boolean;
    /** A subreddit on the same Reddit, this one included, by its name however it's capitalised. */
    place(subreddit: string): World | undefined;
    /** Every subreddit there is on the same Reddit. */
    places(): World[];
    /** A subreddit on the same Reddit by its `t5_` id. */
    placeById(id: string): World | undefined;
    /** A post or a comment by its id, on whichever subreddit it is, and which that is. This one is looked in first. */
    anywhere(id: string | undefined): {
        place: World;
        found: Post | Comment;
    } | undefined;
    /**
     * Writes a wiki page, making it if need be. Every write that changes it is a revision: writing a page what it
     * already holds leaves it as it was, with the revision it had, which is what Reddit was seen to do. In this
     * subreddit's wiki a revision goes in the moderation log, as something its moderators did. In another's it's
     * that subreddit's business.
     */
    editWiki(key: string, name: string, content: string, reason: string, by: User, subreddit?: string): WikiPage;
    /** Sends a private message. Nobody is told; it's in the recipient's inbox, and the activity log. */
    sendMessage(input: {
        from: string;
        fromId?: T2 | undefined;
        to: string;
        subject: string;
        body: string;
    }): Message;
    /** Holds a post or comment back as AutoModerator would: removed, and waiting for a moderator. */
    filter(thing: Post | Comment, reason: string): void;
    commentsOf(postId: T3): Comment[];
    /**
     * The posts that are highlighted now, which are the stickied ones. One whose time has run out, or that's gone,
     * isn't any more, and stops being stickied here.
     */
    highlighted(): World["highlights"];
    /** A rule by its name, which is how Reddit knows one. */
    rule(shortName: string): Rule | undefined;
    /**
     * Holds a post or a comment for moderators to look at, as an app does with `filter`: it's in the queue, and
     * taken down meanwhile unless it's to be kept up. Nobody is told, as far as was seen.
     */
    hold(thing: Post | Comment, by: User, keep?: boolean): void;
    addMedia(item: Omit<MediaItem, "id" | "at">): MediaItem;
}
