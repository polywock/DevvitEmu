// What a trigger carries, as Reddit sent it to an app on Reddit, field for field (test/cases/triggers.ts), and when
// it's sent: what happening in a subreddit sets one off. The emulator and the test platform both send these, so they
// send the same. And the rules Reddit's bridge to an app's server holds what the server answers to.
/** Who a subreddit lets in, as Devvit numbers it for a trigger: `SubredditType` in `@devvit/protos`. */
const SUBREDDIT_TYPES = { archived: 0, employees_only: 1, gold_only: 2, gold_restricted: 3, private: 4, public: 5, restricted: 6, user: 7 };
/**
 * The triggers of one subreddit: what each carries, made from how things are in `world` when it's sent, and `wire`,
 * which has `send` told of each one as what sets it off happens there. `defaultUser` is who a trigger sent by hand
 * is from when it isn't said.
 */
export function triggersOf(world, appName, defaultUser) {
    const userV2 = (user) => user && {
        id: user.id,
        name: user.name,
        // What a config said of them, as their profile has it. Reddit's record says only that each is there and
        // of its kind, so an account nobody dressed up has what it always had.
        isGold: user.profile?.premium ?? false,
        snoovatarImage: user.snoovatar ?? "",
        url: `https://www.reddit.com/user/${user.name}`,
        spam: false,
        banned: false,
        suspended: user.profile?.suspended ?? false,
        karma: user.profile?.linkKarma !== undefined || user.profile?.commentKarma !== undefined ? (user.profile.linkKarma ?? 1) + (user.profile.commentKarma ?? 1) : 0,
        iconImage: "",
        description: user.profile?.about ?? "",
        // Reddit's numbers for whose account it is: 1 a person's, 3 an app's.
        accountType: user.app ? 3 : 1,
        flair: world.userFlair.has(user.id) ? { userId: user.id, subredditId: world.subreddit.id, ...world.userFlair.get(user.id) } : undefined,
    };
    const subredditV2 = () => ({
        id: world.subreddit.id,
        name: world.subreddit.name,
        // As the app reads them: its title where it's been given one, and its name where it hasn't, as an undressed
        // one was recorded, and what its sidebar says of it.
        title: world.subreddit.title || world.subreddit.name,
        description: world.subreddit.description,
        nsfw: false,
        // Devvit's own numbers for who a subreddit lets in, `SubredditType` in its protos. A playtest's, the one
        // recorded, is private.
        type: SUBREDDIT_TYPES[world.subreddit.type] ?? SUBREDDIT_TYPES.private,
        spam: false,
        quarantined: false,
        topics: ["Unclassified"],
        rating: 0,
        subscribersCount: world.subscribers.size,
        permalink: `/r/${world.subreddit.name}`,
    });
    /**
     * What `onAppUpgrade` carries, as Reddit was recorded sending it (the `upgraded` suite): whoever installed the new
     * version by their id alone, and the subreddit by its id and name, with the rest of each left empty, where every
     * other trigger has them whole.
     */
    const upgraded = (by) => ({
        installer: by && { id: by.id, name: "", isGold: false, snoovatarImage: "", url: "", spam: false, banned: false, suspended: false, karma: 0, iconImage: "", description: "", accountType: 0 },
        subreddit: { ...subredditV2(), title: "", permalink: "", topics: [], type: 0 },
    });
    /**
     * A post's flair as a trigger gives it: every part there, and empty where there's none. The colour of the text is
     * given only with a colour behind it, so the "dark" the SDK sends with every flair doesn't show by itself.
     */
    const flairV2 = (flair) => ({
        text: flair?.text ?? "",
        cssClass: flair?.cssClass ?? "",
        templateId: flair?.templateId ?? "",
        backgroundColor: flair?.backgroundColor ?? "",
        textColor: flair?.backgroundColor ? flair.textColor : "",
    });
    const postV2 = (post) => ({
        id: post.id,
        title: post.title,
        selftext: post.body,
        nsfw: post.nsfw,
        authorId: post.authorId,
        crowdControlLevel: 0,
        numReports: world.reportCount(post),
        isGallery: false,
        isMeta: false,
        createdAt: post.createdAt,
        isApproved: post.approved,
        isArchived: false,
        // Reddit's numbers: 4 for a moderator's mark, 1 for an admin's, 0 for none.
        distinguished: post.distinguished === "admin" ? 1 : post.distinguished ? 4 : 0,
        ignoreReports: false,
        // A post of an app's own kind is a text post as far as a trigger is concerned.
        isSelf: post.kind !== "link",
        linkFlair: flairV2(post.flair),
        isVideo: false,
        isLocked: post.locked,
        isSpoiler: post.spoiler,
        subredditId: world.subreddit.id,
        upvotes: post.score,
        downvotes: 0,
        url: post.link ?? world.permalink(post),
        isSticky: post.stickied,
        // Removed by a moderator, as Reddit uses the word here, whether or not as spam.
        spam: post.spam || post.removed,
        deleted: post.deleted,
        languageCode: "en",
        updatedAt: 0,
        media: { type: "" },
        gildings: 0,
        score: post.score,
        numComments: world.commentsOf(post.id).length,
        thumbnail: "",
        crosspostParentId: "",
        permalink: world.permalink(post),
        isPoll: false,
        isPromoted: false,
        isMultiMedia: false,
        type: post.kind === "link" ? "link" : "text",
        unlisted: false,
        galleryImages: [],
        isImage: false,
        mediaUrls: [],
        isClubContent: false,
    });
    const commentV2 = (comment) => ({
        id: comment.id,
        parentId: comment.parentId,
        body: comment.body,
        author: comment.authorId,
        numReports: world.reportCount(comment),
        collapsedBecauseCrowdControl: false,
        spam: comment.spam || comment.removed,
        deleted: comment.deleted,
        createdAt: comment.createdAt,
        upvotes: comment.score,
        downvotes: 0,
        languageCode: "",
        // Reddit sends -1 here even for a comment that has been edited.
        lastModifiedAt: -1,
        gilded: false,
        score: comment.score,
        // Not the address a comment has elsewhere, with the post's title in it. A trigger's has the word "comment".
        permalink: `/r/${world.subreddit.name}/comments/${comment.postId.slice(3)}/comment/${comment.id.slice(3)}/`,
        hasMedia: false,
        postId: comment.postId,
        subredditId: world.subreddit.id,
        elementTypes: ["text"],
        mediaUrls: [],
    });
    /** Who took something down, and why, as Reddit numbers them. The why has only ever come as "unknown". */
    const BY_ITS_AUTHOR = 1;
    const BY_A_MODERATOR = 3;
    const REASON_NOT_GIVEN = 4;
    /** What a delete trigger carries: what was taken down, and by whom. One place, for the ones sent by themselves and by hand. */
    const postGone = (post, source) => ({ postId: post.id, author: userV2(world.userById(post.authorId)), createdAt: new Date(post.createdAt), deletedAt: new Date(), source, reason: REASON_NOT_GIVEN });
    const commentGone = (comment, source) => ({ commentId: comment.id, postId: comment.postId, parentId: comment.parentId, author: userV2(world.userById(comment.authorId)), createdAt: new Date(comment.createdAt), deletedAt: new Date(), source, reason: REASON_NOT_GIVEN });
    const wire = (send) => {
        world.on("post:created", (post) => {
            const payload = () => ({ post: postV2(post), author: userV2(world.userById(post.authorId)) });
            send("onPostSubmit", payload);
            send("onPostCreate", payload);
        });
        world.on("post:deleted", (post) => {
            send("onPostDelete", () => postGone(post, BY_ITS_AUTHOR));
        });
        world.on("comment:created", (comment) => {
            const post = world.post(comment.postId);
            const payload = () => ({ comment: commentV2(comment), author: userV2(world.userById(comment.authorId)), post: post && postV2(post) });
            send("onCommentSubmit", payload);
            send("onCommentCreate", payload);
        });
        world.on("comment:deleted", (comment) => {
            send("onCommentDelete", () => commentGone(comment, BY_ITS_AUTHOR));
        });
        world.on("comment:created", (comment) => {
            // An app naming itself doesn't count.
            const mentions = comment.authorId === world.appUser.id ? undefined : mentionsIn(comment.body);
            if (mentions)
                send("onMentionInCommentCreate", () => ({ ...events.comment(comment), mentions }));
        });
        // `previousBody` was empty in the one case of each that was recorded: the app editing its own text post or
        // comment once, seconds after making it. A later edit, a second one, and somebody else's weren't asked, so it's
        // empty for those too, which may not be what Reddit sends.
        world.on("post:edited", (post) => send("onPostUpdate", () => ({ ...events.post(post), previousBody: "" })));
        world.on("comment:edited", (comment) => send("onCommentUpdate", () => ({ ...events.comment(comment), previousBody: "" })));
        world.on("post:marked", (post, what, by) => {
            // The author here is whoever changed it, which needn't be who posted it.
            if (what === "nsfw")
                send("onPostNsfwUpdate", () => ({ post: postV2(post), author: userV2(by), isNsfw: post.nsfw }));
            else
                send("onPostSpoilerUpdate", () => ({ post: postV2(post), author: userV2(by), isSpoiler: post.spoiler }));
        });
        // A report doesn't say who made it.
        world.on("post:reported", (post, reason) => send("onPostReport", () => ({ post: postV2(post), reason })));
        world.on("comment:reported", (comment, reason) => send("onCommentReport", () => ({ comment: commentV2(comment), reason })));
        world.on("moderated", (done) => {
            send("onModAction", () => events.moderation(done));
            // Reddit sends this one twice over, the same both times.
            if (done.action === "sticky")
                send("onModAction", () => events.moderation(done));
            // A removal is also a deletion as far as the delete triggers go, made by a moderator rather than the author.
            const spam = done.action.startsWith("spam");
            if (done.post && (spam || done.action === "removelink")) {
                const post = done.post;
                send("onPostDelete", () => postGone(post, BY_A_MODERATOR));
            }
            if (done.comment && (spam || done.action === "removecomment")) {
                const comment = done.comment;
                send("onCommentDelete", () => commentGone(comment, BY_A_MODERATOR));
            }
        });
        // The author here is whoever changed the flair, and the flair is on the post, where no flair at all means cleared.
        world.on("post:flaired", (post, by) => send("onPostFlairUpdate", () => ({ post: postV2(post), author: userV2(by) })));
        // The author here is a name, where everywhere else it's a user.
        world.on("post:filtered", (post, reason) => send("onAutomoderatorFilterPost", () => ({ post: postV2(post), removedAt: new Date(), reason, author: post.authorName })));
        world.on("comment:filtered", (comment, reason) => send("onAutomoderatorFilterComment", () => ({ comment: commentV2(comment), removedAt: new Date(), reason, author: comment.authorName })));
        world.on("modmail", (conversation, message) => send("onModMail", () => events.modmail(conversation, message)));
    };
    /** The parts several events share, each a snapshot of how things are when it's sent. */
    const events = {
        post: (post) => ({ post: postV2(post), author: userV2(world.userById(post.authorId)) }),
        comment: (comment) => {
            const post = world.post(comment.postId);
            return { comment: commentV2(comment), author: userV2(world.userById(comment.authorId)), post: post && postV2(post) };
        },
        /**
         * A message written in modmail. Reddit's own wasn't recorded: what it calls a conversation's state and an
         * author's type here is modmail's own words for them, and the ids are given whole, as an app is given them
         * when it starts a conversation.
         */
        modmail: (conversation, message) => ({
            messageAuthor: userV2(world.userById(message.authorId)),
            createdAt: new Date(message.at),
            messageAuthorType: message.as,
            conversationState: ["new", "inprogress", "archived"][conversation.state] ?? "new",
            conversationType: conversation.type,
            isAutoGenerated: conversation.auto,
            conversationSubreddit: subredditV2(),
            conversationId: `ModmailConversation_${conversation.id}`,
            messageId: `ModmailMessage_${message.id}`,
        }),
        moderation: (done) => {
            const target = done.comment ?? done.post;
            return {
                action: done.action,
                actionedAt: new Date(),
                moderator: userV2(done.moderator),
                targetUser: userV2(done.user ?? (target && world.userById(target.authorId))),
                targetPost: done.post && postV2(done.post),
                // What a comment is made of is left out here, where the comment's own triggers say it.
                targetComment: done.comment && { ...commentV2(done.comment), elementTypes: [] },
            };
        },
    };
    /** The app's own username where a comment calls on it, with whatever follows on that line as its arguments. */
    const mentionsIn = (body) => {
        const items = [...body.matchAll(new RegExp(`(?:^|[^\\w/])/?u/${appName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])([^\\n]*)`, "gi"))].map((match) => {
            const raw = (match[1] ?? "").trim();
            return { user: userV2(world.appUser), params: { raw, args: raw ? raw.split(/\s+/) : [] } };
        });
        return items.length ? { items } : undefined;
    };
    /**
     * What a trigger sent by hand carries: the event Reddit would send, about the post or comment given, or the newest
     * there is. For the triggers nothing in the emulator sets off yet, and for trying a handler without the lead-up.
     */
    const handSent = (name, by, post, comment) => {
        const about = name.replace(/^on/, "");
        const needPost = () => post ?? world.feed(true)[0] ?? fail(`There's no post to send ${name} about`);
        const needComment = () => comment ?? [...world.comments.values()].filter((found) => !found.deleted && (!post || found.postId === post.id)).at(-1) ?? fail(`There's no comment to send ${name} about`);
        const fail = (text) => {
            throw new Error(text);
        };
        switch (about) {
            case "AppInstall":
                return { installer: userV2(by ?? defaultUser()) };
            case "AppUpgrade":
                return upgraded(by ?? defaultUser());
            case "PostSubmit":
            case "PostCreate":
            case "PostFlairUpdate":
                return events.post(needPost());
            case "PostUpdate":
                return { ...events.post(needPost()), previousBody: "" };
            case "PostNsfwUpdate":
                return { ...events.post(needPost()), isNsfw: needPost().nsfw };
            case "PostSpoilerUpdate":
                return { ...events.post(needPost()), isSpoiler: needPost().spoiler };
            case "PostReport":
                return { post: postV2(needPost()), reason: "Sent by hand from devvit-emu" };
            case "PostDelete":
                return postGone(needPost(), BY_ITS_AUTHOR);
            case "CommentSubmit":
            case "CommentCreate":
                return events.comment(needComment());
            case "CommentUpdate":
                return { ...events.comment(needComment()), previousBody: "" };
            case "CommentReport":
                return { comment: commentV2(needComment()), reason: "Sent by hand from devvit-emu" };
            case "CommentDelete":
                return commentGone(needComment(), BY_ITS_AUTHOR);
            case "MentionInCommentCreate":
                return { ...events.comment(needComment()), mentions: mentionsIn(needComment().body) ?? { items: [{ user: userV2(world.appUser), params: { raw: "", args: [] } }] } };
            case "ModAction":
                return events.moderation({ action: "approvelink", moderator: by ?? world.appUser, post: needPost() });
            case "AutomoderatorFilterPost":
                return { post: postV2(needPost()), removedAt: new Date(), reason: "Sent by hand from devvit-emu", author: needPost().authorName };
            case "AutomoderatorFilterComment":
                return { comment: commentV2(needComment()), removedAt: new Date(), reason: "Sent by hand from devvit-emu", author: needComment().authorName };
            case "ModMail": {
                // About the conversation that was last written in, or a notice with nothing behind it to fetch where
                // there's none.
                const latest = [...world.modmail].sort((a, b) => b.updatedAt - a.updatedAt)[0];
                const said = latest?.messages.at(-1);
                if (latest && said)
                    return events.modmail(latest, said);
                return {
                    messageAuthor: userV2(by ?? defaultUser()),
                    createdAt: new Date(),
                    messageAuthorType: "participant_user",
                    conversationState: "new",
                    conversationType: "sr_user",
                    isAutoGenerated: false,
                    conversationSubreddit: subredditV2(),
                    conversationId: "ModmailConversation_emu1",
                    messageId: "ModmailMessage_emu1",
                };
            }
            default:
                return {};
        }
    };
    return { userV2, subredditV2, postV2, commentV2, upgraded, events, wire, handSent };
}
/** The body a trigger is sent with: its kind, the subreddit, and what it carries. */
export const triggerBody = (name, subreddit, payload) => ({ type: name.replace(/^on/, ""), subreddit, ...payload });
/**
 * Takes what the app answered at one of the platform-only endpoints, the ones behind triggers, tasks, menu items,
 * forms, settings and orders. Devvit's own bridge to an app's server is particular about these answers
 * (`fetch-webbit.js` in @devvit/build-pack): nothing at all, or a JSON object that says its type and its length.
 * Anything else it refuses, an answer with a status other than 2xx included, and whatever the app said is lost. The
 * refusals here are the bridge's own, word for word.
 */
