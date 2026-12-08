// Run by `npm publish`, in place of checking, building and testing a second time: `npm version` did all three just
// now, on this commit (`preversion` and `version`). So what's published has to be exactly that commit, untouched.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
// Only the end is trimmed: a status line starts with a space for a change that isn't staged.
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trimEnd()
const stop = (why) => {
	console.error(`Not publishing devvit-emu ${pkg.version}: ${why}\nMake a release with \`npm version patch\` (or minor), which checks, tests and builds it, then \`npm publish\`.`)
	process.exit(1)
}

const tag = `v${pkg.version}`
if (!git("tag", "--points-at", "HEAD").split("\n").includes(tag)) stop(`this commit isn't ${tag}, which \`npm version\` tags once it has tested it.`)
// Anything changed since is untested. An untracked file matters only where it would be published.
const published = [...pkg.files, "package.json", "README.md", "LICENSE"]
const changed = git("status", "--porcelain", "--untracked-files=no")
const added = git("status", "--porcelain", "--untracked-files=all", "--", ...published).split("\n").filter((line) => line.startsWith("??"))
if (changed || added.length) stop(`there are changes since ${tag}:\n${[changed, ...added].filter(Boolean).join("\n")}`)
