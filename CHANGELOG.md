# Changelog

What changed in each release, newest first. Versions before 1.0 follow the README's rule: a patch for fixes and
additions, a minor for anything a project has to change for.

## Unreleased

### Changed

- **Latency starts at 100%**, so an app waits for its server as it does on Reddit, and what it does meanwhile can be
  seen. It started at None, where everything's answered at once. `latency: 0` in the config is that again, for browser
  tests say. The seed and unit tests never wait, as before.
- **An uploaded JPEG's address ends in `.jpeg`**, as on Reddit. It ended in `.jpg`.

### Fixed

- **`devvit-emu probe` stops at a `devvit.json` Devvit can't read**, before anything is uploaded, and says what's wrong
  with it. It carried on, and the upload failed.

## 0.4.5

### Added

- **`devOptions` in the config** puts a project's own switches, menus, text boxes and buttons in the shell's General
  tab, for its debug panels and the like. Its pages read them with `devvit-emu/dev`, or with the hooks in
  `devvit-emu/dev-react`, and hear of a change without being loaded again. See "Switches for them in the shell" in the
  skill's `config.md`, which also says how to keep what they turn on out of a build.

## 0.4.4

### Fixed

- **Banning somebody in another subreddit is refused, as Reddit refuses it.** An app that named a subreddit other than
  its request's had them banned from the request's own. The same goes for muting, approving, inviting a moderator,
  changing a moderator's permissions, and undoing each.
- **Another subreddit's rules, widgets, flair, removal reasons, moderation log and queues are refused**, to read as
  well as to change, as Reddit refuses them. An app that asked for another's was given the request's own, or changed it.
- **What does cross between an app's subreddits reaches the one that's named**: mod notes, which are read, written and
  deleted there, and the lists of who's banned, muted and approved. They were the request's own before.
- **`setPostFlair` takes a post on another of the app's subreddits**, when `subredditName` is the request's own, as
  Reddit does.
- **Modmail is only the request's own subreddit's.** `getConversations` listed nothing for another and is now refused,
  and `createConversation` is refused in Reddit's words.
- **Writing to the app itself with `createConversation` works again**, as one of the moderators' own conversations. The
  500 it was given in 0.4.1 was Reddit failing for a while, not its answer. Writing to somebody there isn't is refused in
  Reddit's words.

### Changed

- **Devvit 0.15.9 is checked against Reddit.** What `subreddit.updateSettings` takes was first asked from its
  pre-release, and Reddit answers the release the same.

## 0.4.3

### Added

- **`devvit-emu probe <file>`** asks Reddit itself what a few calls come to, for when the question is whether something
  works there at all: a throwaway file of cases, run in the emulator and, with `--reddit`, in a playtest, with both
  answers shown. It's uploaded as an app and to a subreddit you name, never the project's own app, and it asks first.
  See the skill's `probe.md`.
- **How to give an app a tool that's only there in development**, in the skill's `config.md`: a debug panel or a
  recorder in the page, what it needs of this machine from a Vite plugin, and none of it in a build.

### Fixed

- **The expanded view stays open when the window is resized.** Made as narrow as a phone's screen, or widened from
  that, the shell closed it. Now it's the same page, drawn as a phone's or a window's.

## 0.4.2

### Added

- **`frameAllow` in the config** gives a post's page what Reddit's frame doesn't, for a tool of the app's own that's
  only there in development: `frameAllow: ["microphone"]` lets one record notes. Left out, a page has what it has on
  Reddit.

## 0.4.1

### Added

- **A subreddit's community status**, which Devvit's pre-release of 0.15.9 lets an app set:
  `subreddit.setCommunityStatus`, `getCommunityStatus` and `clearCommunityStatus`. It reads back until it runs out,
  and the shell shows it under the subreddit's name. It follows the pre-release, and isn't asked of Reddit yet.

### Fixed

- **`subreddit.updateSettings` works on Devvit's pre-release of 0.15.9**, which changes a subreddit's settings by a
  new call that sends only what's to change. It threw "isn't emulated yet". It's answered as Reddit answered that
  call from the pre-release in December 2026: it takes the posting and commenting rules as well, refuses a change of
  type, and refuses `allowChatPostCreation` on a subreddit without chat posts, so passing back everything
  `subreddit.settings` read is refused. That last looks like something Reddit may change before the release.
