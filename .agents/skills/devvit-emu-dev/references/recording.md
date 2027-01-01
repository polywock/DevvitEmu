# Recording, suite by suite

What [AGENTS.md](../../../../AGENTS.md)'s "Asking Reddit" leaves out: each recording that needs something set up
first, or somebody to press. An ordinary recording is `npm run record`, and needs none of this.

## Somebody else's post

Everything the probe makes is the app's own, and two cases in `tail` ask about a post that isn't, which takes a
person. Neither is needed for an ordinary recording: a case with nothing to look at says it wasn't asked, and the
record keeps the answer it had.

- **Removed by a moderator.** Make a text post on the first subreddit with DELETE in its title, and record. The
  probe removes it, puts it back, tries to delete it, and keeps its id.
- **Deleted by its author.** Delete that post yourself, and record again: the probe reads the post it kept. For one
  that was deleted before any recording saw it, name its id in `probe/.env` as `PROBE_DELETED_POST`.

In the emulator `probe.test.ts` lays out both before the suites run.

## An account that's been deleted

The `traces` suite asks what Reddit says of an account that's gone, and of what it left, which takes an account
somebody deletes. Make a throwaway, approve it on the first subreddit if that's private, and from it make one text
post there and one comment on it. Name all three in `probe/.env` before deleting it, since its profile won't say its
name afterwards:

```
PROBE_DELETED_ACCOUNT=<its name>
PROBE_DELETED_ACCOUNT_POST=t3_…
PROBE_DELETED_ACCOUNT_COMMENT=t1_…
```

Then delete the account, and record. Without them the case says it wasn't asked.

## Banned and shadowbanned accounts

Nobody can make one to order, and neither the browser pane nor Claude in Chrome may open reddit.com, so finding one
takes a person. Both look the same from outside now: `https://www.reddit.com/user/<name>/about.json` is
`{"message": "Not Found", "error": 404}`, and the profile page says "This account has been banned". The difference is
where the name was found:

- **Banned**: the accounts r/BotBouncer's "Overview for <name>" posts are about, flaired banned, older ones first.
- **Shadowbanned**: somebody r/ShadowBan's bot or its commenters say is, on their own post there, which still shows
  their name. Name the post too, which the case reads by its id.

```
PROBE_BANNED_ACCOUNT=<its name>
PROBE_SHADOWBANNED_ACCOUNT=<its name>
PROBE_SHADOWBANNED_POST=t3_…
```

Neither name goes in a record: the cases name the account `<somebody>`, and its id `<their id>`. An account whose
`about.json` is a whole profile isn't either, whatever's been said of it: a ban can be lifted.

## Across an upgrade

`upgrading` and `upgraded` ([test/cases/upgrade.ts](../../../../test/cases/upgrade.ts)) ask what an app's new
version finds of what the old one left, which takes two uploads, and every recording is one. `upgrading`, near the
end of a run, leaves three jobs a month off and notes them in Redis. `upgraded` is run by the next version as its
upgrade trigger arrives, before any other suite and once a version, and says what became of them. Nothing else
needs doing: an ordinary recording does both.

- **The first recording on a fresh install has nothing to look at**, and says so, and the record keeps what it had.
- **The recorder doesn't wait for `upgraded`**, since it runs only if the upgrade trigger comes. If it never does,
  the cron task starts the rest, and `upgraded`'s record is left as it was.
- **A recording that stops early still leaves the jobs**, and the next one finds them.
- **A playtest may upload twice**, and a note left by the first of two can list `devvit.json`'s cron task twice,
  neither of which is listed by the next version. The record is from one left by a version that listed it once.
- **Recordings back to back are held back.** Reddit answers "doing too much" to most of a run begun within a few
  minutes of another, which the recorder sees and doesn't write. The two upgrade suites are quick, and get through.

In the emulator `probe.test.ts` saves what the probe's run left and takes it up with `--from`, as the next version.

## When a recurring job runs

`ticked` says only whether the jobs that go every minute ran as the minute began or later in it, which reads the
same from one recording to the next. When exactly is in the log, on `@@PROBE-TICKS` lines that the recorder passes
over: for each, the second of its minute it was started at and how long after that each run came, and for the one
every ten seconds, the second of its minute each run came at. Two recordings had every run of the every-minute jobs
at about second 37. It waits two and a half minutes, since with runs that late in the minute, and a few seconds later
some minutes than others, two minutes and ten seconds sometimes saw one.

## What changes a subreddit

Every suite in an ordinary recording leaves the subreddit set up as it found it. The ones in [test/cases/setup.ts](../../../../test/cases/setup.ts)
change its settings, add widgets to its sidebar and start conversations in its modmail, so they're apart, and run
only on a subreddit that was given for that: `PROBE_THROWAWAY_SUBREDDIT` in `probe/.env`, one you moderate that
nobody uses.

