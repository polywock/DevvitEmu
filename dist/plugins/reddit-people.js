import { randomUUID } from "node:crypto";
const templateThing = (template) => ({
    id: template.id,
    text: template.text,
    textColor: template.textColor,
    backgroundColor: template.backgroundColor,
    allowableContent: template.allowableContent,
    modOnly: template.modOnly,
    maxEmojis: template.maxEmojis,
    textEditable: template.textEditable,
    cssClass: "",
    overrideCss: false,
    type: "text",
    flairType: template.type,
    richtext: [],
});
export function createPeople({ world, postThing, commentThing, listing }) {
    // Any name is somebody on this Reddit, as everywhere in the emulator: one nobody has met becomes a user.
    const userNamed = (name) => world.userNamed(String(name ?? ""));
    const Flair = {
        /** Makes a flair template, or changes the one named. */
        async FlairTemplate(req) {
            const existing = req.flairTemplateId ? world.flairTemplates.get(req.flairTemplateId) : undefined;
            if (req.flairTemplateId && !existing)
                throw new Error(`devvit-emu: no flair template ${req.flairTemplateId}`);
            const template = {
                id: existing?.id ?? randomUUID(),
                type: existing?.type ?? (req.flairType === "USER_FLAIR" ? "USER_FLAIR" : "LINK_FLAIR"),
                text: String(req.text ?? ""),
                textColor: req.textColor || "dark",
                backgroundColor: req.backgroundColor || "transparent",
                allowableContent: req.allowableContent || "all",
                modOnly: !!req.modOnly,
                maxEmojis: Number(req.maxEmojis ?? 10),
                textEditable: !!req.textEditable,
            };
            world.flairTemplates.set(template.id, template);
            world.changed();
            return templateThing(template);
        },
        async LinkFlair() {
            return { flair: [...world.flairTemplates.values()].filter((template) => template.type === "LINK_FLAIR").map(templateThing) };
        },
        async UserFlair() {
            return { flair: [...world.flairTemplates.values()].filter((template) => template.type === "USER_FLAIR").map(templateThing) };
        },
        async DeleteFlairTemplate(req) {
            if (!world.flairTemplates.delete(req.flairTemplateId))
                throw new Error(`devvit-emu: no flair template ${req.flairTemplateId} in r/${req.subreddit}`);
            world.changed();
            return {};
        },
        /** Gives a post or a user a flair, from a template or spelled out, or with nothing to give, takes it away. */
        async SelectFlair(req) {
            const template = req.flairTemplateId ? world.flairTemplates.get(req.flairTemplateId) : undefined;
            if (req.flairTemplateId && !template)
                throw new Error(`devvit-emu: no flair template ${req.flairTemplateId}`);
            const text = req.text || template?.text || "";
            const flair = text || req.cssClass || template
                ? { text, cssClass: req.cssClass || "", templateId: template?.id ?? "", backgroundColor: req.backgroundColor || template?.backgroundColor || "", textColor: req.textColor || template?.textColor || "dark" }
                : undefined;
            if (req.link) {
                const post = world.post(req.link);
                if (!post || post.deleted)
                    throw new Error(`devvit-emu: no post ${req.link}`);
                world.setPostFlair(post, flair, world.appUser);
            }
            else
                world.setUserFlair(userNamed(req.name), flair, world.appUser);
            return {};
        },
        /** Flair for many users at once, a line each: name, text, CSS class. */
        async FlairCsv(req) {
            const result = String(req.flairCsv ?? "")
                .split("\n")
                .filter((line) => line.trim())
                .map((line) => {
                const [name = "", text = "", cssClass = ""] = line.split(",");
                if (!name.trim())
                    return { status: "skipped", ok: false, errors: { user: "a row needs a username" }, warnings: {} };
                const user = userNamed(name.trim());
                world.setUserFlair(user, text || cssClass ? { text, cssClass, templateId: "", backgroundColor: "", textColor: "dark" } : undefined, world.appUser);
                return { status: text || cssClass ? `added flair for user ${user.name}` : `removed flair for user ${user.name}`, ok: true, errors: {}, warnings: {} };
            });
            return { result };
        },
        /** Who has flair in the subreddit, or one user's. Everyone comes in one page. */
        async FlairList(req) {
            if (req.after || req.before)
                return { users: [] };
            const wanted = req.name ? String(req.name).toLowerCase() : undefined;
            const users = [...world.userFlair]
                .map(([id, flair]) => ({ user: world.userById(id)?.name ?? "", flairText: flair.text, flairCssClass: flair.cssClass }))
                .filter((entry) => entry.user && (!wanted || entry.user.toLowerCase() === wanted));
            return { users };
        },
    };
    const messageThing = (message) => ({
        kind: "t4",
        data: {
            id: message.id.slice(3),
            name: message.id,
            author: message.from.startsWith("r/") ? undefined : message.from,
            authorFullname: message.fromId,
            subreddit: message.from.startsWith("r/") ? message.from.slice(2) : undefined,
            dest: message.to,
            subject: message.subject,
            body: message.body,
            bodyHtml: "",
            created: Math.floor(message.at / 1000),
            createdUtc: Math.floor(message.at / 1000),
            new: !message.read,
            wasComment: false,
        },
    });
    const PrivateMessages = {
        /** A message from the app's account, or from the subreddit itself when the app sends as it. */
        async Compose(req) {
            const to = userNamed(String(req.to ?? "").replace(/^\/?u\//, "")).name;
            world.sendMessage({ from: req.fromSr ? `r/${req.fromSr}` : world.appUser.name, fromId: req.fromSr ? undefined : world.appUser.id, to, subject: String(req.subject ?? ""), body: String(req.text ?? "") });
            return {};
        },
        /** The app account's own messages: what it's been sent, or what it sent. Everything comes in one page. */
        async MessageWhere(req) {
            if (req.after || req.before)
                return listing([]);
            const mine = world.appUser.name.toLowerCase();
            const found = world.messages.filter((message) => req.where === "sent" ? message.from.toLowerCase() === mine : message.to.toLowerCase() === mine && (req.where !== "unread" || !message.read));
            return listing(found.reverse().map(messageThing));
        },
        async ReadAllMessages() {
            for (const message of world.messages)
                if (message.to.toLowerCase() === world.appUser.name.toLowerCase())
                    message.read = true;
            return {};
        },
        async ReadMessage(req) {
            for (const message of world.messages)
                if (String(req.id).split(",").includes(message.id))
                    message.read = true;
            return {};
        },
    };
    const Users = {
        /** What someone has posted here: their posts, their comments, or both, newest first, in one page. */
        async UserWhere(req) {
            if (req.after || req.before)
                return listing([]);
            const user = userNamed(req.username);
            const posts = req.where === "comments" ? [] : world.feed().filter((post) => post.authorId === user.id);
            const comments = req.where === "submitted" ? [] : [...world.comments.values()].filter((comment) => comment.authorId === user.id && !comment.deleted && !comment.removed);
            const things = [...posts.map((post) => ({ at: post.createdAt, kind: "t3", data: postThing(post) })), ...comments.map((comment) => ({ at: comment.createdAt, kind: "t1", data: commentThing(comment) }))];
            return listing(things.sort((a, b) => b.at - a.at).map(({ kind, data }) => ({ kind, data })));
        },
        /** A user's karma in the subreddit: the score of what they've posted and of what they've commented. */
        async GetUserKarmaForSubreddit(req) {
            const user = userNamed(req.username);
            const total = (things) => things.filter((thing) => thing.authorId === user.id && !thing.deleted).reduce((sum, thing) => sum + thing.score, 0);
            return { fromPosts: total([...world.posts.values()]), fromComments: total([...world.comments.values()]) };
        },
    };
    return { Flair, PrivateMessages, Users };
}
