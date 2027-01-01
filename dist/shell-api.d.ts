export type Phase = "starting" | "seeding" | "ready" | "error";
export type User = {
    id: string;
    name: string;
    moderator: boolean;
    /** When their account was made, in milliseconds. */
    createdAt: number;
    /** What their profile says that an account nobody dressed up doesn't. */
    profile: Profile;
    /** Their picture, where the config gave them one. */
    snoovatar: string | undefined;
};
/** One of someone's posts or comments, as their history has it. */
export type HistoryItem = {
    id: string;
    kind: "post" | "comment";
    subreddit: string;
    /** A post's title, or the title of the post a comment is on. */
    title: string;
    text: string;
    link: string | undefined;
    createdAt: number;
    score: number;
    edited: boolean;
    nsfw: boolean;
    removed: boolean;
};
/** What someone's profile says, as Reddit's `about` has it. A field not there is as an account nobody dressed up has it. */
export type Profile = {
    linkKarma?: number;
    commentKarma?: number;
    displayName?: string;
    about?: string;
    nsfw?: boolean;
    socialLinks?: {
        outboundUrl: string;
        title?: string;
        type?: string;
        handle?: string;
    }[];
    verifiedEmail?: boolean;
    premium?: boolean;
    admin?: boolean;
    suspended?: boolean;
    shadowbanned?: boolean;
    deleted?: boolean;
};
export type Flair = {
    text: string;
    /** The CSS class it has, which an app may read: Bot Bouncer passes over anyone whose ends in "proof". */
    cssClass: string;
    backgroundColor: string;
    textColor: string;
};
export type Post = {
    id: string;
    /** Only moderators still see one that's been removed. */
    removed: boolean;
    /** Whether a moderator has approved it, which it stops being when it's removed. */
    approved: boolean;
    /** Whether AutoModerator, or the app, is holding it back for a moderator to look at. */
    filtered: boolean;
    /** When it was removed, while it is. */
    removedAt: number | undefined;
    /** The title of the removal reason a moderator gave, where one did. */
    removalReason: string | undefined;
    /** The moderator who removed it, where one did, and not AutoModerator. */
    removedBy: string | undefined;
    /** Each reason somebody reported it for, with how many gave it. */
    userReports: {
        reason: string;
        count: number;
    }[];
    /** Each moderator's report of it, the app's among them. */
    modReports: {
        reason: string;
        by: string;
    }[];
    /** Why AutoModerator is holding it, while it is: empty where nothing was said. */
    heldFor: string | undefined;
    /** The moderator who approved it, and when, while it stands approved. */
    approvedBy: string | undefined;
    approvedAt: number | undefined;
    /** Whether its reports are passed over, and the report reasons snoozed on it. */
    ignoreReports: boolean;
    snoozedReports: string[];
    /** How its comments are sorted unless somebody picks otherwise, `NEW`, `TOP` and so on, where it's been suggested. */
    suggestedSort: string | undefined;
    /** How much crowd control folds away, `OFF` to `STRICT`, where it's been set. */
    crowdControl: string | undefined;
    /** Whether its text was changed after the first three minutes, which is when Reddit starts saying so. */
    edited: boolean;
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
    /** The colour behind its page until the page has loaded, in light and in dark, where the app or devvit.json gave one. */
    background: {
        light: string | undefined;
        dark: string | undefined;
    };
    /** Whether it's shown as an ad: a promoted post, whose page is given data to render it by. */
    promoted: boolean;
    nsfw: boolean;
    spoiler: boolean;
    locked: boolean;
    /** Whether it's among the posts moderators have put at the top of the subreddit: stickied, or highlighted, which are one thing. */
    stickied: boolean;
    distinguished: string;
    flair: Flair | undefined;
    score: number;
    /** Who has voted on it, by id, and which way: 1 up, -1 down. */
    votes: Record<string, 1 | -1>;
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
}
/** `written` is the address as it was typed, where that isn't the whole of it: `/r/somewhere`. */
 | {
    kind: "link";
    href: string;
    children: Inline[];
    title?: string;
    written?: string;
}
/** `written` is a backslash, where that's what made the break and not two spaces. */
 | {
    kind: "break";
    written?: string;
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
}
/** `fenced` is code written between rows of backticks, and not set in by four spaces. */
 | {
    kind: "code";
    text: string;
    fenced?: boolean;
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
    filtered: boolean;
    removedAt: number | undefined;
    removalReason: string | undefined;
    /** The moderator who removed it, where one did, and not AutoModerator. */
    removedBy: string | undefined;
    /** Each reason somebody reported it for, with how many gave it. */
    userReports: {
        reason: string;
        count: number;
    }[];
    /** Each moderator's report of it, the app's among them. */
    modReports: {
        reason: string;
        by: string;
    }[];
    /** Why AutoModerator is holding it, while it is: empty where nothing was said. */
    heldFor: string | undefined;
    /** The moderator who approved it, and when, while it stands approved. */
    approvedBy: string | undefined;
    approvedAt: number | undefined;
    ignoreReports: boolean;
    snoozedReports: string[];
    edited: boolean;
    reports: string[];
    score: number;
    /** Who has voted on it, by id, and which way: 1 up, -1 down. */
    votes: Record<string, 1 | -1>;
};
/** A widget in the subreddit's sidebar, as it's kept: what every kind has, and whatever its own kind keeps besides. */
export type SidebarWidget = {
    id: string;
    kind: string;
    shortName: string;
    styles: {
        backgroundColor: string;
        headerColor: string;
    };
    [more: string]: unknown;
};
/** A conversation in the subreddit's modmail, with every message in it, oldest first. */
export type ModmailConversation = {
    id: string;
    subject: string;
    /** `sr_user` is one with somebody who isn't a moderator, and `internal` one among the moderators. */
    type: "sr_user" | "internal";
    /** A notification, which modmail keeps apart. */
    auto: boolean;
    /** Who it's with, where it's with somebody. */
    participant: {
        id: string;
        name: string;
    } | undefined;
    state: "new" | "inprogress" | "archived";
    highlighted: boolean;
    updatedAt: number;
    messages: {
        id: string;
        author: string;
        authorId: string;
        body: string;
        at: number;
        /** Written by a moderator, or by the app, which is one. */
        byModerator: boolean;
        /** A note only moderators see. */
        internal: boolean;
    }[];
};
/** What moderators have to look at and have done, for the Moderation panel. */
export type Moderating = {
    /**
     * What's in each of the mod queues, by id, newest first, as the app reads them: waiting on a moderator
     * (`modqueue`, what `getModQueue` gives), reported, removed (`spam`), edited, and posts nobody has looked at.
     */
    queues: Record<"modqueue" | "reports" | "spam" | "edited" | "unmoderated", string[]>;
    /** The moderation log, newest first: everything moderators have done, the app included. */
    log: {
        id: string;
        at: number;
        action: string;
        moderator: string;
        /** What it was done to, said for reading: a post's title, whose comment, or who. */
        target: string | undefined;
        /** Where that is, for a post or a comment. */
        permalink: string | undefined;
        details: string | undefined;
    }[];
    /** Who's on the moderators' lists: banned, muted, approved and the rest, newest first. */
    lists: {
        list: string;
        userId: string;
        user: string;
        at: number;
        reason: string | undefined;
        note: string | undefined;
        until: number | undefined;
        permissions: string[] | undefined;
    }[];
    /** The notes moderators keep about people, newest first. */
    notes: {
        id: string;
        at: number;
        user: string;
        by: string;
        type: string;
        note: string;
        label: string | undefined;
    }[];
};
/** A private message. `from` is a username, or `r/` and a subreddit when the app sent it as the subreddit. */
export type Message = {
    from: string;
    to: string;
    subject: string;
    body: string;
    at: number;
    /** The modmail conversation a moderator's answer came from, which answering it writes in. */
    conversationId?: string;
};
/** One of the config's `devOptions`, with what it starts as. */
export type DevOption = {
    name: string;
    label: string;
    helpText: string | undefined;
} & ({
    type: "boolean";
    defaultValue: boolean;
} | {
    type: "select";
    options: {
        label: string;
        value: string;
    }[];
    defaultValue: string;
} | {
    type: "string";
    defaultValue: string;
} | {
    type: "action";
});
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
    /** The run of the app's server it came of, where it came of one. */
    run: number | undefined;
};
export type RunKind = "request" | "trigger" | "task" | "menu" | "form" | "validation" | "payment" | "external";
/**
 * A Redis key a run used. `scope` is whose it is: a subreddit's name, or "global". `parts` is the first few fields
 * of a hash or members of a sorted set that the run named in it, where it named any.
 */
