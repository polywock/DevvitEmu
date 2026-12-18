import { EventEmitter } from "node:events";
import { type When } from "./clock.ts";
import { type Run, type Runs } from "./runs.ts";
import type { PlatformRules } from "./shell-api.ts";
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
    /** What their profile says, where a config gave it. Anything not said is as an account nobody has dressed up. */
    profile?: UserProfile;
};
/**
 * What Reddit says of an account beyond its name, as its `about` has it: what an app weighing up who it's dealing
 * with reads, like a mod tool looking for bots. Each is the account's own and the same on every subreddit.
 */
export type UserProfile = {
    /** Defaults to 1, as does `commentKarma`. */
    linkKarma?: number;
    commentKarma?: number;
    /** The name their profile shows, which the SDK has as `displayName`. Defaults to their username. */
    displayName?: string;
    /** What their profile says about them, the SDK's `about`. */
    about?: string;
    /** Whether their profile is marked NSFW, the SDK's `nsfw`. */
    nsfw?: boolean;
    /** The links on their profile, which `user.getSocialLinks()` answers with. `type` is Devvit's `SocialLinkType`, `"CUSTOM"` unless it says. */
    socialLinks?: {
        outboundUrl: string;
        title?: string;
        type?: string;
        handle?: string;
    }[];
    /** Defaults to true. */
    verifiedEmail?: boolean;
    /** Has Reddit Premium: the SDK's `hasRedditPremium`. */
    premium?: boolean;
    /** Works for Reddit: the SDK's `isAdmin`. */
    admin?: boolean;
    /**
     * Suspended, or banned, as Reddit's profile page says now. As Reddit answered of one: nobody by that name, to the
     * SDK and to Reddit asked itself, and their posts and comments listed as a 404.
     */
    suspended?: boolean;
    /**
     * Shadowbanned. As Reddit answered of one: nobody by that name, to the SDK and to Reddit asked itself, and their
     * posts and comments listed as a 404. A post of theirs read by its id is still theirs, by name.
     */
    shadowbanned?: boolean;
    /**
     * Deleted their account. As Reddit answered of one: nobody by that name, their posts and comments listed as a 404,
     * and what they posted read back by "[deleted]" with no author id, a post with its text gone and a comment with
     * its text kept.
     */
    deleted?: boolean;
};
/** What can be changed of someone after they're made: their profile, and when their account was made. */
export type UserChanges = UserProfile & {
    createdAt?: number;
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
    /** What a promoted post's page is given to render the ad by, `getAdPayload().data`. Only for an app that says it's an ad. */
    adPayload?: JsonObject;
    /** What it was written as, where that was rich text and not Markdown: the document Devvit's builder made. */
    richtext?: unknown;
    /** Whether the app's account has hidden it from its own listings. */
    hidden?: boolean;
    /** Whether reports of it are passed over, which a moderator can ask for. */
    ignoreReports?: boolean;
    /** The report reasons moderators have snoozed on it, which Reddit stops showing them for a while. */
    snoozedReports?: string[];
    /** How its comments are sorted unless somebody picks otherwise, as the app or a moderator suggested: `NEW`, `TOP` and so on. */
    suggestedSort?: string;
    /** How much crowd control folds away comments by people new to the subreddit: `OFF`, `LENIENT`, `MEDIUM` or `STRICT`. */
    crowdControl?: string;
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
    /** Who removed it, when someone has, and when. */
    removedById?: T2 | undefined;
    removedAt?: number | undefined;
    /** When it was approved, while it is. */
    approvedAt?: number | undefined;
    /** The moderator who approved it, while it stands approved. */
    approvedById?: T2 | undefined;
    spam: boolean;
    deleted: boolean;
    distinguished: string;
    score: number;
    /** The reason given with each report made of it by somebody who isn't a moderator. */
    reports: string[];
    /** The reports moderators made of it, the app's own among them: each moderator's first, and only that. */
    modReports?: {
        reason: string;
        by: string;
    }[];
    /** Why AutoModerator is holding it, where it is. */
    heldFor?: string | undefined;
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
    /** The report reasons moderators have snoozed on it. */
    snoozedReports?: string[];
    createdAt: number;
    distinguished: string;
    stickied: boolean;
    locked: boolean;
    removed: boolean;
    /** Who removed it, when someone has, and when. */
    removedById?: T2 | undefined;
    removedAt?: number | undefined;
    /** When it was approved, while it is. */
    approvedAt?: number | undefined;
    /** The moderator who approved it, while it stands approved. */
    approvedById?: T2 | undefined;
    deleted: boolean;
    score: number;
    /** The reason given with each report made of it by somebody who isn't a moderator. */
    reports: string[];
    /** The reports moderators made of it, the app's own among them: each moderator's first, and only that. */
    modReports?: {
        reason: string;
        by: string;
    }[];
    /** Why AutoModerator is holding it, where it is. */
    heldFor?: string | undefined;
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
/**
 * The removal reason Reddit offers every subreddit's moderators beside their own, whether the subreddit has any or
 * not. It isn't one of the subreddit's: the app doesn't find it with `getSubredditRemovalReasons`.
 */
export declare const PLATFORM_RULES: RemovalReason & {
    id: PlatformRules;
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
/**
 * A flair template to make. `id` is for one the subreddit already has on Reddit, which an app may name in its code;
 * left out, it's made up, as Reddit makes one up.
 */
export type NewFlairTemplate = {
    id?: string;
    text: string;
    /** Flair for posts, or for users. Defaults to posts. */
    type?: "post" | "user";
    textColor?: "dark" | "light";
    backgroundColor?: string;
    modOnly?: boolean;
    allowableContent?: "all" | "emoji" | "text";
    maxEmojis?: number;
    textEditable?: boolean;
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
    read: boolean; /** The modmail conversation it came from, where it's a moderator's answer: what answering it writes in. */
    conversationId?: string;
};
/** The mod queues, by the names Reddit's API gives them. */
export type ModQueue = "modqueue" | "reports" | "spam" | "edited" | "unmoderated";
/** One of a subreddit's rules, as moderators write them. `kind` is what it's about: everything, posts or comments. */
export type Rule = {
    shortName: string;
    description: string;
    kind: "all" | "link" | "comment";
    violationReason: string;
    createdAt: number;
};
/**
 * How a subreddit is set up, by the names Reddit's API has for each part, as one that nobody had changed much was
 * found: a private one, which is why posting is kept to those approved and video isn't taken.
 */
export declare const SUBREDDIT_SETTINGS: {
    acceptFollowers: boolean;
    allOriginalContent: boolean;
    allowChatPostCreation: boolean;
    allowDiscovery: boolean;
    allowGalleries: boolean;
    allowImages: boolean;
    allowPolls: boolean;
    allowPredictionContributors: boolean;
    allowPredictions: boolean;
    allowPredictionsTournament: boolean;
    allowTalks: boolean;
    allowVideogifs: boolean;
    allowVideos: boolean;
    isChatPostFeatureEnabled: boolean;
    collectionsEnabled: boolean;
    isCrosspostableSubreddit: boolean;
    emojisEnabled: boolean;
    eventPostsEnabled: boolean;
    linkFlairEnabled: boolean;
    originalContentTagEnabled: boolean;
    restrictCommenting: boolean;
    restrictPosting: boolean;
    shouldArchivePosts: boolean;
    spoilersEnabled: boolean;
    wikiEnabled: boolean;
    submissionType: string;
    allowedMediaInComments: string[];
    userFlairEnabledInSr: boolean;
    canAssignUserFlair: boolean;
    canAssignLinkFlair: boolean;
};
export type SubredditSettings = typeof SUBREDDIT_SETTINGS;
/** Something an app sells, as `devvit.json` has it. The price is in Reddit Gold. */
export type Product = {
    sku: string;
    price: number;
    displayName: string;
    accountingType: string;
    description?: string;
    metadata?: Record<string, string>;
    images?: {
        icon: string;
    };
};
/** Where an order has got to, by Reddit's names for it. */
export type OrderStatus = "NEW" | "CREATED" | "PAID" | "DELIVERED" | "CANCELED" | "REVERTED";
/** Something somebody bought, or set out to: what it was, who they are, and what the app was told to go with it. */
export type Order = {
    id: string;
    status: OrderStatus;
    createdAt: number;
    updatedAt: number;
    products: Product[];
    metadata: Record<string, string>;
    buyerId: T2;
};
/** A modmail conversation's state, as Reddit numbers it. */
export declare const MODMAIL_STATE: {
    readonly new: 0;
    readonly inprogress: 1;
    readonly archived: 2;
};
/** One message in a modmail conversation. `internal` is one only moderators see, and `hidden` one sent as the subreddit, with nobody's name on it. */
export type ModmailMessage = {
    id: string;
    authorId: T2;
    body: string;
    at: number;
    internal: boolean;
    as: "moderator" | "participant_user";
    hidden: boolean;
};
/**
 * A conversation in a subreddit's modmail. `internal` is one of the moderators' own, and `sr_user` one with whoever
 * wrote in, or was written to: `participantId`, where there's somebody. `state` is new, in progress or archived,
 * as 0, 1 and 2. `auto` is a notification.
 */
export type Conversation = {
    id: string;
    subject: string;
    type: "internal" | "sr_user";
    auto: boolean;
    participantId?: T2 | undefined;
    messages: ModmailMessage[];
    actions: {
        id: string;
        at: number;
        type: number;
        authorId: T2;
    }[];
    state: number;
    highlighted: boolean;
    unreadSince: number | undefined;
    updatedAt: number;
    lastUserAt: number | undefined;
    lastModAt: number | undefined;
};
/** A widget in a subreddit's sidebar: what every kind has, and whatever its own kind keeps besides. */
export type Widget = {
    id: string;
    kind: string;
    shortName: string;
    styles: {
        backgroundColor: string;
        headerColor: string;
    };
    [more: string]: unknown;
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
/** A line of the activity log. `run` is the run of the app's server it came of, where it came of one. */
export type LogEntry = {
    id: number;
    at: number;
    kind: LogKind;
    text: string;
    detail: string | undefined;
    run: number | undefined;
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
    score?: number;
    edited?: boolean;
};
/**
 * How something came to be in the world. Made now, it's announced, and the triggers for it are sent. `quietly`, it
 * was already there, as a seed says how things stand: nothing is sent, since the app didn't see it happen.
 */
export type Making = {
    quietly?: boolean;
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
    /** Somebody wrote in a modmail conversation from the shell or a seed, starting it or answering. Not the app. */
    modmail: [Conversation, ModmailMessage];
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
    /** Every time the app's server was asked something, and what came of it: see runs.ts. */
    runs: Runs;
    wikis: Map<string, Map<string, WikiPage>>;
    /** Every subreddit there is on it, by its name in small letters: the app can read any of them from any other. */
    places: Map<string, World>;
    /**
     * The app's version, `context.appVersion`, which is the same on every subreddit. On Reddit each upload is the next,
     * and here taking up a snapshot is, so an app that does something once for each version does it.
     */
    version: string;
};
/** The version an app is in a Reddit that started empty. */
export declare const FIRST_VERSION = "0.0.0-emu";
export declare const newReddit: () => Reddit;
/** What subreddits share, as it's held: everything but which subreddits there are, which is what holds it. */
export declare const redditState: (reddit: Reddit) => {
    seq: {
        post: number;
        comment: number;
        media: number;
        log: number;
    };
    ids: Map<string, number>;
    log: LogEntry[];
    runs: Runs;
    wikis: Map<string, Map<string, WikiPage>>;
    version: string;
};
/** Empties what subreddits share, and then each of them, in the order they were made, which is the order they're dressed in. */
export declare function resetReddit(reddit: Reddit): void;
/** Makes `reddit` hold a copy of what `redditState` gave, made by whoever copied it. */
export declare const loadReddit: (reddit: Reddit, state: ReturnType<typeof redditState>) => void;
/**
 * Makes `target` hold what `value` does, and gives back what the field should be: `target` itself where it's a Map,
 * a Set, a list or an object, which others may hold on to, and `value` where it's a number, a string or nothing.
 */
export declare function fillInto(target: unknown, value: unknown): unknown;
/** Where Reddit keeps a subreddit's pictures. */
export declare const STYLES_HOST = "styles.redditmedia.com";
/** A picture a subreddit is dressed in: an address, or a file's bytes, which the emulator keeps as Reddit keeps an upload. */
export type Picture = string | {
    bytes: Buffer;
    contentType: string;
};
/**
 * How a subreddit is dressed, as its moderators set it on Reddit: its title, its description, its icon and banner,
 * and its colours. It's what an app reads with `getCurrentSubreddit` and `getSubredditStyles`, and has no way to
 * change but the description. Colours are 6-digit hex, `#AABBCC`, as Reddit gives them.
 */
export type SubredditLook = {
    title?: string | undefined;
    description?: string | undefined;
    icon?: Picture | undefined;
    banner?: Picture | undefined;
    /** The banner Reddit's apps show, which moderators upload apart from the other. */
    mobileBanner?: Picture | undefined;
    /** Reddit's Base color, which the whole subreddit's page is toned by. */
    baseColor?: string | undefined;
    /** Its Key color: the Mod Tools and Join buttons, links. */
    keyColor?: string | undefined;
    /** Its Pinned post color. */
    pinnedColor?: string | undefined;
    bannerBackgroundColor?: string | undefined;
};
/** Who a subreddit lets in, as Reddit names it in `subreddit.type`. */
export type SubredditType = "public" | "private" | "restricted" | "archived" | "employees_only" | "gold_only" | "gold_restricted" | "user";
/** AutoModerator's account, as Reddit has it. Made in 2012; the record keeps only that it's a date. */
export declare const AUTOMODERATOR: {
    readonly name: "AutoModerator";
    readonly id: "t2_6l4z3";
    readonly createdAt: number;
    readonly linkKarma: 1000;
    readonly commentKarma: 1000000;
};
/** Reddit's state, as much of it as a Devvit app can see or change: one subreddit, its users, posts and comments. */
export declare class World extends EventEmitter<WorldEvents> {
    #private;
    /** Changes whenever the world is rebuilt, so pages can tell their saved state belongs to an older one. */
    runId: string;
    readonly appName: string;
    /** The app's version, which every subreddit shares. */
    get appVersion(): string;
    /** Whether the app is installed on this subreddit. Where it isn't, the subreddit is only there to be read. */
    readonly app: boolean;
    /**
     * `type` is who Reddit lets in. A test may change it, and `reset` puts back what the subreddit was made as, and
     * how it was dressed: its title, its description, and the addresses of its icon and banner, and its colours,
     * each empty where it isn't.
     */
    readonly subreddit: {
        id: T5;
        name: string;
        createdAt: number;
        type: SubredditType;
        description: string;
        title: string;
        icon: string;
        banner: string;
        mobileBanner: string;
        baseColor: string;
        keyColor: string;
        pinnedColor: string;
        bannerBackgroundColor: string;
    };
    /** How the subreddit is set up, which `subreddit.updateSettings` changes a little of. */
    readonly settings: SubredditSettings;
    readonly users: Map<`t2_${string}`, User>;
    readonly posts: Map<`t3_${string}`, Post>;
    readonly comments: Map<`t1_${string}`, Comment>;
    readonly media: Map<string, MediaItem>;
    readonly subscribers: Set<`t2_${string}`>;
    readonly notificationOptIns: Set<`t2_${string}`>;
    /** What the app sent with `notifications.enqueue`, to each, and whether they'd opted in then, which Reddit delivers only to. */
    readonly notifications: {
        at: number;
        title: string;
        body: string;
        userId: string;
        link: string | undefined;
        optedIn: boolean;
        undelivered?: string;
    }[];
    /** The post the app has badged in Reddit's games drawer, and until when, where it has: one at a time. */
    gameBadge: {
        post: string;
        expiresAt: number | undefined;
    } | undefined;
    /**
     * What the app has said of the subreddit beside its name, where it has: an emoji's name, and a few words as rich
     * text, until `expiresAt`, in milliseconds. `subreddit.setCommunityStatus` sets it.
     */
    communityStatus: {
        emojiName: string;
        richtext: string | undefined;
        expiresAt: number | undefined;
    } | undefined;
    /** The activity log: the app's, so one for every subreddit it's installed on. */
    readonly log: LogEntry[];
    /** The runs of the app's server, which are the app's too. */
    readonly runs: Runs;
    /** Who's banned, muted, approved to post and so on: for each list, the users on it. */
    readonly standings: Map<Standing, Map<`t2_${string}`, StandingDetails>>;
    readonly removalReasons: Map<string, RemovalReason>;
    /** What each moderator may do, by id, where an app has narrowed it from everything. */
    readonly modPermissions: Map<string, string[]>;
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
    /** The sidebar's widgets, top to bottom. A subreddit starts with the one that shows its rules. */
    readonly widgets: Widget[];
    /** The subreddit's modmail, oldest first. */
    readonly modmail: Conversation[];
    /** What's been bought from the app here, oldest first. */
    readonly orders: Order[];
    readonly flairTemplates: Map<string, FlairTemplate>;
    /** When the app last commented on each post or comment, by its id, for Reddit's limit on how often it may. */
    readonly appCommented: Map<string, number>;
    /** Each user's flair in the subreddit. */
    readonly userFlair: Map<`t2_${string}`, Flair>;
    /** Every private message sent, oldest first. */
    readonly messages: Message[];
    /**
     * Who has voted on what, and which way: 1 up, -1 down, 0 a vote taken back, by the post's or comment's id and the
     * voter's, as `<thing> <user>`. Its author has upvoted it unless this says otherwise.
     */
    readonly votes: Map<string, 0 | 1 | -1>;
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
        look?: SubredditLook | undefined;
    });
    /**
     * What the world holds, as it holds it: every field of its own, so one added later is in it without being listed
     * here. A copy of it is for `load`, on another world made the same way.
     */
    state(): Record<string, unknown>;
    /** Makes the world hold a copy of what `state` gave, made by whoever copied it. */
    load(state: Record<string, unknown>): void;
    /**
     * Empties Reddit: this subreddit, every other there is on the same Reddit, and what they share. They're emptied
     * together because they're dressed together afterwards, each picture taking the next id in line. Whoever built
     * them adds the users back.
     */
    reset(): void;
    /** Empties this subreddit alone, and dresses it again. What it shares with the others is `resetReddit`'s to empty first. */
    empty(): void;
    /** Tells the shell to refresh, and which part of what it shows. Many changes in one tick make one event. */
    changed(what?: Changed): void;
    /**
     * Puts a line in the activity log. It's the doing of whichever run of the app's server is going on, if one is.
     * `answered` is the run a line is only the answer of, which is that run's and isn't counted as something it did.
     */
    record(kind: LogKind, text: string, detail?: unknown, answered?: Run): void;
    /** A user's id as Reddit writes one, from one given with or without its `t2_`, or made from a name. */
    userId(idOrName: string): T2;
    addUser(input: {
        name: string;
        id?: string;
        moderator?: boolean;
        snoovatar?: string;
        app?: boolean;
        listed?: boolean;
        createdAt?: When;
    } & UserProfile): User;
    /**
     * Changes what someone's profile says, as Reddit would answer from then on. A field given as `undefined` goes back
     * to what an account nobody dressed up has. Fields not given are left as they are.
     */
    updateUser(user: User, changes: UserChanges): void;
    get appUser(): User;
    userById(id: string | undefined): User | undefined;
    userByName(name: string): User | undefined;
    /** Any name is somebody on this Reddit: an unknown one becomes a user nobody has listed. */
    userNamed(name: string): User;
    get moderators(): User[];
    permalink(post: Post): string;
    commentPermalink(comment: Comment): string;
    createPost(input: NewPost, making?: Making): Post;
    post(id: string | undefined): Post | undefined;
    /** A post by its id, with or without `t3_`. */
    findPost(id: string | undefined): Post | undefined;
    deletePost(post: Post): void;
    /**
     * Newest first, as a subreddit's "new" feed, with stickied posts on top. Deleted posts are left out, and so are
     * removed ones unless asked for, as a moderator still sees them.
     */
    feed(withRemoved?: boolean): Post[];
    createComment(input: NewComment, making?: Making): Comment;
    comment(id: string | undefined): Comment | undefined;
    deleteComment(comment: Comment): void;
    /** Changes a post's or comment's text. */
    edit(thing: Post | Comment, body: string, richtext?: unknown): void;
    /** Marks or unmarks a post as NSFW or a spoiler. */
    mark(post: Post, what: "nsfw" | "spoiler", value: boolean, by: User): void;
    /**
     * Reports something. A moderator's report, which is what the app's own is, is said apart from everybody else's,
     * and a second from the same moderator adds nothing: on Reddit the app reported a post twice and it read back
     * with one report, the first reason, among the moderators'. Whether somebody else's second counts wasn't asked.
     */
    report(thing: Post | Comment, reason: string, by?: User): void;
    /**
     * Votes on a post or a comment as somebody: up, down, or with 0 taking their vote back. The score moves by the
     * difference, as Reddit's does. Nothing is sent to the app: Reddit has no trigger for a vote.
     */
    vote(thing: Post | Comment, user: User, direction: 1 | 0 | -1): void;
    /** How somebody has voted on something. Its author upvoted it from the start, which is the score of 1 it's made with. */
    voteOf(thing: Post | Comment, userId: string): 1 | 0 | -1;
    /** How many reports there are of something: everybody's and the moderators'. */
    reportCount(thing: Post | Comment): number;
    /** Whether something is waiting on a moderator: held back by AutoModerator, or reported and not yet dealt with. */
    inModQueue(thing: Post | Comment): boolean;
    /**
     * Whether something is in one of the mod queues, as Reddit has them and `getModQueue` and the rest read them:
     * waiting on a moderator, reported, removed, edited, or a post nobody has approved or removed. Deleted things are
     * in none of them.
     */
    inQueue(queue: ModQueue, thing: Post | Comment): boolean;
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
    /** Makes a flair template, with its own id if it's given one. */
    addFlairTemplate(input: NewFlairTemplate): FlairTemplate;
    /**
     * A flair from one of the subreddit's templates, or spelled out, or with nothing given, none. A template the
     * subreddit doesn't have is refused. That wasn't asked of Reddit, but a template id is a subreddit's own: one an
     * app names in its code is one somebody made there, and here it has to be made too.
     */
    flairFrom(templateId: string | undefined, given?: {
        text?: string;
        cssClass?: string;
        backgroundColor?: string;
        textColor?: string;
    }): Flair | undefined;
    /** Sets, changes or clears a post's flair. Moderators' doing, so it's in the moderation log too. */
    setPostFlair(post: Post, flair: Flair | undefined, by: User): void;
    /**
     * A user's flair as somebody gives it with only its text and CSS class: the colours it had are kept, and with
     * neither, it's taken away.
     */
    flairGiven(user: User, given: {
        text?: string | undefined;
        cssClass?: string | undefined;
    } | null): Flair | undefined;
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
        conversationId?: string | undefined;
    }): Message;
    /** Somebody who isn't a moderator writes to the subreddit's moderators, which starts a conversation with them. */
    writeToModerators(user: User, subject: string, body: string): Conversation;
    /**
     * Writes in a conversation: as whoever it's with, or as a moderator, who can write a note only moderators see. A
     * moderator's answer reaches whoever it's with as a message from the subreddit, as the app's does. What Reddit does
     * to an archived conversation that's answered wasn't asked: here it's back in progress.
     */
    answerModmail(conversation: Conversation, by: User, body: string, internal?: boolean): ModmailMessage;
    /**
     * The moderators write to somebody, as one does from Mod Mail or with a removal reason: a conversation with them,
     * which they find in their inbox. `hidden` is sent as the subreddit, with nobody's name on it.
     */
    writeAsModerators(by: User, to: User, subject: string, body: string, hidden: boolean): Conversation;
    /**
     * The account a subreddit's moderators speak for the subreddit as, which Reddit names for it: a removal reason
     * sent as the Mod Team is said by it.
     */
    get modTeam(): User;
    /**
     * Says why something was removed: the reason goes on it, and a note about it on its author, as the SDK's
     * `addRemovalNote` and a moderator's "Add removal reason" both do.
     */
    /** One of the subreddit's removal reasons by its id, or Reddit's own, which every subreddit has. */
    removalReasonNamed(id: string): RemovalReason | undefined;
    giveRemovalReason(thing: Post | Comment, reasonId: string | undefined, note: string, by: User): void;
    /** Keeps a note about somebody, as moderators do: what `getModNotes` reads. `NOTE` is one written by hand. */
    addModNote(input: {
        type: string;
        user: User;
        note: string;
        label?: string | undefined;
        redditId?: string | undefined;
        by: User;
    }): ModNote;
    /**
     * Files a conversation away in the archive, as a moderator does, or takes it out, back in progress. The
     * moderators' own aren't archived: Reddit refused the app that.
     */
    archiveModmail(conversation: Conversation, archived: boolean, by: User): void;
    /** Holds a post or comment back as AutoModerator would: removed, and waiting for a moderator. */
    filter(thing: Post | Comment, reason: string): void;
    commentsOf(postId: T3): Comment[];
    /**
     * The posts that are highlighted now, which are the stickied ones. One whose time has run out, or that's gone,
     * isn't any more, and stops being stickied here.
     */
    /** The subreddit's community status, while it lasts. */
    statusNow(): World["communityStatus"];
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
