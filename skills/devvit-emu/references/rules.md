# Held to Reddit's rules

An app that works here should work there, so the emulator refuses what Reddit refuses. Each refusal is an error in
the app, as it would be on Reddit, and a line in the shell's Activity.

## Limits

Most of these were measured on Reddit itself, to the byte and the job where there's an edge to find, and are refused
here in Reddit's own words. The rest are as Reddit's documentation gives them, with KB and MB read as thousands and
millions, which is what the measured ones turned out to be.

| | Limit | Name in `limits` |
| --- | --- | --- |
| A post's `postData` | 1,953 bytes of JSON. Reddit's limit is 2,000, and it counts 47 bytes of its own with yours. | `postData` |
| A page's request to the app's server | 4 MB, which is what Reddit's documentation says and not what Reddit does: see "Between a page and the app's server" in [reddit.md](reddit.md). | `requestBody` |
| What the server answers a page | None. Reddit's documentation says 10 MB, and 64 MB came back from Reddit whole. Going over 10 MB is said once in Activity. | `responseBody` |
| How long a request takes | 30 seconds. Whoever asked gets a 500 then, unless a debugger is attached to the emulator, so a breakpoint doesn't cost a request. | `requestSeconds` |
| One Redis command | 5,000,000 bytes as it's sent. For a `set`, that's the key, the value and ten bytes more. | `redisRequest` |
| Everything in Redis | 100 MB, as for an app that isn't published yet. Writes that add to it are refused until something is deleted. | `redisStorage` |
| Recurring jobs | 10, counting `devvit.json`'s cron tasks | `recurringJobs` |
| Calls to `scheduler.runJob` | 60 a minute | `runJobsPerMinute` |
| The app commenting on one post or comment | Once every 5 seconds. The rest are refused, and don't put the next off. A comment on another post, or a reply to the app's own reply, is on something new and is taken at once. `0`, or `limits: false`, is no wait. | `commentSeconds` |
| A setting's value | 2 KB, said once at startup | `settingValue` |
| A file given to `media.upload` | 20 MB | `mediaUpload` |
| A `fetch` from the server | 30 seconds | `fetchSeconds` |
| Blob storage | 30 MB a request, 900 bytes for an object's path, 50 GB in all | `blobRequest`, `blobPath`, `blobStorage` |

What Reddit says for the measured ones, which is what an app's error handling will see:

```
3 INVALID_ARGUMENT: grpc invocation failed with status 3; custom post data size 2001 exceeds the limit of 2000 bytes
2 UNKNOWN: app my-app exceeded max request size limit on method:/devvit.plugin.redis.RedisAPI/Set
2 UNKNOWN: grpc invocation failed with status 2; limit exceeded: cron actions
2 UNKNOWN: grpc invocation failed with status 2; limit exceeded: new action rate
8 RESOURCE_EXHAUSTED: RatelimitError(TimeString="5 seconds")
```

The emulator adds a note in brackets after Reddit's words, saying which entry of `limits` changes the limit. A post
that's refused new data keeps what it had.

`limits` in the emulator config changes any of them, in bytes or seconds, and `limits: false` drops them all. Change one only
when the real app has a different one, like a published app's Redis: `{ redisStorage: 5e9 }`.

Three limits in Reddit's documentation turned out not to hold. It says 20 Redis transactions can be open at once, and
Reddit took 200 without a word, so the emulator has no such limit. What does hold is that a transaction lasts five
seconds from `watch()`: after that, `multi()` and `exec()` throw `5 NOT_FOUND: transaction not found`. The other two
are the sizes of a request and its answer, in the table above.

Not held to: Redis's and blob storage's request rates, and the scheduler's rate of deliveries.

## What a trigger, a task or a menu item has to answer

Reddit reaches the endpoints behind triggers, scheduler tasks, menu items, forms and settings checks through a bridge
of its own, and the bridge is particular. The answer has to be nothing at all, or a JSON object that says both its
`Content-Type` (`application/json`) and its `Content-Length`. Anything else is refused and whatever the app said is
lost:

```
Failed to POST to Node.js server endpoint /internal/menu/new; server responded with Content-Length header "null" but greater than zero required for nonempty response
```

- **A server of your own has to say the length.** Node leaves `Content-Length` off when the headers are written
  before the body, as `res.writeHead(200, {...}).end(body)` does. Hono and Express say it for you.
- **A status that isn't 2xx is refused whole.** A menu item that answers 400 with `{ showToast: "Couldn't do it" }`
  never shows its toast. Answer 200 and say what went wrong in the answer.
- **A job started from `onAppUpgrade` to run at once is run by the version being replaced**, which may not have the
  task: "Job … not found". Give it a few seconds, with `runAt`.
- `scheduler.runJob` takes a job for any task name. A name `devvit.json` doesn't have is only found out when the job
  comes due.
- `scheduler.listJobs()` lists `devvit.json`'s own cron tasks beside the jobs the app started. Code that cancels
  everything it lists cancels those too.
- **A job that runs every minute runs once a minute, but not as the minute begins.** Reddit ran one at
  about second 37 of each minute, in two recordings, where the emulator runs one at second 0. One started at second 28
  didn't run at second 37 of that minute, and first ran a minute later. Don't count on a cron task running on the
  minute. A six-field line, `*/10 * * * * *`, ran on the tens, within a second, and missed a few runs once.
- **A one-off job is listed while it runs**, and goes once it's done. A task that lists jobs to see whether it's
  already queued finds itself.
- **What the app queued outlasts a new version.** After an upgrade every job the old version started is still
  listed, one-off and recurring, with its time, cron line and data, a task the new version doesn't have included.
  `devvit.json`'s cron tasks are listed once, the new version's, under the same id. Taking up a snapshot does the
  same: see [snapshots.md](snapshots.md).
- **`onAppUpgrade` says little**: the installer by their id alone, with an empty name, and the subreddit by its id
  and name, with an empty title and permalink and type `0`. Read the subreddit with `reddit.getCurrentSubreddit()`.

## Permissions

Media uploads, realtime, blob storage and the Reddit API each refuse every call unless `devvit.json` asks for them.
Devvit works out some itself (a post brings the Reddit API), and the emulator uses its answer. The error names what to
add:

```
This app uses realtime without asking for it. Add "realtime": true under "permissions" in devvit.json, or Reddit won't provide it.
```

Redis isn't one of them. Devvit's reading of `devvit.json` says an app with no post and no menu hasn't asked for it,
unless it says `"redis": true`, and Reddit gave such an app Redis all the same: one uploaded with neither, and only
`"reddit": true` under its permissions, set a key and read it back.

## The server's `fetch`

Where an app's server may fetch from was tried on Reddit, and the emulator follows what happened:

- **A site in `permissions.http.domains`**, once Reddit has approved it. The emulator takes every site listed there
  as approved.
- **A site on Reddit's own list of sites open to every app**, and any name under one: `en.wikipedia.org` for
  `wikipedia.org`. Reddit's documentation says an app has to ask for these too. Reddit answers without being asked,
  and so does the emulator, with a line in Activity to say the documentation wants it listed. The 33 names, among
  them `api.openai.com`, `generativelanguage.googleapis.com` and `discord.com`, are in Reddit's documentation under
  "Global fetch allowlist".
- **Reddit's media hosts**: `redd.it`, `redditmedia.com` and `redditstatic.com`, and names under them, which is where
  what an app uploads is kept.
- **Not reddit.com.** `reddit.com`, `www.reddit.com`, `oauth.reddit.com` and its other fronts are closed to `fetch`
  whatever an app asks for. The Reddit API in `@devvit/web/server` is the way to them.

Everything else is refused, in Reddit's words, and the site is asked about before the scheme:

