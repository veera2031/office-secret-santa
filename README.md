# Office Secret Santa

A small full-stack Secret Santa app for an office team. Colleagues do not create accounts and do not use passwords or OTP. They enter their approved name and a private participant code.

## Features

- Organizer adds an even-sized participant list (minimum 2).
- Generates one unique private code per colleague and shows codes only once.
- Participants enter their exact approved name + private code.
- Each participant can add/update a gift wishlist and optional "do not want" notes.
- Organizer starts the draw once after the group is ready.
- A cryptographically shuffled cyclic derangement creates one-to-one assignments: nobody gets themselves and every recipient is assigned exactly once.
- Assignments are stored in SQLite and cannot be regenerated through the app.
- A participant can check their recipient's wishlist again later. If it is not submitted yet, the page says so; it can appear after the recipient updates it.
- Responsive festive frontend.

## Requirements

- Node.js 20+
- npm

## Run locally

```bash
npm install
cp .env.example .env
```

Edit `.env` and set `ADMIN_KEY` to a long random value (at least 20 characters). Keep it private.

```bash
npm start
```

Open http://localhost:3000

## Organizer setup

1. Click **Organizer** on the site.
2. Enter the `ADMIN_KEY` from `.env`.
3. Paste the real team names, one name per line. The group must have an even number of names.
4. Click **Add participants & generate private codes**.
5. Download `secret-santa-private-codes.csv` immediately. Codes are only displayed once and are stored as hashes; they cannot be recovered later.
6. Send each colleague only their own code privately.
7. When everyone is ready, click **Finalize group & start Secret Santa draw**.

The participant list locks when the draw starts. The draw cannot be restarted from the app. After it starts, the organizer can view and download the complete assignment list from the organizer dashboard.

## Participant instructions

1. Open the shared website URL.
2. Enter the approved name exactly and their private code.
3. Add/update their wishlist and optional things-to-avoid.
4. After the organizer starts the draw and the participant saves at least one gift idea, the **Reveal my Secret Santa recipient** button becomes available.
5. The recipient's wishlist appears if submitted. If not, the participant can use **Check wishlist again** later.

## Deploying

Deploy to a Node.js host that supports a persistent disk/volume. SQLite needs persistent storage; do not use an ephemeral filesystem for production. Set `ADMIN_KEY`, `PORT` (if required), and `DATABASE_FILE` in the host's environment. Use HTTPS.

For Render, attach a persistent disk and set `DATABASE_FILE` to a path on that disk (for example `/var/data/secret-santa.sqlite`). Configure the service start command as `npm start`.

## Security notes

- Participant codes are random and stored as SHA-256 hashes. The original codes are only available in the one-time organizer response/download.
- The organizer dashboard is protected by a shared organizer key. Do not share it with participants.
- This is passwordless access, not identity proof. Anyone who obtains another person's private code can impersonate them. Distribute codes privately.
- Back up the SQLite database securely.
- The app does not send email or WhatsApp messages automatically; the organizer distributes codes manually.
- The organizer dashboard can view and download the full giver-to-recipient assignment list after the draw. Keep this list private to avoid spoiling the surprise.


## Organizer group reset

The organizer can use **Delete group & reset for a new draw** before or after the draw. The action requires confirmation and permanently removes all participants, code hashes, wishlists, and assignments, then resets the draw status. The organizer can then add a fresh even-sized group and generate new private participant codes. Download and securely distribute codes immediately; they are shown only once.
