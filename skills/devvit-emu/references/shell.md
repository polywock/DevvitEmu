# The shell

The page the emulator serves, at `http://localhost:5300` unless told otherwise. It's the Reddit around the app, with
the tools for looking into it docked beside.

## Reddit, beside the tools

- **Drawn as Reddit draws it**, in Reddit's own colours and shapes, light and dark, and in Open Sans, which is the
  shell's own and comes with it, so it looks like the
  place the app will live.
- **Everything the app can change is shown**, where Reddit shows it, even what the app can't read back: a post's
  removal reason, its suggested comment sort, crowd control, reports ignored or snoozed, the sidebar's widgets,
  flair templates, invites. So the shell is where an app is seen to have done what it did.
- **The subreddit's page.** Toned by the subreddit's Base, Key and Pinned colours where the config gives them, as
  Reddit tones it. Its header, with its banner, icon and name, as the config dresses it, the community status the app has set under
  the name, and Create Post, Join (or Joined) for
  anyone who doesn't moderate, Mod Tools for a moderator, and the `…` menu, which
  holds the app's menu items for the subreddit, as Reddit's does. Beside the feed and a post, where the stage is
  wide enough for both, the sidebar: its title and description, when it was made, who it lets in, how many have
  joined, its widgets as the app and its moderators have them (text, buttons, pictures, communities, post flair,
  and its rules), and its moderators, with Message Mods, which writes to them, or takes a moderator to Mod Mail. Joining is what the app
  counts. Where there's no room for the sidebar, Feed and About tabs under the header make it a page,
  `/r/<subreddit>/about/`.
- **Community highlights**: what moderators have pinned, over the feed, under a heading that folds them away. One
  is shown whole, at the top of the feed, so pinning a post never loads its page again; more are cards to open.
- **A post's page** is Reddit's: a way back, the subreddit over its author, and its comments in threads, each
  reply hung on its parent's line, with a button on the line that folds a comment away, and a vote, Reply and `…`
  under each. Reddit's Share isn't there, on a comment or a post: here it would only copy an address in the shell. Comments are ordered Best, Top, New or Old.
- **Mod Tools**, for a moderator, are a place of their own, at `/mod/<subreddit>/queue`, with Reddit's left nav:
  - **Queues**: Needs Review, Reported, Removed, Edited and Unmoderated, each what the app reads with
    `getModQueue` and the rest, with Approve, Remove, Spam, Flair (Reddit's picker, which sends
    `onPostFlairUpdate`), Lock, Add to highlights and the shield's menu. What's already removed has no Remove.
  - **Mod Mail**, a place of its own as Reddit's is, at `/mod/<subreddit>/modmail`, the whole width for the mail
    with **Exit mod mail** over it, and laid out as Reddit's: its folders (Inbox, New, In Progress, Archived, Mod Discussions,
    Notifications), the conversations in one, and the one that's open, to answer, leave a note only moderators
    see, or archive, with whoever wrote in beside it: how old their account is, their karma, and Ban and Mute.
    Each message sends `onModMail`.
  - **Restricted Users**: who's banned, and until when, and who's muted, with Ban user, Mute user, Unban and
    Unmute.
  - **Mods & Members**: the moderators, the app's account among them, and the approved users.
  - **Mod Log**: everything moderators have done, the app included, newest first, and the notes they keep about
    people.
  - **Rules** and **Removal Reasons**, as the app and its moderators set them up. What's removed with a reason says
    which, on the post and in the queue.
  - **Community settings**: the subreddit's type, description and the rest of what `subreddit.settings` reads and
    `updateSettings` changes. **Post flair** and **User flair**: the templates, and who may give each.
  - **Wiki**: the subreddit's own wiki pages, a line each, which opens in place to what the page holds, as it's
    kept, and its history. Another subreddit's are in its own Mod Tools. It's to read: what's in a wiki is the app's
    to write, or the seed's, with `emu.writeWiki`.
  - Mods & Members also lists moderator invites and wiki contributors, and Restricted Users who's banned from the
    wiki.
