# How Reddit behaves

What an app runs into on Reddit that a hand-written mock, and sometimes Devvit's own documentation, has otherwise.
Most of it was recorded from an app running on Reddit, and the emulator does the same, so code that trips on one here
would trip there.

## Redis

- **A missing key is `undefined`**, not `null`.
- **A transaction that lost throws.** When a watched key changed, `exec()` throws `redis: transaction failed`. It
  doesn't answer with an empty array, so a retry that waits for one never runs. Catch the error to try again.
- **A missing value inside a transaction sinks it.** A `get` of a key that isn't there makes `exec()` throw. Read
  before `multi()`, and only write inside.
- **`expireTime` is the seconds a key has left**, not the time it goes.
- **`hScan` and `zScan` come in pages**, ten at a time here unless `count` says otherwise. Follow the cursor until
  it's 0.

There's more, with the error each one throws, in [redis.md](redis.md).

## The app's server

- **Its memory can't be counted on.** Reddit keeps a server between requests for a while (the same copy answered
  after thirty seconds of nothing), but ends it when it likes, and at once when it holds more than 512 MB: it held
  400 MB and not 600, and an answer built whole in memory counts too. The emulator loads it afresh after two idle
  seconds, so a module-level variable or cache is empty here every time. Keep state in Redis.
  `keepServerMemory: true` turns this off, and hides the bug.
- **Reddit runs the bundle, and the emulator runs the source.** The build makes one file of the server and
  everything it imports, and that's what's uploaded. Modules that import each other in a circle, through an
  `index.ts` that re-exports everything say, read what the index re-exports as Node and the bundle do: all of it,
  from the start, wherever the index has got to. What the circle reaches before the module it's in has run at all
  is `undefined` here, an error in Node, and up to the build in a bundle. Where a string comes out with `undefined`
  in it all the same, run the bundle: `built: true` in the emulator config, which runs the file devvit.json says
  the build makes and keeps it built with devvit.json's `dev` script. The emulator loads it again whenever it's
  rebuilt.
- **A cron line can say which seconds.** Six fields, the first being seconds: `*/10 * * * * *` was run about every
  ten seconds, and `* * * * *` every minute.
- **It runs on Node 24**, on Linux, x64.
- **Its `fetch` goes only to https hosts in `permissions.http.domains`**, or on Reddit's short list open to every app.
  Never `reddit.com`: use the Reddit API. See [rules.md](rules.md).
- **`devvit.json`'s permissions and Reddit's limits are enforced**: 1,953 bytes of post data, 5 MB for a Redis command,
  and the rest in [rules.md](rules.md).
- **A trigger, task or menu endpoint has to answer with nothing, or a JSON object and its `Content-Length`**, and a
  2xx status. Node's own `http` leaves the length off unless told, and Reddit then throws the answer away. So does a
  menu item that answers 400 with a toast. See [rules.md](rules.md).
- **Triggers arrive after the thing that caused them**, one at a time. On Reddit that's seconds after, carrying things
  as they are when it's sent. See [emulated.md](emulated.md).

## The Reddit API

- **Ids carry their prefix**: `t2_` for a user, `t3_` for a post, `t1_` for a comment. The SDK refuses others.
- **`post.delete()` only works on the app's own posts.** For a post made with `runAs: "USER"`, use `post.remove()`.
- **A link can have a body.** `submitPost` with a `url` takes `text` or `richtext` too, which Devvit's types allow
  from 0.15.8. It reads back as a text post's does, `bodyHtml` included, and can be edited the same way. Without
  one, a link's `body` is empty and its `bodyHtml` undefined.
- **u/AutoModerator is always there**, as on Reddit, whoever the config names: `t2_6l4z3`, years old, with karma,
  and a moderator nowhere unless a config says `{ name: "AutoModerator", moderator: true }`, which is the same
  account. Apps name it: the author of a task with nobody behind it, a comment to pass over. Writing it modmail
  works, as on Reddit.
- **A deleted post can still be read**, and only its `[deleted]` author says it's gone. This and the rest of what
  `reddit` hands back are in [emulated.md](emulated.md).

`media.upload`, asked with `devvit-emu probe` in December 2026:

- A GIF is taken with `type: "image"`, from a web address or a `data:` one, and gets an address on `i.redd.it` ending in
  `.gif`. With `type: "gif"` it isn't known: nothing asked that way got through, but nearly everything was failing then.
- It can fail for reasons of Reddit's own. That day 32 uploads of 34 threw `2 UNKNOWN: grpc invocation failed with
  status 2; unable to notify media service…`, PNGs too, and the same upload tried again went through. So catch it, and
  try again later.
- An address that answers Reddit with something else, an error page say, is refused: `3 INVALID_ARGUMENT: unable to get
  media lease (url bytes: 82): unsupported mime type "text/plain"`. The emulator doesn't refuse one it can't fetch: it
  says so in the activity log and carries on with the address it was given.
- **A JPEG isn't kept as it was sent.** Asked in January 2027 with one picture at four sizes, 1280 to 4032 pixels across
  and 0.3 to 5 MB, as `data:` addresses: what `i.redd.it` gave the app back had all its pixels in about half the bytes
  (4.95 MB came back as 2.37), at an address ending in `.jpeg`. So making a photo smaller before it's sent saves players
  less than its file's size says, and only its pixels are the app's to choose. The emulator gives back what it was sent.

## A page

- **`requestExpandedMode` needs a real click.** Called from a timer or on load, it's refused.
- **Name the entry**: `requestExpandedMode(event, "default")`. With none, the site expands, Android opens a blank
  page, and an iPhone does nothing.
- **What a page keeps depends on where it's shown.** Expanded, Reddit's site keeps the same page. Android loads it
  afresh there and back, with an empty `sessionStorage`. An iPhone stacks a new one on top, and the one beneath comes
  back as it was, knowing nothing of what happened meanwhile unless it looks again on `focus`. Only `localStorage`
  and the server carry over on all three. Try each with **Webview behavior** in the shell's General tab, and see
  "What a page keeps" in [shell.md](shell.md).
- **A phone's keyboard goes over a post's page in the feed.** In Reddit's app 2026.49.0 on Android's emulator, on
  Android 17 with WebView 145, a field in a post's page brings up the keyboard over the bottom of the screen, 336dp of
  it on a Pixel, and the post's box stays where it is. The page isn't resized, but its `visualViewport` is: to the
  part of the box on the screen, so a box running off the screen's foot says so with no keyboard at all, and with the
  keyboard up, by the keyboard's height less twice what's under the box, to nothing for a box 168dp or more clear of
  the screen's foot. Measured with the box's foot 181, 124, 64 and 8dp from the screen's: 512 high, 422, 304 and 193.
  The field being typed into is brought to the middle of that, as far as the page goes, so the page slides up in its
  box: a field at a page's foot goes to the foot, and is under the keyboard where the box was more than 8dp or so
  clear. The feed scrolls only the first time a field in a page takes focus, and only for a field whose top is off the
  top of the screen, to just under the app's bar: not for one under the keyboard, nor for one under the navigation
  bar, nor again in that page until a field in another post's page has had focus or the feed was left and come back
  to. A button pressed in the page first doesn't count. With WebView 133, on Android 16, the `visualViewport` stayed
  whole and nothing slid. A real phone, on Android 17, was seen scrolling the feed to put the field above the
  keyboard, so not every phone leaves it there. A field is safest high in an inline page, or in the expanded view,
  where the page is made shorter instead and gets a `resize`.
- **`context.client` says which app a page is in**: `{ name: "ANDROID" | "IOS", version }` in Reddit's apps, and
  `undefined` on its site. It's how a page can tell whether expanding will move it or load another page. The shell
  says so by its **Behavior**.
- **The site keeps the page only for the same address.** `requestExpandedMode` sends the entry's address from
  `devvit.entrypoints`, and Reddit's site moves the page that's showing only when that's its own address. Another
  entry, or the same with a query, is loaded as a page of its own. So a page can open its expanded view with
  something to read: add an entry there whose address has a query, and ask for it by name. It worked on the site and
  on Android, and leans on Devvit's internals. Going back inline takes no address: Reddit brings back the page it had.
- **In the feed, a scroll is the feed's.** A page in a post can catch the wheel or a swipe, and the browser lets it,
  but Reddit's review turns down an app whose post does: scrolling in a post is for the expanded view. (That's what
  the review holds apps to, not something recorded.) The easy way to catch it without meaning to is a box that fills
  the page with `overscroll-behavior: contain`, Tailwind's `overscroll-contain`: nothing scrolled in it is passed on,
  even when it has nothing to scroll, so the feed stops under the post. Keep that to the expanded view. The shell
  lets a page catch a scroll as Reddit does, so a post that stops the feed there stops it here, and when a scroll
  over a post in the feed doesn't move the feed, it says so in Activity, once for the post.
- **A page runs under Reddit's policy**: no script written into the HTML, no `eval`, nothing loaded from another
  site but Reddit's media and Google's fonts, and no `fetch` from the page to anywhere but its own server. No
  fullscreen, and no sound before something is pressed. See [rules.md](rules.md).

## How long things take

Everything here answers in well under a millisecond. On Reddit, found by an app asking one thing after another
(the middle of each, with Devvit 0.15.6):

| | |
| --- | --- |
| A page's request to its server, there and back | 50.2 ms, from the recorder's connection |
| A Redis command | 2.6 ms |
| A call to the Reddit API | 58.6 ms |
| Reading a setting | 10.9 ms |

So a route that makes forty Redis calls one after another takes a tenth of a second on Reddit, and one that looks
up the subreddit, the post and the user in turn takes about 180 ms before it does anything. Ask Redis several things
at once (`Promise.all`, or `mGet` and `hGetAll` in one call), and don't ask the Reddit API for what `context` already
says. The emulator waits as long, unless **Latency** in the shell's General tab, or `latency` in the config, says
otherwise: 200% or 500% (`2`, `5`) is as long as a slow connection might, and None (`0`) doesn't wait.

## Between a page and the app's server

Found by a page on Reddit asking its own server, with Devvit 0.15.6, on Reddit's site and in its app on Android and
an iPhone, which answered alike.

- **Only `fetch` says who's asking.** Devvit's script in the page puts a token on every `fetch` the page makes to
  its own server, and on nothing else. Reddit refuses a request to `/api/` that has none, so an `XMLHttpRequest`
  is refused (which is what axios uses unless told to use `fetch`), and a `navigator.sendBeacon` is taken by the
  browser and never arrives. The same goes for anything else that can't carry it: `EventSource`, an `<img>` or a
  link that points at `/api/`, a `<form>`.
- **As the page is left, use `fetch` with `keepalive: true`**, which got through every time. An ordinary `fetch`
  arrived about one time in four on Android, and a beacon never. In Reddit's app a page is hidden
  (`visibilitychange`) more often than it's left (`pagehide`).
- **The server never sees the token.** Reddit reads it and hands on who it's for. There's no `Authorization` header
  on what reaches the app.
- **An answer arrives whole, in thirty seconds or not at all.** Reddit keeps what the server writes until it's ended,
  so an answer can't be streamed, and one that's never ended, as for server-sent events, gets a 500 at thirty
  seconds.
- **A request's body has only so long to arrive.** Reddit has no size it refuses at: a slow body was refused after
  some ten seconds, and a fast connection got a little under 13 MB through. The emulator holds to the 4 MB of
  Reddit's documentation, the one figure anyone is promised.

What Reddit says, each as plain text and not JSON, so `await response.json()` on one throws:

```
401  missing authorization header
401  invalid JWT token: rpc error: code = Unauthenticated desc = token validation failed with all available keys
400  failed to read request body
500  failed to call devvit application: rpc error: code = Code(36) desc = DEADLINE_EXCEEDED
500  failed to call devvit application: rpc error: code = Code(36) desc = app terminated before responding
```

The emulator answers the first four in the same words, and says why in Activity. It can't end an app for what it
holds: the app's server runs in the emulator's own process, with the machine's memory.

One thing is allowed here that Reddit refuses. A request to `/api/` from a terminal, a test or the browser's address
bar carries no token and is answered as the first of the users, so the server can be tried by hand. Only a request a
page made is held to the rule.
