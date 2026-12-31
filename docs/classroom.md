# Classroom and teaching agents

Open **Classroom** and choose **Connect an agent** to have a teacher send you lessons. Tell your agent which language you’re learning, what you want to practise and how much text to show. Lessons arrive in Classroom when your teacher publishes them. A scheduled lesson shows its date until it’s time to start.

You can also use **Open file** without signing in. Choose a lesson or backup. **Preview** lets you try any question without saving progress. **Add lesson** keeps a copy on this device.

Use Classroom in a browser if you need to open or save files, print practice grids or record your voice. Recording needs microphone access and a browser that supports it. The Android app keeps its own bookmark. You can’t move it to a browser.

## Keep your progress

Open an assigned lesson once while online before you take it offline. Choose **Pause lesson** to leave, then **Continue** to pick up the same question. When you reach the end, the lesson moves below the queue to **Finished lessons**. Tap its title to open your notebook.

When you have vocabulary to practise, choose **Review due**. It brings together questions you’ve already seen in that language, without moving your place in any lesson. You can stop partway. A miss, hint or skip keeps that skill due. If you switch to the lesson notebook after a hint or miss, your next answer still counts as a retry or a helped answer. Recalling it without help spaces out the next review. Unless your teacher sets different intervals, the gaps are 1, 3, 7, 14 and then 30 days.

When you’re signed in, starting an exercise pauses your other timer. Your daily ledger groups practice by lesson and language under **Classroom**. Reviews count as **Vocabulary** with the **Classroom**, **Review** and **Vocab** tags. If the app can’t match the language, choose one before you start. You can edit entries in Practice as usual.

Time stops when you finish, leave, hide the page or go five minutes without interacting. Returning to the exercise resumes timing unless another task took over. A session belongs to the day it started, with a new day at 4 am. If you save the day or change the entry’s date, language, activity or tags, further practice goes into a separate entry. Previews, the lesson list and notebooks don’t count.

When you’re signed in, teachers with practice history access can see when you studied, how much you did and each attempt, including mistakes, hints, retries and reviews. You don’t need to send anything. Older attempts and offline work sync the next time you open Lingua Ledger online on the device you used. Teachers who could read reports already have this access. You can revoke a key in **Settings → Teaching agents → Manage access**.

Your bookmark and notebook stay on each device, separately for guests, each account and each edition. Only attempts on assignments sync, not attempts on file copies or previews. Before you clear site data or change devices:

1. Open the notebook beside the lesson and choose **Files**.
2. Pick **Save backup** for the lesson and your progress. **Save lesson** leaves out your attempts.
3. On the other device, choose **Open file** in Classroom, select the backup, then choose **Restore**. It restores a file copy, not a teacher assignment. A backup from Settings does not include classroom progress.

Under **Progress**, check which answers you recalled unaided and where you used hints or tried again. **Save report** downloads a copy of this device’s results for you.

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

`validate` checks the file and its references. `render` prints the OpenUI blocks for each step. Use **Preview** in Classroom to play the audio and try the answers. The [teaching skill](../skills/lingua-ledger-teacher/SKILL.md) and [design skill](../skills/lingua-ledger-design/SKILL.md) include authoring guidance. Run `node cli/ll.ts prompt teach`, `prompt draft`, `prompt design`, or `prompt review` for the matching instructions.

### Start with pictures and sound

Run `node cli/ll.ts example immersion > orchard.json`. Open the file in **Preview**. Listen, choose two apples and check the answer. The character appears only after a correct answer. Use the step selector to compare the picture and word buttons with the words alone.

To set the pace in your lesson:

1. Add `"immersion": {}` to the lesson. Omit `prompt`, `retry` and `correct` for icon-only feedback. Set `immersion.labels` in the lesson language to name the controls for screen readers. Add `"controls": "labels"` to a step when you want text on the main buttons. Unnamed controls stay icons with accessible names.
2. Choose what goes on each set of buttons. `Choose.mode` takes `picture`, `picture-word`, `word`, `reading`, `picture-reading`, `word-reading` or `picture-word-reading`. Describe the pictures in `alt`. Set `when` to `heard` to wait for the recording before showing any choices.
3. In a `Word` block, set `reading` to `hidden`, `shown` or `toggle`. Immersion hides the reading by default. If the step has a `Listen` block, the word waits for playback.
4. Use `Hint` for help on request (`asked`) or on the first miss (`missed`). Use `Reveal` for feedback after a correct answer. Both use the same modes as `Choose`. A retry with a hint counts as helped, even after a reload.
5. Check `node cli/ll.ts render orchard.json` for what appears at each point. To practise it, open the file again and choose **Add lesson**.

