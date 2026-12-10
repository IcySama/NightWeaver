# NightWeaver

A private, self-hosted AI roleplay app. It runs on your own machine, uses [LM Studio](https://lmstudio.ai) for every reply, and works in desktop and phone browsers on your home network.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design and roadmap.

## Requirements

- Node.js 24 or newer
- LM Studio with its local server running (default `http://127.0.0.1:1234`)

## Getting started

```sh
npm install
npm run dev
```

- Open http://localhost:5173 on this computer, or the `Network` address Vite prints on your phone (same Wi-Fi).
- On first start, the server prints a **setup code** in the terminal. Enter it in the app to create your admin account. Until then, nobody else on the network can claim the admin account.
- Invite other people from **You → Invites**.
- Run the server from the **Admin** tab: see who has an account, change what each person may do, send a message to everyone, and read a log of admin actions.

### Production-style run

```sh
npm run build   # builds the web app into apps/web/dist
npm start       # one process serves the app and the API on port 8420
```

## Configuration

Set these as environment variables or in a `.env` file at the repo root (see `.env.example`).

| Variable | Default | Meaning |
|---|---|---|
| `NW_PORT` | `8420` | Server port |
| `NW_HOST` | `0.0.0.0` | Listen address. `0.0.0.0` means reachable from your LAN |
| `NW_DATA_DIR` | `./data` | Database and uploaded files |
| `NW_LMSTUDIO_URL` | `http://127.0.0.1:1234` | LM Studio server. Keep it on localhost |
| `NW_TRUST_PROXY` | `false` | Set to `true` only behind your own HTTPS proxy (e.g. Tailscale Serve). Forwarded headers are only believed from this machine |
| `NW_PUBLIC_URL` | — | The HTTPS address of your proxy, e.g. `https://your-pc.your-tailnet.ts.net` |
| `NW_BACKUP_KEEP` | `7` | Daily database backups to keep in `NW_DATA_DIR/backups`. `0` turns them off |

## Phone app and access away from home (HTTPS with Tailscale)

On plain `http://` over Wi-Fi NightWeaver works in the browser, but phones only allow installing it as an app (and using offline start-up) over HTTPS. [Tailscale](https://tailscale.com) gives you a real certificate and private, encrypted access from anywhere. Nothing is exposed to the internet and no ports are opened on your router.

1. Install Tailscale on the computer running NightWeaver and on your phone, and sign in to the same account on both.
2. In the Tailscale admin console, under **DNS**, turn on **MagicDNS** and **HTTPS certificates**.
3. Run NightWeaver for real (`npm run build`, then `npm start`) with these settings in `.env`:

   ```sh
   NW_HOST=127.0.0.1            # only the proxy can reach it; drop this to keep plain LAN access too
   NW_TRUST_PROXY=true
   NW_PUBLIC_URL=https://your-pc.your-tailnet.ts.net
   ```

4. Start the proxy: `tailscale serve --bg 8420`. It prints your address, `https://<computer>.<tailnet>.ts.net`.
5. On your phone, open that address:
   - **iPhone (Safari):** tap Share, then **Add to Home Screen**.
   - **Android (Chrome):** tap **Install** under **You → App**, or use the browser menu.

The installed app opens full screen and starts even when the server is off, then shows a "Can't reach NightWeaver" screen that retries by itself. Only the app's own files are cached on the phone. Chats and characters are never stored there. When you update NightWeaver, the app offers an **Update** button.

`tailscale serve reset` turns the proxy off again. Never use `tailscale funnel` for NightWeaver: it would publish the app to the whole internet.

## Development

```sh
npm test           # unit and integration tests
npm run typecheck
```

Real third-party character cards for local testing go in `fixtures/private/`. That folder is gitignored and never committed.

## Backups and export

- **Automatic backups:** once a day the server saves a snapshot of the database to `NW_DATA_DIR/backups` and keeps the last 7. The admin can see them and start one under **Admin → Overview**. They can't be downloaded in the app because they contain everyone's chats.
- **Your own data:** everyone can download a ZIP of their characters, chats and memories under **You → Your data**. Single chats export from the chat screen (Markdown or SillyTavern), and your own characters export as card files from their page.

**Restoring a backup:**

1. Stop NightWeaver.
2. In `NW_DATA_DIR`, move `nightweaver.db`, `nightweaver.db-wal` and `nightweaver.db-shm` somewhere safe.
3. Copy the backup you want to `NW_DATA_DIR/nightweaver.db`.
4. Start NightWeaver.

Portraits live in `NW_DATA_DIR/assets`, which is only ever added to, so any backup works with the current folder. For protection against a failed disk, include the whole `NW_DATA_DIR` in your computer's own backups (for example Time Machine).

## Admin tools

The **Admin** tab, visible only to admins, has four sections:

- **Overview:** number of accounts, characters and chats, whether LM Studio is reachable, disk usage, and backups.
- **Users:** everyone with an account, with their character and chat *counts*. Per person you can turn rights on or off (admin, import characters, share with everyone, invite people), create a one-time password reset link (valid 24 hours), sign them out on all devices, disable the account, or delete it.
- **Announce:** a message that appears as a banner for everyone until they close it, optionally expiring.
- **Log:** who changed what, for example rights, resets, deletions and invites.

New accounts may import characters but not share them or invite others until an admin allows it.

## Privacy

Conversations are only visible to their owner in the app; admins cannot read them. Whoever runs the host machine can still read the database file in `NW_DATA_DIR`.

## License

NightWeaver is licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version for others to use over a network, you must make your source code available to them.

Character cards you import belong to their creators. NightWeaver keeps each card's creator attribution and never redistributes cards.