```bash
node tools/record.ts --setup
```

That's one playtest on that subreddit, of about five minutes, most of it waiting. The probe is built knowing the
subreddit's name and runs these suites and no others, and each case asks again that it's there before it touches
anything.

- **Everything is put back**, but for what can't be taken away: the conversations stay in its modmail, and one wiki
  page.
- **What's sent of the settings is all of them but `allowChatPostCreation`** (`sendable`). Devvit's client after
  0.15.8 sends only what it's given, and Reddit refuses that one on a subreddit without chat posts, even as it
  already is, and then changes nothing. "each setting sent alone, as it already is" asks each setting by itself, so
  a recording names every one Reddit refuses. What the client before 0.15.8 was answered is kept in
  `test/fixtures/on-reddit/before-0.15.9`.
- **Reddit is a while in reading a setting back**, and reads back the old one meanwhile, a few seconds or a quarter
  of a minute. Devvit's client sends every setting each time, as it last read them. So a case that changed one
  thing and then put it back from what it had just read left the subreddit changed, twice, before these were
  written as they are: the settings are kept in Redis as they're found, every request says all of them outright,
  one more is changed each time a few seconds apart, what took is read a minute later, everything is put back from
  what was kept, and a minute after that it's read once more.
- **Changed all in one request, Reddit took the description and nothing else.** That's why it's one at a time.
- **Reddit ran one of these suites twice once**, after everything had been put back, and changed it all again. The
  probe doesn't give a suite a second turn now, and a case that changes a setting asks first whether they've been
  put back.
- **`--mend '{"allowedPostType":"any"}'`** is for when a recording does leave something wrong: it's made so before
  anything is read, and what's put back at the end is that.
- **Reddit's log still has the last few minutes of the version before**, which may still be running. The recorder
  takes only the runs of the version it uploaded. If it stops before Reddit has finished, `npx devvit logs
  <subreddit> --since 15m` has the rest, and `node tools/record.ts --from <that log>` writes the records.
- **A case that needs somebody isn't here**: a modmail conversation with a person who isn't a moderator, and what
  muting, approving and banning them from it answer. The emulator follows Reddit's documentation there. The nearest
  asked is one written to AutoModerator, which is always there and moderates that subreddit: it was with
  AutoModerator, as one to a person is, and not one of the moderators' own.
- `probe-setup.test.ts` runs each suite as the probe's post runs one by hand, with no waiting, since the emulator
  reads back at once what it took.

## Across subreddits

What an app is answered when it reaches out of the subreddit its request is for can't be asked from one subreddit,
so the `across` suite ([test/cases/across.ts](../../../../test/cases/across.ts)) is apart from the rest and has a recording of
its own. Three places come into it: the first subreddit, where the asking is done. A second the probe is also on,
where it runs nothing and only lays out a post, a comment and a wiki page. And one the probe isn't on at all, which
is read and never written to.

`probe/.env` names the second as `DEVVIT_OTHER_SUBREDDIT`: one you moderate, under 200 members, and public, since
the first is private and the difference is part of what's asked. Then:

```bash
node tools/record.ts --across
```

That's two playtests, one after the other, and takes two or three minutes:

1. The probe is built knowing which subreddit is the second, and uploaded to it. Arriving there, it lays things out
   and says what they are in the log. It stays installed when the playtest stops.
2. The probe is built again knowing what was laid out, and uploaded to the first, where the one suite runs. The
   record is `test/fixtures/on-reddit/across.json`.

- A fourth place is asked about only if there is one: `PROBE_LENT_SUBREDDIT`, a subreddit the probe isn't on whose
  owner has said it may be written to. It's the only way to ask what Reddit says to an app that writes where it
  isn't installed. Without one those cases say they weren't asked, and the record keeps what it had for them.
- What's done to people, and the modmail, is asked about names nobody can have, longer than Reddit's twenty letters. So
  if Reddit lets a call through, it's the name it minds, and nobody has been banned or written to.
- A subreddit's name and ids aren't in the record: an answer calls them `<the other subreddit>`, `<elsewhere>`.
- The probe decides what it is by the subreddit its request is for, so a version that reaches both does the right
  thing on each. In the emulator the test names the second in `globalThis.probeAcross`, where a build has `ACROSS`.
- `probe-across.test.ts` runs the same in one emulator with the probe on two subreddits and a third it isn't on,
  and holds the emulator to the record, as the other suites are held.
- The record's elsewhere was r/Devvit. Its answers are kept only as the kind of thing each part is, since what's
  in them is that subreddit's business.
- Each recording has the second subreddit laid out afresh, and takes down the post from the one before, so that
  how old things are, which shows in what's read back, is the same every time. The wiki page is the exception:
  Reddit makes no revision of a write that changes nothing, so its revision is as old as the first recording, and
  the test leaves that date out of the comparison.