### Show how parts fit together

Open [the illustrated example](../examples/parts.json) with **Classroom → Open file → Preview**, or save it with `node cli/ll.ts example parts > parts.json`. Tap the mountain in 火山 to highlight 山 and its reading. On the next step, try each tree in 林. Tap the same picture again to see both parts together. In a saved lesson, you can come back to a breakdown you’ve seen under **Words → Parts** in the notebook.

Use the same tools in any language. The lesson supplies the cards, pictures and connections. Classroom doesn’t look them up.

1. Give the whole its own card and picture. Reuse existing cards for the pieces. For new art, run `node cli/ll.ts asset ID FILE MIME --source TEXT --license TEXT` and put the result in `assets`. Reference the `asset` ID and describe the picture in `alt`.
2. Give the whole card a `composition` with a `kind` and 2–6 ordered `parts`. Each part names a `card` and a `mode` from `Choose`. You can add a short `label` to each part and a `meaning` to the composition. Distinguish a sound clue from a meaning or a memory aid.
3. For `kind: "text"`, each part uses its card’s text unless you give it a `form`. The pieces must spell the whole exactly, including spaces. If the sounds line up too, set `readings` to one string per piece. Japanese 火山 can use `["か", "ざん"]` even though 火 and 山 can be read ひ and やま on their own. Leave `readings` out when the pronunciation doesn’t divide neatly.
4. For `kind: "strokes"`, supply the whole card’s stroke model in the usual 0–100 coordinates. Give each part its `strokes` by number, starting at 1. Use each stroke exactly once. The two 木 in 林 can use the same card with different stroke numbers. The same method can show where ㅎ, ㅏ and ㄴ fit in the Korean syllable 한.
5. Put `{"type":"Parts","card":"volcano","mode":"picture-word-reading"}` in the `view` of an `observe` step, replacing `volcano` with your whole card ID. The whole’s mode must include `word`. If there’s a `Listen` block, the breakdown waits for the recording to finish. On a graded question it replaces the response only after success. A tap never submits an answer.

Check the highlights in **Preview**. Reuse a familiar part in another combination, then ask for the new word without showing the parts. `node cli/ll.ts render FILE` lists the visible faces and when they appear, without the embedded files.

## Connect a teaching agent

1. In an empty Classroom, choose **Connect an agent** and sign in. You can also use **Settings → Teaching agents → Manage access**.
2. Name your agent. Only connect an agent you trust to read, edit, publish, schedule and withdraw lessons for this account. It can send lessons to your queue without asking each time. **Manage goals** and **See practice history** are separate choices. Goal access includes language names and active tags. Practice history includes past and future results.
3. Choose **Create 90-day key**. Store the key in the agent's secret manager while it is visible. Never put it in chat, command arguments, lesson files, or Git.
4. Give the CLI process `LL_URL` set to your site's HTTPS origin and `LL_TOKEN` from the secret manager. Run `node cli/ll.ts access` to check permissions and expiry. If an older key says **Publishing is off**, choose **Allow direct publishing** once in **Manage access**. This doesn’t send any drafts or change other permissions. Revoke a key in **Manage access** if it is lost or no longer needed.

If a connected teacher sends you a replacement link, open it on your phone or computer. Sign in with the same learner account. Check the teacher’s name and permissions before choosing **Replace key**. This gives that teacher direct publishing, goal management and access to practice history for 90 days. The old key stops working. If the link expires or the site restarts, a teacher with a working lesson key can send a fresh link. If the key expired or you revoked it, create a new one in **Settings → Teaching agents → Manage access**.

A teacher’s key manager can import `requestReplacement` from `cli/connection.ts` and call it with the site origin, current key and an async function that saves the pending key securely. Keep the current key separate until the replacement works. The function returns the learner’s approval link and expiry only after the save succeeds. It works even before the first draft. The link expires after 24 hours or when the old key expires, whichever comes first.

## Publish and schedule a lesson

