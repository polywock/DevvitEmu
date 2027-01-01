# Working on devvit-emu

Notes for whoever is changing the emulator itself, person or agent. What a project using it needs to know is in
[README.md](README.md) and [skills/devvit-emu](skills/devvit-emu).

## How it works

devvit-emu doesn't mock `@devvit/web`. A project's own client and server run unchanged on the real SDK, and the
emulator stands in for Reddit underneath it:

- **Server.** The SDK reaches the platform through `globalThis.devvit.config.use(plugin)` and reads who a request is
  from off `devvit-*` headers. The emulator provides the plugins (Redis, Reddit, media, settings, scheduler,
  notifications, realtime, blob) in memory and adds those headers to each request. The app's real server entry is
  loaded as it is. Its `createServer(...).listen(...)` is caught, so it never binds a port.
- **Page.** The SDK reads `globalThis.devvit`, which Devvit's own page script builds from a context the host passes in
  the frame's name, and it talks to the host with `postMessage`. The emulator's shell is that host: it injects the
  same script Reddit does, names each frame, and answers `requestExpandedMode`, `showToast`, `navigateTo`, `showForm`
  and the rest.

So `redis.get` returns `undefined` for a missing key because the real client does, and `requestExpandedMode` insists
on a real click because the real client does. Prefer making the emulator answer the real SDK correctly over adding a
special case for an app.

It stands in for parts of Devvit that aren't public and can change with any release. One emulator is the whole Devvit
runtime for its process: two in one process answer each other's calls.

**What an app can change, the shell shows.** Whatever the SDK lets an app set, a post's flair or a sidebar widget or
a removal reason or a post's suggested comment sort, is kept where the shell draws it, in the place Reddit shows it,
even where the app has no way to read it back and Reddit sends no trigger. The shell is how a developer sees their
app worked. And a test holds the two together: the app makes the change through the SDK, and the shell's snapshot,
`/__emu/state`, has it (`triggers.test.ts`, "what the app changes through the SDK is in the shell"), and where it
can be read back, the SDK reads the same. So "noted in the log" is never where a change ends up.

## Several subreddits

An app has one server, and Reddit tells it with every request which subreddit it's for. Everything else is a
subreddit's own. So in `src/emulator.ts` there's an `Installation` to a subreddit: its `World`, its scheduler, its
blob storage, its plugins and its saved settings. Redis is one, keyed by subreddit, and so is the app's server.

- **`here` says which subreddit is being acted in.** It's an `AsyncLocalStorage`, as Devvit's own `context` is.
  Everything the emulator does begins in one subreddit, with `here.run(installation, ...)`: a page's request (its
  token names the subreddit), a call to one of the app's endpoints, a trigger, a task coming due, what the shell
  asked (`?subreddit=`), a seed's `emu.in(name)`. What follows from it, however long after, is in the same one.
- **`world`, `scheduler` and `blob` are that subreddit's**, each time they're used: they're made with `always`, which
  forwards to whichever installation `here` says. So most of the emulator reads as it did with one subreddit. With
  one, `here` is always the first, `home`.
- **Something new that starts work** (a timer, a server, a listener) has to say where: wrap it in `here.run`, or it
  runs in `home`. A world's own events are already run in its subreddit (`install` sees to that).
- **The test platform** (`src/testing.ts`) has an installation to a subreddit too, and no `here`: a test has one
  context at a time, so a call goes to the subreddit Devvit's own context says the request is in. Many test
  platforms can be at once, a test's own copy each: a process has one Devvit runtime, and each platform's requests
  carry its id in a `devvit-emu-platform` header, which the runtime answers by. What a platform holds is copied by
  `clone`, from each part's `state()` into another's `load()`. `World.state()` is every field a world has, so a field
  added to it is copied without being listed.
- **What every subreddit shares** is `Reddit` in `src/world.ts`: ids, so no two posts have the same one, the
  activity log, the wikis, and `places`, every subreddit there is by name, so one can be read from another.
- **What crosses** is what Reddit was recorded to let cross, in the `across` suite. Posts, comments and a
  subreddit itself are read from anywhere (`World.anywhere`, `placeNamed` in the Reddit plugin). A call that names a
  subreddit is mostly refused any but the request's own, reading included (`holdHere`), and so is changing a post or a
  comment on another (`onlyHere`). What crosses where the app is installed on both (`moderated`) is the wiki, mod
  notes, the lists of who's banned and the like, and a post's flair. A new call is one or the other, which Reddit says
  when it's asked.
- **A subreddit the app isn't on** (`elsewhere` in the config) is a `World` made with `app: false` and nothing
  else: no plugins, scheduler or settings, and nothing runs there. It's kept as an `Installation` only so a seed
  can be `here` in it.