```
7 PERMISSION_DENIED: HTTP request to domain: api.example.org is not allowed
2 UNKNOWN: HTTP request to domain: www.reddit.com is not allowed
2 UNKNOWN: Fetch access is only allowed for https URLs: http://example.com/
```

Only https, and not for longer than 30 seconds. GET, POST, PUT, DELETE, OPTIONS, PATCH and HEAD all go through; any
other method is let through with a note, since nobody has tried it. Only the app's own `fetch` is judged, not what
the project's build tools do.

One thing is allowed here that Reddit refuses: `localhost` and `127.0.0.1`, so a local service can stand in for a
real one while the app is being written.

What gets through goes to the site itself, from the emulator and from tests alike, unless the config's `sites` has
something answer for it. That's for a mod tool's alerts to Discord or Slack, or an API a test shouldn't call:

```ts
// devvit-emu.base.ts
export default defineBase({
	users: [/* ... */],
	sites: { "discord.com": () => new Response(null, { status: 204 }) },
})
```

```ts
const [alert] = emu.fetched("discord.com")
expect(JSON.parse(alert.body).content).toContain("Removed a shortened link")
```

A name covers the names under it, so `discord.com` answers for `ptb.discord.com` too. Reddit's rules come first: a
site `devvit.json` doesn't let the app fetch from is refused whatever `sites` says. Every request the app's server
sends, answered by `sites` or by the site, or refused, is kept with the run it was sent in, and `emu.why` lists it.

## What a page may load and run

Reddit sends a post's page with a policy on what it may load and run, and the emulator sends the same one, so the
browser holds the page to it here as there. Each thing refused is in the browser's console, and once in Activity.

| | Allowed from |
| --- | --- |
| Scripts | Files of the app's own, and WebAssembly. **No script written into the page**: not a `<script>` with code in it, not an `onclick="…"`. **No `eval` or `new Function`.** |
| Styles | The app's own files, styles written into the page, and `fonts.googleapis.com` |
| Fonts | The app's own, `fonts.gstatic.com`, `*.redditmedia.com`, `*.redditstatic.com`, `data:` and `blob:` |
| Images, sound and video | The app's own, `*.redd.it`, `*.redditmedia.com`, `*.redditstatic.com`, `data:` and `blob:` |
| `fetch`, `XMLHttpRequest`, `WebSocket` | The app's own server, and the three hosts images come from. Nowhere else: an API on another site has to be asked through the app's server. |
| Workers | The app's own files, `data:` and `blob:` |
| Frames | The app's own pages and `*.reddit.com` |
| Forms | Sent only to the app's own pages |

Files are served with `X-Content-Type-Options: nosniff`, so a script or a stylesheet has to say that's what it is.

On Reddit's site, the frame a page is shown in may write to the clipboard, use a gamepad, and show
picture-in-picture. It may not go fullscreen, play sound before anything is pressed, or use the camera, the
microphone, the device's place, its sensors, the clipboard to read, a wake lock, the browser's share sheet, payments,
USB or MIDI. The browser refuses those here as it does there. `frameAllow` in the config gives a page some of them, for
a tool that's only there while the app is being worked on.

In Reddit's app the page isn't in a frame, and whether it's given those wasn't tried. The policy on what it loads
and runs is the same everywhere. The emulator keeps to the site's rules, since a page has to work everywhere.

A page being worked on with Vite has scripts that Vite writes into it. The emulator lets those through, marked, and
takes out any script the page's own HTML has written into it, saying so. A script that only holds data
(`type="application/json"`) is left. `pagePolicy: false` in the config has the browser say what it would have blocked
and block nothing, for finding out what a page leans on before fixing it.

## Who the emulator answers

The emulator holds the app's state and maybe real keys from `.env`, so its servers listen on this machine only, and
answer only a request made of it by name (`localhost`, `127.0.0.1` or `[::1]`, with its port) from one of its own
pages or from something that isn't a web page, like `curl` or a test. Anything else gets a 403. The shell only
listens to frames showing the app's own pages.
