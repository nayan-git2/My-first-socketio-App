# Sidechat

Sidechat creates invite-link chat rooms. Anyone with a room link can join, so do
not use it for sensitive conversations.

## Run locally

```sh
npm ci
npm start
```

Open `http://localhost:3000`, create a room, and share its URL.

## Deploy on Render

The repository includes a `render.yaml` Blueprint for a free Node web service.
Push the project to GitHub, then in Render choose **New + → Blueprint**, connect
the repository, and deploy. Render will provide an `onrender.com` URL; opening
that URL lets you create and share rooms.

The free service uses local SQLite storage. Render may stop an idle free service,
and its local database is not durable across redeploys or restarts. Room links
are unlisted invite links, not account-protected or end-to-end encrypted rooms.
