import { createHash } from "node:crypto";
import { rendered } from "../html.js";
import { byteSize, LimitError, POST_DATA_OVERHEAD, REDDIT_LIMITS } from "../limits.js";
import { createModeration } from "./reddit-moderation.js";
import { createPeople } from "./reddit-people.js";
import { createModmail } from "./reddit-modmail.js";
import { createWidgets } from "./reddit-widgets.js";
import { createWiki } from "./reddit-wiki.js";
import { STYLES_HOST, subredditIdFor } from "../world.js";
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
        // Written by an account that's since been deleted: nobody's now, and its text gone with them.
        const orphaned = at.userById(post.authorId)?.profile?.deleted === true;
        return {
            ...authorFlair(post.authorId, at),
            ...(post.flair
                ? { linkFlairText: post.flair.text, linkFlairCssClass: post.flair.cssClass, linkFlairTemplateId: post.flair.templateId || undefined, linkFlairBackgroundColor: post.flair.backgroundColor, linkFlairTextColor: post.flair.textColor, linkFlairType: "text", linkFlairRichtext: [] }
                : {}),
            id: post.id.slice(3),
            name: post.id,
            title: post.title,
            author: post.deleted || orphaned ? "[deleted]" : post.authorName,
            authorFullname: post.deleted || orphaned ? undefined : post.authorId,
            subreddit: post.subredditName,
            subredditId: post.subredditId,
            subredditNamePrefixed: `r/${post.subredditName}`,
            created: seconds(post.createdAt),
            createdUtc: seconds(post.createdAt),
            // A deleted post has no address of its own left.
            url: post.deleted ? "" : post.kind === "link" && post.link ? post.link : redditUrl(permalink),
            permalink,
            selftext: post.deleted ? "[deleted]" : orphaned ? "" : post.body,
            // A text post has its text again as HTML, and so does a link with a body. A link without one has none.
            selftextHtml: (post.kind === "self" || (post.kind === "link" && post.body)) && !orphaned ? rendered(post.deleted ? "[deleted]" : post.body) : undefined,
            score: post.score,
            ups: post.score,
            downs: 0,
            numComments: at.commentsOf(post.id).length,
            numReports: world.reportCount(post),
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
            approvedAtUtc: post.approved ? seconds(post.approvedAt ?? post.createdAt) : 0,
            // As Reddit reads it back: taken down as spam is spam, and not "removed" as well.
            removed: post.removed && !post.spam,
            spam: post.spam,
            // When it was taken down, for as long as it is. A post its author deleted has none, as Reddit has it.
            bannedAtUtc: post.removed ? seconds(post.removedAt ?? Date.now()) : 0,
            // What whoever took it down was to the post: its author, or a moderator, and then Reddit names them too.
            removedBy: post.removed && !post.deleted && post.removedById && post.removedById !== post.authorId ? at.userById(post.removedById)?.name : undefined,
            removedByCategory: post.deleted || !post.removed ? undefined : post.removedById === post.authorId ? "author" : "moderator",
            distinguished: post.distinguished || undefined,
            modReports: (post.modReports ?? []).map((one) => [one.reason, one.by]),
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
            // A comment by an account that's been deleted is nobody's now, and keeps its text.
            author: comment.deleted || at.userById(comment.authorId)?.profile?.deleted ? "[deleted]" : comment.authorName,
            authorFullname: comment.deleted || at.userById(comment.authorId)?.profile?.deleted ? undefined : comment.authorId,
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
            approvedAtUtc: comment.approved ? seconds(comment.approvedAt ?? comment.createdAt) : 0,
            bannedAtUtc: comment.removed ? seconds(comment.removedAt ?? Date.now()) : 0,
            edited: comment.edited,
            archived: false,
            spam: comment.spam,
            collapsed: false,
            scoreHidden: false,
            numReports: world.reportCount(comment),
            ignoreReports: comment.ignoreReports ?? false,
            modReports: (comment.modReports ?? []).map((one) => [one.reason, one.by]),
            userReports: comment.reports.map((reason) => [reason, 1]),
            replies: "",
        };
    };
    const userThing = (user) => {
        const profile = user.profile ?? {};
        const [linkKarma, commentKarma] = [profile.linkKarma ?? 1, profile.commentKarma ?? 1];
        // The profile is a subreddit of the user's own, which is where Reddit keeps what it says. Given only where a
        // config said something of it, so that an account nobody dressed up reads as it was recorded.
        const said = profile.displayName !== undefined || profile.about !== undefined || profile.nsfw !== undefined;
        return {
            ...userFields(user, linkKarma, commentKarma, profile),
            ...(said
                ? {
                    subreddit: {
                        displayName: `u_${user.name}`,
                        url: `/user/${user.name}/`,
                        ...(profile.displayName === undefined ? {} : { title: profile.displayName }),
                        publicDescription: profile.about ?? "",
                        over18: profile.nsfw ?? false,
                    },
                }
                : {}),
        };
    };
    const userFields = (user, linkKarma, commentKarma, profile) => ({
        id: user.id.slice(3),
        name: user.name,
        // Both, as Reddit's `about` has them. Devvit reads `createdUtc`, and code that asks Reddit itself `created`.
        created: seconds(user.createdAt),
        createdUtc: seconds(user.createdAt),
        linkKarma,
        commentKarma,
        totalKarma: linkKarma + commentKarma,
        isMod: user.moderator,
        isEmployee: profile.admin ?? false,
        isGold: profile.premium ?? false,
        isSuspended: false,
        hasVerifiedEmail: profile.verifiedEmail ?? true,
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
    /** The request's own subreddit, for a call that names one, which has to be it. */
    const holdHere = (named, metadata) => {
        const subreddit = requestSubreddit(metadata);
        if (named && String(named).toLowerCase() !== subreddit.name.toLowerCase())
            throw onlyHere(`r/${subreddit.name}`);
        return subreddit;
    };
    /** A subreddit the app is installed on, and so moderates, for what only moderators may do or see there. */
    const moderated = (place) => {
        if (place !== world && !place.app)
            throw new Error(`7 PERMISSION_DENIED: grpc invocation failed with status 7; 403 Forbidden (devvit-emu: the app isn't installed on r/${place.subreddit.name}, so it isn't a moderator there. Reddit wasn't asked this.)`);
        return place;
    };
    const subredditThing = (name = world.subreddit.name, at = world) => ({
        id: (at.isHome(name) ? at.subreddit.id : subredditIdFor(name)).slice(3),
        name: at.isHome(name) ? at.subreddit.id : subredditIdFor(name),
        displayName: at.isHome(name) ? at.subreddit.name : name,
        displayNamePrefixed: `r/${name}`,
        // Its title where it's been given one, and its name where it hasn't, as an undressed one was recorded.
        title: (at.isHome(name) && at.subreddit.title) || name,
        description: at.subreddit.description,
        publicDescription: at.subreddit.description || "A subreddit that exists only on this machine.",
        // How it's set up, which is where the client reads a subreddit's `settings` from.
        ...at.settings,
        createdUtc: seconds(at.subreddit.createdAt),
        // Private unless the config says otherwise, as the subreddit a playtest makes is.
        subredditType: at.subreddit.type,
        lang: "en",
        subscribers: at.subscribers.size,
        activeUserCount: 1,
        over18: false,
        url: `/r/${name}/`,
        // How it's dressed, as a dressed one was recorded: the banner in `bannerBackgroundImage` and not `bannerImg`,
        // which stays empty, and the icon and banner sized, the mobile banner not. One nobody has dressed has all of
        // these empty.
        bannerBackgroundColor: at.subreddit.bannerBackgroundColor,
        bannerBackgroundImage: sized(at.subreddit.banner, "width=1200"),
        bannerImg: "",
        communityIcon: sized(at.subreddit.icon, "width=256"),
        headerTitle: "",
        // The Key color is answered as `primaryColor`, in small letters, and `keyColor` is left empty, as Reddit
        // answered for a subreddit with one set.
        keyColor: "",
        mobileBannerImage: at.subreddit.mobileBanner,
        primaryColor: at.subreddit.keyColor.toLowerCase(),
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
            title: at.subreddit.title || at.subreddit.name,
            description: at.subreddit.description,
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
        const subreddit = holdHere(req.sr, metadata);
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
            flair: world.flairFrom(req.flairId || undefined, { text: req.flairText }),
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
        const subreddit = holdHere(req.sr, metadata);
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
            // Flair it's posted with is part of it from the start, and nobody changed it: nothing is sent about it.
            flair: world.flairFrom(req.flairId || undefined, { text: req.flairText }),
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
        // The app may comment on one thing only so often (the \`commenting\` suite). Somebody it acts as wasn't asked.
        const asApp = req.runAs !== RUN_AS_USER;
        const last = asApp ? world.appCommented.get(parent.id) : undefined;
        if (last !== undefined && Date.now() - last < limits.commentSeconds * 1000) {
            const error = new LimitError("commentSeconds", `8 RESOURCE_EXHAUSTED: RatelimitError(TimeString="${limits.commentSeconds} second${limits.commentSeconds === 1 ? "" : "s"}")`);
            world.record("error", error.message);
            throw error;
        }
        const created = world.createComment({
            parentId: parent.id,
            author: poster(metadata, req.runAs === RUN_AS_USER),
            body,
            // What it was written as is kept beside its text, so the shell can show it as Reddit would: its pictures too.
            ...(req.richtextJson && !req.text ? { richtext: richtextOf(req.richtextJson) } : {}),
        });
        if (asApp)
            world.appCommented.set(parent.id, Date.now());
        world.record("reddit", `u/${created.authorName} commented`, { id: created.id, on: created.parentId, body: created.body });
        return { json: { errors: [], data: { things: [{ kind: "t1", data: commentThing(created) }] } } };
    };
    const editCustomPost = (req) => {
        const post = requirePost(req.thingId);
        holdPostData(req.postData?.developerData, true);
        if (req.postData)
            post.postData = req.postData.developerData;
        // A new text fallback is an edit of the post's text, and Reddit sends PostUpdate for it as for any. Whether
        // changing its data alone sends anything wasn't asked.
        if (req.richtextFallback !== undefined)
            world.edit(post, req.richtextFallback);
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
        // The app's own report, which as a moderator's is said apart from everybody else's. Reddit answers it so.
        async Report(req) {
            world.report(target(req.thingId), String(req.reason ?? ""), world.appUser);
            return { json: { errors: [] } };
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
        // Kept where the shell shows them, though the app has no way to read them back.
        async SnoozeReports(req) {
            const thing = target(req.id);
            thing.snoozedReports = [...new Set([...(thing.snoozedReports ?? []), String(req.reason ?? "")])];
            world.record("reddit", `The app snoozed reports of ${req.id} for "${req.reason}"`);
            world.changed();
            return {};
        },
        async UnsnoozeReports(req) {
            const thing = target(req.id);
            thing.snoozedReports = (thing.snoozedReports ?? []).filter((reason) => reason !== String(req.reason ?? ""));
            world.record("reddit", `The app let reports of ${req.id} for "${req.reason}" through again`);
            world.changed();
            return {};
        },
        async UpdateCrowdControlLevel(req) {
            const post = target(req.id);
            if (!("postId" in post))
                post.crowdControl = ["OFF", "LENIENT", "MEDIUM", "STRICT"][Number(req.level)] ?? "OFF";
            world.record("reddit", `The app set how much of ${req.id}'s comments are folded away`);
            world.changed();
            return {};
        },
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
    /**
     * What Reddit was recorded taking from each call `subreddit.updateSettings` makes, a minute later too. Whatever
     * else is sent is left as it was, and nothing's said of it.
     */
    const TAKEN = {
        SiteAdmin: ["description", "allowPolls", "allowGalleries", "spoilersEnabled", "linkType"],
        UpdateSubredditSettings: ["description", "allowPolls", "allowGalleries", "spoilersEnabled", "linkType", "restrictCommenting", "restrictPosting"],
    };
    /** What a setting is called where it's sent, and where the world keeps it, where those differ. */
    const KEPT_AS = { allowPostCrossposts: "isCrosspostableSubreddit", linkType: "submissionType" };
    /** Each setting's name in the SDK, where the call names it otherwise. */
    const SDK_NAME = { allowPostCrossposts: "crosspostable", linkType: "allowedPostType" };
    const SENT = ["acceptFollowers", "allOriginalContent", "allowChatPostCreation", "allowDiscovery", "allowGalleries", "allowImages", "allowPolls", "allowPostCrossposts", "allowPredictionContributors", "allowPredictions", "allowPredictionsTournament", "allowTalks", "allowVideos", "linkType", "originalContentTagEnabled", "restrictCommenting", "restrictPosting", "shouldArchivePosts", "spoilersEnabled", "wikiEnabled"];
    /**
     * A subreddit's settings changed, by whichever call the SDK makes: SiteAdmin's client sends everything, and
     * UpdateSubredditSettings's only what it's given. What isn't sent is left alone. What's refused, and what's taken,
     * is as Reddit answered each.
     */
    const settingsChanged = async (call, req) => {
        const refused = (code, what) => new Error(`${code}: Errors:\n${what}`);
        if (call === "SiteAdmin") {
            if (!["public", "private", "restricted"].includes(String(req.type)))
                throw refused("2 UNKNOWN", "INVALID_OPTION: that option is not valid: type");
        }
        else {
            // Even as it already is, and before anything else is looked at. Nothing of the request is taken.
            if (req.allowChatPostCreation !== undefined && !world.settings.isChatPostFeatureEnabled)
                throw refused("3 INVALID_ARGUMENT", "INVALID_OPTION: that option is not valid: allow_chat_post_creation");
            if (req.type !== undefined && !["public", "private", "restricted"].includes(String(req.type)))
                throw refused("3 INVALID_ARGUMENT", "INVALID_OPTION: that option is not valid: type");
            if (req.type !== undefined && req.type !== world.subreddit.type)
                throw refused("3 INVALID_ARGUMENT", "VALIDATION_ERRORS: Go to new Reddit or the Reddit app to change your community type.: sr");
        }
        const taken = TAKEN[call];
        if (req.description !== undefined)
            world.subreddit.description = String(req.description);
        const left = [];
        const leave = (name, sent, held) => void (sent !== undefined && JSON.stringify(sent) !== JSON.stringify(held) && left.push(name));
        leave("title", req.title, call === "SiteAdmin" ? world.subreddit.name : world.subreddit.title || world.subreddit.name);
        if (call === "SiteAdmin")
            leave("type", req.type, world.subreddit.type);
        for (const name of SENT) {
            const kept = KEPT_AS[name] ?? name;
            const sent = req[name];
            if (!taken.includes(name))
                leave(SDK_NAME[name] ?? name, sent, world.settings[kept]);
            else if (name === "linkType" ? ["any", "link", "self"].includes(String(sent)) : typeof sent === "boolean")
                world.settings[kept] = name === "linkType" ? String(sent) : sent;
        }
        const takes = taken.map((name) => SDK_NAME[name] ?? name).join(", ");
        world.record("reddit", `The app changed the subreddit's settings${left.length ? `, and Reddit would have left ${left.length} of them as they were` : ""}`, left.length ? `Left as they were, as Reddit left them when it was asked: ${left.join(", ")}.\nIt takes ${takes}.` : undefined);
        world.changed();
        return {};
    };
    const Subreddits = {
        /** The subreddit's rules, in order. Another's can't be read, as most of a subreddit can, nor changed. */
        async SubredditAboutRules(req, metadata) {
            holdHere(req.subreddit, metadata);
            return { rules: world.rules.map((rule, priority) => ({ shortName: rule.shortName, description: rule.description, descriptionHtml: rule.description ? rendered(rule.description) : "", kind: rule.kind, violationReason: rule.violationReason, priority, createdUtc: seconds(rule.createdAt) })) };
        },
        /**
         * Makes a rule. One by a name that's taken, or of a kind there isn't, is answered as if it had been made, and
         * isn't: that Reddit said nothing against either was recorded, and that it made neither is this's reading.
         */
        async AddSubredditRule(req, metadata) {
            holdHere(req.r, metadata);
            const shortName = String(req.shortName ?? "");
            if (!world.rule(shortName) && KINDS.has(req.kind)) {
                world.rules.push({ shortName, description: String(req.description ?? ""), kind: req.kind, violationReason: String(req.violationReason || shortName), createdAt: Date.now() });
                world.changed();
            }
            return {};
        },
        /** Changes a rule. What's sent empty is left as it was, which is how Devvit sends what isn't to change. */
        async UpdateSubredditRule(req, metadata) {
            holdHere(req.r, metadata);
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
        async RemoveSubredditRule(req, metadata) {
            holdHere(req.r, metadata);
            const at = world.rules.findIndex((rule) => rule.shortName === String(req.shortName ?? ""));
            if (at < 0)
                throw noSuchRule();
            world.rules.splice(at, 1);
            world.changed();
            return {};
        },
        /** Puts the rules in the order they're named in. One that isn't named keeps its place after those that are. */
        async ReorderSubredditRules(req, metadata) {
            holdHere(req.r, metadata);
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
        /** The subreddit's community status, where it has one that hasn't run out. Any subreddit's can be read. */
        async GetCommunityStatus(req) {
            const place = world.placeById(String(req.subredditId ?? "")) ?? world;
            const status = place.statusNow();
            return { status: status && { emojiName: status.emojiName, richtextJson: status.richtext, expiresAt: status.expiresAt === undefined ? undefined : Math.floor(status.expiresAt / 1000) } };
        },
        /**
         * Sets the community status, in place of any there was. What's refused is what Reddit's API says it refuses,
         * in words of the emulator's own, since Reddit hasn't been asked yet: a time that's past, and more than 250
         * letters.
         */
        async SetCommunityStatus(req) {
            if (req.subredditId && req.subredditId !== world.subreddit.id)
                throw onlyHere(world.subreddit.id);
            const emojiName = String(req.emojiName ?? "");
            if (!emojiName)
                throw new Error("devvit-emu: a community status needs an emoji, by its name, such as snoo_smile. Reddit shows one beside the subreddit's name.");
            const text = richtextToText(req.richtextJson);
            if (text.length > 250)
                throw new Error(`devvit-emu: a community status's words can be 250 letters at most on Reddit, and these are ${text.length}. Say it in fewer.`);
            const expiresAt = req.expiresAt == null ? undefined : Number(req.expiresAt) * 1000;
            if (expiresAt !== undefined && expiresAt <= Date.now())
                throw new Error("devvit-emu: a community status can't run out in the past: Reddit takes an expiresAt only in the future. Leave it out for one that lasts until it's changed.");
            world.communityStatus = { emojiName, richtext: req.richtextJson ?? undefined, expiresAt };
            world.record("reddit", `The app set r/${world.subreddit.name}'s community status${text ? `: ${text}` : ""}`, expiresAt ? `Until ${new Date(expiresAt).toLocaleString()}` : undefined);
            world.changed();
            return {};
        },
        /** Clears the community status. With none, nothing happens, and nothing's refused. */
        async DeleteCommunityStatus(req) {
            if (req.subredditId && req.subredditId !== world.subreddit.id)
                throw onlyHere(world.subreddit.id);
            if (world.communityStatus)
                world.record("reddit", `The app cleared r/${world.subreddit.name}'s community status`);
            world.communityStatus = undefined;
            world.changed();
            return {};
        },
        // `subreddit.updateSettings`, up to 0.15.8. The client sends every setting each time, changed or not. Of those
        // Reddit was asked to change, it took five and left the rest as they were, a minute later too, and said nothing
        // either way. So does this, but for a line in the log naming what was left.
        SiteAdmin: (req) => settingsChanged("SiteAdmin", req),
        // `subreddit.updateSettings` after 0.15.8, which sends only what it's given. Reddit took two settings more
        // from it, refused a change of type, and refused chat posts on a subreddit without them, whatever was asked.
        UpdateSubredditSettings: (req) => settingsChanged("UpdateSubredditSettings", req),
        async SubredditAbout(req, metadata) {
            const name = String(req.subreddit ?? world.subreddit.name).replace(/^r\//, "");
            const place = placeNamed(name, metadata);
            // A test may say its request is in a subreddit by any name, which is then this one by that name.
            return { kind: "t5", data: place === world ? subredditThing(name) : subredditThing(place.subreddit.name, place) };
        },
        // `AboutWhere`, the moderators and the lists they keep, is reddit-moderation.ts's.
        async Subscribe(req, metadata) {
            const user = actor(metadata, true);
            if (req.action === "unsub")
                world.subscribers.delete(user.id);
            else
                world.subscribers.add(user.id);
            world.record("reddit", `u/${user.name} ${req.action === "unsub" ? "left" : "joined"} r/${world.subreddit.name}`);
            world.changed();
            return {};
        },
    };
    /** An account is the whole of Reddit's, so somebody met only on another subreddit is found there. */
    const account = (find) => {
        for (const place of new Set([world, ...world.places()])) {
            const found = find(place);
            if (found)
                return found;
        }
        return undefined;
    };
    const Users = {
        async UserAbout(req) {
            const user = account((place) => place.userByName(String(req.username ?? "")));
            // The SDK takes these words to mean there's nobody by that name, and answers with nothing. So did Reddit of an
            // account it had banned, asked itself, and of one that had been deleted. A shadowbanned account is nobody too.
            if (!user || user.profile?.shadowbanned || user.profile?.deleted || user.profile?.suspended)
                throw new Error("5 NOT_FOUND: 404 Not Found");
            return { kind: "t2", data: userThing(user) };
        },
        async UserDataByAccountIds(req) {
            const users = {};
            for (const id of String(req.ids).split(",")) {
                const user = account((place) => place.userById(id.trim()));
                if (!user || user.profile?.shadowbanned || user.profile?.suspended || user.profile?.deleted)
                    continue;
                users[id] = { name: user.name, createdUtc: seconds(user.createdAt), linkKarma: user.profile?.linkKarma ?? 1, commentKarma: user.profile?.commentKarma ?? 1, profileOver18: user.profile?.nsfw ?? false };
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
            if (req.operationName === "GetUserSocialLinks") {
                const links = world.userByName(String(req.variables?.name ?? ""))?.profile?.socialLinks ?? [];
                const socialLinks = links.map((link, index) => ({ id: `emu-link-${index + 1}`, type: link.type ?? "CUSTOM", title: link.title ?? link.outboundUrl, outboundUrl: link.outboundUrl, handle: link.handle ?? null }));
                return { data: { user: { profile: { socialLinks } } }, errors: [] };
            }
            // A subreddit has no leaderboard unless it's been given one, which the SDK says in words of its own.
            if (req.operationName === "GetSubredditLeaderboard")
                return { data: { subredditInfoById: {} }, errors: [] };
            if (req.operationName === "GetSubredditStyles") {
                // Every part is null for a subreddit nobody has dressed, as was recorded. A dressed one has its own, each
                // picture with the query Reddit put on it there.
                const place = world.placeById(String(req.variables?.id ?? req.variables?.subredditId ?? "")) ?? world;
                const dressed = {
                    icon: sized(place.subreddit.icon, "width=256&frame=1&auto=webp"),
                    bannerBackgroundImage: sized(place.subreddit.banner, "frame=1&auto=webp&format=pjpg"),
                    mobileBannerImage: sized(place.subreddit.mobileBanner, "frame=1&auto=webp"),
                    bannerBackgroundColor: place.subreddit.bannerBackgroundColor.toUpperCase(),
                    // Base, Key and Pinned post, in capitals, as Reddit answered them here.
                    backgroundColor: place.subreddit.baseColor.toUpperCase(),
                    primaryColor: place.subreddit.keyColor.toUpperCase(),
                    highlightColor: place.subreddit.pinnedColor.toUpperCase(),
                };
                return { data: { subredditInfoById: { styles: Object.fromEntries(STYLES.map((name) => [name, dressed[name] || null])) } }, errors: [] };
            }
            if (req.operationName === "CreateShareUrl") {
                const url = String(req.variables?.input?.url ?? "").replace(/[?#].*$/, "").replace(/\/$/, "");
                // A short code, different every time, as Reddit's is.
                return { data: { createShareUrl: { ok: true, shareUrl: `${url}/s/${Math.random().toString(36).slice(2, 12)}` } }, errors: [] };
            }
            if (req.operationName === "SetSuggestedSort") {
                // Kept where the shell's post page reads it, though the app can't read it back, as on Reddit.
                const input = req.variables?.input ?? {};
                const post = world.post(String(input.postId ?? ""));
                if (post) {
                    post.suggestedSort = String(input.sort ?? "") || undefined;
                    world.record("reddit", `The app set the suggested sort of ${post.id} to ${input.sort || "none"}`);
                    world.changed();
                }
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
    const kit = { world, postThing, commentThing, userThing, listing, actor, target, placeNamed, holdHere, moderated };
    const people = createPeople(kit);
    const moderation = createModeration(kit);
    Object.assign(Users, people.Users, moderation.Users);
    Object.assign(Moderation, moderation.Moderation);
    Object.assign(Subreddits, moderation.Subreddits);
    return { LinksAndComments, Moderation, Subreddits, Users, GraphQL, UserActions, Listings, Flair: people.Flair, PrivateMessages: people.PrivateMessages, ModNote: moderation.ModNote, Wiki: createWiki(kit).Wiki, Widgets: createWidgets(kit).Widgets, NewModmail: createModmail(kit).NewModmail };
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
/**
 * A subreddit's picture, of the emulator's keeping, with the query Reddit puts on one: its size or how it's to be
 * served, then a signature. An address a config gave is left as it is.
 */
const sized = (address, query) => {
    if (!address.startsWith(`https://${STYLES_HOST}/`) || !/_emu[0-9a-z]+\.\w+$/.test(address))
        return address;
    return `${address}?${query}&s=${createHash("sha1").update(address).digest("hex")}`;
};
export const notEmulated = (service, method) => new Error(`devvit-emu: the Reddit call ${service}.${method} isn't emulated yet. Try that path with devvit playtest, and ask for it at https://github.com/polywock/DevvitEmu/issues.`);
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
