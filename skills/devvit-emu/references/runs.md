# Why the app did that

Every time the app's server is asked something is a **run**: a page's request, a trigger, a task coming due, a menu
item, a form, an order, a call from outside. The emulator keeps each with what set it off, what the app said, asked
of Reddit and did in it, and which Redis keys it read and wrote. So when a post is removed or somebody is banned, the question "which
of my handlers did that, and what led to it?" has an answer to print. Reddit has nothing like it, and none of it
reaches the app.

## Asking

```bash
curl -s "http://localhost:5300/__emu/why?about=spambot_42"
```

```
#213 task handleClassificationChanges on r/clientsub → 200, 2 ms
  called Subreddits.AboutWhere where=banned user=spambot_42 subreddit=clientsub show=all
  called Users.UserAbout username=spambot_42
  called Users.Friend type=banned subreddit=clientsub name=spambot_42
  called Moderation.Remove id=t1_emu001 spam=false
  said   Classification Update: 💥 spambot_42 has been banned following classification update.
  did    u/bot-bouncer moderated u/spambot_42: banuser, Banned by /u/bot-bouncer
  queued by #211
  read   ReclassificationQueue, written by #211
  read   global UserStore~s (spambot_42), written by #203

#211 task queueReclassificationChanges on r/clientsub → 200, 0 ms, on its schedule (* * * * *)
  said   Classification Update: Queued 1 user for reclassification.
  read   global RecentChangesStore, written by #203
  wrote  ReclassificationQueue (spambot_42), lastUpdateDateKey

#203 task pendingUserReevaluation on r/BotBouncer → 200, 2 ms
  ...
```

`about` is a name, an id or a Redis key. The answer starts at the last run that did something to it, and goes back
through the runs it came of. `?run=213` starts at that run instead.

| | |
| --- | --- |
| `said` | What the app wrote to the console in that run, which is its own account of what it decided. An app that logs its decisions is the easier to follow, here and on Reddit. |
| `called` | What it asked of the platform through the SDK, in order among what it said, by Devvit's own name for the call and the first few plain values it sent. It's how far the run got: an app that returns early without a word still shows what it looked up first. A call that threw says so, with what it threw, whatever the app made of that. The run that's asked about has every call. The runs behind it have the ones that failed, and a count. Redis isn't among them unless a command failed: its keys are below. |
| `fetched` | What it sent to sites outside Reddit with `fetch`, and what came back, or why it was refused. `answered by sites` where the config's `sites` answered. |
| `did` | What it did that the activity log has: a post, a comment, a message, a toast, and a moderator's action by Reddit's own name for it, `banuser`, `removecomment`, the names the mod log and `onModAction` use. |
| `set off by`, `queued by` | The run this one came of directly: the one that made the post a trigger is about, or queued the job, or a menu item's whose answer showed the form. |
| `read … written by` | A Redis key this run read that another run had written, with the hash fields or set members it named. It's how an app hands work from a trigger to a job, and from one subreddit to another through `redis.global`. |
| `on its schedule` | A cron task ran because its time came. Who set the schedule up is said, and isn't followed. |

The same from code, in a seed, a script or a browser test that started the emulator, and in unit tests:

| | |
| --- | --- |
| `emu.why(of)`, `platform.why(of)` | The text above. `of` is a name, an id or a key, or a run's number. Print it when an assertion fails. |
| `emu.fetched(site?)`, `platform.fetched(site?)` | What the app sent to sites with `fetch`, oldest first, each with the `run` it was sent in. |
| `emu.runs(filter?)`, `platform.runs(filter?)` | The runs as data, oldest first. `filter` is `{ about?, did?, failed?, since?, kind?, name?, subreddit? }`. `did` keeps the runs that did something whose line has it in: `emu.runs({ did: "unbanuser" })`. |
| `GET /__emu/runs?about=&did=&failed=&since=&kind=&name=&of=` | The same over HTTP. `of` is the subreddit. |
| `GET /__emu/run?id=` | One run. |

A run is `{ id, at, took, subreddit, kind, name, cause, cron, status, ok, said, did, calls, fetched, read, wrote }`. `kind` is `request`,
`trigger`, `task`, `menu`, `form`, `validation`, `payment` or `external`, and `name` the trigger's or task's name, or
a request as `POST /api/vote`. `cause` is another run's `id`. `ok` is whether Reddit would have taken the answer.
`said` is `{ level, text }` for each console line, and `did` the lines of what it did. `calls` is `{ call, with, times, failed, after }`: `call` as
`Moderation.Remove`, `with` as `id=t3_abc spam=false`, `times` how often running it was made the same, `failed` what
it threw, and `after` how many console lines came before it. `fetched` is what it sent to sites with `fetch`, as
`emu.fetched()` gives it. `read` is `{ scope, key, parts, by }` and `wrote`
`{ scope, key, parts }`: `scope` is the subreddit's name or `"global"`, `parts` the first few fields or members
named, and `by` the runs that had last written what was read.

```ts
// The ban came of the job, and the job of the moderator's report.
const ban = emu.runs({ did: "banuser" }).at(-1)
expect(ban.name).toBe("handleClassificationChanges")
expect(emu.why(ban.id)).toContain("form clientSubReportUser")
```

A test that holds an app to the path it took is tied to how the app is built. It's worth it where the path is the
point, a job that must not run twice say, and otherwise the outcome is the better thing to check and `why` the
better thing to print.

When a trigger or a task fails, the line in the terminal ends with the runs behind it.

## What it can and can't say

- **The Redis link is a likelihood.** The run read the key, and nothing says what it made of it. A run that reads
  its settings and three locks before it bans somebody lists whoever wrote each. A run that only read what an
  earlier run of the same handler wrote, a lock or a "ran recently" key, isn't followed.
- **A read of a whole hash or sorted set** (`hGetAll`, `zRange`) is traced to the runs that last wrote any of it,
  a few of them. A read of one field or member is traced to whoever wrote that one.
- **What a seed wrote has no run.** A key set in `beforeInstall` or from the shell's Redis panel is read with
  nobody behind it. So is anything changed by `emu.as(...).run(...)`, which is the seed's own code.
- **A call is named as Devvit names it**, the service and its method, which isn't the SDK's name for it:
  `reddit.banUser` is `Users.Friend type=banned`, and `reddit.getPostById` is `LinksAndComments.Info`.
- **A form comes of its menu item when the shell sends it.** Sent by hand to `/__emu/act`, it says so with `from`,
  the `run` the menu item's answer came with.
- **A chain stops at a page.** A realtime message that has a page ask its server again starts a new chain: nothing
  ties the request to the message.
- **`about` matches text**: a run's name, what it said and did, what it sent to sites, and its keys with their
  fields and members. A user
  the app only ever names by id is found by the id.
- **Console lines are a run's only while the app's code keeps Node's async context**, which `await`, promises and
  timers do. A callback an event emitter calls later doesn't, here or in Devvit's own `context`.
- **A thousand runs are kept**, and two thousand lines of the log. The runs nothing came of go first. A page's
  request that changed nothing, said nothing and was refused nothing isn't kept at all, since a page may ask every second. Start over
  empties them.
- **In unit tests a run is a trigger or a task sent to `server`.** What a test calls itself, in `run`, is the
  test's and isn't one.
