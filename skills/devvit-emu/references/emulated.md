# What's emulated

The project's code runs on the real `@devvit/web`. These are the parts of Reddit the emulator answers for it.

| | |
| --- | --- |
| `context` (server and client) | User, post, post data, subreddit, app. Logged-out visitors too. |
| `redis`, `redisCompressed` | Strings, hashes, sorted sets, bitfields, expiry, transactions with `watch`, and `redis.global` where `granted` says. It answers as Reddit's Redis does, which isn't always as Redis does: see [redis.md](redis.md). |
| `reddit` | Posts (custom, text and link), post data, comments and comment trees; delete, lock, approve, remove, distinguish, sticky; flair and flair templates; private messages; what a user has posted and their karma; the mod queue and the other queues, the moderation log, bans, mutes and approved users, removal reasons, mod notes; the wiki, both of them; users, moderators, the subreddit, subscribing, post listings. `runAs: "USER"` posts as the viewer. Anything else throws an error naming the call. |
| `media.upload` | Kept in memory, at an address on `i.redd.it`, which the server's `fetch` and the page's images both reach. |
| `settings` | What's been saved in the shell's settings form, else the config, else the environment (`openaiApiKey` is `OPENAI_API_KEY`), else the declared default. A select reads as a list, `["ban"]`, its default too: Reddit's bridge hands a select's `defaultValue` to Devvit as a list of one. |
| `@devvit/blob` | Only once Reddit has granted it, `granted: { blob: true }`: without that, Reddit won't install an app that asks for it, and nor will the emulator. Then S3, as Devvit hands it to an app: `PutObject`, `GetObject` with ranges, `HeadObject`, `DeleteObject`, both list commands and multipart uploads, kept in memory. What Reddit's storage refuses (`CopyObject`, `DeleteObjects`) is refused. Not `SelectObjectContent`. |
| `scheduler` | Cron tasks from `devvit.json` and jobs the app schedules. They fire on time, and the clock can be moved to reach them. A cron line of six fields, the first being seconds, runs by the second, as it did on Reddit: `*/10 * * * * *` ran about every ten seconds there. Moving the clock runs every occurrence on the way, each at its own time: a job that goes every minute runs 1,440 times in a day's move, which takes well under a second for a small task, and is where an app that posts or acts too often shows. A job that goes every second is some 86,400 runs a day, and past 100,000 stops in one move the clock jumps the rest and says so: move it in shorter steps. |
| Menu items and forms | From `devvit.json`, shown to whoever they're for. A `showForm` answer opens the form. A menu item on a comment has `context.commentId`, and so does a form it opens, as Reddit's bridge passes on. |
| External endpoints | `server.externalEndpoints` in `devvit.json`, for callers outside Reddit, and `externalEndpoints.getCallbackUrl` and `getExternalUrl`. See below. |
| `notifications` | Opt-in state, sends and the games drawer's badge. Opting in and out needs nothing from Reddit, and answers in its words. A notification to somebody who hasn't opted in, or to an id nobody has, is a failure in `enqueue`'s answer, "user has not opted in to receive push notifications", and none to nobody is refused, as Reddit answered. An app that isn't `approved` reaches only its owner, and anybody else is "prerelease apps can only send push notifications to their owner", as Reddit answered a playtest. An approved one reaches anybody only once it's `granted` notifications. Each is in its recipient's inbox in the shell, marked where it wasn't sent and why, and who has opted in is on People. The badge is refused, as Reddit refuses it to a prerelease, unless the config says `approved: true`. Then it's one post at a time, which `getGameBadgeStatus` reads back until it runs out or is dismissed, and the shell marks. What an approved app is answered follows Devvit's types, since only an approved app could ask. Nothing is delivered. |
| `realtime` | `realtime.send` reaches every page connected to the channel with `connectRealtime`, in every tab that has the shell open, the sender's own included. |
| Client effects | Expanded mode, toasts, navigation, forms, login prompt, share sheet, run-as-user consent (always granted). |
| Server `fetch` | Held to Reddit's rules: see [rules.md](rules.md). |

## What the Reddit API answers

