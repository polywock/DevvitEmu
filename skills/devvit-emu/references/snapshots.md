# Snapshots

A snapshot is everything the emulated Reddit holds, in one file: every subreddit's posts, comments and people, Redis,
scheduled jobs, blob storage, uploads, the wiki, the moderators' log, the settings saved for the app, the activity log
and the time. Taking it up again starts the emulator, or a test platform, from there instead of from the seed.

It's for a change that has to cope with what an older version of the app left behind: a migration in
`onAppUpgrade`, a Redis key that's renamed or changes shape, `postData` that's read differently. Run the old version,
save what it leaves, and take that up in the new one. That's what happens on Reddit when a new version is installed.

## Saving one

| From | How |
| --- | --- |
| The shell | General, then **Save snapshot**. It downloads `<app>-<date>-<time>.json`. |
| A running emulator | `curl -s http://localhost:5300/__emu/snapshot -o before.json` |
| The command line, with nothing running | `npx devvit-emu --save before.json`. It sets up as usual (the seed, or a snapshot with `--from`), saves, and stops. It opens no browser. |
| A test | `await platform.save("before.json")`, or `await platform.snapshot()` for the text. |

A save waits for whatever triggers are still being answered.

Secrets are left out of the file, so it's safe to commit: any setting `devvit.json` marks `isSecret`, whether it was
typed into the shell's form or comes from the config. On the way back in, they come from the config and the
environment as usual. The other settings are kept if they were saved while it ran: in the shell's settings form in
the emulator, or by a test changing `platform.settings`.

## Taking one up

```bash
npx devvit-emu --from before.json
```

```ts
setupTestPlatform(vitest, { from: "test/snapshots/before.json" })
createTestPlatform(devvit, { devvitJson, server: app, from: "test/snapshots/before.json" })
```

`--from`, `--save` and `from` are paths from wherever it's run.

What you get is Reddit as the old version left it, upgraded to the new one:

- **Nothing is seeded.** The config's `users`, `beforeInstall` and `seed` are for a Reddit that starts empty, so they
  don't run. `onAppInstall` isn't sent.
- **It's the next version.** `context.appVersion` is one more than it was when the snapshot was saved, as each
  upload's is on Reddit (`0.0.0-emu`, then `0.0.0-emu.1`), so an app that does something once a version does it.
- **`onAppUpgrade` is sent** on each subreddit, as Reddit sends it when a new version is installed, carrying what
  Reddit's does: the installer by their id alone, and the subreddit by its id and name, the rest of both empty. The emulator and
  `setupTestPlatform` send it themselves. With `createTestPlatform`, send it yourself:
  `await platform.trigger("onAppUpgrade")`. `setupTestPlatform` runs a `seed` you pass it after the upgrade. It
  doesn't run the config's.
- **The clock goes on from the moment the snapshot was saved**, however long ago that was. A key that was to expire an
  hour after the save still has an hour left, and a job that was due tomorrow is still due tomorrow. The shell's Time
  row then says how far behind real time it is.
- **Scheduled jobs**, as Reddit keeps them across an upgrade: every job the app started is still there, one-off and
  recurring, with its time, cron line and data, even one for a task the new version doesn't have, which fails when
  it comes due. The cron tasks in `devvit.json` are the new version's, each listed once.
- **The same subreddits, and the same app.** The config has to name the subreddits the snapshot has the app
  installed on, and `devvit.json`'s `name` has to match. Either difference is refused, and the error says what
  differs.
- **Pages start fresh.** What a page kept in the browser's storage isn't part of a snapshot.

Reset (the shell's **Start over**, or `platform.reset()`) takes the snapshot up again, reading the file afresh, and
sends `onAppUpgrade` again.

## Trying the new version on what the old one left

Make a worktree of the old version and install its dependencies. Then, from this project, run the emulator on the
worktree and save, then take that up here:

```bash
git worktree add ../app-before <old commit>
```

```bash
npm install --prefix ../app-before
```

```bash
npx devvit-emu --root ../app-before --save before.json
```

```bash
npx devvit-emu --from before.json --save after.json
```

- **Use this project's devvit-emu on the old code.** `--root` runs the old app and its own Devvit under this
  devvit-emu. The worktree's own devvit-emu may be older, or may not have snapshots at all.
- **Filling the old Reddit:** the old version's seed fills it, from `devvit-emu.config.ts` in the worktree. To fill it
  some other way, pass `--config <file>`, which is read from the worktree's root. Or leave off `--save`, use the
  shell, and press Save snapshot.
- **Looking at the result:** leave off the last `--save` to look in the shell. Or read `after.json` directly: a Redis
  key is a line like `["scores",{"t":"hash","v":{"$map":[["alice","3"]]}}]`. Or check it in a test.

Keep `before.json` in the repository and a test holds every later version to it:

```ts
import * as devvit from "@devvit/web/server"
import { createTestPlatform } from "devvit-emu/testing"
import devvitJson from "../devvit.json"
import { app } from "../src/server/app"

test("an upgrade moves the old scores into one hash", async () => {
	const platform = createTestPlatform(devvit, { devvitJson, server: app, from: "test/snapshots/before-scores-hash.json" })
	await platform.trigger("onAppUpgrade")
	await platform.run(async () => {
		expect(await devvit.redis.hGet("scores", "alice")).toBe("3")
		expect(await devvit.redis.get("score:alice")).toBeUndefined()
	})
})
```

You can also edit a snapshot by hand, to set up a case the old version would have to be coaxed into: an old key with
an odd value, say.

## The file

It's JSON, laid out to be read and diffed: it says what it is, then `settings`, then `redis` (each subreddit's keys,
under the subreddit's id), then each subreddit in `installed`, then those in `elsewhere`, then what they share in
`reddit`. JSON has no Map, Set, bytes or `undefined`, so each of those is written as an object with one key that says
which: `{"$map": [[key, value], ...]}`, `{"$set": [...]}`, `{"$bytes": "<base64>"}`, `{"$undefined": true}`.
Something held in two places, like a post in the feed and in the moderators' log, is written once. The second place
holds `{"$ref": "/installed/0/world/posts/$map/0/1"}`, pointing at the first.

Its `format` says which shape it's in. Every later devvit-emu reads every earlier format, bringing it up to date one
format at a time, so a snapshot kept in git stays good. A snapshot saved by a newer devvit-emu, in a format this one
doesn't know, is refused, and the error asks for an update.
