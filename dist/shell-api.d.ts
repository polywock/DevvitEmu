export type Phase = "starting" | "seeding" | "ready" | "error";
export type User = {
    id: string;
    name: string;
    moderator: boolean;
};
export type Flair = {
    text: string;
    backgroundColor: string;
    textColor: string;
};
export type Post = {
    id: string;
    /** Only moderators still see one that's been removed. */
    removed: boolean;
    /** Whether a moderator has approved it, which it stops being when it's removed. */
    approved: boolean;
    /** The reason given with each report made of it. */
    reports: string[];
    title: string;
    author: string;
    authorId: string;
    createdAt: number;
    kind: "custom" | "self" | "link";
    /** A text post's body, or a custom post's text fallback. */
    body: string;
    /** A text post's body, as Reddit would draw it. */
    rich: Block[] | undefined;
    /** A link post's target. */
    link: string | undefined;
    /** Which `devvit.json` `post.entrypoints` entry the post opens inline. */
    entry: string;
    /** How tall its page is shown inline, in pixels. */
    height: number;
    /** The name the seed gave it, to be found by. */
    label: string | undefined;
    nsfw: boolean;
    spoiler: boolean;
    locked: boolean;
    /** Whether it's among the posts moderators have put at the top of the subreddit: stickied, or highlighted, which are one thing. */
    stickied: boolean;
    distinguished: string;
    flair: Flair | undefined;
    score: number;
    permalink: string;
    postData: Record<string, unknown> | undefined;
    /** How many comments it has. */
    comments: number;
};
/**
 * What someone wrote, as Reddit would draw it: Markdown or rich text, read into the few shapes Reddit's page gives
 * them. The emulator reads it (rich.ts) and the page only draws it.
 */