- **Not asked of Reddit**: reading a private subreddit the app isn't on, which is allowed here on no evidence. It
  needs a private subreddit that isn't the recorder's own, lent to be read.

## Runs

Every call into the app's server is a run, kept in `Reddit.runs` (`src/runs.ts`): a page's request, a trigger, a
task, a menu item, a form, an order, a call from outside. It's the emulator's own, for saying why the app did
something (`emu.why`, `/__emu/why`, the shell's Activity), and nothing of it reaches the app.

- **A run is begun by whoever calls the app**, with `calling` in `src/emulator.ts` and `callServer` in
  `src/testing.ts`, which say its kind and what set it off. The app's code then runs inside it (`during`), so a
  plugin finds it with `runNow(world.runs)`: `World.record` files a line of the log under it, and on the run as something it `did`, Redis notes the keys a
  command read and wrote (`keysUsed`), and the scheduler notes who queued a job.
- **What set a run off is said, and never taken from the air.** A timer set during a run fires as part of it, long
  after it's over, and so does what's chained on a promise made then. So the emulator's own work that starts from
  one begins with `outside`: sending a trigger, a job coming due. Something new that calls the app later does the
  same, and hands on the run it came of by its id.
- **Every call the SDK makes of the platform is noted to its run**, at the one place they all come through, the
  proxy in `installPlatform` (`called`). So a new plugin needs nothing to be in a run's account of itself.
- **What the emulator says in the terminal goes through `say` and `complain`**, which are outside any run. A bare
  `console.log` during a run is kept as something the app said.
- **A new way for the app to change something** records a line while it does it, as the Reddit plugins do, so the
  run that did it has it as something it did.
- **The shell shows a run in a line, and the detail is the API's**: the keys a run read and wrote are in
  `emu.runs` and `/__emu/why`, and aren't drawn.

## Snapshots

A snapshot is everything an emulator or a test platform holds, in a file (`src/snapshot.ts`): each subreddit's
`World.state()`, Redis, jobs, blob storage, the settings saved while it ran but for secrets, what subreddits share
(`redditState`), and the time. Both save it and both take it up, with `takeUp`, so a file goes either way. Taking one
up is an upgrade: no seed, the new devvit.json's cron tasks, `onAppUpgrade` sent, and the clock set back to when it
was saved (`clock.resume`), so what was due an hour on still is, however old the file.

It's JSON for being read and diffed. Maps, Sets, bytes and `undefined` are written as one-key objects, and something
held in two places is written once and pointed to (`encode`, `decode`), so a moderator's log entry and the post in it
are one object again when taken up.

What it holds is the emulator's own state as it holds it, so it changes as the emulator does, and a snapshot saved by
any devvit-emu has to be read by every later one:

- **A new field needs nothing.** One a file doesn't have is left as a new Reddit has it.
- **A field renamed, moved, taken out, or holding something else needs a migration.** Raise `SNAPSHOT_FORMAT`, add
  `MIGRATIONS[<old format>]`, which takes a snapshot of that format, as it's read, to the next, and never take a step
  out. Then save the next file for `test/fixtures/snapshots`, below.
- **`test/fixtures/snapshots` keeps one file saved by each format**, `format-<n>.json`, made once by the test that
  saves the fixture app's snapshot and never saved again:
  `EMU_KEEP_SNAPSHOT=test/fixtures/snapshots/format-<n>.json node --test test/snapshot.test.ts`.
  `snapshot.test.ts` takes up every one of them and checks what it held is all there, and that a world and Reddit
  hold no field the emulator no longer has. A change that breaks an old file fails there, and the fix is a step in
  `MIGRATIONS`, not a new file in place of the old one.
- **The encoding is kept as it is.** `format` counts changes to what's held, not to how it's written.

## Layout

| | |
| --- | --- |
| `src/emulator.ts` | The emulator: servers, the app's server and pages, triggers, and what the seed's API needs of it. |
| `src/shell.ts` | The shell's side of it: how things stand as one snapshot, what the page can ask to have done, and the page's files. |
| `src/acting.ts` | What anybody on Reddit can do: post, comment, vote, write to the moderators, a moderator's buttons, a menu item and its form. The shell's buttons are these, and so is a seed's `submit` and the rest, so both are held to the same rules. |
| `src/seed.ts` | The seed's API, `emu`, over a `Stage`: the emulator and the test platform each say how to reach the app's server and move the clock, and the rest is written once. The test platform is an `emu`, so the emulator's seed can be handed to the tests. What the two share of a project's world is its base (`defineBase` in `src/config.ts`). |
| `src/shell-api.ts` | What passes between the emulator and the page, written down once. Types only. See "The shell" below. |
| `src/io.ts` | The small things every part needs: saying something in the terminal, reading a request, answering in JSON. |
| `src/runtime.ts` | Catching the app's server, context headers, the rules for the server's `fetch`. |
| `src/world.ts` | Reddit's state: posts, comments, users, moderation, and the events triggers come from. |
| `src/snapshot.ts` | A snapshot: everything there is, written to a file and taken up again, and the steps from each format of it to the next. See "Snapshots" above. |
| `src/runs.ts` | Each time the app's server was asked something, kept with what set it off, what the app said and the Redis keys it used, and the text that says why. See "Runs" below. |
| `src/plugins/` | What answers the SDK, by what it's about. A Reddit call that isn't emulated goes here. The newer ones (widgets, modmail) answer through Devvit's own decoding, `DECODED` in `src/runtime.ts`, so an answer has every field Reddit's would. |
| `src/installation.ts` | What the app is on a subreddit, which both of those make: how devvit.json is read, the plugins and what it asks for of them, its settings, and selling something. Change it here and both answer alike. |
| `src/triggers.ts` | What each trigger carries and what sets it off, and the rules Reddit's bridge takes an answer by. Both of those send triggers with it. |
| `src/testing.ts` | `devvit-emu/testing`: the same platform with no shell or HTTP. |
| `src/dev.ts`, `dev-react.ts` | `devvit-emu/dev` and `devvit-emu/dev-react`, for an app's page: reading and hearing the config's `devOptions`. What they ask is left in the page by `bootstrapScript` in `src/emulator.ts`, and the shell keeps what's chosen. `dev-react.ts` is type-checked with `test/fixtures/dev-app`, since React's types spoil the browser's for the rest. |
| `src/probe.ts`, `probe-app.ts`, `probe-log.ts` | `devvit-emu probe`, with which a project asks Reddit something once: the command, the server of the app it uploads, and how answers are written to Reddit's log and read back. The last is `tools/record.ts`'s and `probe/`'s too. Not `probe/`, which is this repository's own. |
| `src/config.ts`, `limits.ts`, `latency.ts`, `guard.ts`, `clock.ts`, `tested.ts` | The config's types, Reddit's limits, how long Reddit takes to answer, who gets answered, the movable clock, and the Devvit releases the emulator is tested with, which it and the test platform warn outside of. |
| `ui/` | The shell's source: the page in the browser, in React, TypeScript, Tailwind and shadcn's components. An npm workspace with its own `package.json`, never published. See "The shell" below. |
| `shell/` | What `ui/` builds to, which is what the emulator serves and the package ships. Committed. Don't edit it. |
| `skills/devvit-emu/` | The documentation, as an agent skill. Shipped in the package. |
| `test/`, `test/fixtures/` | The tests, and the small apps they run. |
| `tools/smoke.ts` | Tries any Devvit project in the emulator and reports what it found. |
| `tools/record.ts` | `npm run record`: uploads the probe and writes down what Reddit answered. |
| `tools/android.ts` | `npm run android`: an Android emulator with Reddit's app, started, screenshotted, read and pressed from the command line, an app's page included. See the `devvit-emu-dev` skill. |
| `probe/` | The app that asks Reddit. A Devvit app of its own, with its own `package.json`. Not shipped. |
| `playground/` | Gatekeeper, a small mod tool with a page, seeded so that every panel of the shell has something in it: `npm run playground`. Runs on this repository's `node_modules`. Not shipped. |
| `dist/` | `src` compiled. Committed, and rebuilt by `npm version`. Don't edit it. |

## Checks

```bash
npm run check
```

```bash
npm test
```

`npm run check` is the types, for the emulator, the fixture app and the shell, and then the linter (`npm run lint`,
[eslint.config.js](eslint.config.js)). The linter is kept to what finds mistakes: TypeScript's own recommended rules,
and in the shell React's two rules for hooks, since an effect that runs when it shouldn't can load an app's page
again. `any` is allowed in the emulator, which stands in for parts of Devvit that aren't typed, and not in the shell.

The tests run small apps in [test/fixtures](test/fixtures) on the real `@devvit/web` from this repository's
`node_modules`: one with a post, one with only a server, one written in JavaScript, one that sells things.

- `sdk.test.ts` and `testing.test.ts` call the SDK against the emulated platform.
- `http.test.ts` and `triggers.test.ts` ask the emulator's servers what a browser would, including what they must
  refuse.
- `browser.test.ts` opens the shell in the Chrome that's installed and presses the fixture page's buttons.
  `EMU_BROWSER_PATH=<chrome>` runs it, and the other browser tests, on another Chrome: CI's runner has its own
  version, on Linux, whose fonts are taller, so a failure only CI sees is worth trying there. It's
  skipped where there's no Chrome, except in CI. It also holds the shell to its sizes, and to keeping an app's page
  through whatever moves it: expanding, a feed that changes order, the dock being resized.
- `mod-app.test.ts` and `js-app.test.ts` each start an emulator on another fixture.
- `built.test.ts` bundles the first fixture's server as Devvit's build does, and starts an emulator on the bundle.
- `subreddits.test.ts` installs the first fixture on two subreddits, and holds each to what's its own.
- `testing-subreddits.test.ts` is the same for the test platform.
- `redis.test.ts` holds the emulator's Redis to what Reddit's own answered. See "Asking Reddit" below.
- `latency.test.ts` holds what the shell's Latency waits to the middle of what Reddit took, in the `timing` and
  `page` records. `http.test.ts` holds the emulator to waiting it.
- `rich.test.ts` holds the reading of Markdown and rich text that the shell draws comments from.
- `tone.test.ts` holds the colours the shell gives a subreddit's page to the ones Reddit's page was sent.
- `dev-options.test.ts` starts one on a fixture with switches and the like of its own (`devOptions`), presses them in
  Chrome, and builds the fixture's page to see that what's behind `import.meta.env.DEV` isn't in it.
- `hidden-user.test.ts` starts an emulator on a fixture that hides its user and names an experiment.
- `shop.test.ts` starts one on a fixture that sells things, and buys from it: from a seed, from the shell's own
  endpoint, and by pressing the page's button in Chrome.
- `probe-payments.test.ts` starts one on the probe with something to sell, presses each of its Buy buttons in
  Chrome, and holds what the page and the server were told to Reddit's record.
- `probe.test.ts` runs the probe app in the emulator, and holds the emulator to Reddit on limits.
- `probe-across.test.ts` runs it on two subreddits, for the suite that asks what crosses between them.
- `probe-blob.test.ts` runs it asking for blob storage, for the suite that asks what an app is answered then.
- `probe-external.test.ts` runs it naming an external endpoint, for the suite that asks the same of those.
- `probe-unasked.test.ts` runs it with no post, no menu and no Redis asked for, for the suite that asks whether Redis
  is there all the same.
- `probe-setup.test.ts` runs it on a subreddit it may change, for the suites about settings, widgets and modmail.
- `shell.test.ts` holds `shell/` to what `ui/` builds to.
- `probe-command.test.ts` runs `devvit-emu probe` with a stand-in for Devvit's CLI, which runs what it's given to upload
  in an emulator. Nothing in it reaches Reddit.
- `playground.test.ts` starts the playground, and holds it to seeding cleanly and filling every panel.
- `side-by-side.test.ts` starts three emulators at the same moment on the first fixture, a process each, as a
  project's test files start theirs, and holds each to ports and a Vite cache of its own.
- `snapshot.test.ts` saves a snapshot from an emulator, takes it up with `--from` and from a test platform, and takes
  up every format's file in `test/fixtures/snapshots`.

Every test file that starts an emulator has a process to itself, and a port of its own. A new fixture gets a new test
file, never a second emulator in an existing one.

`EMU_TEST_PROJECT=<dir>` runs `sdk.test.ts` and `testing.test.ts` on another project's SDK. To run everything on
another Devvit, swap it in and run the tests, which is all CI does for each release in its matrix:

```bash
npm install --no-save @devvit/web@0.14.8 @devvit/blob@0.14.8
```

To try a whole project, one of Reddit's templates say:

```bash
node tools/smoke.ts ../some-project --shots /tmp/shots
```

## Asking Reddit

Where the emulator can be checked against Reddit itself, it is. [test/cases](test/cases) holds suites of cases, each
case a few calls through the SDK and what came back. [test/fixtures/on-reddit](test/fixtures/on-reddit) holds what
Reddit answered, a file to a suite. The tests have the emulator answer the same cases and compare, word for word,
errors included:

| Suite | About | Answered in the tests by |
| --- | --- | --- |
| `redis` | Every Redis command, and transactions | The test platform, in `redis.test.ts` |
| `limits` | Post data, Redis command size, transactions, recurring jobs, `fetch` | The probe app in the emulator, in `probe.test.ts` |
| `timing` | How long a Redis command, a call to the Reddit API and reading a setting take, one after another | Not word for word, being times: what the shell's Latency waits is held to the middle of it, in `latency.test.ts` |
| `scenes`, `triggers` | What Reddit sends when a post or a comment is made, changed, moderated or taken down | The same |
| `api` | What `reddit` hands back: posts, comments, users, the subreddit, the wiki, and what's refused | The same |
| `tail` | The rarer calls of the Reddit API: a subreddit's rules, holding something for moderators, snoozing reports, crowd control, highlights, search, and what's asked of Reddit's newer API | The same |
| `traces` | What things leave behind: an account that's been deleted and what it posted, what the app's report leaves on a post or a comment and in the mod queue, editing a link, and a user's history by timeframe | The same |
| `notifications` | What's sent to somebody who hasn't opted in, or to nobody, and whether an app may badge a post in the games drawer | The same |
| `ticking`, `ticked` | How often a recurring job runs, by a cron line with seconds and by one without: started in one suite and asked after in the next, two and a half minutes on, with when in its minute each ran | The same |
| `upgrading`, `upgraded` | What an app's new version finds of what the old one left, and what `onAppUpgrade` carries: one version leaves three jobs, and the next, uploaded by the next recording, says what became of them as it arrives. So it takes two recordings, and the first ever says it had nothing to look at. | The probe in the emulator, saved and taken up with `--from` as the next version, in `probe.test.ts` |
| `rate` | Jobs started in a minute | The same |
| `commenting` | How many comments an app may make in a row on one post or comment, what Reddit says then, and whether waiting what it says is enough. The emulator holds an app to it as `commentSeconds` | The same |
| `settings`, `settings-two` to `-four`, `settings-later`, `settings-back`, `widgets`, `modmail` | What changes how a subreddit is set up: its settings, the widgets in its sidebar, and its modmail. Run only when asked for, on a subreddit given to be changed. | The probe in the emulator, each suite run by hand, in `probe-setup.test.ts` |
| `across` | What crosses from one subreddit to another: the wiki, posts and comments, and what's said of a subreddit that isn't the request's. Run only when asked for. | The probe on two subreddits in the emulator, in `probe-across.test.ts` |
| `blob` | What an app that asks for blob storage is answered, which Reddit has to let it have: the probe, which hasn't been let, is refused at upload, and that refusal is the record. Run only when asked for. | The probe in the emulator, asking for it, in `probe-blob.test.ts` |
| `unasked` | Redis, from an app with no post and no menu that doesn't ask for it, which Devvit's reading of devvit.json calls `false`. Run only when asked for: `--unasked`. | The probe in the emulator, uploaded so, in `probe-unasked.test.ts` |
| `external` | What an app that names an external endpoint is answered, which Reddit has to enable: the probe is installed, and each call refused. Run only when asked for. | The probe in the emulator, naming one, in `probe-external.test.ts` |
| `payments` | What happens when somebody buys from an app: what the page is told, what the app's `fulfillOrder` is sent, and what the server reads of products and orders afterwards. Recorded by hand, in a playtest. | The probe's page in Chrome, in `probe-payments.test.ts` |
| `page` | What only a page can find out: the policy it's sent with, what its frame may do, what Reddit puts in it, and what passes between it and its server. Three records: `page` from Reddit's site, `page-android` and `page-ios` from its app, `page-not-owner`, the site's by an account that isn't the app's owner, and `page-granted-not-owner`, the same from an app Reddit has granted notifications. | The probe's page in Chrome, in `probe-page.test.ts`, with pages kept and with pages fresh. The iPhone's record is held to Android's, and the sign-up check is asked again as somebody who isn't the owner. |

The first recordings found Reddit's Redis isn't Redis's in a dozen ways, and that four limits in Reddit's own
documentation aren't what Reddit does. So don't settle a question about Reddit from documentation, Redis's or
Reddit's, or from `@devvit/test`'s mocks, which follow it. Add a case and ask.

Some of what Reddit does can be read instead of asked: the bridge between Reddit and an app's server ships in
`@devvit/build-pack`, under `esbuild/templatizer`. `fetch-webbit.js` there is what decides whether a trigger's or a
menu item's answer is taken, and the emulator's `callInternal` follows it line for line.

The asking is done by the probe, a small Devvit app in [probe](probe). When a new version of it arrives, which is
what every upload in a playtest is, its server runs the suites one after another, each in a request of its own, and
writes each answer to the log. To record:

```bash
npm run record
```

That installs the probe's own dependencies if it has to, uploads it in a playtest, waits for Reddit to run every
suite, writes the records, says which answers changed since the last ones, and stops the playtest. It takes six
minutes or so, two of them waiting: `triggers` gives Reddit a minute to send what the `scenes` set off, and `rate`
needs a minute nothing has started a job in. For that last reason a recording begun within ninety seconds of another
waits first. Then run
the tests. Where the emulator answers differently from a new record, change the emulator. The few places it differs
on purpose are passed to `heldToReddit` as `apart`, each with its reason.

Before the first time, the probe needs an app name and a subreddit that are yours, in `probe/.env`, which git
ignores. [probe/.env.example](probe/.env.example) says what goes in it. The Devvit CLI has to be logged in
(`npx devvit login` in `probe/`), and it offers to make the app on the first upload.

The probe's post has a small "Server suites" button that runs the suites by hand and shows the answers ready to copy,
for when the log isn't getting through. `node tools/record.ts --from <log>` turns a playtest's log, kept from before,
into the records.

```bash
npm run emu
```

That runs the probe in the emulator and opens it, for looking at the shell with a page that has a button for most
things: the strip along the bottom, RUN TEST, the expanded view. Its cron task is off there
([probe/devvit-emu.config.ts](probe/devvit-emu.config.ts)), so the suites don't start by themselves and fill the
feed. `probe.test.ts` runs the same app with a config of its own.

```bash
npm run playground
```

That runs the playground, for seeing the whole shell at work on something like a real app: Gatekeeper, a mod tool
that screens posts and comments by their author's age and karma, answers modmail, bans from a comment's menu, and
keeps a board post of what it has caught, live. Its seed, in
[playground/devvit-emu.config.ts](playground/devvit-emu.config.ts), fills two subreddits with people worth weighing
up (a day-old account, a karma farmer, one that's shadowbanned, one that's deleted, one on another subreddit's list
of bots), and leaves something in every panel: the mod queue, bans and notes, modmail, a waiting job, an order, an
upload, an export in blob storage, wiki pages, a message, and notifications of each catch to a moderator who opted
in. Its board is tinted and badged in the games drawer, shares a link that picks out who it's about, and has a link
off Reddit. When the shell gets something new, give the playground a use for it.

### The other recordings

Some suites need something set up first, or somebody there: somebody else's post, a subreddit given to be changed
(`--setup`), a second subreddit (`--across`), blob storage asked for (`--blob`), an external endpoint named (`--external`), less asked for than is used (`--unasked`), a purchase (`--payments`), and a
page in a browser (`--page`). How each
is done, and what was learned doing it, is in the `devvit-emu-dev` skill,
[.agents/skills/devvit-emu-dev/references/recording.md](.agents/skills/devvit-emu-dev/references/recording.md).

## Devvit versions

`TESTED_DEVVIT` in [src/tested.ts](src/tested.ts) is the range the emulator claims, its floor is the
`@devvit/web` peer dependency in `package.json`, and [.github/workflows/test.yml](.github/workflows/test.yml) is
where it's all checked. They move together. The peer range has no ceiling on purpose: a new Devvit shouldn't stop
anyone installing, only earn the startup warning until it's been tested. Which Devvits that is (two minors, the
latest and the one before), why so few, and what's done where two Devvits have to be answered differently is
[.agents/skills/devvit-emu-new-devvit/references/versions.md](.agents/skills/devvit-emu-new-devvit/references/versions.md).