- **Feed and post pages.** Every post made through `reddit.submitCustomPost` shows up, at the height it asked for.
  A post's title opens its page, where comments the app makes appear and you can comment yourself. Over the feed,
  Best, Hot, New and Top order it, with what's pinned on top whatever the order. Under each post, Reddit's action
  row: the vote and its comments. A vote moves the score the app reads, and
  its author's own upvote counts from the start, as on Reddit.
- **Create Post**, in the subreddit's header, opens Reddit's page for it, `/r/<subreddit>/submit`, and posts as
  whoever's viewing: a title, a link if one's added, and text, under the link where there is one, with the subreddit's
  post flair where it has some. The app is sent `onPostSubmit` and `onPostCreate`, and the shell goes to the post.
  Somebody banned can't post.
  `/comments/<id>` and `/?post=<id>` open a post directly, on whichever subreddit it's on, and so does the app
  sending you to one with `navigateTo`. A post's own address works without its title too. Each takes `?expanded=mobile`, `desktop` or `fullscreen`, which opens
  it in the expanded view at that size, or `isolated`, its page alone, filling the window, with the shell still
  answering it. `?user=` views it as somebody, by name or `t2_` id, or `none`. On a post's own page the address keeps
  up with the expanded view, the size it's at or nothing once it's closed, so it can be bookmarked to open that way.
- **Links into the app.** `navigateToPost(id, { presentation: "expanded", title })` opens the post expanded, under
  that title. `showShareSheet({ data })` copies a link, as Reddit's site does, and its toast has **Open it**: the
  link opens the post with `data` for the page there to read with `getShareData()`. Both are a `devvitshare` on the
  post's address, which a link pasted into the shell keeps. The share sheet looks for the app's icon, devvit.json's
  `marketingAssets.icon`, beside the page, and finds it there as on Reddit.
- **Links out of Reddit** ask first, "You're leaving Reddit", unless `permissions.canBypassLinkInterstitial` in
  devvit.json names the site, or is `true`.
- **A post's colours.** What `setCustomPostStyles` or the entrypoint's `styles` give as `backgroundColor` and
  `backgroundColorDark` is drawn behind the page, in light and in dark, until the page draws over it.
- **A promoted post**, one a seed made with `adPayload`, says Promoted, and its page reads the payload with
  `getAdPayload()` where devvit.json has `"ad": true`.
- **The games drawer's badge**, from `notifications.requestShowGameBadge`, is a controller beside the post it's on,
  for as long as it lasts.
- **Expanded view.** When the app calls `requestExpandedMode`, the page shows in a modal with Reddit's title bar and
  close button, and the size picker app owners get: Mobile (375 × 596), Desktop (724 × 496) and Fullscreen, as on
  Reddit's site, which doesn't go larger on a big screen. Custom adds handles to drag the page to any other size. The
  bar shows the size the page has. On the phone it's the phone's whole screen instead, as in Reddit's app on
  Android: a bar to close it above the page, the post's vote and comments under it, and the page between, with
  nothing to pick, and in a window as narrow as a phone's, the whole window. The tools beside the phone can still be
  used. Resizing the window keeps it open, with the same page in it, even past where the window becomes the phone.
- **What's written is drawn as Reddit draws it.** Markdown is read as Reddit reads it (a line's end is only a space),
  with tables, small print (`^(…)`) and spoilers. A comment written with `RichTextBuilder` is drawn from that, with
  any picture or video the app uploaded in it.
- **Flair** is on posts and beside people's names, where Reddit shows it.
- **Menu items and forms** from `devvit.json`, on posts and comments, shown to whoever they're for. A `showForm`
  answer opens the form and posts it to the form's endpoint.