export type Inline = string | {
    kind: "bold" | "italic" | "underline" | "strike" | "sub" | "super" | "spoiler";
    children: Inline[];
} | {
    kind: "code";
    text: string;
} | {
    kind: "link";
    href: string;
    children: Inline[];
} | {
    kind: "break";
};
export type Block = {
    kind: "paragraph";
    children: Inline[];
} | {
    kind: "heading";
    level: number;
    children: Inline[];
} | {
    kind: "quote";
    children: Block[];
} | {
    kind: "list";
    ordered: boolean;
    items: Block[][];
} | {
    kind: "code";
    text: string;
} | {
    kind: "rule";
} | {
    kind: "table";
    head: Inline[][];
    rows: Inline[][][];
    align: ("left" | "center" | "right")[];
}
/** A picture or a video that was uploaded to Reddit, with what's written under it. */
 | {
    kind: "image" | "video";
    src: string;
    caption: string;
};
export type Comment = {
    id: string;
    postId: string;
    /** The comment it answers, or its post. */
    parentId: string;
    author: string;
    authorId: string;
    body: string;
    /** The same, as Reddit would draw it. */
    rich: Block[];
    createdAt: number;
    distinguished: string;
    stickied: boolean;
    locked: boolean;
    removed: boolean;
    approved: boolean;
    reports: string[];
    score: number;
};
/** A private message. `from` is a username, or `r/` and a subreddit when the app sent it as the subreddit. */
export type Message = {
    from: string;
    to: string;
    subject: string;
    body: string;
    at: number;
};
/** One of the settings devvit.json declares, with what it's set to. A secret says only whether it's set. */
export type Setting = {
    scope: "subreddit" | "global";
    /** The group it's declared in, if it's in one. */
    group: string | undefined;
    name: string;
    type: string;
    label: string;
    helpText: string | undefined;
    placeholder: string | undefined;
    options: {
        label: string;
        value: string;
    }[] | undefined;
    isSecret: boolean;
    isSet: boolean;
    defaultValue: unknown;
    value: unknown;
};
export type MenuItem = {
    /** Its place in devvit.json's list, which is how it's named when it's run. */
    index: number;
    label: string;
    description: string;
    forUserType: string;
    location: string[];
};
export type LogEntry = {
    id: number;
    at: number;
    kind: string;
    text: string;
    detail: string | undefined;
};
export type State = {
    phase: Phase;
    /** What went wrong seeding, when something did. */
    error: string | undefined;
    /** What went wrong loading the app's server, when something did. */
    serverError: string | undefined;
    /** A new one each time Reddit is emptied and seeded again: nothing on the page from before belongs to it. */
    runId: string;
    app: {
        name: string;
        version: string;
    };
    subreddit: {
        id: string;
        name: string;
        subscribers: number;
    };
    /** Every subreddit the app is installed on, the first being the one that's shown unless another is asked for. */
    subreddits: {
        id: string;
        name: string;
    }[];
    /** Where the app's pages are served from. */
    webviewOrigin: string;
    /** Each of devvit.json's entrypoints, and the address of its page. */
    entrypoints: Record<string, string>;
    /** Who can be viewed as. */
    users: User[];
    /** How far ahead of the real time the emulator's clock is, in milliseconds. */
    clock: number;
    settings: Setting[];
    /** Who's banned just now, by id. */
    banned: string[];
    /** Who's muted just now, by id. */
    muted: string[];
    /** Flair by user id. */
    userFlair: Record<string, Flair>;
    messages: Message[];
    /** The name of the app's own account. */
    appUser: string;
    posts: Post[];
    comments: Comment[];
    menu: MenuItem[];
    tasks: {
        name: string;
        cron: string | undefined;
        endpoint: string;
    }[];
    /** The jobs the app has started that are waiting to come due. */
    jobs: {
        id: string;
        name: string;
        runAt: number | undefined;
        cron: string | undefined;
    }[];
    /** The triggers the app listens for. */
    triggers: string[];
    /** Whether the app uses blob storage. */
    blob: boolean;
    /** Whether devvit.json asks for media uploads. */
    media: boolean;
    /** Whether devvit.json asks for realtime: a page that connects without it gets nothing, there or here. */
    realtime: boolean;
    /** Whether the app's cron tasks run by themselves. */
    cron: boolean;
    log: LogEntry[];
};
export type FormField = {
    type: string;
    name?: string;
    label?: string;
    helpText?: string;
    placeholder?: string;
    required?: boolean;
    disabled?: boolean;
    isSecret?: boolean;
    multiSelect?: boolean;
    options?: {
        label: string;
        value: string;
    }[];
    defaultValue?: unknown;
    fields?: FormField[];
};
export type Form = {
    title?: string;
    description?: string;
    shortDescription?: string;
    fields?: FormField[];
    acceptLabel?: string;
    cancelLabel?: string;
};
/** What a menu item's or a form's endpoint in the app answered with, for the shell to act on. */
export type Ui = {
    showToast?: string | {
        text: string;
        appearance?: string;
    };
    navigateTo?: string | {
        url: string;
    };
    showForm?: {
        name: string;
        form: Form;
        data?: Record<string, unknown>;
    };
};
/** What came of calling one of the app's endpoints for a menu item or a form. */
export type Called = {
    ok: boolean;
    status: number;
    ui: Ui;
};
/** What a moderator can do to a post or a comment. */
export type ModerationKind = "remove" | "spam" | "approve" | "lock" | "unlock" | "sticky" | "unsticky";
/** Every action, with what it takes and what it answers. An action that's refused answers 400 with `{ error }`. */
export type Actions = {
    /** Comments on a post, or answers a comment. */
    comment: {
        takes: {
            parentId: string;
            text: string;
        };
        gives: {
            id: string;
        };
    };
    deletePost: {
        takes: {
            postId: string;
        };
        gives: Record<string, never>;
    };
    deleteComment: {
        takes: {
            commentId: string;
        };
        gives: Record<string, never>;
    };
    /** Reports a post or a comment. */
    report: {
        takes: {
            targetId: string;
            reason?: unknown;
        };
        gives: Record<string, never>;
    };
    /** Goes in the moderation log, and so to onModAction. */
    moderate: {
        takes: {
            kind: ModerationKind;
            targetId: string;
        };
        gives: Record<string, never>;
    };
    /** Marks a post as NSFW or a spoiler, or unmarks it. */
    mark: {
        takes: {
            postId: string;
            what: "nsfw" | "spoiler";
            value: boolean;
        };
        gives: Record<string, never>;
    };
    /** Moves the clock on by `advance` milliseconds, running what came due on the way, or puts it back. */
    clock: {
        takes: {
            advance?: number;
            reset?: boolean;
        };
        gives: {
            clock: number;
        };
    };
    /** Saves settings. Each goes through the app's own check, and what's refused is said by name. */
    settings: {
        takes: {
            values: Record<string, unknown>;
        };
        gives: {
            ok: true;
        } | {
            ok: false;
            errors: Record<string, string>;
        };
    };
    ban: {
        takes: {
            targetUserId: string;
            reason?: string;
        };
        gives: Record<string, never>;
    };
    unban: {
        takes: {
            targetUserId: string;
        };
        gives: Record<string, never>;
    };
    /** Mutes someone, as a moderator does: it's what the app reads with getMutedUsers. */
    mute: {
        takes: {
            targetUserId: string;
            note?: string;
        };
        gives: Record<string, never>;
    };
    unmute: {
        takes: {
            targetUserId: string;
        };
        gives: Record<string, never>;
    };
    /** Gives someone flair in the subreddit, as a moderator does, or with no text takes it away. */
    flair: {
        takes: {
            targetUserId: string;
            text: string;
        };
        gives: Record<string, never>;
    };
    /** Has AutoModerator hold a post or a comment back. */
    automod: {
        takes: {
            targetId: string;
            reason?: string;
        };
        gives: Record<string, never>;
    };
    /** Runs one of the app's menu items, on the subreddit, a post or a comment. */
    menu: {
        takes: {
            index: number;
            location: string;
            targetId: string;
        };
        gives: Called;
    };
    /** Sends a form's values to the app's endpoint for it. */
    form: {
        takes: {
            name: string;
            values: Record<string, unknown>;
            postId?: string;
        };
        gives: Called;
    };
    /** Runs one of the app's scheduled tasks now. */
    task: {
        takes: {
            name: string;
        };
        gives: Record<string, never>;
    };
    /** Sends a trigger now, about a post or a comment, or the newest post. */
    trigger: {
        takes: {
            name: string;
            postId?: string;
            commentId?: string;
        };
        gives: Record<string, never>;
    };
    /** Empties Reddit and Redis, then seeds again. */
    reset: {
        takes: Record<string, never>;
        gives: Record<string, never>;
    };
    /** Puts a line in the activity log. */
    log: {
        takes: {
            kind?: string;
            text: string;
            detail?: unknown;
        };
        gives: Record<string, never>;
    };
    /**
     * Makes a Redis key hold `contents` and nothing else, whatever it held, keeping the time it had left. It's
     * written with the app's own commands, so what Reddit would refuse the app is refused here, in its words, and
     * the key is left as it was. What `redisCompressed` had packed is packed again, as it would pack it.
     */
    redisSet: {
        takes: {
            scope: string;
            key: string;
            contents: RedisContents;
        };
        gives: Record<string, never>;
    };
    redisDelete: {
        takes: {
            scope: string;
            key: string;
        };
        gives: Record<string, never>;
    };
    /** Has a Redis key go at a time. Reddit has no way to take that back, short of setting a string again. */
    redisExpire: {
        takes: {
            scope: string;
            key: string;
            expiresAt: number;
        };
        gives: Record<string, never>;
    };
    /**
     * Writes a wiki page, making it if it isn't there: this subreddit's, or with `subreddit` any other's, the app
     * installed there or not. It's Reddit's own hand and not the app's, so it isn't held to where the app may write.
     */
    wikiWrite: {
        takes: {
            subreddit?: string;
            page: string;
            content: string;
            reason?: string;
            wiki?: 1 | 2;
        };
        gives: Record<string, never>;
    };
};
export type ActionName = keyof Actions;
/** GET /__emu/find?post=: where a post is, by its id or the name the seed gave it, on whichever subreddit it's on. */
export type Found = {
    permalink: string | undefined;
};
/** GET /__emu/bridge: what a page is to be loaded with. `name` is the context Reddit would hand it in the frame's name. */
export type Bridge = {
    name: string;
    src: string;
    height: number;
};
/** GET /__emu/log: the activity log by itself, which changes far more often than the rest of how things stand. */
export type LogLines = {
    log: LogEntry[];
};
/** A Redis key, in the list of them. `scope` is whose keys it's among: an installation's, or "global". */
export type RedisKey = {
    scope: string;
    key: string;
    type: string;
    size: number;
    expiresAt: number | undefined;
};
/**
 * GET /__emu/redis?match=&offset=&limit=: the keys the app has stored, a page at a time, in order. `match` keeps
 * those with it anywhere in their name, whatever the case. `limit` is 200 unless given, and 1000 at most.
 */
