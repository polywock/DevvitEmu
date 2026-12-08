// The changelog's "Unreleased" becomes the version `npm version` makes, so a release can't go out with its notes
// still headed "Unreleased". `--check`, first thing in `preversion`, only makes sure there are notes to release,
// before the version is raised or the tests run. Without it, in `version`, the version has been raised in
// package.json, and the heading takes it; `version` adds the changelog to the release's commit.
import { readFileSync, writeFileSync } from "node:fs"

const file = new URL("../CHANGELOG.md", import.meta.url)
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const changelog = readFileSync(file, "utf8")

const heading = /^## Unreleased$/m
const found = heading.exec(changelog)
const notes = found ? changelog.slice(found.index + found[0].length).split(/^## /m)[0] : ""
if (!notes.trim()) {
	console.error(`Not making a release: CHANGELOG.md has nothing under "## Unreleased". Say what changed there, and commit it.`)
	process.exit(1)
}
if (!process.argv.includes("--check")) writeFileSync(file, changelog.replace(heading, `## ${version}`))