The same workflow runs every night against Devvit's `latest` and `next` builds, and can be run by hand from the
Actions tab. It publishes nothing. When it fails, a Devvit release has changed something the emulator leans on, and
`next` failing is the early notice: that build is what Devvit will release. How to find out what a release changed,
and what to do about it, is the `devvit-emu-new-devvit` skill,
[.agents/skills/devvit-emu-new-devvit/SKILL.md](.agents/skills/devvit-emu-new-devvit/SKILL.md).

## Source and build

The code in `src` is TypeScript that Node runs directly, so a checkout needs no build: `node bin/devvit-emu.js` runs
the source. Only syntax that strips cleanly is allowed (`erasableSyntaxOnly`), and imports name their `.ts` file.

An installed copy is different. Node won't run TypeScript from inside `node_modules`, so a project's `devvit-emu`
command and imports use `dist`. `dist` is committed so that a tag always carries a build of its own source, which
`npm version` makes and the release workflow publishes.

### The shell

The shell is the page the emulator shows: the stage, where Reddit is, with the app's pages running in it, and the
dock beside it, with the tools for looking into the app. It's one React app in `ui/`, built by Vite into `shell/`:
a page, one module and one stylesheet, and in `shell/fonts/` the files of its face, Open Sans, from
`@fontsource-variable/open-sans`. `shell/` is committed, like `dist`, and `shell.test.ts` fails when it's out
of date.

