import type { Json } from "./io.ts";
import type { Viewer } from "./runtime.ts";
import type { Run, RunKind } from "./runs.ts";
import type { Actions } from "./shell-api.ts";
import type { User, World } from "./world.ts";
/** One of devvit.json's menu items, as Devvit reads it. */
export type MenuItem = {
    label: string;
    description: string;
    forUserType: string;
    location: string[];
    endpoint: string;
};
/** Calls one of the app's platform-only endpoints in a subreddit, as a run of the kind it says. */
export type CallInternal = (viewer: Viewer, endpoint: string, body: unknown, as: {
    kind: RunKind;
    name?: string;
    cause?: number | undefined;
}) => Promise<{
    ok: boolean;
    status: number;
    data: Json | undefined;
    text: string;
    run: Run;
}>;
/** What somebody does, as opposed to what the shell does for its own sake: moving the clock, Redis, Reset. */
declare const DONE_BY_SOMEBODY: readonly ["comment", "join", "vote", "post", "edit", "modmailSend", "modmailReply", "postFlair", "modmailArchive", "deletePost", "deleteComment", "report", "moderate", "removalReason", "mark", "ban", "unban", "mute", "unmute", "flair", "automod", "menu", "form"];
export type Done = (typeof DONE_BY_SOMEBODY)[number];
/** Each, handed what was sent and who's doing it. What was sent may have come over the network, so each makes sure of what it reads. */
export type Acting = {
    [Name in Done]: (sent: Actions[Name]["takes"], user: User | undefined) => Actions[Name]["gives"] | Promise<Actions[Name]["gives"]>;
};
/** What can be done in `world`, a subreddit the app is installed on. */
export declare function createActing(d: {
    world: World;
    menuItems: MenuItem[];
    forms: Record<string, string>;
    callInternal: CallInternal;
}): Acting;
export {};