- The lent subreddit in the record was one nobody had set up, so its wiki was closed, and that's what was learned
  of it: a 403 for anything asked of it from outside.
- What the second playtest said is in `probe/playtest.log`, and the first's in `probe/playtest-other.log`.

## Blob storage and external endpoints

`node tools/record.ts --blob` uploads the probe with `devvit.blob.json`: its devvit.json asking for blob storage,
and Redis and the Reddit API by name, since asking for anything by name stops Devvit working those out. The build
runs the `blob` suite and nothing else. `--external` is the same with `devvit.external.json`, which names one
external endpoint, `probe` at `/external/probe`, and runs the `external` suite. Devvit's build adds the plugin each
needs to the bundle (`dependency-spec-util.js` in `@devvit/build-pack`), and Reddit has to let an app have both.

- External endpoints aren't refused at upload. The probe is installed, and `getCallbackUrl` and `getExternalUrl`
  are each refused, "7 PERMISSION_DENIED: external endpoints are not enabled for this app", for an endpoint
  devvit.json names or not. What a caller from outside is answered wasn't asked: there was no address to call.

- Reddit hasn't let the probe have blob storage, and refused the upload: "Your app bundle failed to link: No plugin
  typed "devvit.plugin.blob.v1alpha.BlobService"". The recorder writes that as every case's answer. If Reddit ever
  lets the probe have it, the same command records what the cases ask.
- Bundling `@devvit/blob` without asking for it is no matter: the usual probe has it in its bundle, and uploads.
- Only listing a site in `http.domains` sends it to Reddit for review, so no site is listed to ask what a site
  that's waiting for review is answered.

## Buying something

What Reddit does when somebody buys from an app is in the `payments` record, and takes a person: nothing is bought
without Reddit's sheet being answered. The probe sells six things, most of which have its `fulfillOrder` answer
another way ([probe/payments.json](../../../../probe/payments.json)), but only when it's uploaded so:

```bash
node tools/record.ts --payments
```

That uploads it to `PROBE_THROWAWAY_SUBREDDIT` with what it sells written into a `devvit.json` of its own, and its
suites left alone. Then, on Reddit: open the probe's post, reload it, and press each button of the row that starts
**Buy:**, answering the sheet as the button's tooltip says: Test success, Test failure, or the X. Press **server**
last, then **Copy all**, save it to a file, and:

```bash
node tools/record.ts --pasted <the file> --client "Chrome on Reddit's site, in a playtest"
```

- **Nothing is paid.** A playtest's purchases are in Reddit's sandbox, and its sheet says so. Whoever presses has
  to have agreed to Reddit's terms for selling, once, which the first upload asks for.
- The buttons are `PURCHASES` in [probe/src/client/payments.js](../../../../probe/src/client/payments.js), and what the server
  is asked is under "Payments" in the probe's server.
- `probe-payments.test.ts` presses the same buttons in the emulator's shell, whose sheet has the same ways out.
- The record's products came back in an order that was neither the file's nor by name, and in another order after
  the next upload. The test holds them to the emulator's in any order.
- A button nobody pressed says it wasn't asked, and the record keeps the answer it had. So one new check is a new
  upload, its own button, **server**, and Copy all. The record was made that way, in two sittings.
- One product has a picture, in [probe/pictures](../../../../probe/pictures). `payments.json` says that's where the app's
  assets are, as `media`, which the recorder and the test write into devvit.json beside `payments`. It isn't
  `assets`, where Devvit looks unasked, so the probe has no assets in any other recording.
- Not asked: a refund, which a playtest can't give, and whose orders an app is given once two people have bought.
  That second one needs another account to buy.

## The page suite

The `page` suite runs in a browser, so someone has to be there. Its checks are in
[probe/src/client/page-cases.js](../../../../probe/src/client/page-cases.js). To record it:

```bash
node tools/record.ts --page
```

That uploads the probe with its suites left alone, so nothing is posted to the subreddit. Then, on Reddit: open the
probe's post, reload it, reload it once more (one check asks what the page sent on its way out the last time), press
**RUN TEST**, leave the tab in front for some three minutes, press **Copy all**, and save what was copied to a file.
One check acts as whoever pressed it: it opts them in to the probe's notifications, sends them two, opts them out
again, and joins them to the subreddit, which Devvit refuses since the probe doesn't ask for `SUBSCRIBE_TO_SUBREDDIT`.
Both notifications arrived on the phone of the probe's owner. Pressed by another account, each was a failure:
"prerelease apps can only send push notifications to their owner". That run is a record of its own,
`page-not-owner`, written with `--as page-not-owner`. Reddit was said to send somebody one a day, so press RUN TEST
once a day at most, and the owner should expect the phone to buzz.