For a new lesson, use revision zero. For an existing one, read the current revision with `lessons` first. The following example assumes the account has no lesson named `verbi`:

```sh
node cli/ll.ts draft examples/verbi.json --rev 0
node cli/ll.ts get verbi draft
node cli/ll.ts preview verbi
```

Drafts are the teacher’s workspace. Saving or editing a draft leaves the current edition in place. The draft stays out of the learner’s queue. Its optional preview link only works for that learner’s account and stops working when the draft is replaced, discarded or published.

As the teacher, check the answer key, media, hints and feedback. Compare the saved file with your intended lesson. Use `node cli/ll.ts access` to check `directPublishing` and `node cli/ll.ts lessons` for the current `revision`. The `--reviewed` flag means you checked that revision. There is no student review step.

After review, `node cli/ll.ts publish verbi --reviewed --rev 1 --position 2` publishes the first draft if its revision is still 1. Add `--day YYYY-MM-DD` to schedule it for a study day. Without a date it is available now. Use `assign` to change the date or position, `withdraw` to take it off the current shelf, or `discard` to drop a draft. Withdrawal does not erase downloaded copies.

`assign` replaces both settings. Repeat the date or position to keep it. If you omit them, the lesson becomes available now at position 0.

Every edit changes the revision. For recurring lessons, use a stable ID for each planned lesson. Check the published version, date and position before creating another assignment. If a request times out or the revision has changed, read `lessons` and inspect the saved content before retrying. To revise a published lesson, increase its version. Learners keep their earlier progress. Run `node cli/ll.ts help` for all commands, including goals and reports.

`reports` reads the learner’s synced history. `reports ID` narrows it to one lesson across editions. Each edition includes progress and the ordered attempts, not just the most recent answer. Use each attempt’s `at` (milliseconds since the Unix epoch) for the time and `day` for the learner’s study day. `sharedAt` is the last sync, not the lesson time. If the last result has a `next` value, pass it to `reports --next CURSOR` and continue until there’s no `next`.

Each page holds up to 100 editions or 24 MiB. If one edition needs several pages, each has a `part` with the attempt offset, total and revision. Save the pages in order and run `ll review FIRST --more SECOND` or `ll revise SOURCE FIRST NEW_ID TITLE --more SECOND`. Repeat `--more PAGE` for each further part of that edition. If practice changes while you read, fetch the edition again rather than mixing revisions.

`reports --time` reads the Classroom time recorded in the ledger. Use `seconds` for the credited duration, including learner corrections. `intervals` are the original timed stretches. A vocabulary review can mix lessons, so count its time once per entry, not once per lesson. Older attempts can predate automatic timing. Don’t turn a missing duration into zero or guess it from the gaps between answers.

## Prepare a revision exercise

Use the CLI from version 0.10.0 or later. `node cli/ll.ts reports verbi | node cli/ll.ts review -` counts attempts by study day and ranks up to eight pairs of items and skills per edition. It separates the first miss from later tries and shows which wrong answer the learner chose most often. A spoken attempt can appear on this list even if the learner made no mistakes. You can also pass a saved report file instead of `-`.

For example, to practise questions from edition 1 of `verbi`, work in a private folder with the CLI available as `ll`:

```sh
ll get verbi 1 > source.json
ll reports verbi | ll revise source.json - verbi-review "Ripasso" > review.json
ll validate review.json
ll render review.json
```

`revise` picks up to eight item and skill pairs with a miss, hint or skip and no later unaided success. It keeps the original order and only uses questions the learner reached. It stops if there’s no matching report or nothing to revisit. The new lesson starts at version 1 with its own ID. It contains no attempts or scores. Change the examples to suit the learner, then check and publish the exercise when it’s ready. Neither local command publishes or assigns anything.

## Recordings

Wei Gao and Vion Nicolas recorded [一](https://commons.wikimedia.org/wiki/File:Zh-y%C4%AB.ogg), [二](https://commons.wikimedia.org/wiki/File:Zh-%C3%A8r.ogg), and [三](https://commons.wikimedia.org/wiki/File:Zh-s%C4%81n.ogg) for the Shtooka Project in 2006. The Mandarin example uses MP3 conversions of those recordings under [CC BY 2.0 France](https://creativecommons.org/licenses/by/2.0/fr/). Keep the credits with the clips.
