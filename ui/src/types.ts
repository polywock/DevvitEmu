// The shapes the shell passes about. What passes between it and the emulator is the emulator's to say, in
// src/shell-api.ts, and is only passed on from here. The rest are the page's own.

import type { LucideIcon } from "lucide-react"
export type * from "../../src/shell-api"

/**
 * A place in the shell. `subreddit` is the one it's in, as the address names it, where it names one: `/r/name/`.
 * Without it, it's the first subreddit the app is installed on, which is the only one most projects have.
 */
/**
 * What a link into an app carries, in its `devvitshare` query: what the app's page reads with `getShareData()`, and
 * whether the post opens expanded, under what title. `navigateToPost` and the share sheet make these.
 */
export type Shared = { userData: string | undefined; expanded: boolean; title: string | undefined }
/**
 * How a post's address asks for it to be opened, with `?expanded=`: in the expanded view at one of its sizes, or its
 * page alone, filling the window, with nothing of Reddit around it.
 */
export type OpenedAs = "mobile" | "desktop" | "fullscreen" | "isolated"
export type Route = ({ name: "feed" } | { name: "about" } | { name: "submit" } | { name: "post"; id: string; share?: Shared; expanded?: OpenedAs } | { name: "find"; ref: string } | { name: "mod"; id: ModPage }) & { subreddit?: string }

/** A page of Mod Tools, by the last part of its address: `/mod/<subreddit>/queue`. */
export type ModPage = "queue" | "modmail" | "banned" | "moderators" | "log" | "rules" | "removalreasons" | "settings" | "postflair" | "userflair" | "wiki"

/** How the shell treats a post's page as it moves: see `WAYS` in frames.ts. */
export type Way = "kept" | "fresh" | "stacked"

/** One line of a menu, or `null` for a divider. Where any says whether it's `chosen`, the menu is a choice of one. */
export type MenuEntry = { label: string; run: () => void; what?: string; icon?: LucideIcon; chosen?: boolean; data?: Record<string, string> } | null