- **Modmail answers as Reddit does now**: `createConversation` to the app itself fails with a 500, and a conversation
  the app writes to the moderators, with nobody else in it, isn't `isRepliable`.

### Changed

- Tested with Devvit 0.15.8.

## 0.4.0

### Changed

- **The test platform no longer reads settings from the environment.** A setting a test doesn't give is unset, and
  the SDK gives its default, so what a test finds doesn't hang on the shell it's run from. A test that leaned on
  `OPENAI_API_KEY` and the like says `env: true` to read them as before, or gives the value in `settings`. The
  emulator still reads them.

### Fixed

- **What an index re-exports is there from the start, from the source**, as in Node and in the bundle Reddit runs.
  Where modules import each other in a circle through an `index.ts` that re-exports them all, one that read a name
  from the index as it loaded, before the index had got to the module the name is in, read `undefined`: Vite's
  runner copies `export *` in only when it comes to it. Bot Bouncer's default appeal reply said `/r/undefined` from
  its source, and needed `built: true`. Now it says `/r/BotBouncer` from either.
- **Emulators started at the same moment on one project each start**, as a project's flows files start theirs, a
  process each. Two that found the same ports free could both take them, and one stopped with `EADDRINUSE`: now it
  takes the next free pair. And two started without a port shared one Vite cache, so each made the other's prepared
  dependencies out of date and its page answered 504. Each running emulator now holds a cache of its own in
  `node_modules/.vite`, `devvit-emu`, `devvit-emu-2` and on, and the next to run takes it up again. The caches named
  after a port, `devvit-emu-5300` and the like, are no longer used and can be deleted.

### Added

- **The test platform says when the project's Devvit isn't one devvit-emu is tested with**, as the emulator does when
  it starts: once a process, however many platforms start on it.
- **`advance` says why it can't move the clock under Vitest's fake timers**, which put a `Date` of their own in
  place of the emulator's. It stepped a clock that didn't move a hundred thousand times, and then said something
  might be scheduling itself.
- **The test platform's guide says how to go on from a post the code under test made** (`platform.posts()`, then
  `as(user, post)`), how `sites` answers a site in tests, how to move the clock, when the SDK needs importing late,
  and what the app's own account is called. The skill's guide has the short of it, and says to run the flows with
  `npm test` and to type-check the emulator's files.

## 0.3.7

### Added

- **A window as narrow as a phone's screen is the phone**, 500px wide or less, as Chrome's device toolbar makes one:
  the feed is as wide as the window, with no phone's body around it, and the expanded view is the whole window. The
  tools are a sheet over the window's foot, brought up by a button in the corner, so the phone stays its size. Device
  says Phone then, with nothing to choose, and is what it was again when the window's widened. In the device toolbar
  an app's page gets touch, a coarse pointer and a phone's user agent, which the shell's own phone can't give it.

### Fixed

- **A page kept in the expanded view stays expanded when it's loaded again**, as the dev server does after a change
  to something it can't swap in place, a JSON file say. It was loaded as the post's inline page, so
  `getWebViewMode()` said `inline` in the expanded view.

## 0.3.6

### Fixed

- **On the phone, the keyboard may slide a post's page up in its box**, as in Reddit's app on Android's emulator: the
  feed and the post stay where they are, and the page slides by the keyboard's height less twice what's under the
  box, to bring the field to the middle of the rest. The shell moved the feed instead.
- **On the phone, the first field to take focus in a post's page is brought into sight** when its top is off the top
  of the screen, as Reddit's app on Android brings it: the feed moves just enough, and not again in that page until
  another post's page has had a field in focus or the feed was left.

## 0.3.5

### Changed

- **General's Width is Device, Desktop or Phone**, since Phone is more than a width now: the rest of this.
- **On the phone the expanded view is the phone's whole screen**, as in Reddit's app on Android, with a bar to close
  it above the page and the post's vote and comments under it: 375 × 712 on the shell's phone, where it was a
  375 × 596 window over it. The size picker is in the window on Desktop, as on Reddit's site, and the tools
  beside the phone can be used while it's open.

### Fixed