export function takeAnswer(endpoint, response) {
    const { status, statusText, type, length, text } = response;
    const brief = text.length > 256 ? `${text.slice(0, 256)}…` : text;
    let data;
    let refused;
    if (status === 404)
        refused = `HTTP status 404: ensure the server handles the \`${endpoint}\` endpoint${text ? `; body: ${brief}` : ""}`;
    else if (status < 200 || status > 299)
        refused = `HTTP status ${status}: ${statusText}${text ? `; body: ${brief}` : ""}`;
    else if (text) {
        // A server that writes its headers before its body leaves the length off, unless it's told to say it.
        if (!Number(length))
            refused = `Content-Length header "${length}" but greater than zero required for nonempty response`;
        else if (!type?.includes("application/json"))
            refused = `Content-Type header "${type}" but only "application/json" is supported`;
        else {
            try {
                data = JSON.parse(text);
            }
            catch {
                refused = `an unparsable JSON body: ${brief}`;
            }
            if (!refused && (!data || typeof data !== "object" || Array.isArray(data)))
                refused = `an unrecognized JSON body instead of an object \`{}\`: ${brief}`;
        }
    }
    if (!refused)
        return { ok: true, status, data, text };
    return { ok: false, status, data: undefined, text: `Failed to POST to Node.js server endpoint ${endpoint}; server responded with ${refused}` };
}