What `reddit` hands back was recorded from Reddit for what an app most often asks or does, and the emulator answers the
same, field for field, and in Reddit's words for what it refuses. Some of it isn't what you'd guess:

- **An edit in the first three minutes isn't marked**: `edited` stays false.
- **Removed as spam isn't "removed".** A post or comment taken down as spam reads back with `spam` true and
  `removed` false. Taken down plainly, it's `removed` true. Either way `bannedAtUtc` is when, and it's 0 again once
  a moderator approves it.
- **Who removed a post depends on whose it was.** Where whoever removed it also wrote it, which is every time an app
  removes its own post, `removedByCategory` is `"author"` and `removedBy` isn't given. Where a moderator removed
  somebody else's, it's `"moderator"`, and `removedBy` is their name.
- **A deleted post can still be read, and nothing says it's been taken down.** `removed` and `spam` are false,
  `bannedAtUtc` is 0 and there's no `removedByCategory`. What tells is that the author and the text are `[deleted]`,
  there's no `authorId`, and `url` is empty. Code that asks whether a post is still up has to ask that too.
- **Only its author deletes a post.** `post.delete()` on somebody else's is refused by Devvit's own client, before
  Reddit is asked.
- **Nobody by that name is `undefined`**, from `getUserByUsername` and `getUserById` both. A subreddit that isn't
  there, or a wiki page, is an error: `5 NOT_FOUND: … 404 Not Found`.
- **A title has to be there and no longer than 300 characters**, and a comment no longer than 10,000:

  ```
  2 UNKNOWN: Errors:
  TOO_LONG: Post title cannot exceed 300 characters: title
  3 INVALID_ARGUMENT: ValidationErrors([(Reason="Comment cannot be empty", Field="body", ShortName="NO_TEXT", Code=400)])
  ```
- **An app can comment on a locked post**, being a moderator.
- **An app reads most of any subreddit, and changes little outside the one its request is for.** Reddit was asked from an app on two
  subreddits, about the second and about two it isn't on at all:
  - **Read from anywhere**: a post or a comment by id, a post's comments, a subreddit's listings, its moderators,
    `getSubredditByName` and `getSubredditInfoByName`, and its wiki, whether the app is installed there or not. A
    private one wasn't asked.
  - **Refused**: a comment on a post in another subreddit, locking or otherwise moderating it, and `submitPost` or
    `submitCustomPost` naming another, whether or not the app is installed there and moderates it. So is anything done
    to a person in another: banning, muting, approving, inviting a moderator, a moderator's permissions, and undoing
    each. And so is its modmail: `createConversation` naming another, and `getConversations` where any subreddit it
    lists is another.
  - **Refused even to read**: another subreddit's rules, widgets, flair and flair templates, removal reasons, moderation
    log and queues. Changing them is refused the same way:

    ```
    2 UNKNOWN: this action is only allowed inside the current subreddit: t5_abc123
    2 UNKNOWN: this action is only allowed inside the current subreddit: r/thisone
    ```

    The first is for something done to a post or a comment, the second for a call that names a subreddit. Both name the
    subreddit the request is for, and not the one that was reached for.
  - **Three things cross all the same**, where the app is installed on both:
    - Mod notes: `getModNotes`, `addModNote` and `deleteModNote` work on another subreddit's.
    - The lists its moderators keep: who's banned, muted, approved, or may or mayn't edit its wiki, to read.
    - A post's flair: `setPostFlair` and `removePostFlair` change a post on another subreddit when `subredditName` is the
      request's own, and are refused when it's the post's.

    Where the app isn't installed none of this was asked, and here it's a 403.
  - **The wiki crosses too.** An app writes the wiki of any subreddit it's installed on, from any other, which
    is how an app on many keeps what they share. Where it isn't installed, writing is refused:

    ```
    7 PERMISSION_DENIED: grpc invocation failed with status 7; 403 Forbidden
    ```
  - **A wiki nobody has opened can't be read from outside**: a 403, for a page and for the list. A wiki in use says
    `404 Not Found` of a page it doesn't have. Where the app is installed it moderates, and reads the wiki either
    way. Here a wiki with nothing written in it is a closed one.

  Here the other subreddits are the config's `subreddits` and `elsewhere`. A name in neither gets the 404 Reddit gives
  a name nobody has.
