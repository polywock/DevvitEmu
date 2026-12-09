// What anybody on Reddit can do in a subreddit: post, comment, vote, report, write to the moderators, and what a
// moderator does. Each is held to Reddit's rules and sends what Reddit sends. The shell's buttons are these, and so is
// a seed's or a test's `submit`, `comment` and the rest, so a click and a line of code are held to the same rules.
const MODERATION = ["remove", "spam", "approve", "lock", "unlock", "sticky", "unsticky"];
/** What somebody does, as opposed to what the shell does for its own sake: moving the clock, Redis, Reset. */
const DONE_BY_SOMEBODY = ["comment", "join", "vote", "post", "edit", "modmailSend", "modmailReply", "postFlair", "modmailArchive", "deletePost", "deleteComment", "report", "moderate", "removalReason", "mark", "ban", "unban", "mute", "unmute", "flair", "automod", "menu", "form"];
/** What can be done in `world`, a subreddit the app is installed on. */
export function createActing(d) {
    const { world, menuItems, forms, callInternal } = d;
    const thingNamed = (id) => {
        const found = String(id).startsWith("t1_") ? world.comment(String(id)) : world.post(String(id));
        if (!found || found.deleted)
            throw new Error(`There's no post or comment ${id}`);
        return found;
    };
    const moderator = (user) => {
        if (!user?.moderator)
            throw new Error("Only a moderator can do that");
        return user;
    };
    const somebody = (id) => {
        const target = world.userById(id);
        if (!target)
            throw new Error("No such user");
        return target;
    };
    const conversationNamed = (id) => {
        const conversation = world.modmail.find((one) => one.id === String(id).replace(/^ModmailConversation_/, ""));
        if (!conversation)
            throw new Error(`There's no modmail conversation ${id}`);
        return conversation;
    };
    const notMuted = (user) => {
        if (world.standing("muted", user))
            throw new Error(`u/${user.name} is muted, and can't write to r/${world.subreddit.name}'s moderators`);
    };
    /** Only whoever wrote it. A moderator can here too, as its author would: the shell offers "as u/…" for it. */
    const theirs = (thing, user, doing) => {
        if (!user || !(user.id === thing.authorId || user.moderator))
            throw new Error(`Only whoever wrote it can ${doing} it`);
    };
    const setBanned = (targetUserId, banned, by, reason, days) => {
        const target = somebody(targetUserId);
        if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= 999))
            throw new Error("A ban is for 1 to 999 days, or for good");
        world.setStanding("banned", target, banned, moderator(by), { reason: String(reason || "Banned from the shell"), until: banned && days ? Date.now() + days * 86_400_000 : undefined });
        return {};
    };
    return {
        comment(sent, user) {
            if (!user)
                throw new Error("Log in to comment");
            if (world.standing("banned", user))
                throw new Error(`u/${user.name} is banned from r/${world.subreddit.name}`);
            const parent = String(sent.parentId);
            const postId = (parent.startsWith("t1_") ? world.comment(parent)?.postId : parent);
            if (!postId || !world.post(postId))
                throw new Error("No such post");
            return { id: world.createComment({ postId, parentId: parent, author: user, body: String(sent.text) }).id };
        },
        join(sent, user) {
            if (!user)
                throw new Error("Log in to join");
            if (sent.joined)
                world.subscribers.add(user.id);
            else
                world.subscribers.delete(user.id);
            world.record("info", `u/${user.name} ${sent.joined ? "joined" : "left"} r/${world.subreddit.name}`);
            world.changed();
            return {};
        },
        vote(sent, user) {
            if (!user)
                throw new Error("Log in to vote");
            const thing = thingNamed(sent.targetId);
            const direction = Number(sent.direction);
            if (direction !== 1 && direction !== 0 && direction !== -1)
                throw new Error("A vote is 1, 0 or -1");
            world.vote(thing, user, direction);
            return { score: thing.score };
        },
        post(sent, user) {
            if (!user)
                throw new Error("Log in to post");
            if (world.standing("banned", user))
                throw new Error(`u/${user.name} is banned from r/${world.subreddit.name}`);
            // What Reddit refuses of a title, as it answered the app.
            const title = String(sent.title ?? "");
            if (!title.trim())
                throw new Error("A post needs a title");
            if (title.length > 300)
                throw new Error("A post's title is 300 characters at most");
            const text = String(sent.text ?? "");
            const link = String(sent.link ?? "").trim();
            if (link && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(link))
                throw new Error(`"${link}" isn't a link Reddit would take: it starts with https:// and has a site in it`);
            const template = sent.flairTemplateId ? world.flairTemplates.get(String(sent.flairTemplateId)) : undefined;
            if (sent.flairTemplateId && template?.type !== "LINK_FLAIR")
                throw new Error("There's no post flair by that id");
            if (template?.modOnly && !user.moderator)
                throw new Error("Only a moderator can give that flair");
            const post = world.createPost({ author: user, title, ...(link ? { kind: "link", link, body: text } : { kind: "self", body: text }), flair: template && world.flairFrom(template.id), nsfw: Boolean(sent.nsfw), spoiler: Boolean(sent.spoiler) });
            world.record("reddit", `u/${user.name} posted "${post.title}"`, { id: post.id });
            return { id: post.id };
        },
        edit(sent, user) {
            const thing = thingNamed(sent.targetId);
            if ("kind" in thing && thing.kind !== "self" && thing.kind !== "link")
                throw new Error("Only a text post's text, or what's under a link, can be edited here. A custom post's is the app's.");
            theirs(thing, user, "edit");
            const text = String(sent.text ?? "");
            // What's under a link can be taken away, as it could be left out. A text post's text can't.
            if (!text.trim() && !("kind" in thing && thing.kind === "link"))
                throw new Error(`A ${"kind" in thing ? "post's" : "comment's"} text can't be made empty. Delete it instead.`);
            world.edit(thing, text);
            return {};
        },
        modmailSend(sent, user) {
            if (!user)
                throw new Error("Log in to write to the moderators");
            notMuted(user);
            const subject = String(sent.subject ?? "").trim();
            const body = String(sent.body ?? "").trim();
            if (!subject || !body)
                throw new Error("A message to the moderators needs a subject and something said");
            return { id: world.writeToModerators(user, subject, body).id };
        },
        modmailReply(sent, user) {
            const conversation = conversationNamed(sent.conversationId);
            if (!user)
                throw new Error("Log in to answer");
            const own = conversation.participantId === user.id;
            if (!own && !user.moderator)
                throw new Error(`Only whoever it's with and the moderators can write in a conversation, and u/${user.name} is neither`);
            if (own && sent.internal)
                throw new Error("Only a moderator can write a note only moderators see");
            if (own)
                notMuted(user);
            const body = String(sent.body ?? "").trim();
            if (!body)
                throw new Error("Write something to send");
            world.answerModmail(conversation, user, body, Boolean(sent.internal));
            return {};
        },
        postFlair(sent, user) {
            const post = world.post(sent.postId);
            if (!post || post.deleted)
                throw new Error("No such post");
            const template = sent.flairTemplateId ? world.flairTemplates.get(String(sent.flairTemplateId)) : undefined;
            if (sent.flairTemplateId && template?.type !== "LINK_FLAIR")
                throw new Error("There's no post flair by that id");
            // A moderator flairs any post. Its author, their own, with flair that isn't kept for moderators.
            if (!user || !(user.moderator || (user.id === post.authorId && !template?.modOnly)))
                throw new Error("Only a moderator, or the post's author, can do that");
            world.setPostFlair(post, template && world.flairFrom(template.id), user);
            return {};
        },
        modmailArchive(sent, user) {
            world.archiveModmail(conversationNamed(sent.conversationId), Boolean(sent.archived), moderator(user));
            return {};
        },
        deletePost(sent, user) {
            const post = world.post(sent.postId);
            if (!post || post.deleted)
                return {};
            theirs(post, user, "delete");
            world.deletePost(post);
            return {};
        },
        deleteComment(sent, user) {
            const comment = world.comment(sent.commentId);
            if (!comment || comment.deleted)
                return {};
            theirs(comment, user, "delete");
            world.deleteComment(comment);
            return {};
        },
        report(sent, user) {
            if (!user)
                throw new Error("Log in to report");
            // A moderator's report is a moderator's, as on Reddit.
            world.report(thingNamed(sent.targetId), String(sent.reason || "No reason given"), user);
            return {};
        },
        moderate(sent, user) {
            const by = moderator(user);
            const kind = String(sent.kind);
            if (!MODERATION.includes(kind))
                throw new Error(`"${kind}" isn't something a moderator does here`);
            world.moderate(kind, thingNamed(sent.targetId), by);
            return {};
        },
        removalReason(sent, user) {
            const by = moderator(user);
            const thing = thingNamed(sent.targetId);
            if (!thing.removed || thing.filtered)
                throw new Error("Only something a moderator has removed is given a removal reason. Remove it first.");
            const reason = world.removalReasonNamed(String(sent.reasonId));
            if (!reason)
                throw new Error(`r/${world.subreddit.name} has no such removal reason. The app adds them with addSubredditRemovalReason.`);
            const notify = sent.notify === "comment" || sent.notify === "modmail" ? sent.notify : "none";
            const message = String(sent.message ?? "").trim();
            if (notify !== "none" && !message)
                throw new Error("Write the message to the user, or don't notify them");
            const team = sent.as !== "moderator";
            world.giveRemovalReason(thing, reason.id, String(sent.note ?? "").trim(), by);
            const author = world.userById(thing.authorId);
            if (notify === "comment") {
                // Under what was removed, marked as a moderator's, and at the top of the post's comments where it answers the post.
                const said = world.createComment({ postId: "postId" in thing ? thing.postId : thing.id, parentId: thing.id, author: team ? world.modTeam : by, body: message });
                said.distinguished = "moderator";
                world.moderate("distinguish", said, by);
                if (!("postId" in thing))
                    world.moderate("sticky", said, by);
                if (sent.lock)
                    world.moderate("lock", said, by);
            }
            else if (notify === "modmail" && author)
                world.writeAsModerators(by, author, `Your ${"kind" in thing ? "post" : "comment"} in r/${world.subreddit.name} was removed`, message, team);
            return {};
        },
        mark(sent, user) {
            const post = world.post(sent.postId);
            if (!post)
                throw new Error("No such post");
            if (!user || !(user.moderator || user.id === post.authorId))
                throw new Error("Only the author or a moderator can do that");
            world.mark(post, sent.what === "spoiler" ? "spoiler" : "nsfw", !!sent.value, user);
            return {};
        },
        ban: (sent, user) => setBanned(sent.targetUserId, true, user, sent.reason, sent.days === undefined || sent.days === null ? undefined : Number(sent.days)),
        unban: (sent, user) => setBanned(sent.targetUserId, false, user),
        mute(sent, user) {
            world.setStanding("muted", somebody(sent.targetUserId), true, moderator(user), { note: String(sent.note || "Muted from the shell") });
            return {};
        },
        unmute(sent, user) {
            world.setStanding("muted", somebody(sent.targetUserId), false, moderator(user));
            return {};
        },
        flair(sent, user) {
            const target = somebody(sent.targetUserId);
            // Reddit's limit for a flair's text. Nothing in it takes the flair away. The colours it had are kept.
            if (String(sent.text ?? "").trim().length > 64)
                throw new Error("A flair's text is 64 characters at most");
            world.setUserFlair(target, world.flairGiven(target, { text: sent.text, cssClass: sent.cssClass }), moderator(user));
            return {};
        },
        automod(sent) {
            world.filter(thingNamed(sent.targetId), String(sent.reason || "Held back by AutoModerator"));
            return {};
        },
        async menu(sent, user) {
            const item = menuItems[Number(sent.index)];
            if (!item)
                throw new Error("No such menu item");
            // Reddit shows an item only where it belongs, and one for moderators only to them. Whoever asks is held
            // to that here, and not only by the menu that's drawn.
            if (![item.location].flat().includes(String(sent.location)))
                throw new Error(`"${item.label}" is a menu item for a ${[item.location].flat().join(" or a ")}, not for a ${sent.location}`);
            if (item.forUserType === "moderator" && !user?.moderator)
                throw new Error(`"${item.label}" is a menu item for moderators`);
            const comment = sent.location === "comment" ? world.comment(sent.targetId) : undefined;
            const post = sent.location === "post" ? world.post(sent.targetId) : world.post(comment?.postId);
            const result = await callInternal({ user, post, comment }, item.endpoint, { location: sent.location, targetId: sent.targetId }, { kind: "menu", name: item.label });
            world.record(result.ok ? "menu" : "error", `Menu "${item.label}" → ${result.status}`, result.data ?? (result.text || undefined), result.run);
            return { ok: result.ok, status: result.status, ui: result.data ?? {}, run: result.run.id };
        },
        async form(sent, user) {
            const endpoint = forms[String(sent.name)];
            if (!endpoint)
                throw new Error(`devvit.json has no form named "${sent.name}"`);
            const comment = sent.commentId ? world.comment(sent.commentId) : undefined;
            const result = await callInternal({ user, post: world.post(sent.postId ?? comment?.postId), comment }, endpoint, sent.values ?? {}, { kind: "form", name: String(sent.name), cause: world.runs.byId.get(Number(sent.from))?.id });
            world.record(result.ok ? "form" : "error", `Form "${sent.name}" → ${result.status}`, result.data ?? (result.text || undefined), result.run);
            return { ok: result.ok, status: result.status, ui: result.data ?? {}, run: result.run.id };
        },
    };
}
