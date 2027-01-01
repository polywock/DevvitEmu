# Releases checked

Every Devvit release looked at, newest first, with what it changed that the emulator could lean on and what that
needed of it. "Nothing" is an answer too: it says the release was read, so the next look starts after it. Add a
release when you check it, `next` builds included, with the date and what it was diffed against.

Each change is in one of three places: **done** (what was changed, and where), **nothing** (read, and why it doesn't
reach the emulator), or **open** (what isn't known yet, and how to find out).

## 0.15.10-next-2026-12-22-20-56-13-86b453611a.0 (`next`)

Checked 2027-01-01, against 0.15.9. The nightly of 2026-12-31 passed on it, and `npm run check` does. The repository
hasn't moved to it.

- **Reddit refuses more calls about another subreddit.** `Users.Friend` and `Unfriend` (banning, muting, approving,
  inviting a moderator, and undoing each) and `NewModmail.CreateConversation` lose `validate_without_enforcement`, with
  which a call naming a subreddit that isn't the request's was only warned of in Reddit's log, and
  `NewModmail.GetConversations` gains the check, on `entity`. Nothing the SDK sends has changed, so it's Reddit's side
  and every Devvit's, and it was there already: asked from 0.15.9 on 2027-01-01 (`across`), each was refused, "this
  action is only allowed inside the current subreddit: r/…", and so was `SetPermissions`. `getConversations` with no
  subreddit named is answered, and with several is refused if any is another. **Done:** `holdHere` in
  `src/plugins/reddit.ts`, used by `reddit-moderation.ts` and `reddit-modmail.ts`. The emulator hadn't read which
  subreddit `Friend`, `Unfriend` and `SetPermissions` named, and banned somebody from the request's own.
- **The same check on the rest of the Reddit API, which the emulator hadn't been held to.** Asked the same day, from
  0.15.9 (`across`). Refused, reading included: rules, widgets, flair and its templates, removal reasons, the log and
  the queues, which the protos mark so. Let through: mod notes and the lists of people, which the protos mark
  `validate_without_enforcement`, and flair on a post of another subreddit's where the call names the request's own.
  **Done:** `holdHere` and `moderated` in `src/plugins/reddit.ts`. **Open:** `reorderWidgets` naming another isn't
  refused like the rest, though its proto has the check: two widgets that weren't there came back as a 500. Asking with
  two that are would say whether it works. And when a `next` takes `validate_without_enforcement` off a call, as it did
  banning, expect Reddit to refuse it already.
- **`client-meta.min.json`**, and the page scripts' version stamp. Nothing.

## 0.15.9

`latest` from 2026-12-21. Checked 2027-01-01, against 0.15.8 and the `next` below. It's that `next` as released: the
same protos and the same SDK, but for what's built. The repository and the probe moved to it that day, and the
`devvit` matrix holds it in place of 0.15.8.

- **Recorded again on it** (`--setup`, 2027-01-01): every answer about settings and widgets is the pre-release's.
  Reddit still refuses `allowChatPostCreation` as it already is. Nothing.
- **Modmail's 500 is a fault of the moment.** `createConversation` to the app itself, which failed on 2026-12-18, made
  one of the moderators' own conversations again, word for word as before December, and the one to AutoModerator, which
  hadn't failed, did. **Done:** the emulator makes the one to the app again (`src/plugins/reddit-modmail.ts`), and the
  record keeps the answer it had for AutoModerator, put back from git.

## 0.15.9-next-2026-12-17-23-34-14-700bfb20c2.0 (`next`)

Checked 2026-12-17, against 0.15.8, after the nightly failed on the `next` of 2026-12-17. 23 tests failed on it, all
through `updateSettings`, and pass now.

- **`subreddit.updateSettings` calls `Subreddits.UpdateSubredditSettings`**, no longer `SiteAdmin`. It sends only
  what it's told to change (wrapper types, so what isn't set isn't sent), Reddit's `PATCH
  /api/v1/subreddit/update_settings`, and may now change `allowedMediaInComments` as well. It no longer sends
  `wikiEnabled`, `over18` or the name. **Done:** both calls are answered by `settingsChanged` in
  `src/plugins/reddit.ts`. Recorded with the probe on this `next` the same day (`node tools/record.ts --setup`):
  Reddit refused every change the probe asked, "INVALID_OPTION: that option is not valid: allow_chat_post_creation",
  since the cases passed back all the settings read, with `allowChatPostCreation: false`, on a subreddit without
  chat posts. So the cases leave it out now, and a new one sends each setting alone. Recorded again: only that one is
  refused. Reddit took `restrictCommenting` and `restrictPosting` besides the five `SiteAdmin` took, left the title,
  `crosspostable`, `allowImages` and `allowVideos`, refused another type with "VALIDATION_ERRORS: Go to new Reddit or
  the Reddit app to change your community type.: sr", and refused a type there isn't as `3 INVALID_ARGUMENT`, not
  `2 UNKNOWN`. The emulator answers each call as it was answered, and the records made on 0.15.7 are kept in
  `test/fixtures/on-reddit/before-0.15.9`, which `recordFor` in `test/on-reddit.ts` holds older Devvits to.
  **Open:** the settings not asked to change (`acceptFollowers`, `allowDiscovery`, `allowTalks`, the predictions,
  `allowedMediaInComments`, `headerTitle`, `keyColor` and the rest) are left, as `SiteAdmin` left them, which the new
  call may not. Add them to `ORDER` in `test/cases/setup.ts` to ask. All of it was asked
  again on 0.15.9 itself, and is the same.
- **Modmail, found while recording, on Reddit's side**, since `next` changed nothing of the SDK's modmail: twice
  running, `createConversation` to the app itself failed with a 500, a conversation the app wrote to the moderators
  read `isRepliable: false`, and `lastUpdated` was gone again from the subreddits listed. **Done:** in
  `src/plugins/reddit-modmail.ts`, and the exception for `lastUpdated` in `probe-setup.test.ts` is taken out.
  The 500 was a fault of the moment, and is taken out again: see 0.15.9, above.
- **Community status: `Subreddits.GetCommunityStatus`, `SetCommunityStatus` and `DeleteCommunityStatus`**, reached by
  `subreddit.getCommunityStatus()`, `setCommunityStatus({ emojiName, text | richtext, expiresAt })` and
  `clearCommunityStatus()`. An emoji with a short description shown with the subreddit, set as the app's account.
  **Done:** answered in `src/plugins/reddit.ts`, kept as `World.communityStatus`, and drawn under the subreddit's name
  in the shell (`ui/src/stage/subreddit.tsx`). `triggers.test.ts` holds the SDK and the shell to it, `testing.test.ts`
  the test platform, and the playground's Gatekeeper sets one at each catch. On a Devvit without the methods, the
  tests ask the platform as `next`'s `Subreddit.js` does (`communityStatusOf` in `test/support.ts`). **Open:** what
  Reddit refuses (an emoji there isn't, over 250 characters, a past `expiresAt`) and in what words, whether one can be
  set or read on another subreddit, and how Reddit draws the emoji. The emulator refuses the two the protos name, in
  words of its own. Ask once the probe can be on a release that has it.
- **`scheduler_migration.proto` is gone from `@devvit/protos`.** Nothing: no SDK package reached it.
- **`app_publish_request_review.proto`**: the developer portal's. Nothing.
- **`client-meta.min.json`**, and the Subreddit mocks in `@devvit/reddit`. Nothing.

## 0.15.8

`latest` from 2026-12-14. Checked 2026-12-17, against 0.15.7. It's the `next` checked below, as released: the same
protos and the same changes to `@devvit/client` and `@devvit/reddit`. The repository and the probe moved to it that
day, and the `devvit` matrix holds it in place of 0.15.7.

- **`navigateTo` writes `devvitshare` with `%20` for a space, not `+`**, since iOS doesn't read `+` as one. Nothing:
  the shell reads it with `URLSearchParams`, which takes either.
- **`get-form-values.js` and `transform-form.js` lose an empty import.** Nothing.

## 0.15.8-next-2026-12-08-23-05-05-d8fe03c597.0 (`next`)

Checked 2026-12-09, against 0.15.7. All the tests pass on it, here and in the probe.

- **A link post may have a body.** `linksandcomments_msg.proto` now says `text` and `richtext_json` are used for a
  `link` as well as `self`, and `submitPost`'s docs show a link with Markdown under it. 0.15.7's SDK already sent
  them along. **Done:** the emulator already kept the body and read it back. The shell drew only the link, and now
  draws the body under it (`src/shell.ts`, `ui/src/stage/post.tsx`). `triggers.test.ts` holds the shell and the SDK
  to it, and the playground's Gatekeeper posts one when it's installed. Asked of Reddit on 2026-12-09 (`api`, "a link
  with a body, read back" and "its body edited"): it keeps the body, reads it back with `bodyHtml` drawn from the
  Markdown, and takes an edit to it, as for a text post. The emulator gave no `bodyHtml` for a link, and now
  does (`src/plugins/reddit.ts`). Reddit's own form has a body box under a link too (looked at on the site,
  2026-12-09, since the probe posts as the app), so a person's post may have both. **Done:** the shell's form keeps
  its body box when a link is added, a seed's `submit`, `posted` and `createPost` take both, and the author can edit
  what's under a link or empty it (`src/acting.ts`, `src/installation.ts`, `ui/src/stage/submit.tsx`,
  `ui/src/actions.ts`), held in `triggers.test.ts`.
- **`navigateToPost(id, { path, userData })`.** It puts both in the link's `devvitshare`, and `ShareParam.path` in
  `context.proto` is no longer deprecated. **Done:** `userData` already reaches `getShareData()` (`ui/src/store.ts`
  reads it from the link). The page script doesn't hand `path` to the app, so it's for Reddit's own client, which
  may one day open that page of the app's in place of its entry. **Nothing**, for now: the shell ignores it, and opens
  the post's own page. Asked on Reddit's site on 2026-12-09, with the probe on 0.15.7, by its "Link: other" button, which makes
  the same link by hand: the post opened at its own entry, `index.html`, and the path was passed over, as in the
  shell. **Open:** ask again on Reddit's site and its app once 0.15.8 ships `navigateToPost`'s `path`, which may be
  when Reddit's client starts reading it.
- **`rpc Decide` in `llm.proto`.** Nothing: no SDK package reaches `LLM`. It was in a `next` before 0.15.7, and not
  in 0.15.7 itself.
- **`moderation_svc.proto`: `Remove` loses its REST options** (method, path). Nothing: it's how Reddit routes the
  call, not what the SDK sends. The same was done to `Compose` and `DelMsg` in 0.15.0, and to `Del`, `Hide`,
  `Unhide` and `UserConversations` in 0.15.3.
- **`errors.v1.js` tags errors with the subreddit's id and name.** Nothing: the emulator doesn't serve that file.
- **`client-meta.min.json`**: the client's build metadata. Nothing.

## 0.15.7

`latest` from 2026-12-07. Checked first as the `next` after 0.15.6, and again on 2026-12-09 against 0.15.6. 694
tests pass on it, here and in the probe. This repository and the probe moved to it that day, and the `api` suite
was recorded on it.

- **`ExperimentsDefinition`, newly reached**: `experiments.experimentVariant` and `exposeExperiment` in
  `@devvit/server`, which `@devvit/web/server` passes on. In the emulator they threw "isn't emulated yet". **Done:**
  `createExperiments` in `src/plugins/platform.ts` answers them, tested in `testing.test.ts` through the SDK's own
  `experiments` where it has one, and as that release's SDK asks where it hasn't.
- **`devvit-global.js` reads the page's token only from `signedRequestContext`**, no longer falling back to
  `webbitToken`. Nothing: `bridgeContext` sets both, and keeps `webbitToken` for the older releases it claims.
- **`error-listener.js` and `errors.v1.js`**: on its first uncaught error, a page imports `errors.v1.min.js` from
  beside Devvit's script, which reports to Reddit's error tracking. Nothing: the emulator doesn't serve that file,
  so the import fails inside Devvit's own `catch`. That's right: serving it would send people's local errors to
  Reddit.
- **`BundleSize.js`**: the CLI refuses an upload whose server code and source maps come to over 32 MiB, before
  anything goes up, and says what's biggest. Nothing: the upload says so in full, and the emulator needn't say it
  first.
- **`telemetry.js`, `telemetry.proto`** (the page's HTTP protocol), **the form helpers in `@devvit/client`,
  `create_post.proto`, `auto_review_evals.proto`** (the developer portal's cost of a review): nothing, once read.
  None of them reaches anything the emulator answers.
- **The probe's swap.** Swapping only `@devvit/web` in `probe/` left nine of its tests failing with "No context
  found": two Devvit servers, since its `devvit` CLI pins the rest to the old release. **Done:** the skill's step 1
  swaps all three.

## 0.14.0 to 0.15.6

What devvit-emu was written on, release by release as they came, so none was checked as it is here. Diffed one
after another on 2026-12-09 for what changed the emulator could lean on. The tests pass on 0.14.0, 0.14.8, 0.15.0
and 0.15.6, the CI matrix's first and last of each minor. A project on a release between those is held to them.

- **0.15.6** (from 0.15.4): `ExperimentsDefinition` in the protos, unused until 0.15.7. The page's error listener
  and `web-view-script-url.js`. Nothing beyond what 0.15.7 above says of them.
- **0.15.5** was never published.
- **0.15.4**: `GetSnoovatarUrl` in the users service. **Done**, in `src/plugins/reddit.ts`. Changes to the page's
  context and `share.js`: nothing, since the emulator serves the project's own page script.
- **0.15.3**: REST options taken off a few `rpc`s, the developer portal's Redis quotas and review evals. Nothing.
- **0.15.2**: `Vote` and `UsernameAvailable` taken out of the Reddit API's protos. Nothing: the SDK never called
  them.
- **0.15.1**: `Hello`, `Timer` and `WrapperTypes` services, listed in `bundle-app-utils.js` for building an app's
  bundle. Nothing: an app doesn't reach them as it runs.
- **0.15.0**: `navigateTo` and `share` take options, the first of the `devvitshare` link's fields
  (`presentation`, `title`). **Done**: the shell reads them (`ui/src/store.ts`).
- **0.14.8**: settings and scheduler migration protos, a client proto for the page. Nothing.
- **0.14.7**: user progress: a page's `userProgress` message, and on the server a response header the page turns
  into one. **Done**: the shell notes it in Activity (`ui/src/host.ts`). The server's side isn't called by anything in
  the SDK yet.
- **0.14.6**: the page's experiments (`client: effects/experiments.js`), `GetIsPostHighlighted` taken out. The page's
  experiments are **done** (`experiments` in the config, `hidden-user.test.ts`).
- **0.14.5** and **0.14.4**: the page's user progress and web view mode protos, and the LLM protos first appear.
  Nothing.
- **0.14.3**: `EditCustomPost` as the user. **Done**, in `src/plugins/reddit.ts`.
- **0.14.2**: `expose_experiment.proto` for pages. Nothing beyond 0.14.6.
- **0.14.1**: `SearchPosts`, and the bridge between Reddit and an app's server moves into
  `esbuild/templatizer/fetch-webbit.js` and `payments.js`. **Done**: search is in `src/plugins/reddit.ts`, and
  `takeAnswer` in `src/triggers.ts` follows `fetch-webbit.js` line for line.