It's for looking, for doing what anybody on Reddit could, and for prodding for a moment. Making the world, who
someone is, what they'd done before, is the seed's, in code. What that line lets into the shell and what it keeps out
is "What the shell is for" in the `devvit-emu-dev` skill: read it before adding to the shell.

```bash
npm run build:ui
```

```bash
npm run dev:ui
```

The second builds it again on every change. The emulator reads `shell/` fresh on every load, so reloading the page is
enough.

**Where things are** in `ui/src`:

| | |
| --- | --- |
| `store.ts` | How things stand: what the emulator last said, who's viewing, where, and how the shell is set. Everything drawn is drawn from it, with `useShell()`. |
| `actions.ts` | Everything that changes it: going somewhere, choosing a viewer, asking a form, keeping up with the emulator. |
| `frames.ts` | The app's pages, kept by hand. See below. |
| `host.ts` | Answers what a page asks of Reddit with `postMessage`: expanding, toasts, forms, links, realtime. |
| `emu.ts` | The calls to the emulator's own endpoints, typed by `src/shell-api.ts`. |
| `stage/` | The feed, a post, its comments, the expanded view. |
| `dock/` | The tabs, and a file for each panel. |
| `overlay/` | The menu and the dialogs, which both halves use. |
| `components/ui/` | shadcn's components, as its CLI writes them. |
| `index.css`, `stage.css` | The styles. See below. |