- **An app's page on the phone is in a box, as in Reddit's app on Android**, 16px in from either side with a line
  round it, where it went from edge to edge before. So it's 341px wide on the shell's phone, not 375.
- **The Keyboard setting's keyboard is as tall as Gboard is**, so the page in the expanded view's window at Mobile
  size is 289px tall with it up, not 306.

## 0.3.4

### Fixed

- **A server on Hono's Node server can fetch from real sites again.** `@hono/node-server` puts a `Response` of its own
  in place of the real one when it starts, and devvit-emu took the real `Response` a fetch answers with for something
  else, refusing every answer with "sites[...] answered object" though no `sites` was set. Only what `sites` answers
  is held to being a `Response` now, and a test's own stand-in for `fetch` is left to answer as it likes.

## 0.3.3

### Changed

- **Each release is built and published by GitHub Actions**, from the commit its tag names, with npm's provenance:
  npmjs.com says which commit and which workflow it came from.

## 0.3.2

### Added

- **Keyboard**, in the shell's General tab: while a text field in the app's page has focus, a phone's keyboard comes
  up over it, in the feed at Mobile width, where the feed moves the field above it, and in the expanded view at Mobile
  size, whose page it makes shorter. Only the shape of one: it types nothing.

### Changed

- **Mobile width is a phone**: the feed is shown on a phone's screen, 375px by 812px, or as tall as there's room for, in
  a phone's body, where it was a 375px column as tall as the window.
- **Somebody's picture opens the same menu as their name**, on a post in the feed and on a comment, where it opened
  the post. On a post's own page, the subreddit's name and icon go back to its feed, as on Reddit.

## 0.3.1

### Fixed

- **Closing an expanded view that opened another address brings back the page that was showing**, as Reddit's site
  does, with all it held. With pages kept, a page that expanded to another entry, or to its own with a query, had its
  inline page loaded again when the view closed, a moment later, which is what Reddit's app on Android does.

## 0.3.0

### Added

- **An app that keeps setting off what it's answering is stopped, and told why.** Reddit tells an app of what it
  does itself, so a handler that replies to a comment, or sets flair whenever flair is set, answers itself without
  end unless it leaves the app's own alone. On Reddit that goes on a trigger every few seconds. Here it was at once,
  so a test waited for ever and the emulator filled its log. Now the tenth time in a row the same trigger is set
  off by the app's answer to it, it isn't sent: the Activity log has an error saying why and what to change, with
  the runs that did it, and a test fails with the same. Every app tried had two triggers in a row at most.

- **The app may comment on one post or comment once every five seconds**, as Reddit was asked in a new suite,
  `commenting`. A second is refused with `8 RESOURCE_EXHAUSTED: RatelimitError(TimeString="5 seconds")` until five
  seconds after the first, on the emulator's clock. Asked of Reddit: comments on eight posts in a row were all taken,
  and so was a chain of ten replies, each to the last, so the limit is of the thing replied to, and doesn't stop an
  app that answers its own reply. `limits.commentSeconds` changes it. The emulator let an app comment as fast as it
  liked, and the documentation said a dozen in a few seconds was Reddit's limit, which this recording didn't bear out.

- **`setupTestPlatform` takes the app's entry**, `entry: () => import("../src/server/index")`, for an app whose entry
  starts its server as it's imported, as Reddit's templates have it, and exports nothing to hand over as `server`.
  The server it starts is caught, as the emulator catches it, and sent what Reddit sends. Automod Neo's tests send
  its comments through its own rules so, unchanged.

- **`sites` answers the app's `fetch` in place of a site**, in a config, a base and the test platform's options:
  `sites: { "discord.com": () => new Response(null, { status: 204 }) }`. A mod tool's alert to Discord or Slack sent
  from a test went to the real site, and nothing said it had gone. Reddit's rules on `fetch` still come first. And
  every request the app's server sends is kept with its run now, answered by `sites`, by the site or refused, with
  what it sent: `emu.fetched("discord.com")` and `platform.fetched()` give them, and `emu.why` lists them.

- **u/AutoModerator is on every Reddit**, as Reddit answered for it: `t2_6l4z3`, years old, with karma, and a
  moderator nowhere until a config names it as one. Modegator writes its scheduled digest to whoever its task is
  "by", which it calls AutoModerator, and that was refused here as a user who doesn't exist.

