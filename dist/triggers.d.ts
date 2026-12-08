import type { Json } from "./io.ts";
import type { Comment, Conversation, ModmailMessage, Moderation, Post, User, World } from "./world.ts";
/**
 * The triggers of one subreddit: what each carries, made from how things are in `world` when it's sent, and `wire`,
 * which has `send` told of each one as what sets it off happens there. `defaultUser` is who a trigger sent by hand
 * is from when it isn't said.
 */
export declare function triggersOf(world: World, appName: string, defaultUser: () => User | undefined): {
    userV2: (user: User | undefined) => {
        id: `t2_${string}`;
        name: string;
        isGold: boolean;
        snoovatarImage: string;
        url: string;
        spam: boolean;
        banned: boolean;
        suspended: boolean;
        karma: number;
        iconImage: string;
        description: string;
        accountType: number;
        flair: {
            text: string;
            cssClass: string;
            templateId: string;
            backgroundColor: string;
            textColor: string;
            userId: `t2_${string}`;
            subredditId: `t5_${string}`;
        } | undefined;
    } | undefined;
    subredditV2: () => {
        id: `t5_${string}`;
        name: string;
        title: string;
        description: string;
        nsfw: boolean;
        type: number | undefined;
        spam: boolean;
        quarantined: boolean;
        topics: string[];
        rating: number;
        subscribersCount: number;
        permalink: string;
    };
    postV2: (post: Post) => {
        id: `t3_${string}`;
        title: string;
        selftext: string;
        nsfw: boolean;
        authorId: `t2_${string}`;
        crowdControlLevel: number;
        numReports: number;
        isGallery: boolean;
        isMeta: boolean;
        createdAt: number;
        isApproved: boolean;
        isArchived: boolean;
        distinguished: number;
        ignoreReports: boolean;
        isSelf: boolean;
        linkFlair: {
            text: string;
            cssClass: string;
            templateId: string;
            backgroundColor: string;
            textColor: string;
        };
        isVideo: boolean;
        isLocked: boolean;
        isSpoiler: boolean;
        subredditId: `t5_${string}`;
        upvotes: number;
        downvotes: number;
        url: string;
        isSticky: boolean;
        spam: boolean;
        deleted: boolean;
        languageCode: string;
        updatedAt: number;
        media: {
            type: string;
        };
        gildings: number;
        score: number;
        numComments: number;
        thumbnail: string;
        crosspostParentId: string;
        permalink: string;
        isPoll: boolean;
        isPromoted: boolean;
        isMultiMedia: boolean;
        type: string;
        unlisted: boolean;
        galleryImages: never[];
        isImage: boolean;
        mediaUrls: never[];
        isClubContent: boolean;
    };
    commentV2: (comment: Comment) => {
        id: `t1_${string}`;
        parentId: `t1_${string}` | `t3_${string}`;
        body: string;
        author: `t2_${string}`;
        numReports: number;
        collapsedBecauseCrowdControl: boolean;
        spam: boolean;
        deleted: boolean;
        createdAt: number;
        upvotes: number;
        downvotes: number;
        languageCode: string;
        lastModifiedAt: number;
        gilded: boolean;
        score: number;
        permalink: string;
        hasMedia: boolean;
        postId: `t3_${string}`;
        subredditId: `t5_${string}`;
        elementTypes: string[];
        mediaUrls: never[];
    };
    upgraded: (by: User | undefined) => {
        installer: {
            id: `t2_${string}`;
            name: string;
            isGold: boolean;
            snoovatarImage: string;
            url: string;
            spam: boolean;
            banned: boolean;
            suspended: boolean;
            karma: number;
            iconImage: string;
            description: string;
            accountType: number;
        } | undefined;
        subreddit: {
            title: string;
            permalink: string;
            topics: never[];
            type: number;
            id: `t5_${string}`;
            name: string;
            description: string;
            nsfw: boolean;
            spam: boolean;
            quarantined: boolean;
            rating: number;
            subscribersCount: number;
        };
    };
    events: {
        post: (post: Post) => {
            post: {
                id: `t3_${string}`;
                title: string;
                selftext: string;
                nsfw: boolean;
                authorId: `t2_${string}`;
                crowdControlLevel: number;
                numReports: number;
                isGallery: boolean;
                isMeta: boolean;
                createdAt: number;
                isApproved: boolean;
                isArchived: boolean;
                distinguished: number;
                ignoreReports: boolean;
                isSelf: boolean;
                linkFlair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                };
                isVideo: boolean;
                isLocked: boolean;
                isSpoiler: boolean;
                subredditId: `t5_${string}`;
                upvotes: number;
                downvotes: number;
                url: string;
                isSticky: boolean;
                spam: boolean;
                deleted: boolean;
                languageCode: string;
                updatedAt: number;
                media: {
                    type: string;
                };
                gildings: number;
                score: number;
                numComments: number;
                thumbnail: string;
                crosspostParentId: string;
                permalink: string;
                isPoll: boolean;
                isPromoted: boolean;
                isMultiMedia: boolean;
                type: string;
                unlisted: boolean;
                galleryImages: never[];
                isImage: boolean;
                mediaUrls: never[];
                isClubContent: boolean;
            };
            author: {
                id: `t2_${string}`;
                name: string;
                isGold: boolean;
                snoovatarImage: string;
                url: string;
                spam: boolean;
                banned: boolean;
                suspended: boolean;
                karma: number;
                iconImage: string;
                description: string;
                accountType: number;
                flair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                    userId: `t2_${string}`;
                    subredditId: `t5_${string}`;
                } | undefined;
            } | undefined;
        };
        comment: (comment: Comment) => {
            comment: {
                id: `t1_${string}`;
                parentId: `t1_${string}` | `t3_${string}`;
                body: string;
                author: `t2_${string}`;
                numReports: number;
                collapsedBecauseCrowdControl: boolean;
                spam: boolean;
                deleted: boolean;
                createdAt: number;
                upvotes: number;
                downvotes: number;
                languageCode: string;
                lastModifiedAt: number;
                gilded: boolean;
                score: number;
                permalink: string;
                hasMedia: boolean;
                postId: `t3_${string}`;
                subredditId: `t5_${string}`;
                elementTypes: string[];
                mediaUrls: never[];
            };
            author: {
                id: `t2_${string}`;
                name: string;
                isGold: boolean;
                snoovatarImage: string;
                url: string;
                spam: boolean;
                banned: boolean;
                suspended: boolean;
                karma: number;
                iconImage: string;
                description: string;
                accountType: number;
                flair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                    userId: `t2_${string}`;
                    subredditId: `t5_${string}`;
                } | undefined;
            } | undefined;
            post: {
                id: `t3_${string}`;
                title: string;
                selftext: string;
                nsfw: boolean;
                authorId: `t2_${string}`;
                crowdControlLevel: number;
                numReports: number;
                isGallery: boolean;
                isMeta: boolean;
                createdAt: number;
                isApproved: boolean;
                isArchived: boolean;
                distinguished: number;
                ignoreReports: boolean;
                isSelf: boolean;
                linkFlair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                };
                isVideo: boolean;
                isLocked: boolean;
                isSpoiler: boolean;
                subredditId: `t5_${string}`;
                upvotes: number;
                downvotes: number;
                url: string;
                isSticky: boolean;
                spam: boolean;
                deleted: boolean;
                languageCode: string;
                updatedAt: number;
                media: {
                    type: string;
                };
                gildings: number;
                score: number;
                numComments: number;
                thumbnail: string;
                crosspostParentId: string;
                permalink: string;
                isPoll: boolean;
                isPromoted: boolean;
                isMultiMedia: boolean;
                type: string;
                unlisted: boolean;
                galleryImages: never[];
                isImage: boolean;
                mediaUrls: never[];
                isClubContent: boolean;
            } | undefined;
        };
        /**
         * A message written in modmail. Reddit's own wasn't recorded: what it calls a conversation's state and an
         * author's type here is modmail's own words for them, and the ids are given whole, as an app is given them
         * when it starts a conversation.
         */
        modmail: (conversation: Conversation, message: ModmailMessage) => {
            messageAuthor: {
                id: `t2_${string}`;
                name: string;
                isGold: boolean;
                snoovatarImage: string;
                url: string;
                spam: boolean;
                banned: boolean;
                suspended: boolean;
                karma: number;
                iconImage: string;
                description: string;
                accountType: number;
                flair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                    userId: `t2_${string}`;
                    subredditId: `t5_${string}`;
                } | undefined;
            } | undefined;
            createdAt: Date;
            messageAuthorType: "moderator" | "participant_user";
            conversationState: "new" | "inprogress" | "archived";
            conversationType: "sr_user" | "internal";
            isAutoGenerated: boolean;
            conversationSubreddit: {
                id: `t5_${string}`;
                name: string;
                title: string;
                description: string;
                nsfw: boolean;
                type: number | undefined;
                spam: boolean;
                quarantined: boolean;
                topics: string[];
                rating: number;
                subscribersCount: number;
                permalink: string;
            };
            conversationId: string;
            messageId: string;
        };
        moderation: (done: Moderation) => {
            action: string;
            actionedAt: Date;
            moderator: {
                id: `t2_${string}`;
                name: string;
                isGold: boolean;
                snoovatarImage: string;
                url: string;
                spam: boolean;
                banned: boolean;
                suspended: boolean;
                karma: number;
                iconImage: string;
                description: string;
                accountType: number;
                flair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                    userId: `t2_${string}`;
                    subredditId: `t5_${string}`;
                } | undefined;
            } | undefined;
            targetUser: {
                id: `t2_${string}`;
                name: string;
                isGold: boolean;
                snoovatarImage: string;
                url: string;
                spam: boolean;
                banned: boolean;
                suspended: boolean;
                karma: number;
                iconImage: string;
                description: string;
                accountType: number;
                flair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                    userId: `t2_${string}`;
                    subredditId: `t5_${string}`;
                } | undefined;
            } | undefined;
            targetPost: {
                id: `t3_${string}`;
                title: string;
                selftext: string;
                nsfw: boolean;
                authorId: `t2_${string}`;
                crowdControlLevel: number;
                numReports: number;
                isGallery: boolean;
                isMeta: boolean;
                createdAt: number;
                isApproved: boolean;
                isArchived: boolean;
                distinguished: number;
                ignoreReports: boolean;
                isSelf: boolean;
                linkFlair: {
                    text: string;
                    cssClass: string;
                    templateId: string;
                    backgroundColor: string;
                    textColor: string;
                };
                isVideo: boolean;
                isLocked: boolean;
                isSpoiler: boolean;
                subredditId: `t5_${string}`;
                upvotes: number;
                downvotes: number;
                url: string;
                isSticky: boolean;
                spam: boolean;
                deleted: boolean;
                languageCode: string;
                updatedAt: number;
                media: {
                    type: string;
                };
                gildings: number;
                score: number;
                numComments: number;
                thumbnail: string;
                crosspostParentId: string;
                permalink: string;
                isPoll: boolean;
                isPromoted: boolean;
                isMultiMedia: boolean;
                type: string;
                unlisted: boolean;
                galleryImages: never[];
                isImage: boolean;
                mediaUrls: never[];
                isClubContent: boolean;
            } | undefined;
            targetComment: {
                elementTypes: never[];
                id: `t1_${string}`;
                parentId: `t1_${string}` | `t3_${string}`;
                body: string;
                author: `t2_${string}`;
                numReports: number;
                collapsedBecauseCrowdControl: boolean;
                spam: boolean;
                deleted: boolean;
                createdAt: number;
                upvotes: number;
                downvotes: number;
                languageCode: string;
                lastModifiedAt: number;
                gilded: boolean;
                score: number;
                permalink: string;
                hasMedia: boolean;
                postId: `t3_${string}`;
                subredditId: `t5_${string}`;
                mediaUrls: never[];
            } | undefined;
        };
    };
    wire: (send: (name: string, payload: () => Json) => void) => void;
    handSent: (name: string, by: User | undefined, post: Post | undefined, comment: Comment | undefined) => Json;
};
/** The body a trigger is sent with: its kind, the subreddit, and what it carries. */
export declare const triggerBody: (name: string, subreddit: Json, payload: Json) => Json;
/** What a platform-only endpoint answered, as Reddit's bridge takes it. `text` is the bridge's refusal when it refuses. */
export type Answer = {
    ok: boolean;
    status: number;
    data: Json | undefined;
    text: string;
};
/**
 * Takes what the app answered at one of the platform-only endpoints, the ones behind triggers, tasks, menu items,
 * forms, settings and orders. Devvit's own bridge to an app's server is particular about these answers
 * (`fetch-webbit.js` in @devvit/build-pack): nothing at all, or a JSON object that says its type and its length.
 * Anything else it refuses, an answer with a status other than 2xx included, and whatever the app said is lost. The
 * refusals here are the bridge's own, word for word.
 */
export declare function takeAnswer(endpoint: string, response: {
    status: number;
    statusText: string;
    type: string | null;
    length: string | null;
    text: string;
}): Answer;