The probe hasn't been granted notifications, so what that changes was asked of an app that has: connectle, the
recorder's own, with only this check uploaded under its name and dev subreddit (its `devvit.json`'s `name` and
`dev`, a server that answers the check as `/api/probe/signing-up` does, and a page with a button and Copy). Pressed
by another account, it was the same failure, word for word: granted, an app still reaches only its owner until a
version is approved. That's `page-granted-not-owner`. Uploading it takes the app's own playtest off its subreddit
until that's run again.

```bash
node tools/record.ts --pasted <the file> --client "Chrome on Reddit's site, on a Mac"
```

Reddit's site and Reddit's app don't answer alike, so each has a record of its own. `--as` names the app's,
`page-android` or `page-ios`:

```bash
node tools/record.ts --pasted <the file> --as page-android --client "Reddit's app on Android"
```

- **Quick** beside it leaves out the checks that take minutes, megabytes by the hundred, or the app's life. It's the
  run for a phone, and for asking again. A check that was left out keeps the answer the record had.
- The checks run one at a time, and the ones that can end the app run last. Run side by side, an answer too big for
  the server's memory took down every request that was waiting, and they all came back spoiled.
- What a check measured on the way, the times and counts that never read the same twice, is shown under `measured`
  beside the answers and isn't kept. Read it: it's where it shows that a request's body is refused for how long it
  took to arrive and not for its size.
- `probe-page.test.ts` runs the same page in the emulator's shell, in Chrome. `NOT_ASKED` there lists the checks the
  emulator isn't put through, and `APART` the parts of an answer that differ, each with why. `globalThis.probeLeavesOut`
  is how the test tells the page which to pass over.
- `probe-page.test.ts` holds the shell to the site's record with pages kept and to Android's with pages fresh. The iPhone's
  browser is WebKit, which the tests don't run, so its record is held to Android's in everything that's Reddit's
  doing and not the browser's. WebKit doesn't say what a page's frame may do, can't send a request a piece at a
  time, and named the port of whatever it refused until the probe stopped passing that on.
- The app's record has no answer for the six checks that take longest. Some 45 seconds into that run every request
  the page made began to fail at once, most likely the phone's screen going off, and those weren't Reddit's
  answers. On a phone, press Quick, and keep the screen awake, which is how the iPhone's was made.
- An answer that isn't Reddit's doesn't go in a record. Change it to `(not asked)` in the file before `--pasted`,
  which leaves that check as the record had it.
- The probe's page imports the real `@devvit/web/client`, so `npm run build` in `probe/` bundles it into
  `dist/client`, which is what `devvit.json` names and Reddit gets. The emulator serves `src/client` as it is.

The strip along the bottom of the probe's page isn't a check. It's for watching what a page keeps as Reddit moves it
from the feed to the post and into the expanded view and back: **+1** adds to a count held in the page's memory, in
`sessionStorage` and in `localStorage`, and **Log** shows everything each loading of the page was told, ready to
copy. That's how the shell's three ways with a page, kept, fresh and stacked, came to be
([skills/devvit-emu/references/shell.md](../../../../skills/devvit-emu/references/shell.md), "What a page keeps").

In the code and in these notes the three are named for what they do and not for where it was seen, on purpose. The
shell's menu calls them by the client each is like, Web-like, Android-like and iOS-like, since that's what
someone choosing between them is thinking of, and the name still holds if what a client does changes. Each is one
client's way made plain, so that it can be said in a line and an app tried against it: one page however it's shown, a page for every
move, or a new page on top and the old one back beneath. Kept is the site and fresh is Android, as near as was
seen. Stacked is the iPhone without its limits, and that was decided, not overlooked. What the app does there:

- It keeps web views alive and hands one that's out of use to whatever page is wanted next. So pages stack, and
  going back shows the page beneath as it was, with its memory, having seen nothing of what happened over it.
- A post keeps two stacked, and a third takes the oldest one's web view, with the `sessionStorage` that goes with
  it. Feed, post, expanded view and back twice: that post's page in the feed had started again, and the expanded
  page's `sessionStorage` count had been the feed page's. Another post's page beside it was as it had been left.
- In the feed, a page goes by how long it is since it was last seen or touched, not by how many posts are between.
  How long wasn't measured.

The shell stacks to any depth and lets nothing go. The cap and the timer are where an iPhone gives an app a new page
in place of the one it left, which fresh already does every time, and an emulator that dropped pages on a timer
nobody measured would only make the stack harder to reason about. The log shows the first two of those. The third
was told by whoever was pressing.

Two things about reading an iPhone's log:

- On an iPhone the strip's log loses lines. Each web view has its own copy of `localStorage` that catches up with
  the others a moment late, so two pages writing at once overwrite each other. Read the counts on the lines that did
  arrive: a page whose `mem` has gone up was pressed, whether or not the press is there.
- The same counts show which web view a page is in: two pages with the same `ses` share one.
