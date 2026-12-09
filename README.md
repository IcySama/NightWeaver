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
| `NW_TRUST_PROXY` | `false` | Set to `true` only behind your own HTTPS proxy (e.g. Tailscale Serve) |

## Development

```sh
npm test           # unit and integration tests
npm run typecheck
```

Real third-party character cards for local testing go in `fixtures/private/`. That folder is gitignored and never committed.

## Privacy

Conversations are only visible to their owner in the app; admins cannot read them. Whoever runs the host machine can still read the database file in `NW_DATA_DIR`.

## License

NightWeaver is licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version for others to use over a network, you must make your source code available to them.

Character cards you import belong to their creators. NightWeaver keeps each card's creator attribution and never redistributes cards.