- **`getSubredditInfoByName` says less of a private subreddit.** Of two that nobody had set up, only the public one
  took video in posts and comments. The emulator goes by the subreddit's type for that.
- **Writing a wiki page what it already holds makes no revision.** The write is taken, and the page keeps the
  revision it had, with its date and its reason.
- **`bodyHtml` is Reddit's older renderer's HTML**, recorded for each kind of block, and isn't what Reddit's page
  shows: fenced code is a `<code>` in a paragraph, a line's end is kept, and a numbered list always starts at one.
  Not recorded: a list item of several paragraphs, and `body` for a comment written as rich text, which here is its
  text without its pictures.
- **A highlight is a stickied post, and a stickied post is a highlight.** `post.highlight()` reads back as
  `stickied`, `post.sticky()` as `isHighlighted()`, and the moderation log calls both "sticky". There are six at
  most, by Devvit's own account: one more and the last goes. A label given with a highlight isn't handed back.
- **A subreddit's rules** are made, changed, put in order and taken away. Making one by a name that's taken, or of a
  kind there isn't, is answered as if it had worked, and isn't made. Taking away one that isn't there is
  `13 INTERNAL: grpc invocation failed with status 13; 500 Internal Server Error`.
- **The app's report is a moderator's.** `reddit.report` puts its reason among `modReportReasons`, not
  `userReportReasons`, and a second report from the app adds nothing: one report, the first reason. Either way it's
  in the mod queue. A comment has no `numberOfReports` in the SDK at all. Somebody else's report, from the shell,
  is among the users'; whether two from one person count twice wasn't asked.
- **A link post takes a new text.** `post.edit({ text })` on a link isn't refused, and reads back with that text.
- **A user's history is from every subreddit**, as their profile lists it, save private ones other than the one
  asking, which Reddit doesn't show whoever isn't in them. `getCommentsAndPostsByUser`, `getPostsByUser` and
  `getCommentsByUser` answer so. That it's every subreddit is how Reddit's profiles have it, and wasn't asked through
  Devvit.
- **A user's history isn't narrowed by `timeframe`.** Asked for the last hour, newest first or top, Reddit gave
  older things too. An app that wants only recent ones looks at each one's `createdAt`.
- **An account Reddit has banned, or shadowbanned**, is nobody to `getUserByUsername` and to Reddit's `UserAbout`
  asked itself, `5 NOT_FOUND: 404 Not Found`, and asking for its posts or comments is refused the same way. Reddit's
  profile page says "banned" of both. A shadowbanned person's post, read
  by its id, is still theirs: their name, their id, its text, and not removed. So an app can see who wrote something
  it's handed and still not find them by name.
