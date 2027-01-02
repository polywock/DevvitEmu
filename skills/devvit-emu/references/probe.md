# Asking Reddit itself

The emulator answers as Reddit does wherever Reddit has been asked. For what it hasn't been, "does Reddit take a GIF
from a `data:` address?", there's `devvit-emu probe`: a throwaway file of calls, run in the emulator and, when told to,
on Reddit, with both answers shown one over the other. It's for finding something out once. For checking an app over
and over, use the emulator and the test platform.

## A probe file

Anywhere in the project, under any name:

```ts
// try-gif.ts
import type { Probe } from "devvit-emu"
import gif from "./cat.gif"

export default {
	permissions: { media: true },
	cases: {
		"a gif, from a data address": ({ media }) => media.upload({ url: gif, type: "gif" }),
		"the same, called an image": ({ media }) => media.upload({ url: gif, type: "image" }),
	},
} satisfies Probe
```

- **A case** is handed everything `@devvit/web/server` has (`reddit`, `redis`, `media`, `context`, `settings`...).
  What it returns is its answer, as JSON, and so is what it throws. It may import the project's own code.
- **`permissions`** go in the `devvit.json` the probe is uploaded with, beside Redis and the Reddit API, which are
  always there. Anything else for that file goes under `devvitJson`. Never edit the generated one. What Reddit has to
  grant an app, blob storage say, is still refused. What Devvit can't read there stops the probe before it's run.
- **To look at what was uploaded**, `fetch` its `mediaUrl`. That takes `permissions: { http: { enable: true, domains: [] } }`:
  an app may fetch from `i.redd.it` without naming it, and a domain that's named is one Reddit is asked to approve.
- **A picture, video or sound that's imported** is a `data:` address holding the whole file.
  If TypeScript says it can't find the module, put `/// <reference types="vite/client" />` at the top of the file. The
  probe runs either way.
- **Cases run in order, one at a time**, so one can leave something in Redis for a later one. Each has 25 seconds,
  since Reddit gives a request 30. `wait(seconds)` waits, and `key` is a Redis key of the case's own.
- **Nobody is signed in.** A case runs as a scheduled job does, so `context.userId` is unset, and what's posted is
  posted by the app.

## Running it

```bash
npx devvit-emu probe try-gif.ts
```

That asks only the emulator, takes a second, and uploads nothing. Do it first, to find the case's own mistakes. Then:

```bash
npx devvit-emu probe try-gif.ts --reddit
```

It says which account, app and subreddit it will use, and asks before it uploads. With no terminal to ask at, it stops
there, and `--yes` goes on. **An agent asks the person whose account it is before adding `--yes`**: the cases post,
comment and upload for real.

It needs three things once:

1. The project's Devvit CLI, logged in: `npx devvit login`.
2. **An app kept for probing**, made at <https://developers.reddit.com/new> with any template. Only its name is used.
   It can't be the project's own, whose playtest it would replace.
3. **A test subreddit** you moderate, under 200 members. If the project's own app is on it, that app is sent triggers
   for whatever the cases make, so a separate one is better.

```bash
# .env
DEVVIT_EMU_PROBE_APP=my-probe
DEVVIT_EMU_PROBE_SUBREDDIT=my_probes
```

`--app` and `--subreddit` say the same for one run. `--timeout <seconds>` waits longer for Reddit.

## Afterwards

- **What the cases made stays** on the subreddit, to be looked at, and so does the probe. The command says how to take
  the probe off.
- **Reddit has bad moments.** An error that talks about its own insides (`grpc invocation failed`, `UNKNOWN`) may be one,
  and not an answer to what was asked. Ask several times in one case, beside something known to work, before believing it.
- **A web address has to serve Reddit's fetcher.** Some sites turn it away, Wikimedia among them, and what's refused then
  is their error page.
- **The two answers differ in ids and times**, always. If they go on differing in anything else, the emulator is wrong
  about Reddit: please [open an issue](https://github.com/polywock/DevvitEmu/issues) with the case and both answers.
- The app it made, and what the playtest said (`playtest.log`), are in `.devvit-emu/probe`, which keeps itself out of
  git and is made again each time.

It can't ask what a page finds in a browser, what somebody signed in would be answered, or what Reddit sends the app
in a trigger. Those take a playtest.
