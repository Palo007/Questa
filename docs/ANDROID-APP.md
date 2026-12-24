# Android app

The Android app of Questa is a native Kotlin app in its own repo,
[`Palo007/Questa-Android`](https://github.com/Palo007/Questa-Android). It keeps its own data,
its own reminders and its own shortcuts, and shares only the Dropbox folder with this web app.

## What the two share

- `/state.json`, `/events/*.json`, `/attachments/*` and the backups: same format, same merge rules.
  A change here goes into both apps together; golden data in the Android repo is generated from
  `sync.js`.
- The task field `quickLog` (off, +1, -1, both): set in the habit editor here, used by the
  long-press shortcuts there.
- One Dropbox app key. Revoking Questa in Dropbox (Settings, Connected apps) logs both out.

Reminders are not shared out: with the web app open in a browser and the Android app installed,
one reminder can show twice. Turn the notifications off in one of them.

## The old shell app (until 2026-12-24)

Before the native app there was a small shell around this page (a Trusted Web Activity). It wrote
habit taps to `/inbox` and read `/inbox-meta/habits.json` and `/inbox-meta/reminders.json`. The
shell is not installed any more, so the code for it is gone. The folders `/inbox*` that are still
in Dropbox are not read by anything and can be deleted by hand.
