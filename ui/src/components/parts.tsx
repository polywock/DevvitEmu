// The few shapes every panel is made of.
import type * as React from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function Hint({ className, ...props }: React.ComponentProps<"p">) {
	return <p className={cn("mb-2 text-xs text-muted-foreground", className)} {...props} />
}

/** One line of a list: what it is, which takes the room there is, and what's said about it. */
export function Row({ className, ...props }: React.ComponentProps<"div">) {
	return <div className={cn("flex min-w-0 items-center gap-2 py-1", className)} {...props} />
}

/** The part of a row that takes the room there is, and is cut short where there isn't enough. */
export function Grow({ className, ...props }: React.ComponentProps<"span">) {
	return <span className={cn("min-w-0 flex-1 truncate", className)} {...props} />
}

export function Aside({ className, ...props }: React.ComponentProps<"small">) {
	return <small className={cn("text-xs text-muted-foreground", className)} {...props} />
}

export function Code({ className, ...props }: React.ComponentProps<"pre">) {
	return <pre className={cn("mt-1.5 mb-0.5 max-h-64 overflow-auto rounded-md bg-page p-2 font-mono text-[11px] leading-[1.45] wrap-anywhere whitespace-pre-wrap", className)} {...props} />
}

/** The dock's usual button: shadcn's, small, outlined and rounded as Reddit's are, and shaded while it's pressed, where it says it can be. */
export function SmallButton({ className, ...props }: React.ComponentProps<typeof Button>) {
	return <Button variant="outline" size="xs" className={cn("rounded-full px-2.5 aria-pressed:bg-muted", className)} {...props} />
}