**The emulator and the page agree in one file**, `src/shell-api.ts`: the snapshot's shape, every action with what
it takes and gives, and what each other endpoint answers. `src/shell.ts` is checked against it (`actions` there has
to have every one, answering as it says) and so is the page (`act("comment", { ... })` in `emu.ts`). Add an action
or change a shape there first, and the check says what else has to change.

**The page asks only for what changed.** A WebSocket at `/__emu/events` says which, and not a stream of events,
which would hold one of the six connections a browser allows a host for as long as the page is open, so that the
sixth shell open couldn't load: `state` (the snapshot), `log`
(the activity log alone, from `/__emu/log`), `redis` or `blob`. `World.changed(what)` is where each is said, and
`refresh` in `actions.ts` is where each is asked for. What the app keeps in Redis and in blob storage isn't in the
snapshot: a panel that shows one asks, and asks again when `kept` in the store moves. The Redis list comes a page at
a time, narrowed by the emulator. The shell's writes to Redis (`redisSet`, `redisDelete`, `redisExpire`) run the
plugin's own commands, so Reddit's limits and its words for a refusal hold there too.

**The app's pages are the one thing React doesn't draw.** A frame that's taken off the page and put back, or moved
the ordinary way, is loaded again, and everything the app held is gone. So React draws the box a page goes in, with
nothing inside it, and `frames.ts` puts the page there, moves it into the expanded view and back with `moveBefore`,
and forgets it when the box goes. What follows from that:

