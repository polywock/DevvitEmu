// Its own import has the constants run first, before the index comes to them.
import { HOME } from "./names/constants.ts"

export const home = HOME
export * from "./greeting.ts"
