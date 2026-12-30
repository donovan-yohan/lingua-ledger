# Classroom and teaching agents

Open **Classroom** on the sign-in screen or from your practice page. Try 一 二 三, or choose **Open file** and select a lesson. **Preview** lets you check any question without saving progress. **Add lesson** keeps a copy for practice.

Use Classroom in a browser if you need to open or save files, print practice grids or record your voice. Recording needs microphone access and a browser that supports it. The Android app keeps its own progress. You can’t move it to a browser.

## Keep your progress

Open an assigned lesson once while online before you take it offline. Choose **Pause lesson** to leave, then **Continue** to pick up the same question. Use the practice timer separately if you want to count the time.

The lesson notebook keeps attempts in this browser, separately for guests, each account, and each edition. Before you clear site data or change devices:

1. Open the notebook beside the lesson and choose **Files**.
2. Pick **Save backup** for the lesson and your progress. **Save lesson** leaves out your attempts.
3. On the other device, choose **Open file** in Classroom, select the backup, then choose **Restore**. It restores a file copy, not a teacher assignment. A backup from Settings does not include classroom progress.

Under **Progress**, check which answers you recalled unaided and where you used hints or tried again. **Save report** downloads a snapshot. For assigned lessons, **Share report** lets agents with report access read that snapshot. Share again to update it. **Unshare** removes the server copy, not copies someone has already saved. To remove a report from another device or an earlier edition, go to **Settings → Teaching agents → Shared reports** and choose **Unshare**.

Voice playback is for comparison. The app does not score pronunciation. Neither voice clips nor handwriting go into reports or backups. For cards with text and stroke models, use **Words** to replay them or print practice grids.

## Write a lesson

Run `npm ci` in this repository with Node.js 22.18 or newer. These commands work without an account:

```sh
node cli/ll.ts catalog
node cli/ll.ts schema
node cli/ll.ts validate examples/verbi.json
node cli/ll.ts render examples/verbi.json
```

Start with [the short Italian lesson](../examples/verbi.json) or run `node cli/ll.ts example` for the Mandarin lesson. Give a new lesson its own `id` and start at `version` 1. Choose the order, prompts, answer keys, hints, feedback, and `reviewDays` in the file. Keep each lesson under 8 MiB. Include the media and credits in the file so it works offline.

`validate` checks the file and its references. `render` prints the OpenUI blocks for each step. Use **Preview** in Classroom to play the audio and try the answers. The [teaching skill](../skills/lingua-ledger-teacher/SKILL.md) and [design skill](../skills/lingua-ledger-design/SKILL.md) include authoring guidance. Run `node cli/ll.ts prompt draft`, `prompt design`, or `prompt review` for the matching instructions.

## Connect a teaching agent

1. Sign in as the learner. In **Settings**, find **Teaching agents** and choose **Manage access**.
2. Name the agent. Every key can read, write, publish, and withdraw lessons for this account. Leave **Manage goals** and **Read shared reports** off unless the teacher needs them. Goal access includes language names and active tags.
3. Choose **Create 90-day key**. Store the key in the agent's secret manager while it is visible. Never put it in chat, command arguments, lesson files, or Git.
4. Give the CLI process `LL_URL` set to your site's HTTPS origin and `LL_TOKEN` from the secret manager. Run `node cli/ll.ts lessons` to check access. Revoke a key in **Manage access** if it is lost or no longer needed.

## Send a draft for review

For a new lesson, use revision zero. For an existing one, read the current revision with `lessons` first. The following example assumes the account has no lesson named `verbi`:

```sh
node cli/ll.ts draft examples/verbi.json --rev 0
node cli/ll.ts get verbi draft
node cli/ll.ts preview verbi
```

Open the preview link signed in as the learner. A new draft replaces the link. A draft does not replace a published edition.

After review, `node cli/ll.ts publish verbi --reviewed --rev 1 --position 2` publishes the first draft if its revision is still 1. Add `--day YYYY-MM-DD` to schedule it for a study day. Without a date it is available now. Use `assign` to change the date or position, `withdraw` to take it off the current shelf, or `discard` to drop a draft. Withdrawal does not erase downloaded copies.

`assign` replaces both settings. Repeat the date or position to keep it. If you omit them, the lesson becomes available now at position 0.

Every edit changes the revision. If a request times out or the revision has changed, read `lessons` and inspect the saved content before retrying. To revise a published lesson, increase its version. Learners keep their earlier progress. Run `node cli/ll.ts help` for all commands, including goals and reports.

`reports [ID]` returns up to 20 of the most recently shared matching reports, newest first, within a 24 MiB data limit. Sharing replaces the previous snapshot for that edition. An older report may still be shared even if it isn’t in the list.

## Recordings

Wei Gao and Vion Nicolas recorded [一](https://commons.wikimedia.org/wiki/File:Zh-y%C4%AB.ogg), [二](https://commons.wikimedia.org/wiki/File:Zh-%C3%A8r.ogg), and [三](https://commons.wikimedia.org/wiki/File:Zh-s%C4%81n.ogg) for the Shtooka Project in 2006. The Mandarin example uses MP3 conversions of those recordings under [CC BY 2.0 France](https://creativecommons.org/licenses/by/2.0/fr/). Keep the credits with the clips.