- Nothing is ever drawn by React inside `.frame` or `.expanded-frame`.
- A post keeps its `key`, and nothing is wrapped around a post or a view only some of the time: either would have
  React make the box again, and the page with it.
- When the posts showing are to be drawn again from nothing, for another world, viewer or place, that's on purpose,
  and it's `columnKey` in `store.ts` that says so. `change` in `actions.ts` closes the expanded view first, while
  the page it may have to give back is still there.
- The three ways with a page, kept, fresh and stacked, are `WAYS` in `frames.ts`, and `browser.test.ts` and
  `probe-page.test.ts` hold the shell to each. Run them after any change near a frame.
- React moves a node by putting it in again. The list of posts is taught to use `moveBefore` for that instead
  (`keepPagesThroughMoves` in `stage/stage.tsx`), so a feed that changes order keeps its pages where the browser can.
- No StrictMode, which draws everything twice while it's being worked on: a page drawn twice is loaded twice.

**Styles.** One stylesheet. Tailwind, with its preflight, and shadcn's components for what's the emulator's own: the
layout, the dock, menus, dialogs, forms, toasts. Those are utilities where they're drawn. The dock is drawn as part of
Reddit's page, as if Reddit had made it, in Reddit's own colours whatever the subreddit's are (`plainTones` in
`stage/stage.tsx`): its panels are made of Reddit's own parts, in
`components/reddit.tsx` (`Row`, `ValueButton`, `Switch`, `PillButton`, `Rule`, `Explained`, a label with a dotted
underline that says more when the pointer rests on it, `Section`, a quiet heading, `Line`, a thing in a list with a
quieter line under it, and `Nothing`, what an empty list says): a label on the left and its value on the right, in
plain text, with what explains it in a tooltip and not under it, and a choice is a menu, never a native select. A
panel doesn't explain itself in sentences, and an empty one says so in a few words. `stage.css`, in
Tailwind's components layer, is for the rest:

