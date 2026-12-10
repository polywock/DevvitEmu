# A phone with Reddit's app

`tools/android.ts`, run as `npm run android -- <command>`, is an Android emulator with the Play Store and Reddit's app
installed from there, for seeing what Reddit's app on Android does with an app's page: the probe's post for the
`page-android` record, or anything the shell's Android-like Behavior is to be held to. It's this Mac's, and
devvit-emu's maintainers': nothing of it is shipped.

## Once

```bash
npm run android -- setup
```

It does what it can with Google's Android CLI, `android`, which Homebrew's command-line tools put on the PATH, and
says what's missing and stops, one thing at a time:

1. **Google's command-line tools**, from Homebrew: `brew install --cask android-commandlinetools`.
2. **The Android SDK's licence**, which a person reads and accepts: setup prints the `sdkmanager --licenses` to run.
   The Android CLI has no way to, and an agent doesn't accept it for anybody.
3. Then it installs the emulator, adb and the newest Android with the Play Store into `~/Library/Android/sdk`
   (`ANDROID_HOME` moves it), some 4 GB, and makes the phone, `devvit-emu-reddit`, a Pixel 10, with no keyboard of
   its own: with one, Gboard shows a small floating bar in place of its keyboard, and a page is never seen with a
   phone's keyboard up. So what's typed in the phone's window is typed on its own keyboard, and `type` types too.
4. **Signing in**, by a person, in the phone's window: to Google in the Play Store, to install Reddit, and to Reddit,
   as the account that's to look at the app's posts. An agent doesn't type anyone's password. The phone keeps both.
   Both are best spare accounts: an Android phone signed in to Google can be asked to approve that account's
   sign-ins, and an agent presses whatever's on this one, as whoever Reddit has signed in. The Reddit one needs to
   see the posts, so a moderator of the probe's subreddit; a record that needs the app's owner is the exception.

When a newer Android is out, `setup` says so, and `setup --fresh` makes the phone again on it, to be signed in to
again. Reddit's app does things on one Android it doesn't on another, so the phone is kept on the newest.

## Using it

```bash
npm run android -- start
```

```bash
npm run android -- open https://www.reddit.com/r/<subreddit>/comments/<id>/
```

```bash
npm run android -- shot --wait 3
```

- **`start`** waits until the phone has booted, and says if Reddit isn't on it. After a `stop` it takes up where it
  was, in seconds, or afresh with `--cold`. `--headless` runs it with no window, for when nobody's watching; a
  person signing in needs the window. **`stop`** ends it.
- **`open`** opens a link in Reddit's app, as a link tapped on the phone would.
- **`shot`** saves a screenshot, 540 pixels wide, and prints where. Read it to see the screen. `--wait <seconds>`
  waits first, for what a tap set off to settle: the Bash tool doesn't let an agent sleep on its own.
- **`layout`** says what's on the screen, a line to each thing, from the Android CLI's `layout`: where it is, in a
  screenshot's pixels, its kind, its text, what it says to a screen reader (`desc`), its id, and whether it can be
  pressed. `--all` adds what can't be pressed or seen. Cheaper than a screenshot for finding a button, and exact.
  It reaches into an app's page too: Reddit's WebView hands the page to the screen reader's tree, so its buttons and
  text are there, each HTML element's `id` as its id (the probe's RUN TEST is `id=run`).
- **`tap <selector>`** presses what matches, by the Android CLI's `input tap`: `tap 'text=Join'`,
  `tap 'desc=More options'`, `tap 'id=run'`. Text matches case-blind, in part; `/…/` is a regex. It answers in JSON,
  what it pressed or `no_matches`, and more than one match is refused, so say more. What Reddit draws itself often
  has its words only in `desc`: a post in the feed is one `desc` of who posted it, when, its title and its votes.
  `id=expand` matches `expand-entry` too, so `id=/^expand$/` for the one. And it presses what's listed even where
  that's off the screen, answering `success` for a press that landed on nothing: what's to be pressed is scrolled
  into the screen first, which `layout` shows by where it puts it.
- **`tap <x> <y>`** and **`swipe <x1> <y1> <x2> <y2> [ms]`** are in a screenshot's pixels, whatever the phone's own
  are, so where something is in the last screenshot is where to press. A swipe up scrolls down.
- **`type <text>`** types into whatever has focus, and with nothing focused each letter is a key to the app in front,
  which can go anywhere: Reddit took one for its Inbox. So `type <text> --into <selector>`, which types into what
  matches, in place of what it held. Now and then Gboard shows a small floating bar in place of its keyboard, as it
  does for a keyboard plugged in: plain `type` has set it off, which sends keys as a keyboard would, and so has
  something not found yet. `start --cold` puts it back. So where a page is to be seen with the keyboard up, focus the
  field with a tap at its place, and type with `--into` or with Gboard's own keys. **`key back`**, `home`, `enter`, `delete`, `recents`, or any of
  Android's `KEYCODE_` names.

The loop is a screenshot or `layout`, a tap, and a screenshot with a wait. Pressing something in an app's page works
the same as anything else on the screen. The phone is held upright: a screenshot of it turned on its side won't match the taps.

## What it can't do

- **Run the page's scripts, or read what isn't drawn.** `layout` has what the page shows, not its console, its
  network or its variables. Chrome's tools (`chrome://inspect` on the Mac) would, where the app lets them, which a
  release app seldom does: not tried on Reddit's yet. Until then, what a page found out is shown by the page and read
  with `layout`.
- **Be another phone than this Mac's.** The emulator runs Android for the Mac's processor, and its WebView is the one
  the Play Store keeps up to date there. What a real phone's memory or speed would do to a page isn't here.