- **An account that's been deleted** is nobody to `getUserByUsername`, and asking for its posts or comments is
  refused with `5 NOT_FOUND: 404 Not Found`. What it posted is still there, by `[deleted]` with no `authorId`: a post
  with its text gone, and a comment with its text kept. A config's `deleted: true` makes one, and `emu.user(name)
  .update({ deleted: true })` deletes one partway through.
- **`filter()` holds something for moderators**: it's in the mod queue and reads back as removed, unless `keep`
  was asked for.
- **Search** finds posts with every word asked for in their title or text, at once. Reddit's own takes minutes to
  learn of a new post.
- **A subreddit nobody has dressed up** has no leaderboard (`subreddit leaderboard not found`), every one of its
  styles empty, and an account made here has no trophies and no social links. A post has no thumbnail.
- **A wiki revision's `date` is in 1970.** Reddit gives the time in seconds and the SDK reads it as milliseconds. The
  page's own `revisionDate` is right.

**An app comments on one thing once every five seconds.** A second comment on the same post, or a second reply to
the same comment, is refused until five seconds after the first, however many tries come between, with
`8 RESOURCE_EXHAUSTED: RatelimitError(TimeString="5 seconds")`. On eight posts one after another, a comment each was
taken, and so was a chain of ten replies, each to the last: so this never stops an app that answers its own reply.
Here the same, on the emulator's clock, and `limits.commentSeconds` changes it. Not asked: whether the app acting as
somebody, with `runAs: "USER"`, is held to it, which here it isn't.

### Modmail, widgets and a subreddit's settings

Each was asked of Reddit on a subreddit given to be changed, and answers here as it answered there.

- **`subreddit.updateSettings` takes some settings and silently leaves the rest**, and which depends on the Devvit.
  The emulator does the same, and the activity log names what was left.
  - **Up to 0.15.8** the client sends every setting each time. Of thirteen it was asked to change, Reddit took the
    description, `allowPolls`, `allowGalleries`, `spoilersEnabled` and `allowedPostType`. A type there isn't is the
    one thing refused.
  - **From 0.15.9** it sends only what it's given, by another call. Reddit took `restrictCommenting` and `restrictPosting` as well, and left the title, `crosspostable`, `allowImages` and
    `allowVideos`. It refuses another type, "Go to new Reddit or the Reddit app to change your community type", and
    refuses `allowChatPostCreation`, even as it already is, on a subreddit without chat posts, which is "that option
    is not valid: allow_chat_post_creation". A refused call changes nothing. So passing back what
    `subreddit.settings` read, which has `allowChatPostCreation` in it, is refused: name only what's to change.
- **A community status**, from Devvit 0.15.9:
  `subreddit.setCommunityStatus`, `getCommunityStatus` and `clearCommunityStatus`. An emoji's name and a few words, shown under the subreddit's name in the shell, which
  `getCommunityStatus` reads back until `expiresAt`, on the emulator's clock, and then reads as none. Clearing none
  is nothing. Only the request's own subreddit's can be set. Not asked of Reddit yet: what's refused is what its
  API says it refuses, in the emulator's own words, an `expiresAt` that's past and more than 250 letters, and any
  emoji name is taken, as one there isn't may not be there.
- **On Reddit a change is a few seconds in reading back.** Up to 0.15.8, Devvit's client sends every setting as it
  last read them, so a second call soon after a first can undo the first. Here a change reads back at once, so
  that's one to try on Reddit.
- **An app isn't held to `allowedPostType`.** With only links allowed, the app's text post, its link and its own
  kind of post all went up.
- **Widgets** are the sidebar's: `getWidgets`, `addWidget`, `updateWidget`, `reorderWidgets` and `deleteWidget`. A
  sidebar starts with the widget that shows the rules, and a new widget goes below what's there. A name is needed
  and is under 30 letters, a widget of text needs text, a community that not everyone can see can't be listed, and
  an order has to name two widgets at least. Not asked: an order that leaves some widgets out, which here keep
  their places after the ones named, and a custom widget with images, which is taken here. The one that was asked
  for had none and was refused.
- **Modmail** is `reddit.modMail`: conversations among the moderators, ones the app writes to the moderators, and
  notifications.
  - Starting one answers with `ModmailConversation_` and an id. Every other call takes that or the id alone.
  - A conversation among moderators can't be archived or muted, and isn't listed under `all`, only under `mod`.
  - Reddit's own answer to `reply` is sometimes a message behind. The emulator's isn't.
  - Written to the app itself with `createConversation`, a conversation is one of the moderators' own. Written to
    anybody else, a moderator or not, it's with them: AutoModerator, which moderated the subreddit it was asked on,
    was written to so. Whoever it's with is first in `authors`, modmail says who they are as of anybody, and its
    first message has a `legacyFirstMessageId`, which Reddit makes up for its chat. Written to somebody there isn't,
    it's "Bad request: that user doesn't exist".
  - **Reddit's `createConversation` fails now and then**, with a `500 Internal Server Error`: for the app itself in one
    recording and for AutoModerator in the next, each of which it took in the other. Here it doesn't, so an app that
    writes to people should be ready for it.
  - One the app writes to the moderators, with nobody else in it, isn't `isRepliable`, as Reddit has said since
    December 2026. One with somebody in it, and one among the moderators, is.
  - A conversation that isn't there is a bad request to read, a 404 to reply to, a 500 to archive.
  - Not asked: a conversation with a person who isn't a moderator, which takes somebody. Muting, approving and
    banning them from one do here what Reddit's documentation says, and a message to them lands in their inbox.
  - Somebody writes in with the shell's Message Mods, and answers from their inbox. A moderator answers in Mod
    Tools' Mod Mail, or leaves a note only moderators see. What they write is what the app reads back, and each message sends `onModMail`. Somebody muted
    can't write in. An archived conversation that's answered is back in progress, which wasn't asked of Reddit.

### Payments

An app that sells things has `payments` in `devvit.json`. All of it runs here, nothing is paid, and it answers as
Reddit did when somebody bought from a playtest, which isn't always what Devvit's types and documentation say.

- **`purchase(sku)` in a page** has the shell show Reddit's sheet as a playtest shows it: the product's picture,
  name, description and price, and the same three ways out.
  - **Test success**. The order goes to the app's server.
  - **Test failure**. The page is told `STATUS_ERROR` with the message `sandbox payment failure`, and the app's
    server hears nothing.
  - **The X**, or closing it any other way. The page is told `STATUS_CANCELLED` with `Payment cancelled.`, and
    the app's server hears nothing.
- **A product's picture** is `images.icon` in its entry: a PNG in the app's assets folder (`media.dir` in
  `devvit.json`, or `assets`), named by its path from there, like `icons/gems.png`. The sheet and the dock's
  Payments panel show it. A product with none has a picture of the shell's, where Reddit has one of its own.
  Devvit's CLI won't upload an app whose icon isn't there, isn't a PNG, isn't square or is under 256x256, and the
  emulator says so when it starts.
  - To the app it's only the path `devvit.json` gave, not an address. A page that draws its own shop ships its own
    copy of each picture.
- **One who buys** has the order posted to the app's `fulfillOrder`, with its status `PAID`. The request is the
  buyer's, so `context.userId` there is theirs, and it's for no post: `context.postId` is empty. What the app
  answers decides it:
  - No body at all, or `{ "success": true }`: the order is `DELIVERED`, and the page is told `STATUS_SUCCESS`
    with the order's id.
  - `{ "success": false, "reason": "…" }`: the order is `REVERTED`, and the page is told `STATUS_ERROR` with the
    reason as its message.
  - Anything else, `{}` included: `REVERTED`, with an empty message.
  - An endpoint that fails: `REVERTED`, with no message at all.
  The page isn't given an order id for any but the first. The activity log says why each one failed.
- **Something the app doesn't sell**: Reddit's sheet says only "Server error", and the page is told the purchase
  was cancelled. The shell's sheet says the same, and which sku it was.
- **Two things at once**: Reddit sold the first and said nothing of the second, and so does this. The log says so.
- **`payments.getProducts`** answers with the products, by `skus` or by `metadata` if asked. A product's
  `accountingType` is `0` there, whatever `devvit.json` says: only an order's products have it. Don't count on
  their order.
- **`payments.getOrders`** answers with the newest first, and heeds `limit` and `cursor`, and nothing else: asked for
  one `sku`, `status` or `buyer`, Reddit gave back every order, and so does this. A request's orders are its user's.
  A trigger's or a task's are everyone's.
- **`payments.acknowledgeOrderDelivery`** is refused, as Reddit refuses it: `12 UNIMPLEMENTED`. An order is
  delivered when `fulfillOrder` says so, and there's nothing to say afterwards.
- **A refund** is in the dock's Payments panel. A seed buys with `emu.as(user).purchase(sku)`, and a test with
  `platform.purchase(sku)`.

Not asked of Reddit, and so only as Devvit's own code and types suggest:

- A refund. A playtest has no way to give one.
- Whose orders `getOrders` answers with where more than one person has bought. One buyer's request and a request
  that was nobody's were given the same orders, and there was only the one buyer.
- A purchase by somebody logged out, which the page is told here is an error.
- Anything outside a playtest. Every order here is in Reddit's sandbox, as a playtest's are.

Not here: the "Get Payments Help" item Reddit adds to the menu of an app's posts.

## Triggers

Triggers are sent as the things they're about happen, whether the app did it through the SDK or someone did it in the
shell. What each carries was recorded from Reddit, for what an app can do to a post or a comment, and the emulator
sends the same, field for field: the user, the post, the comment and the subreddit as Reddit lays them out.

| | Sent when |
| --- | --- |
| `onAppInstall` | The emulator starts. |
| `onPostSubmit`, `onPostCreate`, `onCommentSubmit`, `onCommentCreate` | A post or comment is made. The two of a pair carry the same thing. |
| `onPostUpdate`, `onCommentUpdate` | Its text is edited, the text fallback of a post of the app's own kind included. `previousBody` is empty, as it was on Reddit for every edit recorded: the app's own to its own post or comment, a first and a second, seconds after making it. An edit minutes later, or somebody else's, wasn't asked. |
| `onPostDelete`, `onCommentDelete` | It's deleted by its author (`source` 1), or removed by a moderator (`source` 3). `reason` is 4, "unknown", either way, as spam or not. |
| `onPostNsfwUpdate`, `onPostSpoilerUpdate` | A post is marked or unmarked. |
| `onPostFlairUpdate` | A post's flair is set, changed or cleared. |
| `onPostReport`, `onCommentReport` | It's reported, from the shell or with `reddit.report`. Nothing says by whom. |
| `onModAction` | A moderator, which the app is, removes, approves, locks, stickies or distinguishes something, bans or mutes someone, or edits the wiki. The names are `removelink`, `spamlink`, `removecomment`, `spamcomment`, `approvelink`, `approvecomment`, `lock`, `sticky`, `distinguish` and so on. |
| `onAutomoderatorFilterPost`, `onAutomoderatorFilterComment` | "Have AutoModerator hold it back" is chosen in the shell, or `emu.automodFilter`. AutoModerator holds nothing back by itself here. |
| `onMentionInCommentCreate` | A comment by someone else has `u/` and the app's name in it. |
| `onModMail` | Somebody writes in modmail from the shell, starting a conversation or answering one, or a moderator does. Not what the app writes itself. Reddit's own wasn't recorded: `conversationState` and `messageAuthorType` are modmail's words (`new`, `inprogress`, `archived`; `participant_user`, `moderator`), and the ids come whole, `ModmailConversation_…` and `ModmailMessage_…`. Sent by hand, it's about the conversation last written in. |
| `onAppUpgrade` | On each subreddit when a snapshot is taken up, with `--from` or a test platform's `from`, as a new version is installed. Otherwise by hand. It carries what Reddit's was recorded carrying: the installer by id alone, and the subreddit with only its id and name. |

What Reddit does that's worth knowing before writing a handler:

- **A trigger comes seconds after what set it off, and carries things as they are when it's sent.** A post edited
  two seconds after it was made arrived in `onPostSubmit` with the edited text. The emulator sends at once, so a
  handler here sees the first state. Don't lean on either.
- **`onModAction` for a sticky comes twice**, the same both times. Here too.
- **`onModAction` for a removal doesn't always come.** In four recordings it came in two. The emulator always sends
  it. `onPostDelete` and `onCommentDelete` came every time, so they're the ones to act on.
- **Flair on the app's own post isn't moderation**: `onPostFlairUpdate` comes and `onModAction` doesn't.
- **A post of the app's own kind looks like a text post** in a trigger: `type` is `"text"` and `isSelf` is true.
- **A removed post or comment has `spam: true`**, whether or not it was removed as spam.
- **A comment's `permalink` in a trigger** is `/r/<subreddit>/comments/<post>/comment/<comment>/`, without the post's
  title in it.
- **An app hears of what it does itself.** Every trigger recorded was set off by the recording app's own doing: its
  reply came back as `onCommentCreate` with the app as the author, and so did its posts, flair, removals and reports.
  A handler that does what it's answering, replying to a comment or setting flair on a post that's had flair set,
  has to leave the app's own alone, or it answers itself for ever, a trigger every few seconds on Reddit. Reddit's
  limit on commenting doesn't stop it, since each reply is to something new (below). Here the app's tenth time in a
  row isn't sent: the Activity log says why, with the runs that did it, and a test fails with
  it.
- **An app's account has `accountType` 3**, and a person's 1.

Every trigger in `devvit.json` also has a Send button in the shell, and a seed can send one with `emu.trigger(name)`.

## External endpoints

An app's endpoints for callers outside Reddit, `server.externalEndpoints` in `devvit.json`. On Reddit each
installation has a host of its own, `https://<app>-<subreddit id>-external.devvit.net`. Here they're on the shell's
port: `http://localhost:5300/r/<subreddit>/external/…`, or `/external/…` for the first subreddit.