- What's made to look like Reddit: posts, comments, the expanded view, and the sheet for buying something. Its
  classes are plain names (`.post`, `.comment-body`, `.expanded`, `.buy-sheet`) which the tests find things by too.
- What `frames.ts` puts on the page by hand, which no utility is written on: the wait, the blank page, the frames.
- What utilities say badly: the expanded view's sizes, which are one formula from two numbers, and the bar that
  resizes the dock, which is mostly pseudo-elements.

Colors are the shell's own variables, in `index.css`, and shadcn's names (`background`, `muted-foreground`, `border`,
`primary`...) are given those, so everything follows light and dark together. The page's text is 14px on `body`, and
the root stays the browser's 16px, since Tailwind counts its sizes from the root.

**shadcn's components come from its CLI**, run in `ui/`, and are left as it writes them:

```bash
npx shadcn@latest add tooltip
```

- They're built on Base UI, which `components.json` asks for with `base-nova`.
- What the shell wants different is said where they're used (`SmallButton` in `components/parts.tsx` is the dock's
  usual button), so a component can be added again over itself.
- What's said of something when the pointer rests on it goes through `StandardTooltip`
  (`components/standard-tooltip.tsx`), which is shadcn's Tooltip said in one line, and never a `title`. A `Menu`
  takes it as `tip`, since what opens a menu is already one trigger. The one `title` left is a page's frame's,
  which is its name to a screen reader and not something shown. The one that's been changed is `sonner.tsx`, which
  takes light and dark from the store where shadcn's asks `next-themes`.
