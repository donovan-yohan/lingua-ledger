# Hosting

Lingua Ledger is one Node.js process that serves the site and keeps everything in one SQLite file. Run a single copy of it. Two servers cannot share the file.

## Settings

| Variable | Needed | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | Yes | The address people open, such as `https://ledger.example.com` |
| `DATABASE_PATH` | Yes | Where the SQLite file lives. It must survive a redeploy. The Docker image uses `/data/lingua-ledger.db` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For sign-in | From your own Google Cloud project |
| `ALLOWED_EMAILS` | No | The only Google accounts let in, separated by commas. Without it, anyone with a Google account can sign in |
| `DOWNLOADS_PATH` | No | The folder with the Mac and Windows apps. Defaults to `downloads` beside the database |
| `PORT` | No | Defaults to `8787`. Railway sets it |
| `HOST` | No | The network address to listen on. Everything by default, or only this computer when `DEV_LOGIN` is on |
| `DEV_LOGIN` | No | Test sign-in. The server will not start with it on a public address |
| `DEV_LOGIN_HOST` | No | One private host where the test sign-in is allowed. Anyone who can reach that host can sign in as anyone |

## Google sign-in

1. In [Google Cloud](https://console.cloud.google.com/auth/overview), create a project and set up the consent screen. The app asks only for `openid`, `email` and `profile`.
2. Create an OAuth client of type **Web application**.
3. Add the redirect URI: your `PUBLIC_URL` followed by `/auth/google/callback`.
4. Put the client ID and secret in the server's settings.

To limit who can sign in, set `ALLOWED_EMAILS`. Google's test-user list will not do it: [Google skips that list](https://support.google.com/cloud/answer/15549945) for apps that ask only for these three scopes. Taking someone off `ALLOWED_EMAILS` shuts them out at the next deploy and keeps their data.

## Railway

You need the [Railway CLI](https://docs.railway.com/cli). `.railway/railway.ts` describes the service: the Dockerfile, the health check, one replica, and a volume at `/data`. It also asks for daily and weekly backups, which Railway limits to Pro workspaces. On any other plan, check the volume's Backups tab and make your own copies.

1. Run `npm ci`, then `railway init -n lingua-ledger`.
2. Run `railway config plan` to see what will be created, and `railway config apply` to create it.
3. Run `railway domain -s lingua-ledger`. Set `PUBLIC_URL` to that address, along with the two Google values and `ALLOWED_EMAILS`.
4. Run `railway up -s lingua-ledger` to deploy.

Do not add a second replica. Two servers cannot share one SQLite file. Without the volume, every release would erase the database.

## Docker

```bash
docker build -t lingua-ledger .
docker run -p 8787:8787 -v ledger:/data -e PUBLIC_URL=https://ledger.example.com \
  -e GOOGLE_CLIENT_ID=... -e GOOGLE_CLIENT_SECRET=... lingua-ledger
```

Put it behind something that provides HTTPS. Sign-in cookies are marked secure when `PUBLIC_URL` is HTTPS.

## Apps

Put the files from `app/release-files`, and `Lingua-Ledger.apk` and `android.json` from `app/android/out`, in a `downloads` folder beside the database, or set `DOWNLOADS_PATH`. The site then offers them at `/download`, and installed apps find the update there within six hours. Copy `latest.json` and `android.json` last, because they announce the update. New files replace the old ones.

Most changes need no new app. The apps show the site, so they change when it does.

## Backups

This copies the live database safely while the server runs:

```bash
npm run backup -- /data/backup-2026-12-23.db
```

Copy the result somewhere else. The server also keeps a copy beside the database, such as `ledger.db.v1`, before an update changes how data is stored. To restore, stop the server, delete any `-wal` and `-shm` files beside the database, put the backup at `DATABASE_PATH`, and start it again.

Each person can download and restore practice time and settings from Settings. This file excludes teaching keys, assignments, drafts and shared reports. The server database contains those records, so protect its backups. Lesson progress stays in the browser. Use [Classroom backups](classroom.md#keep-your-progress) to move it.