- **`"scopes": ["global"]`** takes a long-lived token the developer manages, as `Authorization: Bearer <token>`, and
  runs as the app's own account on the installation. Any token is taken here. Without one, the answer is a 401.
- **`"install"`**, the default, takes only a callback URL the app made with `externalEndpoints.getCallbackUrl(name)`,
  and runs in the context it was made in: its user, its post, its comment. Each is good once.
- `externalEndpoints.getExternalUrl({ appSlug, locationId })` answers with the installation's `/external/` address
  here.
- What the app answers goes back as it is. A seed calls one with `emu.external(path, init?)`.
- **Reddit has to enable them.** Until the config says `granted: { externalEndpoints: true }`, both calls are refused
  as Reddit refused them, "7 PERMISSION_DENIED: external endpoints are not enabled for this app", and a caller
  from outside is turned away.

That's as Devvit's schema and `@devvit/external-endpoints` describe it, and wasn't asked of Reddit: not how long a
callback URL lasts, which here is until it's used, nor what Reddit answers a caller it turns away. Those answers say
why in the emulator's own words. The test platform has no external endpoints: call the app's handler directly.

## Not emulated

- A chromeless post (`permissions.chromeless`), drawn without its header and footer when it's highlighted. The
  shell draws a highlighted post as Reddit's feed does otherwise.