### Changed

- **A key the emulator doesn't know is refused**, in the config, a base, and the test platform's options, and in
  `granted`, `limits` and each of `users` in them, where it did nothing at all. A project with one has to take it out
  or move it. The error says where a moved one went: `globalRedis` and the rest of what Reddit has let an app have
  are under `granted`, and `setupTestPlatform` takes a base spread into it, where it once took `config`. Bot Bouncer's
  tests had run on an empty Reddit for that, with nothing said.

### Fixed

- **Modmail the app writes to a moderator is with that moderator**, as Reddit made one written to AutoModerator,
  which moderated the subreddit it was asked on, and not one of the moderators' own. Only one written to the app
  itself is that. Whoever it's with comes first in `authors`, modmail tells of them as of anybody, without the
  conversation being read in their recent ones, and its first message has a `legacyFirstMessageId`, as Reddit's did.

- **A user named in a config who was already there is the same account**, found by name, where one made with an id
  of its own, as AutoModerator is, became a second. And one listed later comes after whoever was listed before,
  so the first named is still who the shell and the tests act as.

- **Redis is there for an app whose devvit.json doesn't ask for it.** An app with no post and no menu that doesn't
  say `"redis": true` was refused every call, as Devvit's own reading of devvit.json would have it. Asked of Reddit in
  a new suite, `unasked`, with the probe uploaded so (`node tools/record.ts --unasked`): Reddit set the key and read
  it back. Automod Neo, a published app that keeps its rules in Redis, is so, and couldn't run here.
- **A seed's `submit`, `comment` and the rest wait for what the app sets off in answering them**, as they do in the
  tests and as the documentation says. In the emulator they waited only for the triggers they sent themselves, so a
  reply the app made to a seed's comment, and what that set off, could still be on its way when the next line ran.
  The emulator waits the same way before installing, upgrading, saving a snapshot and starting over.

- **A server whose Vite config bundles every package loads.** `ssr: { noExternal: true }` is how a server-only app
  has its build put everything into the one file Devvit runs. The emulator took it up too, and Vite ran every
  package through itself, where a CommonJS one, Devvit's own `protobufjs` among them, failed with "module is not
  defined". The emulator leaves packages to Node for that, as for any other project. A list of packages is kept.
- **The app's server is told its port in `WEBBIT_PORT`**, as Reddit's runtime tells it. An app that starts its server
  only when that's set, so that its tests can import the file, never started here, and the emulator said it "never
  called createServer()". It's 3000, what Devvit's `getServerPort` says without it, unless the environment gives one.
- **Every test starts at the time the seed left, as `setupTestPlatform` says.** A copy took the time the process's
  one clock had got to, so after a test that moved it a day, every test after it was a day on too, and somebody
  made "2 hours ago" was 26 hours old. Each platform keeps its own time now, and `clone()` starts a copy there. A
  copy of a platform taken up from an old snapshot also keeps being behind the real time, where it lost it.

## 0.2.3

### Added

- **A link post's body is drawn under its link, and read back as HTML.** Reddit takes `text` or `richtext` with a
  `url` in `submitPost`, which Devvit documents from 0.15.8. The emulator kept it, and the SDK read it back, but the
  shell drew only the link, and `bodyHtml` was missing. Asked of Reddit: it gives `bodyHtml` for a link with a body,
  as for a text post.
- **Somebody posting a link can write under it**, as Reddit's form lets them: the shell's Create Post keeps its body
  box when a link is added, and a seed's `submit`, `posted` and `createPost` take `text` with `link`, where they
  refused "text or a link, not both". Its author can edit what's under a link, or empty it.
- **Tested with Devvit 0.15.7**, and with the `next` build that follows it. CI's matrix has 0.15.7 as the 0.15
  release it holds.

- **A post that keeps a scroll in the feed is said to, in Activity.** When a person scrolls over a post in the feed
  and the feed, which had room to move, doesn't, it's an error, once for the post. The page still scrolls as it would
  on Reddit, which lets it happen, but Reddit's review turns the app down for it. What in the page kept it is for its
  author to find. The expanded view's page has the scroll to itself, and nothing is said there.

### Fixed