- Its CLI may not install what a component needs: check `ui/package.json`, and add it with `npm install -D -w ui`.
- Its `init` would rewrite `index.css` with its own colors, font and layout. Keep none of that.
- Its packages are `ui/package.json`'s, all of them development ones, since the build carries what it uses. `ui/`
  is a workspace, so they install with everything else, into the one `node_modules` at the root.

**Forms** keep what's typed into them themselves, and `readFields` (`lib/fields.ts`) reads a form's own elements by
name when it's sent. shadcn's inputs and native select are those, and Base UI's checkbox puts a hidden one beside
itself, which `browser.test.ts` checks. Check any other control the same way before a form uses it.

**Tests** find the dock's parts, menus, dialogs and toasts by role, label and id, and the stage's by `stage.css`'s
names. Never by Tailwind's classes.

### Trying a change in a project

Link the checkout over the installed copy. `package.json` and the lockfile are left alone:

```bash
npm link ../devvit-emu
```

Now the project's `devvit-emu` runs this checkout's source. Its imports (`devvit-emu` in the config,
`devvit-emu/testing` in tests) still come from `dist`, so keep `npm run dev` going here if you're changing those,
and `npm run dev:ui` if you're changing the shell.
`npm install` in the project puts the released copy back.

## Docs

The README is short and for users. Everything else a user needs is in the skill, [skills/devvit-emu](skills/devvit-emu):
`SKILL.md` is the guide and `references/` the detail. `npx skills add` installs that folder from this repository, and
`npx skills sync` finds it in the installed package, so it has to stand on its own: it links only to files inside
itself, and `name` in `SKILL.md` matches the folder's name.

When behavior changes, change the skill with it: a new config option in `references/config.md`, a new limit in
`references/rules.md`, something Reddit was found to do in `references/reddit.md`, a newly emulated call in
`references/emulated.md`, a new error in `SKILL.md`'s table. Say what changed in [CHANGELOG.md](CHANGELOG.md).

## Style

Tabs, no semicolons, long lines. Comments say why, in plain words, and aren't there when the code says it already.
Error messages tell the reader what Reddit would do and what to change.

## Releasing

```bash
npm version patch
```

```bash
git push --follow-tags
```

`npm version` runs the checks and tests, raises the version, names the changelog's "Unreleased" heading after it,
rebuilds `dist`, and commits and tags the lot (`tools/changelog-version.js`). It refuses to start with nothing under
"Unreleased", or with anything uncommitted. Use `patch` for fixes and additions, and `minor` for anything a project
has to change for.

Pushing the tag publishes it: [.github/workflows/release.yml](.github/workflows/release.yml) tests the tagged commit
again, on Linux, then runs `npm publish` on a fresh checkout of it. npm trusts that workflow by its file name, in the
package's settings on npmjs.com (Trusted Publisher), so there's no token, and nobody's phone. `npm publish` sends the
tagged commit as it is, and refuses anything else, a commit that isn't the version's tag or a change since
(`tools/release-ready.js`). A tag whose run failed for a reason that wasn't the code is published again from the
Actions tab: run "release" with the tag.

A release that published shows on npm about five minutes after the run finishes: `npm view devvit-emu dist-tags.latest`
says the version before until then. That's npm, not a failure, so it's waited out and not published again.
