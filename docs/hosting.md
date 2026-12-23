# Hosting

Lingua Ledger is one Node.js process that serves the site and keeps everything in one SQLite file. Run a single copy of it. Two servers cannot share the file.

## Settings

| Variable | Needed | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | Yes | The address people open, such as `https://ledger.example.com` |
| `DATABASE_PATH` | Yes | Where the SQLite file lives. It must survive a redeploy. The Docker image uses `/data/lingua-ledger.db` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For sign-in | From your own Google Cloud project |
| `PORT` | No | Defaults to `8787`. Railway sets it |
| `HOST` | No | The network address to listen on. Everything by default, or only this computer when `DEV_LOGIN` is on |
| `DEV_LOGIN` | No | Test sign-in. The server will not start with it on a public address |
| `DEV_LOGIN_HOST` | No | One private host where the test sign-in is allowed. Anyone who can reach that host can sign in as anyone |

## Google sign-in

1. In [Google Cloud](https://console.cloud.google.com/auth/overview), create a project and set up the consent screen. The app asks only for `openid`, `email` and `profile`.
2. Create an OAuth client of type **Web application**.
3. Add the redirect URI: your `PUBLIC_URL` followed by `/auth/google/callback`.
4. Put the client ID and secret in the server's settings.

While the consent screen is in testing, only the accounts you list there can sign in.

## Railway

1. Create a service from your fork. `railway.json` selects the Dockerfile and the health check.
2. Attach a volume at `/data`. The deploy fails without one, because the database would be lost on the next release.
3. Generate a domain, then set `PUBLIC_URL` to it along with the two Google values.
4. Keep the service at one replica.

## Docker

```bash
docker build -t lingua-ledger .
docker run -p 8787:8787 -v ledger:/data -e PUBLIC_URL=https://ledger.example.com \
  -e GOOGLE_CLIENT_ID=... -e GOOGLE_CLIENT_SECRET=... lingua-ledger
```

Put it behind something that provides HTTPS. Sign-in cookies are marked secure when `PUBLIC_URL` is HTTPS.

## Backups

This copies the live database safely while the server runs:

```bash
npm run backup -- /data/backup-2026-12-23.db
```

Copy the result somewhere else. To restore, stop the server, delete any `-wal` and `-shm` files beside the database, put the backup at `DATABASE_PATH`, and start it again.

Each person can also download and restore their own data from Settings.