export type RedisKeys = {
    keys: RedisKey[];
    /** How many keys have `match` in their name, of which `keys` is one page. */
    matching: number;
    /** How many keys there are at all. */
    total: number;
    /** Whose keys a new one can be put among: this installation's, and "global" where the app has `redis.global`. */
    scopes: string[];
};
/** What a key holds: a string, a hash's fields, or a sorted set's members in order. */
export type RedisContents = string | Record<string, string> | {
    member: string;
    score: number;
}[];
/** GET /__emu/redis/key?scope=&key=: one key. What `redisCompressed` wrote is unpacked in `contents`. */
export type RedisValue = {
    found: false;
} | {
    found: true;
    type: string;
    expiresAt: number | undefined;
    contents: RedisContents;
};
/** A wiki page, in the list of them. `wiki` is which of Reddit's two it's in: the original, or the newer one. */
export type WikiPageInfo = {
    subreddit: string;
    page: string;
    wiki: 1 | 2;
    revisions: number;
    at: number;
};
/** GET /__emu/wiki: every wiki page of every subreddit, the one that's asked about first. */
export type WikiPages = {
    pages: WikiPageInfo[];
};
/** GET /__emu/wiki/page?of=&page=&wiki=: what a page of `of`'s wiki holds, and what's been written to it, newest first. */
export type WikiPageContents = {
    found: false;
} | {
    found: true;
    content: string;
    revisions: {
        id: string;
        at: number;
        by: string;
        reason: string;
    }[];
};
/** Something the app uploaded with `media.upload`. `src` is where the shell finds it, and `url` what the app was told. */
export type MediaUpload = {
    id: string;
    type: string;
    contentType: string;
    size: number;
    at: number;
    url: string;
    src: string;
};
/** GET /__emu/media: everything the app has uploaded, newest first. Reddit has no way to take an upload back. */
export type MediaUploads = {
    uploads: MediaUpload[];
};
/** GET /__emu/blob: every object the app has stored. */
export type BlobObject = {
    key: string;
    type: string;
    size: number;
    at: number;
};
export type BlobObjects = {
    objects: BlobObject[];
};
/**
 * What the page shows, by what it has to ask for again when it changes: "state" is GET /__emu/state, "log" is the
 * activity log alone, "redis" and "blob" are what the app keeps in each, "wiki" is the wikis, and "media" is what
 * the app has uploaded.
 */
export type Changed = "state" | "log" | "redis" | "blob" | "wiki" | "media";
/**
 * GET /__emu/events, a stream. A plain message is a `Changes`: what to ask for again. The first, on connecting,
 * names everything. A "realtime" event is a message the app sent with realtime.send.
 */
export type Changes = {
    changed: Changed[];
};
export type RealtimeEvent = {
    channel: string;
    data: unknown;
};