- **A page in the shell's Android- or iOS-like Behavior is told it's in Reddit's app.** `context.client` is
  `{ name: "ANDROID" }` or `{ name: "IOS" }`, with a version, as the apps give it, where the shell said Reddit's site
  whatever its Behavior. An app that decides by it, whether it will be loaded again on expanding for one, does here
  what it will there. Held to the Android record's `context.client`. Only the version's shape was recorded, so its
  numbers are a recent release's.
- **Expanding to the page that's showing, with a query on it, loads it with the query.** Reddit tells pages apart by
  their whole address: the same address keeps the page, and another, a different entry or the same with another
  query, loads one of its own. The shell compared only the path, so it kept the page and the query was lost. Watched
  on Reddit's site and its app on Android, with an entry added to the page's `devvit.entrypoints`, the address and query of its own.

## 0.2.2

### Added

- **Latency, in the shell's General tab**: None, or 25% to 500% of Reddit's. At 100% each of a page's requests to its
  server, and each call the server makes of Redis, the Reddit API and the rest, waits as long as on Reddit, so an app
  that asks one thing after another is as slow here as it will be there. The figures were recorded on Reddit by the probe: a Redis command
  2.6 ms, a Reddit API call 58.6 ms, reading a setting 10.9 ms, and a page's request there and back 50.2 ms.
  The seed never waits, and unit tests never do. `latency: 1` in the config starts it at 100%. See "How long
  things take" in `references/reddit.md`.

- **The skill says a post in the feed mustn't catch a scroll.** The browser lets a page in the feed keep the wheel
  or a swipe, and so does the emulator, but Reddit's review turns down an app whose post does. A box filling the
  page with `overscroll-contain` does it without meaning to: nothing scrolled in it is passed on to the feed, even
  when it has nothing to scroll. See "A page" in `references/reddit.md`.

- **A post opens by its id alone**, at `/comments/<id>`, as on Reddit, and its full address works without its title.
- **A post's address opens it as it's to be tried.** `?expanded=mobile`, `desktop` or `fullscreen` opens it in the
  expanded view at that size, and `?expanded=isolated` shows its page alone, filling the window, with the shell still
  answering what it asks: toasts, forms and the rest. `?user=` views it as somebody, by name or id. On a post's own
  page the address keeps up with the expanded view, opened, resized or closed, so a bookmark opens it the same way. A post's "Open in
  a new tab" opens it isolated, where it opened the page with nothing to answer it.

### Changed

- **No Share under a post or a comment.** Here it only copied an address in the shell.

### Fixed

- **"Breaking platform rules" is a removal reason on every subreddit**, first in the shell's list, as Reddit offers
  it beside the subreddit's own. Where a subreddit had none of its own, the shell gave no removal reason at all. The
  app doesn't find it among the subreddit's, with `getSubredditRemovalReasons`, and a seed gives it by name.

## 0.2.1

### Fixed

- **The terminal says "1 post" and "1 comment"** when a subreddit is ready, where it said "1 posts".

## 0.2.0

### Added

- **A base, for the shell and the tests.** What Reddit is like for the app, who's there, the subreddits it's on, what
  Reddit has approved and granted, is written once in `devvit-emu.base.ts` with `defineBase`, and spread into both
  `defineConfig` and `setupTestPlatform`. A base takes only what's shared: a seed, a port or anything else that's the
  emulator's alone is a type error there, so tests can't take the shell's seed by mistake. TypeScript users have its
  type, `EmuBase`. See "A base for the shell and the tests" in `references/config.md`.
- **`setupTestPlatform` takes `beforeInstall`**, beside `seed`, as the emulator's config does.

### Changed

- **The test platform no longer takes `config`.** It brought in everything the config imports, the seed and through
  it the app's whole server, before the platform was made, and the shell's settings with it. A base does its job.
  **To change**: move what the config and the tests share into a base, spread it into both, and hand the tests the
  config's `seed` or `beforeInstall` themselves where they want them.
- **`setupTestPlatform` sends `onAppInstall` wherever it's given a `server`**, between `beforeInstall` and `seed`, as
  the emulator and Reddit do. It was sent only with a `config`. `seed: null` is gone with it: leave `seed` out.

## 0.1.1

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
