import { rendered } from "../html.js";
const NEW = 0;
const IN_PROGRESS = 1;
const ARCHIVED = 2;
/** A moderator's action in a conversation, by the number Reddit gives it. */
const ACTION = { highlighted: 0, unhighlighted: 1, archived: 2, unarchived: 3, muted: 5, unmuted: 6, banned: 7, unbanned: 8, approved: 9, disapproved: 10 };
const STATES = new Set(["all", "new", "inprogress", "archived", "appeals", "join_requests", "highlighted", "mod", "notifications", "inbox", "filtered", "default"]);
const bad = (text, field) => new Error(`3 INVALID_ARGUMENT: Bad request: ${text}${field ? `\nError in field: ${field}` : ""}`);
const iso = (ms) => (ms === undefined ? undefined : new Date(ms).toISOString());
/** Modmail names an account by its id as a number, where the rest of Reddit has it in letters after `t2_`. */
const number = (id) => parseInt(id.slice(3), 36) || 0;
export function createModmail({ world }) {
    /** Starting a conversation answers with a long id, and every call takes that or the short one inside it. */
    const short = (id) => String(id ?? "").replace(/^ModmailConversation_/, "");
    const lookUp = (id) => world.modmail.find((one) => one.id === short(id));
    const found = (id) => {
        const conversation = lookUp(id);
        if (!conversation)
            throw bad("Conversation id does not exist.");
        return conversation;
    };
    const participant = (conversation) => world.userById(conversation.participantId);
    /** Someone as modmail describes them in a conversation. */
    const person = (user, conversation) => ({
        id: number(user.id),
        name: user.name,
        isMod: user.moderator || user.id === world.appUser.id,
        isAdmin: false,
        isOp: conversation.messages[0]?.authorId === user.id,
        isParticipant: conversation.participantId === user.id,
        isApproved: Boolean(world.standing("contributor", user)),
        isHidden: false,
        isDeleted: false,
    });
    const data = (conversation) => {
        const written = participant(conversation);
        // Whoever it's with comes first, whether or not they've written in it, and then whoever has.
        const authors = [...new Set([...(conversation.type === "sr_user" && written ? [written.id] : []), ...conversation.messages.map((message) => message.authorId)])].flatMap((id) => world.userById(id) ?? []);
        return {
            id: conversation.id,
            subject: conversation.subject,
            conversationType: conversation.type,
            isInternal: conversation.type === "internal",
            isAuto: conversation.auto,
            // One the app wrote to the moderators, with nobody else in it, can't be answered, as Reddit said of it in
            // December 2026, having said it could before. One with somebody in it can.
            isRepliable: conversation.type !== "sr_user" || conversation.participantId !== undefined,
            isHighlighted: conversation.highlighted,
            state: conversation.state,
            numMessages: conversation.messages.length,
            owner: { displayName: world.subreddit.name, type: "subreddit", id: world.subreddit.id },
            participant: written ? person(written, conversation) : {},
            authors: authors.map((user) => person(user, conversation)),
            objIds: [...conversation.messages.map((message) => ({ id: message.id, key: "messages", at: message.at })), ...conversation.actions.map((action) => ({ id: action.id, key: "modActions", at: action.at }))]
                .sort((a, b) => a.at - b.at)
                .map(({ id, key }) => ({ id, key })),
            lastUpdated: iso(conversation.updatedAt),
            lastUserUpdate: iso(conversation.lastUserAt),
            lastModUpdate: iso(conversation.lastModAt),
            lastUnread: iso(conversation.unreadSince),
            legacyFirstMessageId: chatOpened(conversation),
            modActions: {},
        };
    };
    const messages = (conversation) => Object.fromEntries(conversation.messages.map((message) => [
        message.id,
        {
            id: message.id,
            body: rendered(message.body),
            bodyMarkdown: message.body,
            author: { ...person(world.userById(message.authorId) ?? world.appUser, conversation), isHidden: message.hidden },
            isInternal: message.internal,
            date: iso(message.at),
            participatingAs: message.as,
        },
    ]));
    const actions = (conversation) => Object.fromEntries(conversation.actions.map((action) => {
        const by = world.userById(action.authorId) ?? world.appUser;
        return [action.id, { id: action.id, date: iso(action.at), actionTypeId: action.type, author: { id: number(by.id), name: by.name, isMod: true, isAdmin: false, isHidden: false, isDeleted: false } }];
    }));
    /**
     * Where the subreddit wrote first to somebody, Reddit sends it to them in its chat, and modmail names that first
     * message. Not for one among the moderators, nor for one the app writes to the moderators, nor to itself.
     */
    const chatOpened = (conversation) => {
        const to = participant(conversation);
        const first = conversation.messages[0];
        if (conversation.type !== "sr_user" || !to || to.id === world.appUser.id || !first || first.authorId === to.id)
            return undefined;
        // Made up, as Reddit's is, and holding no other id as it is: a reader telling ids apart would find that one in it.
        return `MATRIXCHAT_!emu${Buffer.from(conversation.id).toString("hex")}:reddit.com`;
    };
    /**
     * What modmail says of whoever a conversation is with: of a moderator as of anybody, as it said of AutoModerator,
     * which moderates the subreddit it was asked on. Of nobody, or of the app itself, it says nothing.
     */
    const about = (conversation) => {
        const user = participant(conversation);
        const nothing = { recentComments: {}, recentPosts: {}, recentConvos: {} };
        if (!user || user.id === world.appUser.id)
            return nothing;
        const muted = world.standing("muted", user);
        const banned = world.standing("banned", user);
        return {
            ...nothing,
            id: user.id,
            name: user.name,
            created: iso(user.createdAt),
            isSuspended: false,
            isShadowBanned: false,
            muteStatus: { isMuted: Boolean(muted), muteCount: muted ? 1 : 0, reason: muted?.note ?? "" },
            banStatus: { isBanned: Boolean(banned), isPermanent: Boolean(banned) && banned?.until === undefined, reason: banned?.reason ?? "" },
            approveStatus: { isApproved: Boolean(world.standing("contributor", user)) },
            // Their other conversations: Reddit's had nothing of the one being read.
            recentConvos: Object.fromEntries(world.modmail.filter((one) => one.participantId === user.id && one.id !== conversation.id).map((one) => [one.id, { id: one.id, subject: one.subject, date: iso(one.updatedAt), permalink: `https://mod.reddit.com/mail/all/${one.id}` }])),
        };
    };
    const whole = (conversation) => ({ conversation: data(conversation), messages: messages(conversation), modActions: actions(conversation), user: about(conversation) });
    /** The same, where Reddit's answer calls the conversation `conversations`. */
    const wholeAs = (conversation) => {
        const { conversation: one, ...rest } = whole(conversation);
        return { conversations: one, ...rest };
    };
    const start = (input) => {
        if (!input.subject)
            throw bad("we need something here", "subject");
        if (!input.body)
            throw bad("we need something here", "body");
        const now = Date.now();
        const conversation = {
            id: world.nextId("modmail"),
            subject: input.subject,
            type: input.type,
            auto: input.auto ?? false,
            participantId: input.participantId,
            messages: [{ id: world.nextId("modmail"), authorId: world.appUser.id, body: input.body, at: now, internal: input.internal, as: input.as, hidden: false }],
            actions: [],
            state: NEW,
            highlighted: false,
            unreadSince: undefined,
            updatedAt: now,
            lastUserAt: input.as === "participant_user" ? now : undefined,
            lastModAt: input.as === "moderator" ? now : undefined,
        };
        world.modmail.push(conversation);
        world.record("reddit", `The app started a modmail conversation: ${conversation.subject}`, input.body);
        world.changed();
        return conversation;
    };
    const act = (conversation, type) => {
        conversation.actions.push({ id: world.nextId("modmail"), at: Date.now(), type, authorId: world.appUser.id });
        conversation.updatedAt = Date.now();
        world.changed();
    };
    /** Whoever a conversation is with, for what's done to them from it. Reddit won't do any of it to a moderator. */
    const toSomebody = (conversation) => {
        const user = participant(conversation);
        if (!user || user.moderator || user.id === world.appUser.id)
            throw bad("You can't perform that action because that user is a moderator.", "<nil>");
        return user;
    };
    /** Whether a conversation is one of those a state asks for. Moderators' own are in none but `mod`. */
    const inState = (conversation, state) => {
        const internal = conversation.type === "internal";
        if (state === "mod")
            return internal;
        if (internal)
            return false;
        if (state === "all")
            return true;
        if (state === "archived")
            return conversation.state === ARCHIVED;
        if (state === "highlighted")
            return conversation.highlighted;
        if (state === "notifications")
            return conversation.auto;
        if (state === "new")
            return conversation.state === NEW && !conversation.auto;
        if (state === "inprogress")
            return conversation.state === IN_PROGRESS;
        if (state === "inbox" || state === "default")
            return conversation.state !== ARCHIVED && !conversation.auto;
        return false;
    };
    const ours = (entity) => {
        const names = String(entity ?? "").split(",").map((name) => name.trim().toLowerCase()).filter(Boolean);
        return names.length === 0 || names.includes(world.subreddit.name.toLowerCase());
    };
    const some = (ids) => String(ids ?? "").split(",").map((id) => id.trim()).filter(Boolean).map(found);
    const NewModmail = {
        async Subreddits() {
            const bare = world.subreddit.id.slice(3);
            return { subreddits: { [bare]: { id: bare, name: world.subreddit.id, displayName: world.subreddit.name, communityIcon: "", icon: "", keyColor: "", primaryColor: "", subscribers: world.subscribers.size, lastUpdated: undefined } } };
        },
        async UnreadCount() {
            const count = (state) => world.modmail.filter((one) => one.unreadSince !== undefined && inState(one, state)).length;
            return { archived: count("archived"), appeals: 0, highlighted: count("highlighted"), notifications: count("notifications"), joinRequests: 0, filtered: 0, new: count("new"), inprogress: count("inprogress"), mod: count("mod") };
        },
        // What `createModDiscussionConversation`, `createModInboxConversation` and `createModNotification` come to: one
        // among the moderators, or one the app writes to them as anybody would. A notification is told by its subject.
        async CreateModmailConversation(req) {
            if (String(req.subredditId) !== world.subreddit.id)
                throw new Error("7 PERMISSION_DENIED: grpc invocation failed with status 7; 403 Forbidden");
            const internal = String(req.conversationType).toUpperCase() === "INTERNAL";
            const conversation = start({ subject: String(req.subject ?? ""), body: String(req.bodyMarkdown ?? ""), type: internal ? "internal" : "sr_user", internal, as: internal ? "moderator" : "participant_user", auto: !internal && String(req.subject ?? "").startsWith("[notification]") });
            return { conversationId: `ModmailConversation_${conversation.id}` };
        },
        // The older way: from the subreddit to somebody, or among the moderators when it's to nobody. Written to a
        // moderator, it's to somebody as any other is: AutoModerator, a moderator where it was asked, was written to as a
        // person is. Written to the app itself, Reddit made it one of the moderators' own until December 2026, and since
        // then fails, twice running.
        async CreateConversation(req) {
            if (String(req.srName ?? "").toLowerCase() !== world.subreddit.name.toLowerCase())
                throw new Error("7 PERMISSION_DENIED: grpc invocation failed with status 7; 403 Forbidden");
            const to = req.to ? world.userByName(String(req.to).replace(/^u\//, "")) : undefined;
            if (req.to && !to)
                throw new Error("5 NOT_FOUND: USER_DOESNT_EXIST: that user doesn't exist");
            if (to?.id === world.appUser.id)
                throw new Error("13 INTERNAL: grpc invocation failed with status 13; 500 Internal Server Error");
            const amongModerators = !to;
            const conversation = start({ subject: String(req.subject ?? ""), body: String(req.body ?? ""), type: amongModerators ? "internal" : "sr_user", participantId: to?.id, internal: !to, as: "moderator" });
            // It reaches whoever it's to as a message from the subreddit.
            if (to && !amongModerators)
                world.sendMessage({ from: `r/${world.subreddit.name}`, to: to.name, subject: conversation.subject, body: conversation.messages[0].body, conversationId: conversation.id });
            return whole(conversation);
        },
        async GetConversation(req) {
            const conversation = found(req.conversationId);
            if (req.markRead)
                conversation.unreadSince = undefined;
            return { ...whole(conversation), participantSubreddit: { typeUrl: "", value: "" } };
        },
        async GetConversations(req) {
            const state = String(req.state ?? "all");
            if (!STATES.has(state))
                throw bad("that option is not valid", "state");
            const listed = (ours(req.entity) ? world.modmail.filter((one) => inState(one, state)) : []).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, Number(req.limit) || 25);
            return {
                conversations: Object.fromEntries(listed.map((one) => [one.id, data(one)])),
                messages: Object.assign({}, ...listed.map(messages)),
                conversationIds: listed.map((one) => one.id),
                viewerId: world.appUser.id,
            };
        },
        async CreateConversationMessage(req) {
            const conversation = lookUp(req.conversationId);
            if (!conversation)
                throw new Error("5 NOT_FOUND: grpc invocation failed with status 5; 404 Not Found");
            const amongModerators = conversation.type === "internal" && !conversation.participantId;
            const now = Date.now();
            conversation.messages.push({ id: world.nextId("modmail"), authorId: world.appUser.id, body: String(req.body ?? ""), at: now, internal: amongModerators || Boolean(req.isInternal), as: "moderator", hidden: Boolean(req.isAuthorHidden) });
            conversation.updatedAt = conversation.lastModAt = now;
            if (conversation.state === NEW && conversation.type !== "internal")
                conversation.state = IN_PROGRESS;
            const to = participant(conversation);
            if (to && conversation.type !== "internal" && !req.isInternal)
                world.sendMessage({ from: `r/${world.subreddit.name}`, to: to.name, subject: `re: ${conversation.subject}`, body: String(req.body ?? ""), conversationId: conversation.id });
            world.record("reddit", `The app replied in a modmail conversation: ${conversation.subject}`, String(req.body ?? ""));
            world.changed();
            // Reddit's own answer here is sometimes a message or a count behind. This is how it stands.
            return whole(conversation);
        },
        async HighlightConversation(req) {
            const conversation = found(req.conversationId);
            conversation.highlighted = true;
            act(conversation, ACTION.highlighted);
            return whole(conversation);
        },
        async UnhighlightConversation(req) {
            const conversation = found(req.conversationId);
            conversation.highlighted = false;
            act(conversation, ACTION.unhighlighted);
            return whole(conversation);
        },
        async ArchiveConversation(req) {
            return whole(filed(req.conversationId, ARCHIVED, ACTION.archived));
        },
        async UnarchiveConversation(req) {
            return whole(filed(req.conversationId, IN_PROGRESS, ACTION.unarchived));
        },
        async Read(req) {
            for (const conversation of some(req.conversationIds))
                conversation.unreadSince = undefined;
            world.changed();
            return {};
        },
        async Unread(req) {
            for (const conversation of some(req.conversationIds))
                conversation.unreadSince = Date.now();
            world.changed();
            return {};
        },
        async BulkReadConversations(req) {
            const state = String(req.state ?? "all");
            if (!STATES.has(state))
                throw bad("that option is not valid", "state");
            const read = ours(req.entity) ? world.modmail.filter((one) => inState(one, state) && one.unreadSince !== undefined) : [];
            for (const conversation of read)
                conversation.unreadSince = undefined;
            world.changed();
            return { conversationIds: read.map((one) => one.id) };
        },
        async MuteConversation(req) {
            const conversation = found(req.conversationId);
            world.setStanding("muted", toSomebody(conversation), true, world.appUser, { note: `Muted from modmail for ${Number(req.numHours) || 72} hours` });
            act(conversation, ACTION.muted);
            return wholeAs(conversation);
        },
        async UnmuteConversation(req) {
            const conversation = found(req.conversationId);
            world.setStanding("muted", toSomebody(conversation), false, world.appUser);
            act(conversation, ACTION.unmuted);
            return wholeAs(conversation);
        },
        async ApproveConversation(req) {
            const conversation = found(req.conversationId);
            world.setStanding("contributor", toSomebody(conversation), true, world.appUser);
            act(conversation, ACTION.approved);
            return wholeAs(conversation);
        },
        async DisapproveConversation(req) {
            const conversation = found(req.conversationId);
            world.setStanding("contributor", toSomebody(conversation), false, world.appUser);
            act(conversation, ACTION.disapproved);
            return wholeAs(conversation);
        },
        async TempBan(req) {
            const conversation = found(req.conversationId);
            world.setStanding("banned", toSomebody(conversation), true, world.appUser, { until: Number(req.duration) ? Date.now() + Number(req.duration) * 86_400_000 : undefined, reason: "Banned from modmail" });
            act(conversation, ACTION.banned);
            return wholeAs(conversation);
        },
        async Unban(req) {
            const conversation = found(req.conversationId);
            world.setStanding("banned", toSomebody(conversation), false, world.appUser);
            act(conversation, ACTION.unbanned);
            return wholeAs(conversation);
        },
        async UserConversations(req) {
            const conversation = found(req.conversationId);
            const user = participant(conversation);
            if (!user || user.moderator || user.id === world.appUser.id)
                throw new Error("5 NOT_FOUND: USER_DOESNT_EXIST: that user doesn't exist");
            return about(conversation);
        },
    };
    /** Files a conversation away or takes it out again. The moderators' own can't be, and one that isn't there is a 500. */
    function filed(id, state, action) {
        const conversation = lookUp(id);
        if (!conversation)
            throw new Error("13 INTERNAL: grpc invocation failed with status 13; 500 Internal Server Error");
        if (conversation.type === "internal")
            throw bad("Cannot archive/unarchive internal conversations.");
        conversation.state = state;
        act(conversation, action);
        return conversation;
    }
    return { NewModmail };
}
