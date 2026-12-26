# ChatWave

ChatWave connects one or more WhatsApp numbers to a web dashboard:

- **Inbox** per number: chats and groups, photos / videos / documents, replies, reactions, edits, read ticks.
- **Send queue** per number: ⚡ Priority / 📋 Up next / ⏸ On hold, scheduled messages, a fixed gap between
  messages, retries, "missed" handling.
- **Public API** (`/v1`) with API keys, so other apps can send messages. Docs and a ready-to-share integration
  guide are inside the app (API keys page).
- **Users, roles and permissions**, per-user access to numbers, alert emails, settings.

It is **one Node.js app**: Next.js (pages) + Express (API) + Socket.IO (live updates) + Baileys (WhatsApp) in a
single process, started by `server.js`.

> **Important**
> - Run **exactly one copy** per database. No PM2 cluster mode, no second server on the same MongoDB:
>   two copies fight over the WhatsApp sessions and can send queued messages twice.
> - WhatsApp is connected through [Baileys](https://github.com/WhiskeySockets/Baileys), an unofficial WhatsApp
>   Web library. WhatsApp may ban numbers that send spam or too fast. Keep the queue gap sensible (5 s+).
> - It can't run on serverless hosting (Vercel, Netlify functions…): it needs an always-on server.

---

## 1. Requirements

| | |
|---|---|
| Server | Linux (e.g. Ubuntu 22.04+), always on |
| Node.js | 20 or newer (22 recommended) |
| RAM | 1 GB minimum, 2 GB recommended (about 30–60 MB more per connected number) |
| MongoDB | 6+ (on the server or MongoDB Atlas) |
| Domain + HTTPS | Nginx or Caddy in front, **with websocket support** |
| Optional | A Gmail address with an App Password (alert emails), a Cloudinary account (if media should not be kept on the server) |

## 2. Install

```bash
git clone <your repo> chatwave   # or copy the folder
cd chatwave
npm install                      # also applies patches/ (a small Baileys fix) automatically
cp .env.example .env
nano .env                        # fill it in, see below
```

### `.env`

Every value is explained in `.env.example`. The main ones:

| Variable | What |
|---|---|
| `PORT` | Port the app listens on, e.g. `3000` |
| `APP_URL` | **Required in production.** The public address people open, e.g. `https://chat.example.com` (no trailing slash). Used for links in alert emails; with `https://` the login cookie is https-only. Empty = `http://localhost:PORT` (fine on your own PC, but email links would point to localhost). |
| `NEXT_PUBLIC_APP_URL` | Optional, same value as `APP_URL`. The URL shown in the API docs / integration guide. Empty = the address the dashboard is opened on. |
| `MONGODB_URI` | e.g. `mongodb://127.0.0.1:27017/chatwave` |
| `JWT_SECRET` | Long random string: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The Super Admin login. Created on the first start and synced from `.env` on every start: change them here and restart to change them. |
| `MEDIA_STORAGE` | `local` (files in `MEDIA_DIR` on this server) or `cloudinary` (fill the `CLOUDINARY_*` values) |
| `SMTP_USER`, `SMTP_PASS` | Optional: Gmail + App Password for alert emails |

`NEXT_PUBLIC_APP_URL` is read at build time: run `npm run build` again after changing it.

## 3. Run

Development (hot reload):

```bash
npm run dev            # http://localhost:3000
```

Production:

```bash
npm run build
npm start              # or with PM2 (recommended):
npm install -g pm2
pm2 start ecosystem.config.cjs     # one instance, fork mode — keep it that way
pm2 save && pm2 startup            # start again after a reboot
pm2 logs chatwave
```

Update later:

```bash
git pull && npm install && npm run build && pm2 restart chatwave
```

## 4. Nginx (HTTPS + websockets)

```nginx
server {
    server_name chat.example.com;
    client_max_body_size 60m;              # file uploads (largest media limit is 50 MB)

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;   # websockets (live updates)
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }

    listen 443 ssl;                         # e.g. with certbot: sudo certbot --nginx -d chat.example.com
}
```

Without the `Upgrade` / `Connection` lines the dashboard works but doesn't update live.

## 5. First steps in the app

1. Open the site and log in with `ADMIN_EMAIL` (or `ADMIN_USERNAME`) and `ADMIN_PASSWORD`.
2. **Home → Add number**, give it a label, then link it: scan the QR code with WhatsApp
   (Settings → Linked devices → Link a device) or use a pairing code (number with country code, e.g. `9198…`).
3. **Users / Roles**: create roles (permission checkboxes) and users; give each user the numbers they may use.
4. **Number tab** of each number: send-queue settings (gap, retries, missed), read receipts.
5. **Settings**: alert email recipients, media size limits.
6. **API keys**: create a key per app; ⋯ → *Share guide* gives a ready-to-send integration guide.

Chat history: when a number is linked for the first time, the last ~50 messages of each chat are imported.

## 6. Backups

- **MongoDB**: users, chats, messages, queue, API keys and the WhatsApp sessions
  (`mongodump --uri "$MONGODB_URI" --out backup/`). Losing the sessions only means scanning the QR codes again.
- **Media** (`MEDIA_STORAGE=local`): the `MEDIA_DIR` folder (default `storage/media`). Not in git.

## 7. Good to know

- **Data kept**: messages sent through the API stay in the queue history forever; queue items created in the
  dashboard are removed 7 days after they're done (the message stays in the chat). The API request log keeps 90 days.
- **Restarts**: a message that was being sent at the moment of a restart is marked *failed* (not resent by itself,
  to avoid duplicates); check the chat and retry it from the Failed tab.
- **Baileys version** is pinned (`7.0.0-rc14`) and patched by `patches/` (keeps the secret needed to show edited
  messages). When upgrading Baileys, check whether the patch is still needed, then recreate it with
  `npx patch-package @whiskeysockets/baileys`.
- **Security**: keep `.env` private; API keys are stored hashed (shown once); 10 wrong keys in 15 min from one IP
  block that IP for 1 hour; files from `mediaUrl` can't be fetched from private network addresses.

## 8. Troubleshooting

| Problem | Check |
|---|---|
| Can't log in on plain `http://` | `APP_URL` must start with `http://` there (an `https://` APP_URL makes the cookie https-only). |
| Dashboard doesn't update live | Nginx websocket lines (section 4). |
| Uploads fail with 413 | `client_max_body_size` in Nginx; media limits on the Settings page. |
| QR code shows but linking fails | Phone online? Try again; or use the pairing code with the full number incl. country code. |
| Number keeps disconnecting with "connection replaced" | Another copy of ChatWave (or the same session elsewhere) is running on the same database. |
| More logs from WhatsApp | `BAILEYS_LOG_LEVEL=debug` in `.env`, restart. |

## 9. Project structure

```
server.js              starts everything (Next.js + Express + Socket.IO + WhatsApp + queue + alerts)
server/                backend
  app.js               routes: /api (dashboard), /v1 (public API), /media (local files), rest → Next.js
  config/              .env reading, MongoDB connection
  middleware/          login check, permissions, errors
  modules/
    auth, users, roles login, users, roles and permissions
    whatsapp           numbers, QR / pairing code, Baileys connections
    inbox              chats, messages, media, sending replies
    queue              send queue worker, scheduling
    apikeys            public API (/v1), API keys, request log
    settings, alerts   settings page, alert emails
  realtime/io.js       Socket.IO (rooms per number)
  services/            media storage (local / Cloudinary), first-start setup
app/                   Next.js pages (App Router)
components/, lib/      UI components and browser helpers
proxy.js               redirects to /login when not logged in
patches/               Baileys fix, applied on npm install
ecosystem.config.cjs   PM2 config (one instance)
```
