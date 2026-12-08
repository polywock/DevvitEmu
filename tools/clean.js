// Empties `dist` before a build, so a file deleted from `src` doesn't live on in the build.
import { rmSync } from "node:fs"

rmSync(new URL("../dist", import.meta.url), { recursive: true, force: true })