export type RunKey = {
    scope: string;
    key: string;
    parts: string[];
};
/** A key a run read, and the runs that had last written what it read of it: none, where no run had. */
export type RunKeyRead = RunKey & {
    by: number[];
};
export type RunSaid = {
    level: "log" | "info" | "warn" | "error" | "debug";
    text: string;
};
/**
 * A call the app made of the platform in a run, through the SDK: `call` is Devvit's own name for it, the service and
 * its method, as `Moderation.Remove`, and `with` the first few plain values it was sent, as `id=t3_abc spam=false`.
 * `times` is how many times running it was made the same. `failed` is what it threw, where it threw. `after` is how
 * many console lines the run had written by then, which is where the call comes among them.
 */
export type RunCall = {
    call: string;
    with: string;
    times: number;
    failed: string | undefined;
    after: number;
};
/**
 * A request the app's server sent to a site with `fetch`: where and how, what it sent where that was text (cut
 * short past a few thousand characters), and what came back, a status or what it threw. `bySites` is whether the
 * config's `sites` answered in place of the site. `after` is where it comes among the run's console lines, as a
 * call's does. What the emulator answers itself, an upload or blob storage, isn't one.
 */
export type RunFetch = {
    method: string;
    url: string;
    body: string | undefined;
    status: number | undefined;
    failed: string | undefined;
    bySites: boolean;
    after: number;
};
export type Run = {
    id: number;
    at: number;
    /** How long it took, in milliseconds. Unset while it's still going. */
    took: number | undefined;
    subreddit: string;
    kind: RunKind;
    /** A trigger's, a task's, a menu item's or a form's name, or a request as `POST /api/vote`. */
    name: string;
    /** The run that set this one off: the one that made the post a trigger is about, or queued the job. */
    cause: number | undefined;
    /** A task's schedule, where it ran because its time on that came round. */
    cron: string | undefined;
    /** What the app answered with, and whether Reddit would have taken it. Unset while it's still going. */
    status: number | undefined;
    ok: boolean | undefined;
    /** What the app wrote to the console as it ran. */
    said: RunSaid[];
    /**
     * What it did that the activity log has, each as the log's line says it: a post or a comment made, a moderator's
     * action as `u/app moderated u/someone: banuser`, with Reddit's own name for the action, a message, a toast.
     */
    did: string[];
    /** What it asked of the platform, in order: every call but Redis's, which are its keys, and those of Redis's that failed. */
    calls: RunCall[];
    /** What it sent to sites outside Reddit with `fetch`, in order. */
    fetched: RunFetch[];
    /** The Redis keys it read and didn't write, each once, and the keys it wrote. */
    read: RunKeyRead[];
    wrote: RunKey[];
    /** How many more keys and calls there were than are listed. */
    unlisted: number;
    /** How many lines of the activity log are its doing, and the id of the line that's only its answer. */
    lines: number;
    answer: number | undefined;
    /** Whether anything came of it: another run it set off, a job it queued, or a key it wrote that another run read. */
    led: boolean;
};
/** A run as the activity log lists it: everything but what it said, which is counted, and its keys. */
export type RunListed = Omit<Run, "said" | "did" | "calls" | "fetched" | "read" | "wrote" | "unlisted" | "led"> & {
    said: number;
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
    /** The newest runs of the app's server, oldest first, which the lines of `log` are the doing of. */
    runs: RunListed[];
    /** The subreddit that's shown: what its sidebar says of it. `type` is who it lets in, as Reddit names it. */
    subreddit: {
        id: string;
        name: string;
        subscribers: number;
        description: string;
        createdAt: number;
        type: string;
        /** Its title, empty where it hasn't one. */
        title: string;
        /** Where its icon and banner are to be loaded from, here. Empty where it hasn't one. */
        icon: string;
        banner: string;
        /** Its colours, 6-digit hex, empty where it hasn't one. */
        /** Reddit's Base, Key and Pinned post colors, and the banner's, as the config gives them. */
        baseColor: string;
        keyColor: string;
        pinnedColor: string;
        bannerBackgroundColor: string;
    };
    /** Who has joined it, by id. */
    joined: string[];
    /** Its rules, in the order moderators have them. */
    rules: {
        name: string;
        description: string;
    }[];
    /** Who moderates it, by name, the app's account among them. */
    moderators: string[];
    /** What a moderator may do, by name, where an app has narrowed it from everything: `[]` is nothing at all. */
    moderatorPermissions: Record<string, string[]>;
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
    /**
     * What each of them has posted and commented, on every subreddit there is, newest first and the newest 50, by
     * their id: what `getCommentsAndPostsByUser` reads of them.
     */
    history: Record<string, HistoryItem[]>;
    /** How far ahead of the real time the emulator's clock is, in milliseconds. Behind, where a snapshot saved earlier was taken up. */
    clock: number;
    /**
     * How long the app waits for what it asks, as a share of how long Reddit takes: `0` not at all, `1` as long as on
     * Reddit. `figures` is how long Reddit takes, in milliseconds: a page's request there and back, and one call of
     * Redis, the Reddit API, and the rest of the platform.
     */
    latency: {
        now: Latency;
        figures: LatencyFigures;
    };
    /** The project's own switches, menus, text boxes and buttons, as its config has them. What each is set to is the page's to keep. */
    devOptions: DevOption[];
    /** The file of the snapshot this Reddit was taken up from, where it was, which Reset takes up again. */
    takenUpFrom: string | undefined;
    settings: Setting[];
    /** Who's banned just now, by id. */
    banned: string[];
    /** Who's muted just now, by id. */
    muted: string[];
    /** Flair by user id. */
    userFlair: Record<string, Flair>;
    /** The post flair moderators have set up, which a post can be made with. `modOnly` is for moderators to give. */
    postFlair: {
        id: string;
        text: string;
        modOnly: boolean;
        backgroundColor: string;
        textColor: string;
    }[];
    /** The user flair moderators have set up, as `postFlair` is. */
    userFlairTemplates: {
        id: string;
        text: string;
        modOnly: boolean;
        backgroundColor: string;
        textColor: string;
    }[];
    /** The widgets in its sidebar, top to bottom. */
    widgets: SidebarWidget[];
    /** The reasons moderators give for removing something. */
    removalReasons: {
        id: string;
        title: string;
        message: string;
    }[];
    /** How it's set up, by the names Reddit's API has: what `subreddit.settings` reads and `updateSettings` changes. */
    subredditSettings: Record<string, unknown>;
    /** The subreddit's modmail, the newest first. */
    modmail: ModmailConversation[];
    moderation: Moderating;
    messages: Message[];
    /** The notifications the app has sent, oldest first, to be shown to whoever each is for. */
    notifications: {
        at: number;
        title: string;
        body: string;
        userId: string;
        link: string | undefined;
        optedIn: boolean;
        undelivered?: string;
    }[];
    /** Who has opted in to the app's notifications, by id. */
    notificationOptIns: string[];
    /** The post the app has badged in Reddit's games drawer, while the badge lasts. */
    gameBadge: {
        postId: string;
        expiresAt: number | undefined;
    } | undefined;
    /** What the app has said of the subreddit beside its name, while it lasts: an emoji, by its name, and a few words. */
    communityStatus: {
        emojiName: string;
        rich: Block[];
        expiresAt: number | undefined;
    } | undefined;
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
    /** What the app sells and what's been bought of it here, where devvit.json has `payments`. */
    payments?: Payments;
    /** Whether devvit.json asks for realtime: a page that connects without it gets nothing, there or here. */
    realtime: boolean;
    /**
     * Where the app may send somebody off Reddit without Reddit asking them first: devvit.json's
     * `permissions.canBypassLinkInterstitial`, `true` for anywhere or a list of sites.
     */
    linksLeave: boolean | string[];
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
/** `run` is the run of the app's server that answered, which a form it shows is sent as having come of. */
export type Called = {
    ok: boolean;
    status: number;
    ui: Ui;
    run: number;
};
/** What a moderator can do to a post or a comment. */
export type ModerationKind = "remove" | "spam" | "approve" | "lock" | "unlock" | "sticky" | "unsticky";
/** Every action, with what it takes and what it answers. An action that's refused answers 400 with `{ error }`. */
/** Something the app sells. The price is in Reddit Gold. */
export type Product = {
    sku: string;
    displayName: string;
    description?: string;
    price: number;
    accountingType: string; /** Where the emulator serves its picture, if it has one. */
    icon?: string;
};
/** Something somebody bought, or set out to. */
export type Order = {
    id: string;
    status: string;
    createdAt: number;
    updatedAt: number;
    buyer: string;
    sku: string;
    displayName: string;
    price: number;
    metadata: Record<string, string>;
};
export type Payments = {
    products: Product[];
    orders: Order[];
    refunds: boolean;
};
/**
 * What a page that asked to buy something is told, which is Devvit's own `OrderResultEvent`: `status` is 0 for one
 * that was called off, 1 for one that went through and 2 for one that didn't.
 */
export type OrderResult = {
    status: 0 | 1 | 2;
    orderId?: string;
    order?: {
        id: string;
        skus: string[];
        metadata: Record<string, string>;
    };
    errorMessage?: string;
};
export type Actions = {
    /** Joins the subreddit as whoever's viewing, or leaves it: what `getCurrentSubreddit` counts, and the app reads. */
    join: {
        takes: {
            joined: boolean;
        };
        gives: Record<string, never>;
    };
    /** Votes on a post or a comment as whoever's viewing: 1 up, -1 down, 0 takes the vote back. */
    vote: {
        takes: {
            targetId: string;
            direction: 1 | 0 | -1;
        };
        gives: {
            score: number;
        };
    };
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
    /**
     * Posts as whoever's viewing, as anyone can on Reddit: a text post, or a link post where `link` is given. Sends
     * PostSubmit and PostCreate.
     */
    post: {
        takes: {
            title: string;
            text?: string;
            link?: string;
            flairTemplateId?: string;
            nsfw?: boolean;
            spoiler?: boolean;
        };
        gives: {
            id: string;
        };
    };
    /** Changes the text of a text post or a comment, as its author does. Sends PostUpdate or CommentUpdate. */
    edit: {
        takes: {
            targetId: string;
            text: string;
        };
        gives: Record<string, never>;
    };
    /** Writes to the subreddit's moderators as whoever's viewing, which starts a conversation. Sends ModMail. */
    modmailSend: {
        takes: {
            subject: string;
            body: string;
        };
        gives: {
            id: string;
        };
    };
    /**
     * Writes in a modmail conversation, as whoever it's with or as a moderator. `internal` is a note only moderators
     * see. Sends ModMail.
     */
    modmailReply: {
        takes: {
            conversationId: string;
            body: string;
            internal?: boolean;
        };
        gives: Record<string, never>;
    };
    /** Archives a modmail conversation, as a moderator does, or takes it out of the archive. */
    modmailArchive: {
        takes: {
            conversationId: string;
            archived: boolean;
        };
        gives: Record<string, never>;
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
    /**
     * Says why something removed was removed, as a moderator does with "Add removal reason": one of the subreddit's
     * removal reasons, and a message to whoever wrote it, sent as a comment under it, in modmail, or not at all, as
     * the subreddit's Mod Team or as the moderator. `note` is kept about the author, and `lock` locks the comment the
     * message is sent as.
     */
    removalReason: {
        takes: {
            targetId: string;
            reasonId: string;
            message?: string;
            notify: "comment" | "modmail" | "none";
            as?: "team" | "moderator";
            note?: string;
            lock?: boolean;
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
    /** Buys something as whoever's viewing, which is what agreeing to Reddit's sheet comes to. `id` is the page's own name for the asking. */
    purchase: {
        takes: {
            postId?: string;
            id?: string;
            skus: string[];
            metadata?: Record<string, string>;
        };
        gives: OrderResult;
    };
    /** Gives the money back for an order, and tells the app's `refundOrder` if it has one. */
    refund: {
        takes: {
            orderId: string;
        };
        gives: Record<string, never>;
    };
    /**
     * Moves the clock on by `advance` milliseconds, running what came due on the way. Only on: what's happened can't be
     * made not to have, so time back is Reset's, which seeds it all again at the real time.
     */
    clock: {
        takes: {
            advance: number;
        };
        gives: {
            clock: number;
        };
    };
    /** Has the app wait for what it asks as long as on Reddit times `latency`: none at `0`. The seed never waits. */
    latency: {
        takes: {
            latency: Latency;
        };
        gives: {
            latency: Latency;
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
    /** Bans someone, for so many days, or for good with none. */
    ban: {
        takes: {
            targetUserId: string;
            reason?: string;
            days?: number;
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
    /**
     * Gives a post one of the subreddit's post flair templates, or with none takes its flair away, as a moderator
     * does, or its author where the template's theirs to give. Sends onPostFlairUpdate.
     */
    postFlair: {
        takes: {
            postId: string;
            flairTemplateId?: string;
        };
        gives: Record<string, never>;
    };
    /** Gives someone flair in the subreddit, as a moderator does, or with no text or CSS class takes it away. */
    flair: {
        takes: {
            targetUserId: string;
            text: string;
            cssClass?: string;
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
    /**
     * Sends a form's values to the app's endpoint for it. A form a menu item opened is about what that item was chosen
     * on: its post, or its comment, which brings the comment's post.
     * `from` is the run that showed the form, a menu item's or another form's, which this one is then said to come of.
     */
    form: {
        takes: {
            name: string;
            values: Record<string, unknown>;
            postId?: string;
            commentId?: string;
            from?: number;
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
};
export type ActionName = keyof Actions;
/** GET /__emu/find?post=: where a post is, by its id or the name the seed gave it, on whichever subreddit it's on. */
export type Found = {
    permalink: string | undefined;
};
/**
 * GET /__emu/bridge: what a page is to be loaded with. `name` is the context Reddit would hand it in the frame's name,
 * and `allow` what its frame gives it beyond what Reddit's does (`frameAllow` in the config).
 */
export type Bridge = {
    name: string;
    src: string;
    height: number;
    allow?: readonly string[] | undefined;
};
/** GET /__emu/log: the activity log by itself, which changes far more often than the rest of how things stand. */
export type LogLines = {
    log: LogEntry[];
    runs: RunListed[];
};
/** GET /__emu/run?id=: one run whole, with what the app said in it and the Redis keys it read and wrote. */
export type RunWhole = {
    run: Run | undefined;
};
/**
 * GET /__emu/runs?about=&did=&failed=&since=&kind=&name=&of=: the runs that are kept, oldest first, whole. `about`
 * keeps those that have to do with a name, an id or a Redis key, `did` those that did something the log's line for
 * has this in, `banuser` say, `failed` those Reddit wouldn't have taken the answer of
 * (`failed=0`, those it would), `since` those begun at that time or after, and `of` those on that subreddit.
 */
export type RunsKept = {
    runs: Run[];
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
/** GET /__emu/wiki: the wiki pages of the subreddit asked about, by name. */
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
 * /__emu/events, a WebSocket, each message JSON: what changed, to ask for again, or a message the app sent with
 * realtime.send. The first, on connecting, names everything.
 */
export type ShellEvent = {
    changed: Changed[];
} | {
    realtime: RealtimeEvent;
};
export type RealtimeEvent = {
    channel: string;
    data: unknown;
};
/**
 * How long the app waits for what it asks, as a share of how long Reddit takes: `0` is as quickly as this machine can,
 * `1` as long as on Reddit, and `2` twice as long.
 */
export type Latency = number;
/** How long each thing waits with Reddit's latency, in milliseconds. */
export type LatencyFigures = {
    request: number;
    redis: number;
    reddit: number;
    settings: number;
};
/**
 * The removal reason Reddit offers every subreddit's moderators beside their own, "Breaking platform rules", by its
 * id here. It isn't one of the subreddit's, so it isn't in `removalReasons`, and the app doesn't read it there.
 */
export type PlatformRules = "breaking-platform-rules";
