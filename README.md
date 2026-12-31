# Lingua Ledger

Track language practice that happens in pieces. Start listening, pause for lunch, write for five minutes, pick the podcast back up on the way home, then save the day once.

![The practice screen at night](docs/practice.png)

- **One clock, many tasks.** Starting or resuming something pauses whatever was running. Unfinished tasks wait for you.
- **Classroom.** Listen, pick a picture, practise writing or review vocabulary from your lessons. In a supported browser, record and play back your voice. When you’re signed in, practice time goes into your ledger. Teachers with history access see your assigned lesson results and review attempts automatically.
- **Focus.** One task and its time. Escape or **Exit focus** brings everything back, and the clock never notices.
- **Tags.** Mark any task with your own tags, a separate list for each language. Start from kanji, vocab, pitch accent and others, or make one for your textbook.
- **Review day.** Check each task, correct the minutes, add anything you missed, and save it all together.
- **Look back.** Input (listening, watching, reading, playing) and output (writing, speaking) on a calendar, by day, week or month, for one language or all of them.
- **Mini timer.** A small window that floats over your other apps.
- **Notices practice.** On Windows and Android, pick the apps you learn with. It offers to start the timer when you use one, and pauses when you leave. On Windows it also follows what is playing and fills in the title.
- **Works offline.** After the first visit it opens without a connection. Practice time and settings wait on your device and sync when you reconnect.

## Run it

You need Node.js 22.18 or newer.

```bash
npm ci
cp .env.example .env
npm run build
npm start
```

Open <http://localhost:8787>. The example settings turn on a test sign-in that only works on your own computer.

While changing the code, run `npm run dev:server` and `npm run dev` in two terminals and open <http://localhost:5175>.

## Classroom

Open **Classroom** to connect a teaching agent. The agent prepares lessons privately and sends them straight to your queue, now or on a study day it chooses. You can also open a lesson file without an account. Choose **Preview** to try any question or **Add lesson** to keep it on this device.

See [Classroom and teaching agents](docs/classroom.md) for authoring, picture-first exercises, scheduling and practice history. The files in [examples](examples/) are optional references.

## Host your own

One server, one SQLite file. See [hosting](docs/hosting.md) for Railway, any Docker host, Google sign-in and backups. Each installation has its own accounts and data.

## Mac, Windows and Android apps

The [apps](app) are the same site with a floating timer. On Android the timer lives in the notifications. On Windows and Android it also notices the apps you pick. Your list stays on that device, other apps are ignored, and nothing reaches your ledger until you press **Start**.

Each build opens one site and gets its updates from there. To make the Mac and Windows apps on a Mac, install [Rust](https://rustup.rs) with the `aarch64-apple-darwin`, `x86_64-apple-darwin` and `x86_64-pc-windows-msvc` targets, `cargo-xwin`, and Homebrew's `llvm`, `lld` and `nsis`. Then:

```bash
cd app
npm ci
npx tauri signer generate -w ~/ledger.key   # once
LEDGER_URL=https://ledger.example.com TAURI_SIGNING_PRIVATE_KEY=~/ledger.key ./release
```

Keep that key safe and out of the repository. Installed apps accept only updates signed with it. Give each release [its own version](AGENTS.md#releases), then [put the files on your server](docs/hosting.md#apps).

The apps are not signed with an Apple or Microsoft certificate, so both systems warn the first time.

The [Android app](app/android) needs the Android SDK, JDK 17 and Homebrew's `kotlin`:

```bash
keytool -genkeypair -keystore ~/ledger.jks -alias ledger -keyalg RSA -keysize 4096 -validity 20000   # once
LEDGER_URL=https://ledger.example.com ANDROID_KEYSTORE=~/ledger.jks ANDROID_KEYSTORE_PASS=~/ledger.pass ./app/android/build
```

`ledger.pass` is a file holding the keystore's password. Keep both safe too: a phone refuses an update signed with a different key. Android blocks usage access for apps that come from a website, so the app explains how to unlock it in Settings.

## Moving from the first version

Choose **Restore a backup** and pick a file exported from the original app. Your sessions come across with their dates and language splits. The media library, journal, goals and collections have no screen in this version. They stay in the backups you download.

## Contributing

`./scripts/lint`, `./scripts/test`, `./scripts/build` and `./scripts/smoke` run the same checks as CI. `./scripts/practice-day` tries every screen in the Ardia browser, so it runs only on a computer with Ardia open. Start with [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE) © 2026 Donovan Yohan. [Quicksand](https://fontsource.org/fonts/quicksand), [M PLUS Rounded 1c](https://fontsource.org/fonts/m-plus-rounded-1c) and [Chiron GoRound TC](https://fontsource.org/fonts/chiron-goround-tc) are under the SIL Open Font License.

The [Mandarin recordings](docs/classroom.md#recordings) have a separate Creative Commons license.
