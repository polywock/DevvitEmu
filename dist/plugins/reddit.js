import { rendered } from "../html.js";
import { byteSize, LimitError, POST_DATA_OVERHEAD, REDDIT_LIMITS } from "../limits.js";
import { createModeration } from "./reddit-moderation.js";
import { createPeople } from "./reddit-people.js";
import { createWiki } from "./reddit-wiki.js";
import { subredditIdFor } from "../world.js";
const RUN_AS_USER = 1;
const seconds = (ms) => Math.floor(ms / 1000);
const header = (metadata, name) => metadata?.[name]?.values[0];
export function createReddit(world, limits = REDDIT_LIMITS) {
    /** Holds something to one of Reddit's size limits, and puts a refusal in the activity log as well as throwing it. */
    /** Refuses post data that's over Reddit's limit, as Reddit counts it and in Reddit's words. `validating` is how it words a change to a post that's there. */
    const holdPostData = (value, validating) => {
        const size = byteSize(value) + POST_DATA_OVERHEAD;
        if (value === undefined || size <= limits.postData)
            return;
        const where = validating ? "error validating UpdateDevvitPostRequest: rpc error: code = InvalidArgument desc = " : "";
        const error = new LimitError("postData", `3 INVALID_ARGUMENT: grpc invocation failed with status 3; ${where}custom post data size ${size} exceeds the limit of ${limits.postData} bytes`);
        world.record("error", error.message);
        throw error;
    };
    const redditUrl = (permalink) => `https://www.reddit.com${permalink}`;
    /** Who a request is made by: the viewer when the app asked to act as the user, else the app's own account. */
    const actor = (metadata, asUser) => {
        if (!asUser)
            return world.appUser;
        const id = header(metadata, "devvit-user");
        if (!id)
            throw new Error("devvit-emu: this call runs as the user, but nobody is logged in for this request");
        return world.userById(id) ?? world.addUser({ id, name: header(metadata, "devvit-user-name") ?? id.replace(/^t2_/, "") });
    };
    /** Someone's flair in the subreddit, as it comes with whatever they wrote. */
    const authorFlair = (authorId, at = world) => {
        const flair = at.userFlair.get(authorId);
        return flair
            ? { authorFlairText: flair.text, authorFlairCssClass: flair.cssClass, authorFlairTemplateId: flair.templateId, authorFlairBackgroundColor: flair.backgroundColor, authorFlairTextColor: flair.textColor, authorFlairType: "text", authorFlairRichtext: [] }
            : {};
    };
    /** Who's posting or commenting, which someone who's banned can't do as themselves. */
    const poster = (metadata, asUser) => {
        const user = actor(metadata, asUser);
        if (asUser && world.standing("banned", user))
            throw new Error(`devvit-emu: u/${user.name} is banned from r/${world.subreddit.name}, so nothing can be posted as them`);
        return user;
    };
    /** A post as Reddit hands it over. `at` is the subreddit it's on, when that isn't the request's. */
    const postThing = (post, at = world) => {
        const permalink = at.permalink(post);
        return {
            ...authorFlair(post.authorId, at),
            ...(post.flair
                ? { linkFlairText: post.flair.text, linkFlairCssClass: post.flair.cssClass, linkFlairTemplateId: post.flair.templateId || undefined, linkFlairBackgroundColor: post.flair.backgroundColor, linkFlairTextColor: post.flair.textColor, linkFlairType: "text", linkFlairRichtext: [] }
                : {}),
            id: post.id.slice(3),
            name: post.id,
            title: post.title,
            author: post.deleted ? "[deleted]" : post.authorName,
            authorFullname: post.deleted ? undefined : post.authorId,
            subreddit: post.subredditName,
            subredditId: post.subredditId,
            subredditNamePrefixed: `r/${post.subredditName}`,
            created: seconds(post.createdAt),
            createdUtc: seconds(post.createdAt),
            // A deleted post has no address of its own left.
            url: post.deleted ? "" : post.kind === "link" && post.link ? post.link : redditUrl(permalink),
            permalink,
            selftext: post.deleted ? "[deleted]" : post.body,
            // Only a text post has its text again as HTML.
            selftextHtml: post.kind === "self" ? rendered(post.deleted ? "[deleted]" : post.body) : undefined,
            score: post.score,
            ups: post.score,
            downs: 0,
            numComments: at.commentsOf(post.id).length,
            numReports: post.reports.length,
            over18: post.nsfw,
            spoiler: post.spoiler,
            locked: post.locked,
            stickied: post.stickied,
            archived: post.archived,
            hidden: post.hidden ?? false,
            edited: post.edited,
            quarantine: false,
            ignoreReports: post.ignoreReports ?? false,
            approved: post.approved,
            approvedAtUtc: post.approved ? seconds(post.createdAt) : 0,
            // As Reddit reads it back: taken down as spam is spam, and not "removed" as well.
            removed: post.removed && !post.spam,
            spam: post.spam,
            bannedAtUtc: post.removed ? seconds(Date.now()) : 0,
            // Reddit doesn't say who, only what they were to the post: whoever wrote it, or a moderator.
            removedBy: undefined,
            removedByCategory: post.deleted || !post.removed ? undefined : post.removedById === post.authorId ? "author" : "moderator",
            distinguished: post.distinguished || undefined,
            modReports: [],
            userReports: post.reports.map((reason) => [reason, 1]),
            gallery: [],
            thumbnail: "",
        };
    };
    const commentThing = (comment, at = world) => {
        const home = at.post(comment.postId) ?? { subredditName: at.subreddit.name, subredditId: at.subreddit.id };
        return {
            ...authorFlair(comment.authorId, at),
            id: comment.id.slice(3),
            name: comment.id,
            body: comment.deleted ? "[deleted]" : comment.body,
            bodyHtml: rendered(comment.deleted ? "[deleted]" : comment.body),
            author: comment.deleted ? "[deleted]" : comment.authorName,
            authorFullname: comment.deleted ? undefined : comment.authorId,
            parentId: comment.parentId,
            linkId: comment.postId,
            permalink: at.commentPermalink(comment),
            subreddit: home.subredditName,
            subredditId: home.subredditId,
            subredditNamePrefixed: `r/${home.subredditName}`,
            created: seconds(comment.createdAt),
            createdUtc: seconds(comment.createdAt),
            score: comment.score,
            ups: comment.score,
            downs: 0,
            distinguished: comment.distinguished || undefined,
            stickied: comment.stickied,
            locked: comment.locked,
            removed: comment.removed && !comment.spam,
            approved: comment.approved,
            edited: comment.edited,
            archived: false,
            spam: comment.spam,
            collapsed: false,
            scoreHidden: false,
            numReports: comment.reports.length,
            ignoreReports: comment.ignoreReports ?? false,
            modReports: [],
            userReports: comment.reports.map((reason) => [reason, 1]),
            replies: "",
        };
    };
    const userThing = (user) => ({
        id: user.id.slice(3),
        name: user.name,
        createdUtc: seconds(user.createdAt),
        linkKarma: 1,
        commentKarma: 1,
        totalKarma: 2,
        isMod: user.moderator,
        isEmployee: false,
        isGold: false,
        isSuspended: false,
        hasVerifiedEmail: true,
        over18: false,
        iconImg: user.snoovatar ?? "",
        snoovatarImg: user.snoovatar ?? "",
        snoovatarSize: [],
        acceptFollowers: true,
        prefShowSnoovatar: true,
    });
    /** The subreddit a request is made in. The shell only has the world's; a test may put a request anywhere. */
    const requestSubreddit = (metadata) => {
        const name = header(metadata, "devvit-subreddit-name") ?? world.subreddit.name;
        return { name, id: header(metadata, "devvit-subreddit") ?? subredditIdFor(name) };
    };
    const isHome = (name) => name.toLowerCase() === world.subreddit.name.toLowerCase();
    /**
     * The subreddit a call names, which an app can read whichever it is: the request's own, or any other there is on
     * this Reddit. One there isn't is answered as Reddit answers a name nobody has.
     */
    const placeNamed = (named, metadata) => {
        const name = String(named || world.subreddit.name).replace(/^r\//, "");
        // The one the app is installed on, or the one a test says its request is in.
        if (isHome(name) || name.toLowerCase() === requestSubreddit(metadata).name.toLowerCase())
            return world;
        const place = world.place(name);
        if (!place)
            throw new Error(`5 NOT_FOUND: grpc invocation failed with status 5; 404 Not Found (devvit-emu: there's no r/${name} on this Reddit. \`elsewhere\` in the emulator config puts a subreddit there that the app isn't installed on.)`);
        return place;
    };
    /**
     * What Reddit says to changing something outside the subreddit a request is for, in its words: a comment, a lock
     * or a post in another, even one the app is installed on and moderates. It names the request's own subreddit, by
     * its id for something done to a post or a comment and by its name for a post that's made.
     */
    const onlyHere = (current) => new Error(`2 UNKNOWN: this action is only allowed inside the current subreddit: ${current}`);
    const subredditThing = (name = world.subreddit.name, at = world) => ({
        id: (at.isHome(name) ? at.subreddit.id : subredditIdFor(name)).slice(3),
        name: at.isHome(name) ? at.subreddit.id : subredditIdFor(name),
        displayName: at.isHome(name) ? at.subreddit.name : name,
        displayNamePrefixed: `r/${name}`,
        title: name,
        description: "",
        publicDescription: "A subreddit that exists only on this machine.",
        createdUtc: seconds(at.subreddit.createdAt),
        // Private unless the config says otherwise, as the subreddit a playtest makes is.
        subredditType: at.subreddit.type,
        lang: "en",
        subscribers: at.subscribers.size,
        activeUserCount: 1,
        over18: false,
        url: `/r/${name}/`,
        // How it's dressed. A subreddit nobody has dressed has all of these, empty.
        bannerBackgroundColor: "",
        bannerBackgroundImage: "",
        bannerImg: "",
        communityIcon: "",
        headerTitle: "",
        keyColor: "",
        mobileBannerImage: "",
        primaryColor: "",
    });
    /**
     * What Reddit's newer API says of a subreddit, as two of them were recorded: a private one and a public one that
     * nobody had set up. They differed in their type and in video, which only the public one took, in posts and in
     * comments. That it's being public that allows video is a reading of those two, and not something Reddit said.
     */
    const subredditInfo = (at) => {
        const open = at.subreddit.type === "public";
        return {
            id: at.subreddit.id,
            name: at.subreddit.name,
            title: at.subreddit.name,
            description: "",
            type: at.subreddit.type.toUpperCase(),
            createdAt: new Date(at.subreddit.createdAt).toISOString(),
            detectedLanguage: "en",
            subscribersCount: at.subscribers.size,
            activeCount: 0,
            isNsfw: false,
            isQuarantined: false,
            isDiscoveryAllowed: true,
            isCrosspostingAllowed: true,
            isSpoilerAvailable: true,
            isEmojisEnabled: false,
            isArchivePostsEnabled: false,
            isPostingRestricted: true,
            isCommentingRestricted: false,
            isChatPostCreationAllowed: false,
            isChatPostFeatureEnabled: false,
            isPredictionAllowed: false,
            isPredictionContributorsAllowed: false,
            isPredictionsTournamentAllowed: false,
            allAllowedPostTypes: ["link", "image", ...(open ? ["video"] : []), "text", "spoiler", "poll", "gallery", "crosspost"],
            allowedMediaInComments: ["GIPHY", "STATIC", "ANIMATED", "EXPRESSION", ...(open ? ["VIDEO"] : [])],
            allowedPostCapabilities: ["AMA"],
            authorFlairSettings: { isEnabled: true, isSelfAssignable: false },
            postFlairSettings: { isEnabled: false, isSelfAssignable: false },
            wikiSettings: { wikiEditMode: null },
        };
    };
    /** Something by its id, to read. A post or a comment is found on whichever subreddit it is, as Reddit finds it. */
    const thing = (id) => {
        const there = id.startsWith("t3_") || id.startsWith("t1_") ? world.anywhere(id) : undefined;
        if (there)
            return "postId" in there.found ? { kind: "t1", data: commentThing(there.found, there.place) } : { kind: "t3", data: postThing(there.found, there.place) };
        if (id === world.subreddit.id)
            return { kind: "t5", data: subredditThing() };
        const place = id.startsWith("t5_") ? world.placeById(id) : undefined;
        return place && { kind: "t5", data: subredditThing(place.subreddit.name, place) };
    };
    /** A post of this subreddit's, to change. One on another subreddit is refused as Reddit refuses it. */
    const requirePost = (id) => {
        const post = world.post(id);
        if (!post && world.anywhere(id))
            throw onlyHere(world.subreddit.id);
        if (!post)
            throw new Error(`devvit-emu: no post ${id}`);
        return post;
    };
    /** A post or a comment of this subreddit's, for the calls that change either. */
    const target = (id) => {
        const found = id.startsWith("t1_") ? world.comment(id) : world.post(id);
        if (!found && world.anywhere(id))
            throw onlyHere(world.subreddit.id);
        if (!found)
            throw new Error(`devvit-emu: nothing with id ${id}`);
        return found;
    };
    const submitted = (post) => ({
        json: { errors: [], data: { id: post.id.slice(3), name: post.id, url: redditUrl(world.permalink(post)) } },
    });
    const submitCustomPost = (req, metadata) => {
        const asUser = req.runAs === RUN_AS_USER;
        const subreddit = requestSubreddit(metadata);
        if (req.sr && String(req.sr).toLowerCase() !== subreddit.name.toLowerCase())
            throw onlyHere(`r/${subreddit.name}`);
        holdTitle(req.title);
        holdPostData(req.postData?.developerData, false);
        const post = world.createPost({
            title: req.title,
            author: poster(metadata, asUser),
            subredditName: subreddit.name,
            subredditId: subreddit.id,
            kind: "custom",
            body: req.richtextFallback ?? "",
            postData: req.postData?.developerData,
            entry: req.postData?.splash?.entry ?? "default",
            styles: req.customPostStyles ?? undefined,
            nsfw: !!req.nsfw,
            spoiler: !!req.spoiler,
        });
        world.record("reddit", `u/${post.authorName} posted "${post.title}"`, { id: post.id, postData: post.postData });
        return submitted(post);
    };
    /** Refuses a title Reddit won't take, in Reddit's words, which come on two lines. */
    const holdTitle = (title) => {
        const text = String(title ?? "");
        if (!text.trim())
            throw new Error("2 UNKNOWN: Errors:\nNO_TEXT: Post title is required: title");
        if (text.length > 300)
            throw new Error("2 UNKNOWN: Errors:\nTOO_LONG: Post title cannot exceed 300 characters: title");
    };
    const submit = (req, metadata) => {
        const subreddit = requestSubreddit(metadata);
        if (req.sr && String(req.sr).toLowerCase() !== subreddit.name.toLowerCase())
            throw onlyHere(`r/${subreddit.name}`);
        holdTitle(req.title);
        const post = world.createPost({
            title: req.title,
            author: poster(metadata, req.runAs === RUN_AS_USER),
            subredditName: subreddit.name,
            subredditId: subreddit.id,
            kind: req.kind === "link" || req.url ? "link" : "self",
            body: req.text ?? richtextToText(req.richtextJson) ?? "",
            ...(req.richtextJson && !req.text ? { richtext: richtextOf(req.richtextJson) } : {}),
            link: req.url || undefined,
            nsfw: !!req.nsfw,
            spoiler: !!req.spoiler,
        });
        world.record("reddit", `u/${post.authorName} posted "${post.title}"`, { id: post.id });
        return submitted(post);
    };
    /** What Reddit says of a comment it won't take, in its words: which part of it, and Reddit's short name for what's wrong. */
    const invalid = (reason, shortName) => new Error(`3 INVALID_ARGUMENT: ValidationErrors([(Reason="${reason}", Field="body", ShortName="${shortName}", Code=400)])`);
    const comment = (req, metadata) => {
        const body = String(req.text || richtextToText(req.richtextJson) || "");
        if (!world.post(req.thingId) && !world.comment(req.thingId)) {
            if (world.anywhere(req.thingId))
                throw onlyHere(requestSubreddit(metadata).id);
            throw new Error(`2 UNKNOWN: could not determine parent subreddit of content with ID: ${req.thingId}`);
        }
        if (!body)
            throw invalid("Comment cannot be empty", "NO_TEXT");
        if (body.length > 10_000)
            throw invalid("Comment cannot exceed 10000 characters", "TOO_LONG");
        const parent = target(req.thingId);
        const created = world.createComment({
            parentId: parent.id,
            author: poster(metadata, req.runAs === RUN_AS_USER),
            body,
            // What it was written as is kept beside its text, so the shell can show it as Reddit would: its pictures too.
            ...(req.richtextJson && !req.text ? { richtext: richtextOf(req.richtextJson) } : {}),
        });
        world.record("reddit", `u/${created.authorName} commented`, { id: created.id, on: created.parentId, body: created.body });
        return { json: { errors: [], data: { things: [{ kind: "t1", data: commentThing(created) }] } } };
    };
    const editCustomPost = (req) => {
        const post = requirePost(req.thingId);
        holdPostData(req.postData?.developerData, true);
        if (req.postData)
            post.postData = req.postData.developerData;
        if (req.richtextFallback !== undefined)
            post.body = req.richtextFallback;
        world.changed();
        return { json: { errors: [], data: { things: [] } } };
    };
    const listing = (things) => ({ kind: "Listing", data: { children: things, after: undefined, before: undefined } });
    const feedListing = (req, metadata) => {
        const limit = Number(req.limit) || 25;
        // Whichever subreddit is named: an app can list another's posts as it lists its own.
        const place = placeNamed(req.subreddit, metadata);
        // One page holds everything the emulator has, so asking for the page after it finds nothing.
        if (req.after || req.before)
            return listing([]);
        return listing(place
            .feed()
            .slice(0, limit)
            .map((post) => ({ kind: "t3", data: postThing(post, place) })));
    };
    const flag = (key, value) => async (req) => {
        const found = target(req.id);
        if (key === "locked")
            world.moderate(value ? "lock" : "unlock", found, world.appUser);
        else if (!("postId" in found))
            world.mark(found, key, value, world.appUser);
        return {};
    };
    /** The kinds of thing a rule can be about. */
    const KINDS = new Set(["all", "link", "comment"]);
    /** What Reddit says to changing or taking away a rule there isn't. It was recorded for taking one away. */
    const noSuchRule = () => new Error("13 INTERNAL: grpc invocation failed with status 13; 500 Internal Server Error");
    /** A call that's taken and changes nothing that can be seen, which says so where it can be read. */
    const noted = (what) => async (req) => {
        world.record("reddit", what(req), "Nothing here shows it, and the app can't read it back. On Reddit it's so.");
        return {};
    };
    const LinksAndComments = {
        async Info(req) {
            return listing(req.thingIds.map(thing).filter((found) => found !== undefined));
        },
        async Submit(req, metadata) {
            return submit(req, metadata);
        },
        async SubmitCustomPost(req, metadata) {
            return submitCustomPost(req, metadata);
        },
        async Comment(req, metadata) {
            return comment(req, metadata);
        },
        async EditCustomPost(req) {
            return editCustomPost(req);
        },
        async EditUserText(req) {
            const found = target(req.thingId);
            world.edit(found, req.text ?? richtextToText(req.richtextJson), req.richtextJson && !req.text ? richtextOf(req.richtextJson) : undefined);
            const data = "postId" in found ? commentThing(found) : { ...postThing(found), body: found.body };
            return { json: { errors: [], data: { things: [{ kind: found.id.slice(0, 2), data }] } } };
        },
        async Del(req) {
            const found = target(req.id);
            if ("postId" in found)
                world.deleteComment(found);
            else
                world.deletePost(found);
            return {};
        },
        // `Comments` answers with the whole tree, so there's never anything left to ask for here.
        async MoreChildren() {
            return { json: { errors: [], data: { things: [] } } };
        },
        Lock: flag("locked", true),
        Unlock: flag("locked", false),
        MarkNSFW: flag("nsfw", true),
        UnmarkNSFW: flag("nsfw", false),
        Spoiler: flag("spoiler", true),
        Unspoiler: flag("spoiler", false),
        async SetSubredditSticky(req) {
            const post = requirePost(req.id);
            if (post.stickied !== !!req.state)
                world.moderate(req.state ? "sticky" : "unsticky", post, world.appUser);
            return {};
        },
        async Report(req) {
            world.report(target(req.thingId), String(req.reason ?? ""));
            return {};
        },
        async SetCustomPostStyles(req) {
            const post = requirePost(req.postId);
            post.styles = req.customPostStyles ? { ...post.styles, ...req.customPostStyles } : undefined;
            world.changed();
            return {};
        },
        async GetCustomPostStyles(req) {
            const there = world.anywhere(String(req.postId));
            return (there && !("postId" in there.found) ? there.found : requirePost(req.postId)).styles ?? {};
        },
        async GetUserPollOption() {
            return {};
        },
        // Hiding is the account's own, which here is the app's: it's what the app reads back as `hidden`.
        async Hide(req) {
            for (const id of String(req.id ?? "").split(","))
                target(id.trim()).hidden = true;
            world.changed();
            return {};
        },
        async Unhide(req) {
            for (const id of String(req.id ?? "").split(","))
                target(id.trim()).hidden = false;
            world.changed();
            return {};
        },
        // These change nothing the app can read back, and nothing the shell shows. So that one isn't taken for having
        // done something it didn't, each says in the activity log that it was asked.
        Save: noted((req) => `The app saved ${req.id}`),
        Unsave: noted((req) => `The app unsaved ${req.id}`),
        SendReplies: noted((req) => `The app turned replies to the inbox ${req.state ? "on" : "off"} for ${req.id}`),
        SetContestMode: noted((req) => `The app turned contest mode ${req.state ? "on" : "off"} for ${req.id}`),
        SetSuggestedSort: noted((req) => `The app set the suggested sort of ${req.id} to ${req.sort || "none"}`),
        SetCustomPostPreview: noted((req) => `The app set the preview of ${req.thingId}`),
        FollowPost: noted((req) => `The app ${req.follow ? "followed" : "unfollowed"} ${req.fullname}`),
        /**
         * Puts a post at the top of the subreddit, as a moderator does from "Add to highlights". On Reddit that's
         * the same as stickying it: a highlighted post reads back as stickied, a stickied one as highlighted, and
         * the moderation log calls both "sticky".
         */
        async AddPostToHighlights(req) {
            const post = requirePost(String(req.postId ?? ""));
            world.moderate("sticky", post, world.appUser, { expiresAt: req.expiresAt == null ? undefined : Number(req.expiresAt), label: req.label ?? undefined });
            return {};
        },
        async RemovePostFromHighlights(req) {
            const post = requirePost(String(req.postId ?? ""));
            if (post.stickied)
                world.moderate("unsticky", post, world.appUser);
            return {};
        },
    };
    const Moderation = {
        async Approve(req) {
            world.moderate("approve", target(req.id), world.appUser);
            return {};
        },
        async Remove(req) {
            world.moderate(req.spam ? "spam" : "remove", target(req.id), world.appUser);
            return {};
        },
        async Distinguish(req) {
            const found = target(req.id);
            found.distinguished = req.how === "no" ? "" : req.how === "yes" ? "moderator" : String(req.how ?? "moderator");
            // Pinning with the mark is for comments. A post's place at the top is its own business, and stays as it was.
            if ("postId" in found && req.sticky !== undefined && found.stickied !== !!req.sticky)
                world.moderate(req.sticky ? "sticky" : "unsticky", found, world.appUser);
            world.moderate("distinguish", found, world.appUser);
            const data = "postId" in found ? commentThing(found) : postThing(found);
            return { json: { errors: [], data: { things: [{ kind: found.id.slice(0, 2), data }] } } };
        },
        /** Holds something for moderators to look at: in the queue, and taken down meanwhile unless it's to be kept. */
        async Filter(req) {
            world.hold(target(req.id), world.appUser, !!req.keep);
            return {};
        },
        // Taken by Reddit, with nothing an app can read back afterwards. Each says in the log that it was asked.
        SnoozeReports: noted((req) => `The app snoozed reports of ${req.id} for "${req.reason}"`),
        UnsnoozeReports: noted((req) => `The app let reports of ${req.id} for "${req.reason}" through again`),
        UpdateCrowdControlLevel: noted((req) => `The app set how much of ${req.id}'s comments are folded away`),
        ShowComment: noted((req) => `The app showed ${req.id}, which had been folded away`),
        async IgnoreReports(req) {
            target(req.id).ignoreReports = true;
            world.changed();
            return {};
        },
        async UnignoreReports(req) {
            target(req.id).ignoreReports = false;
            world.changed();
            return {};
        },
    };
    const Subreddits = {
        /** A subreddit's rules, in order. Any subreddit's can be read. */
        async SubredditAboutRules(req, metadata) {
            const place = placeNamed(req.subreddit, metadata);
            return { rules: place.rules.map((rule, priority) => ({ shortName: rule.shortName, description: rule.description, descriptionHtml: rule.description ? rendered(rule.description) : "", kind: rule.kind, violationReason: rule.violationReason, priority, createdUtc: seconds(rule.createdAt) })) };
        },
        /**
         * Makes a rule. One by a name that's taken, or of a kind there isn't, is answered as if it had been made, and
         * isn't: that Reddit said nothing against either was recorded, and that it made neither is this's reading.
         */
        async AddSubredditRule(req) {
            const shortName = String(req.shortName ?? "");
            if (!world.rule(shortName) && KINDS.has(req.kind)) {
                world.rules.push({ shortName, description: String(req.description ?? ""), kind: req.kind, violationReason: String(req.violationReason || shortName), createdAt: Date.now() });
                world.changed();
            }
            return {};
        },
        /** Changes a rule. What's sent empty is left as it was, which is how Devvit sends what isn't to change. */
        async UpdateSubredditRule(req) {
            const rule = world.rule(String(req.oldShortName ?? ""));
            if (!rule)
                throw noSuchRule();
            if (req.shortName)
                rule.shortName = String(req.shortName);
            if (req.description)
                rule.description = String(req.description);
            if (KINDS.has(req.kind))
                rule.kind = req.kind;
            if (req.violationReason)
                rule.violationReason = String(req.violationReason);
            world.changed();
            return {};
        },
        async RemoveSubredditRule(req) {
            const at = world.rules.findIndex((rule) => rule.shortName === String(req.shortName ?? ""));
            if (at < 0)
                throw noSuchRule();
            world.rules.splice(at, 1);
            world.changed();
            return {};
        },
        /** Puts the rules in the order they're named in. One that isn't named keeps its place after those that are. */
        async ReorderSubredditRules(req) {
            const wanted = String(req.newRuleOrder ?? "").split(",");
            const place = (rule) => (wanted.includes(rule.shortName) ? wanted.indexOf(rule.shortName) : wanted.length);
            world.rules.sort((a, b) => place(a) - place(b));
            world.changed();
            return {};
        },
        /** The subreddits the app's account has joined, which are the ones it's installed on. */
        async SubredditsMineWhere(req) {
            if (req.after || req.before)
                return listing([]);
            return listing([...new Set([world, ...world.places()])].filter((place) => place.app).map((place) => ({ kind: "t5", data: subredditThing(place.subreddit.name, place) })));
        },
        /** The posts at the top of the subreddit, first first. */
        async GetHighlightedPosts() {
            // A label isn't handed back, whatever one was given: Reddit handed back none.
            return { highlightedPosts: world.highlighted().map((one) => ({ postId: one.postId, expiresAt: one.expiresAt })) };
        },
        /** Puts the highlights in another order. One that isn't named keeps its place after those that are. */
        async ReorderHighlightedPosts(req) {
            const wanted = (req.postIdsHighlightOrder ?? []);
            const place = (id) => (wanted.includes(id) ? wanted.indexOf(id) : wanted.length);
            world.highlights.sort((a, b) => place(a.postId) - place(b.postId));
            world.changed();
            return {};
        },
        async SubredditAbout(req, metadata) {
            const name = String(req.subreddit ?? world.subreddit.name).replace(/^r\//, "");
            const place = placeNamed(name, metadata);
            // A test may say its request is in a subreddit by any name, which is then this one by that name.
            return { kind: "t5", data: place === world ? subredditThing(name) : subredditThing(place.subreddit.name, place) };
        },
        async AboutWhere(req, metadata) {
            if (req.after || req.before)
                return listing([]);
            const wanted = req.user ? String(req.user).toLowerCase() : undefined;
            const users = req.where === "moderators" ? placeNamed(req.subreddit, metadata).moderators : [];
            return {
                kind: "Listing",
                data: {
                    children: users
                        .filter((user) => !wanted || user.name.toLowerCase() === wanted)
                        .map((user) => ({
                        kind: "t2",
                        data: { id: user.id, name: user.name, date: seconds(user.createdAt), modPermissions: ["all"] },
                    })),
                    after: undefined,
                    before: undefined,
                },
            };
        },
        async Subscribe(req, metadata) {
            const user = actor(metadata, true);
            if (req.action === "unsub")
                world.subscribers.delete(user.id);
            else
                world.subscribers.add(user.id);
            world.record("reddit", `u/${user.name} ${req.action === "unsub" ? "left" : "joined"} r/${world.subreddit.name}`);
            return {};
        },
    };
    const Users = {
        async UserAbout(req) {
            const user = world.userByName(String(req.username ?? ""));
            // The SDK takes these words to mean there's nobody by that name, and answers with nothing.
            if (!user)
                throw new Error("5 NOT_FOUND: grpc invocation failed with status 5; 404 Not Found");
            return { kind: "t2", data: userThing(user) };
        },
        async UserDataByAccountIds(req) {
            const users = {};
            for (const id of String(req.ids).split(",")) {
                const user = world.userById(id.trim());
                if (!user)
                    continue;
                users[id] = { name: user.name, createdUtc: seconds(user.createdAt), linkKarma: 1, commentKarma: 1, profileOver18: false };
            }
            return { users };
        },
        /** An account's trophies, of which one made here has none. */
        async UserTrophies(req) {
            if (!world.userByName(String(req.username ?? "")))
                throw new Error("5 NOT_FOUND: grpc invocation failed with status 5; 404 Not Found");
            return { kind: "TrophyList", data: { trophies: [] } };
        },
        async GetSnoovatarUrl(req) {
            return { url: world.userNamed(req.username).snoovatar ?? "" };
        },
    };
    const GraphQL = {
        async PersistedQuery(req) {
            if (req.operationName === "GetSubredditInfoByName" || req.operationName === "GetSubredditInfoById") {
                const byName = req.operationName === "GetSubredditInfoByName";
                const asked = String((byName ? req.variables?.name : req.variables?.id) ?? "");
                // Reddit answers with nothing for one there isn't, which the SDK says in words of its own.
                const place = byName ? (isHome(asked) ? world : world.place(asked)) : asked === world.subreddit.id ? world : world.placeById(asked);
                return { data: { [byName ? "subredditInfoByName" : "subredditInfoById"]: place && subredditInfo(place) }, errors: [] };
            }
            // What Reddit's newer API says of things the emulator has nothing of: each as Reddit answered about a
            // subreddit and an app's account that nobody had dressed up.
            if (req.operationName === "GetThumbnailV2")
                return { data: { postInfoById: { thumbnailV2: { attribution: null, image: null, isObfuscatedDefault: false } } }, errors: [] };
            if (req.operationName === "GetUserSocialLinks")
                return { data: { user: { profile: { socialLinks: [] } } }, errors: [] };
            // A subreddit has no leaderboard unless it's been given one, which the SDK says in words of its own.
            if (req.operationName === "GetSubredditLeaderboard")
                return { data: { subredditInfoById: {} }, errors: [] };
            if (req.operationName === "GetSubredditStyles")
                return { data: { subredditInfoById: { styles: Object.fromEntries(STYLES.map((name) => [name, null])) } }, errors: [] };
            if (req.operationName === "CreateShareUrl") {
                const url = String(req.variables?.input?.url ?? "").replace(/[?#].*$/, "").replace(/\/$/, "");
                // A short code, different every time, as Reddit's is.
                return { data: { createShareUrl: { ok: true, shareUrl: `${url}/s/${Math.random().toString(36).slice(2, 12)}` } }, errors: [] };
            }
            if (req.operationName === "SetSuggestedSort") {
                // Kept nowhere the app can read it back from. It's said in the log, as the rest of that kind are.
                const input = req.variables?.input ?? {};
                const post = world.post(String(input.postId ?? ""));
                if (post)
                    world.record("reddit", `The app set the suggested sort of ${post.id} to ${input.sort || "none"}`, "Nothing here shows it, and the app can't read it back. On Reddit it's so.");
                return { data: { setSuggestedSort: { ok: !!post } }, errors: post ? [] : [{ code: "NOT_FOUND", message: `devvit-emu: no post ${input.postId}` }] };
            }
            if (req.operationName === "GetDevvitPostData") {
                const there = world.anywhere(String(req.variables?.id ?? ""));
                const post = there && !("postId" in there.found) ? there.found : undefined;
                return {
                    data: { postInfoById: { devvit: { postData: post?.postData ? JSON.stringify({ developerData: post.postData }) : undefined } } },
                    errors: [],
                };
            }
            throw notEmulated("GraphQL", String(req.operationName));
        },
    };
    const UserActions = {
        async SubmitCustomPost(req, metadata) {
            return submitCustomPost({ ...req, runAs: RUN_AS_USER }, metadata);
        },
        async Submit(req, metadata) {
            return submit({ ...req, runAs: RUN_AS_USER }, metadata);
        },
        async Comment(req, metadata) {
            return comment({ ...req, runAs: RUN_AS_USER }, metadata);
        },
        async EditCustomPost(req) {
            return editCustomPost(req);
        },
    };
    const Listings = {
        async Hot(req, metadata) {
            return feedListing(req, metadata);
        },
        async New(req, metadata) {
            return feedListing(req, metadata);
        },
        async Rising(req, metadata) {
            return feedListing(req, metadata);
        },
        async Best(req, metadata) {
            return feedListing(req, metadata);
        },
        async Sort(req, metadata) {
            return feedListing(req, metadata);
        },
        /** Posts with what's looked for in their title or their text, in the subreddit named, or in all there are. */
        async SearchPosts(req, metadata) {
            if (req.after || req.before)
                return listing([]);
            const everywhere = !req.restrictSr || String(req.subreddit ?? "").toLowerCase() === "all";
            const places = everywhere ? [...new Set([world, ...world.places()])] : [placeNamed(req.subreddit, metadata)];
            const words = String(req.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
            const found = places.flatMap((place) => place.feed().filter((post) => words.length > 0 && words.every((word) => `${post.title}\n${post.body}`.toLowerCase().includes(word))).map((post) => ({ kind: "t3", data: postThing(post, place) })));
            return listing(found.slice(0, Number(req.limit) || 25));
        },
        /** A post, and the other posts of the same link. */
        async Duplicates(req) {
            const there = world.anywhere(`t3_${req.article}`);
            const post = there && !("postId" in there.found) ? there.found : undefined;
            if (!post || post.deleted)
                throw new Error(`no post t3_${req.article}`);
            const others = post.link ? [...new Set([world, ...world.places()])].flatMap((place) => place.feed().filter((other) => other.id !== post.id && other.link === post.link).map((other) => ({ kind: "t3", data: postThing(other, place) }))) : [];
            return { listings: [listing([{ kind: "t3", data: postThing(post, there.place) }]), listing(req.after || req.before ? [] : others)] };
        },
        /**
         * A post's comments as Reddit hands them over: each with its replies inside it, oldest first. `comment` asks
         * for one comment and what's under it. Everything comes in one answer, so there's never "more" to fetch.
         */
        async Comments(req) {
            // On whichever subreddit the post is: its comments are read from another as the post is.
            const there = world.anywhere(`t3_${req.article}`);
            const post = there && !("postId" in there.found) ? there.found : undefined;
            const place = there?.place ?? world;
            if (!post || post.deleted)
                throw new Error(`no post t3_${req.article}`);
            // Deleted comments stay in the tree, as "[deleted]", so their replies still have somewhere to hang.
            const all = [...place.comments.values()].filter((comment) => comment.postId === post.id).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
            const thing = (comment, depth) => ({
                kind: "t1",
                data: { ...commentThing(comment, place), depth, replyList: listing(all.filter((reply) => reply.parentId === comment.id).map((reply) => thing(reply, depth + 1))) },
            });
            const asked = req.comment ? place.comment(`t1_${req.comment}`) : undefined;
            if (req.comment && asked?.postId !== post.id)
                throw new Error(`no comment t1_${req.comment} on ${post.id}`);
            const children = asked ? [thing(asked, 0)] : all.filter((comment) => comment.parentId === post.id).map((comment) => thing(comment, 0));
            return { listings: [listing([{ kind: "t3", data: postThing(post, place) }]), listing(children)] };
        },
    };
    // The rest of the API is in files of its own, by what it's about. Where one adds to a service above, it joins it.
    const kit = { world, postThing, commentThing, userThing, listing, actor, target };
    const people = createPeople(kit);
    const moderation = createModeration(kit);
    Object.assign(Users, people.Users, moderation.Users);
    Object.assign(Moderation, moderation.Moderation);
    Object.assign(Subreddits, moderation.Subreddits);
    return { LinksAndComments, Moderation, Subreddits, Users, GraphQL, UserActions, Listings, Flair: people.Flair, PrivateMessages: people.PrivateMessages, ModNote: moderation.ModNote, Wiki: createWiki(kit).Wiki };
}
/** Every part of how a subreddit is dressed, as Reddit names them. One nobody has dressed has all of them, empty. */
const STYLES = [
    "backgroundColor", "backgroundImage", "backgroundImagePosition", "bannerBackgroundColor", "bannerBackgroundImage", "bannerBackgroundImagePosition", "bannerCommunityName",
    "bannerCommunityNameFormat", "bannerHeight", "bannerOverlayColor", "bannerPositionedImage", "bannerPositionedImagePosition", "bannerShowCommunityIcon", "highlightColor", "icon",
    "legacyBannerBackgroundImage", "legacyPrimaryColor", "menuBackgroundBlur", "menuBackgroundColor", "menuBackgroundImage", "menuBackgroundOpacity", "menuLinkColorActive",
    "menuLinkColorHover", "menuLinkColorInactive", "menuPosition", "mobileBannerImage", "mobileKeyColor", "postBackgroundColor", "postBackgroundImage", "postBackgroundImagePosition",
    "postDownvoteCountColor", "postDownvoteIconActive", "postDownvoteIconInactive", "postPlaceholderImage", "postPlaceholderImagePosition", "postTitleColor", "postUpvoteCountColor",
    "postUpvoteIconActive", "postUpvoteIconInactive", "postVoteIcons", "primaryColor", "secondaryBannerPositionedImage", "sidebarWidgetBackgroundColor", "sidebarWidgetHeaderColor",
    "submenuBackgroundColor", "submenuBackgroundStyle",
];
export const notEmulated = (service, method) => new Error(`devvit-emu: the Reddit call ${service}.${method} isn't emulated yet. Try that path with devvit playtest, and ask for it at https://github.com/polywock/devvit-emu/issues.`);
/** Rich text as it was sent, read if it came as text, or nothing if it can't be. */
export function richtextOf(richtext) {
    if (typeof richtext !== "string")
        return richtext || undefined;
    try {
        return JSON.parse(richtext);
    }
    catch {
        return undefined;
    }
}
/** The plain text of Reddit's rich-text JSON, enough for the emulator's feed to show something readable. */
export function richtextToText(richtext) {
    if (!richtext)
        return "";
    let parsed = richtext;
    if (typeof richtext === "string") {
        try {
            parsed = JSON.parse(richtext);
        }
        catch {
            return richtext;
        }
    }
    const out = [];
    const walk = (node) => {
        if (Array.isArray(node))
            return node.forEach(walk);
        if (!node || typeof node !== "object")
            return;
        const { t, c, document } = node;
        if (typeof t === "string")
            out.push(t);
        walk(c);
        walk(document);
        if (node.e === "par")
            out.push("\n");
    };
    walk(parsed);
    return out.join("").trim();
}
