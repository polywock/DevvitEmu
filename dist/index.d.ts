import type { Emu } from "./config.ts";
export { defineConfig } from "./config.ts";
export type { Emu, EmuActor, EmuConfig, EmuSubredditConfig, EmuUserConfig, NewCommentInput, NewPostInput, PostInfo, PostRef, UserRef } from "./config.ts";
export type { Limits } from "./limits.ts";
export type { Comment, Post, SubredditType, User } from "./world.ts";
/**
 * The seed's API, for whatever a seed calls to import, so it needn't be handed down to every helper:
 *
 * ```ts
 * import { emu } from "devvit-emu"
 * export const asPlayer = (player, run) => emu.as(player).run(run)
 * ```
 *
 * It's the same `emu` the config's `seed(emu)` is given, and it's there for as long as devvit-emu is running the
 * project. With the app installed on several subreddits, it's the one for whichever is being acted in.
 */
export declare const emu: Emu;