- **A post's dots** have the app's own menu items for a post, then what the emulator does with its page: reload it,
  open it expanded, open it in a new tab (`?expanded=isolated`, as whoever's viewing), and see its post data. Then editing a text
  post's text, which sends `onPostUpdate`, reporting it, and deleting it. A moderator can edit and delete it too, as its
  author would ("Edit as u/…", "Delete as u/…"), which is how an app is shown one of its own posts going. A comment
  has the same, and its edit sends `onCommentUpdate`.
- **Moderating.** Under a post or comment, a moderator has approve, remove, and a shield with the rest: spam,
  highlights (Reddit's word for stickying), lock, NSFW, spoiler, and having AutoModerator hold it back. What a
  moderator removed stays visible to moderators, as Reddit shows it: who removed it, and its reason, or **Add
  removal reason**, which picks Reddit's own, **Breaking platform rules**, which every subreddit has, or one of the
  subreddit's, writes its message in, and tells whoever wrote it in a
  comment under it or in modmail, as the Mod Team or as the moderator. Approving it again is behind the shield.
  What a moderator approved says who did and when, where the buttons were, and removing it is behind the shield.
  On the mobile feed each is only who, marked red or green, with the rest in its tooltip. What it's been reported
  for, and why AutoModerator holds it, are chips under its title or its author's name, a moderator's report with
  their avatar.
- **Someone's name** opens their card, as Reddit's: their display name, when they joined, and their post and
  comment karma, and for a moderator whether they're banned or muted. For a moderator, what can be done about them is
  under it: write their flair and its CSS class, mute them, ban them, and open the mod log, as the app can, and reads
  back. The notes moderators keep about them, which the app writes with `addModNote`, are a sticky note beside their
  name, for a moderator: resting on it says the newest, "Spam Watch: …", and it opens every one, with who wrote it and
  when. The shell doesn't write notes.
- **Reporting** offers the reasons Reddit does, and the app is told the one chosen. What Reddit's own client sends
  for each wasn't recorded, so the words are the labels'.

## The tools, on the left

**Devvit Emu**, a pane of tabs on the left of the feed, drawn as Reddit would draw it, in Reddit's own colours, whatever the subreddit's are.
A bar between it and the feed drags it wider or narrower, and in a narrow window it goes under the feed. The sidebar
button beside its name hides it, and over the feed's corner, shows it again as it was. Each is remembered. In a
window as narrow as a phone's, it's a sheet over the foot of the window, which leaves the phone its size: a button in
the bottom corner brings it up, over the expanded view too, the button beside its name puts it away, and it starts
put away.

**General** is always the first tab, laid out as Reddit's settings are, a row for each thing that's chosen. A label with a dotted
underline says more when the pointer rests on it:

- **Subreddit**, where the app is on several: which is shown. Each has an address of its own, `/r/<name>/`, and
  everything but Activity is that subreddit's.
- **User**, who's viewing: one of the configured users, or logged out. Each browser tab remembers its own. Where
  they've been sent anything, a bell beside them opens their inbox, its dot for what's come since they last opened it: the app's private messages, moderators' answers
  from modmail, with Reply, which answers in the conversation and sends `onModMail`, and the app's notifications, with
  Open, each saying where Reddit wouldn't have delivered it because they hadn't opted in.
- **Time**: moves the time on this Reddit by a minute, an hour, a day or a week. Jobs that came due run, keys expire,
  bans run out, and `Date` in the app's server and pages follows. Timers in the app don't jump. It only goes on:
  what's happened, a trigger sent or a key gone, can't be made not to have. **Reset** puts it back, with the rest.
  Taken up from a snapshot, it goes on from when the snapshot was saved, and says how far behind real time that is.
- **Latency: None, 25%, 50%, 100%, 200% or 500%** of Reddit's. At 100% each of a page's requests, and each call the
  app's server makes of Redis, the Reddit API and the rest, waits as long as it does on Reddit, as recorded there:
  see "How long things take" in [reddit.md](reddit.md). The seed never waits. It starts at 100%, unless `latency` in the
  config says otherwise: `0` for None.
- **Device**: Desktop, Reddit's site, with its 756px column, which leaves an app's post 724px wide, as Reddit's are, or
  Phone, a phone's screen, 375px wide and 812px tall, or as tall as the window has room for, in a phone's body,
  where an app's page is in a box with a line round it, 16px in from either side, as in Reddit's app on Android: 341px
  wide on this phone, 379px on the Android one Reddit's app was watched on. A window 500px wide or narrower, as
  Chrome's device toolbar makes one, is the phone itself: the feed is as wide as the window, with no body around it,
  and Device says Phone with nothing to choose until the window's wider, when it's what it was. That's the way to
  try an app's page with touch: in the device toolbar the page gets a phone's touch, its pointer and its user agent,
  which the shell's own phone, worked with a mouse, can't give it.
- **Keyboard**: a phone's keyboard comes up while a text field in the app's page has focus, on the phone, in the feed
  and in the expanded view, and in the expanded window at Mobile size, and goes when the field loses it. In the feed
  it covers the foot of the phone's screen and the post's box stays where it is, as in Reddit's app on Android's
  emulator, but the page in it may slide up, by the keyboard's height less twice what's under the box, to bring the
  field to the middle of the rest: not at all for a box well clear of the screen's foot, and as far as the page goes
  for one reaching it, which can leave a field at the page's foot under the keyboard. The first time a field in a
  post's page has focus, the feed moves a field whose top is off the top of the screen down into sight, as there too:
  not again in the same page until a field in another post's page has had focus or the feed was left. That's with the
  keyboard off too. In the expanded view the page is made shorter by the keyboard's height, 307px, so it gets a
  `resize` and the size in the view's bar says so, and on the phone the post's bar under the page rides up above the
  keyboard. It's as tall for its width as Gboard is, and only the shape of a keyboard: it types nothing.
- **Behavior: Web-like, Android-like or iOS-like.** See "What a page keeps" below, where the three are kept,
  fresh and stacked.
- **Dark mode.**
- **The project's own**, where its config has `devOptions`: switches, menus, text boxes and buttons for its debug tools,
  kept through a restart and Start over. See "Switches for them in the shell" in [config.md](config.md).
- **Save snapshot**, which downloads everything this Reddit holds, for `devvit-emu --from` to start from again. See
  [snapshots.md](snapshots.md).
- **Start over**, which asks first, then empties Reddit and Redis, puts the clock back and runs the seed again. Started
  `--from` a snapshot, it takes the snapshot up again and sends `onAppUpgrade`.
- A line saying so when there are errors in Activity that haven't been looked at.

The other panels are added with **+** at the end of the tabs, and taken off with the × on a tab. A panel is only
offered when the app has something for it.

| Panel | | Offered when |
| --- | --- | --- |
| **Activity** | What's happened, newest first. Each time the app's server was asked something, by a trigger, a task, a menu item, a form or a page, is one line, a run, with what it answered. Open it for what it did on Reddit, what the app wrote to the console, and which run set it off. Runs that left nothing here, one after another, are one line: a task that comes round every minute and finds nothing to do. A page's request that changed nothing isn't shown. Whatever else happened is a line of its own: what somebody did on Reddit, toasts, links followed, and what the emulator refused. Its tab counts the errors that haven't been looked at. The Redis keys behind a run are in `/__emu/why`: see [runs.md](runs.md). | Always |
| **People** | Who each person is, as the app reads them: account age, karma, display name, about, links, and whether their email isn't verified, they have Premium, work for Reddit, or are suspended, shadowbanned or deleted. Under it, their **History**: what they've posted and commented on every subreddit, as `getCommentsAndPostsByUser` reads it. Where the app judged somebody, this is where it's seen why. It's to look at: who someone is, and what they'd done before, is set up in code, in the config's `users` and the seed's `emu.user(...)`. | Always |
| **Redis** | Every key the app has stored, with values unpacked if `redisCompressed` wrote them. Type to narrow the list. Pick a key to watch and change it, or make, delete or expire one. Writes go through the same commands as the app's, so Reddit's limits hold. | Always |
| **Scheduler** | `devvit.json`'s tasks, each with a Run button, and the jobs the app has started that are waiting to come due. Cron tasks fire on schedule. | The app has tasks or jobs |
| **Triggers** | Each trigger `devvit.json` declares, with a Send that sends it now, about the post that's open or the newest one | It declares any |
| **Settings** | The form a moderator fills in for the subreddit, and the app's own settings. Saving runs each setting's `validationEndpoint`, and what the app refuses comes back on the form. | It declares any |
| **Payments** | What the app sells, and every order with who bought it and how it stands. **Refund** on a delivered order puts it back and tells the app's `refundOrder`. | `devvit.json` has `payments` |
| **Media** | Every picture and video the app has uploaded with `media.upload`, with the id and address it was given. | It has the permission |
| **Blob storage** | Every object the app has stored | It has the permission |

## What a page keeps

Reddit's site, its app on Android and its app on an iPhone each do something different with a post's page as
whoever's looking moves about. All three were watched on Reddit. **Behavior**, in General, picks one:

| | Web-like: kept | Android-like: fresh | iOS-like: stacked |
| --- | --- | --- | --- |
| From the feed to a post | A page loaded afresh | A page loaded afresh | A new page, **over the feed's** |
| And back to the feed | A page loaded afresh | A page loaded afresh | **The feed's page, as it was left** |
| `requestExpandedMode(event, entry)` | **The same page**, with everything it held, when the entry's address is the one showing, query and all. It's told its view changed and given the new size. Another address is a page loaded afresh. | A page loaded afresh | A new page, **over the inline one**, which is told its view is "expanded" too |
| `exitExpandedMode(event)` | The same page again, told and resized back | The inline page is loaded afresh | **The inline page, as it was left** |
| `requestExpandedMode(event)`, with no entry | As with the entry that's showing | The expanded view opens on **a blank page** | **Nothing happens** |
| `localStorage` | Kept | Kept | Kept |
| `sessionStorage` | Kept, and shared by every loading of the page in the tab | **Empty for every loading of the page** | **Empty for every new page.** A page that comes back has its own. |
| `context.client` | `undefined`, as on Reddit's site | `{ name: "ANDROID", version }` | `{ name: "IOS", version }` |

Each is one idea carried through:

- **Kept.** One page, expanded and back: what it holds in memory survives the trip. Going to a post's own page, and
  back to the feed, loads it afresh, as Reddit's site does.
- **Fresh.** A page for every move, there and back, with nothing in memory. Only `localStorage` and the server carry
  anything over.
- **Stacked.** A new page goes on top for every move onward, and every move back shows the page beneath as it was,
  as deep as you go. A page that comes back has seen nothing of what happened over it: a score won, a setting
  changed. It's given focus, so have it look again then (`window.addEventListener("focus", …)`). With pages kept
  it's given no `focus`, and needs none, being the page that did it all.

An app has to be right all three ways. That comes to: keep what matters on the server or in `localStorage`, never in
`sessionStorage`. Don't count on the page being the one that was there, nor on its being new. And name the entry, as
Devvit's types ask: `requestExpandedMode(event, "default")` expands on all three.

**Stacked is the iPhone's way without its limits.** An iPhone keeps only two pages stacked for a post, and lets a
feed page go after a while, so it then starts again. The shell lets nothing go. An app that's right with pages fresh
is right when an iPhone lets one go.

In Reddit's apps the page isn't a frame, so `window.parent` is the page itself, and `context.client` from
`@devvit/web/client` names the client, where on the site and in the shell it's `undefined`. `context.snoovatar` in a
page was there only on an iPhone. The server's `context` has it everywhere.

A page that's kept learns its view has changed from `addWebViewModeListener`, or `getWebViewMode()` when resized.

Not watched: what the site does when the entry asked for is another page of the app, and what its own close
button does to a page it kept. Here, another page is loaded afresh, and the close button does what
`exitExpandedMode` does.

Keeping a frame while it moves needs `moveBefore`: Chrome, Edge and Firefox have it. Elsewhere, with pages kept, the
shell loads the page afresh and says so.

## Reloading

Editing a client file hot-reloads the page. Editing anything the server imports loads the server again, and Reddit
and Redis stay as they were. The server is also loaded afresh after two idle seconds, so code that leans on its
memory breaks here every time and not now and then, as on Reddit. `keepServerMemory: true` turns that off.

## Sizes

The expanded view's sizes are Reddit's, as measured there, and so is the `tall` post height: 512 pixels for the page.
The `short` post height is an estimate.