- `context.clientData`, which Reddit's clients fill in and no SDK call sets.
- Blocks apps (`@devvit/public-api`), and `devvit.json`'s `blocks`, which is for moving off them.

Read from Devvit's own schema and client, and not asked of Reddit: the page between an app and a link that leaves
Reddit, which `canBypassLinkInterstitial` skips for the sites it names, or all; a link's `devvitshare`, which carries
share data, an expanded presentation and its title; a post's background colours; and a promoted post's
`getAdPayload()`, which an app gets only with `"ad": true`, and at most 2 KB of.

Every call Devvit's Reddit client makes is answered. One a newer Devvit adds throws an error naming it. A few change
nothing an app can read back. Of those, a post's suggested comment sort, its crowd control level and its snoozed
reports are kept and shown in the shell, where Reddit shows them. The rest (saving or following a post, contest
mode, a custom post's preview) change nothing anyone sees, and each says in the activity log that it was asked.

Read from what Devvit's own schema and client say, and not asked of Reddit:

- **`hideUserFromContext`** in `devvit.json`'s permissions has every request's context be a logged-out visitor's,
  whoever's looking, in the server and in the page.
- **Experiments.** A page, and the server's `experiments` (in `@devvit/web/server` from the release after 0.15.6),
  are given the variant the emulator config's `experiments` names, for the experiments `devvit.json` lists under
  `featureConfig.experiments`. On the server somebody not signed in has none. Exposure is noted in the activity
  log.
- **User progress**, which a game's server reports with a header on its answer, is noted in the activity log.
- **A comment's menu item and its form.** Reddit's bridge passes on what Reddit sends with a menu item, and Devvit's
  `Context` reads a comment from it. So a menu item on a comment has `context.commentId`, and a form it opens has
  it too.
- **Flair a post is made with.** `flairId` and `flairText` on `submitPost` and `submitCustomPost` give the post its
  flair from the start, and nothing is sent about it. A template id the subreddit has no template for is refused,
  there and in `setPostFlair`. Make one with `emu.createFlairTemplate({ id, text })`.
- **Profiles**: a user's age, karma, display name, bio, NSFW mark, links, and being suspended or shadowbanned, as
  the config gives them. See "People" in [config.md](config.md).

Redis, the limits, what triggers carry and the parts of the Reddit API above were recorded from Reddit. The rest is the
emulator's best reading: listings, flair for users, private messages, bans and mutes, and the moderators' queues.
