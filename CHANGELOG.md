# Changelog

What changed in each release, newest first. Versions before 1.0 follow the README's rule: a patch for fixes and
additions, a minor for anything a project has to change for.

## Unreleased

### Added

- **`context` from `devvit-emu/testing`**: who the code under test is and what it's looking at, in whichever test is
  running. Each test has a context of its own, so a helper file that kept `platform.context` as it loaded kept the
  one no test runs in, and what a test set on it never reached the code under test. `context` is the running test's,
  to set, delete, read or spread.

## 0.1.0

The first release.

- `devvit-emu` runs a Devvit Web app's client and server unchanged on the real `@devvit/web`, with Reddit emulated in
  memory: Redis, the Reddit API, triggers, scheduled jobs, settings, realtime, notifications, payments, media and
  blob storage. Reddit's limits and `devvit.json`'s permissions hold, and its answers, errors included, are held to
  recordings of Reddit's own.
- The shell: the feed, posts and their comments, the expanded view, viewing as anyone, doing what anybody on Reddit
  can, and a look into Redis, blob storage and why the app did what it did.
- A config with a seed, in code, and what Reddit has let the app have: `approved` and `granted`.
- `devvit-emu/testing`, the same platform for unit tests, each test with its own copy of a world seeded once.
- Snapshots, to try a new version on what the old one left.
- A skill for coding agents, in the package.
