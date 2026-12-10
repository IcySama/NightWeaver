# NightWeaver Architecture

Status: approved direction, 2026-12-09. Living document — update when decisions change.

## Product decisions

| Topic | Decision |
|---|---|
| Users | Single user at first; multi-user design kept (accounts, invites, friends) so others can join later. |
| Admin privacy | Admins cannot read other users' chats inside the app. The host operator can still read the SQLite file; the app says so plainly. |
| Remote access | Future goal. Security is built for it from Phase 0. Never expose via router port-forwarding. |
| HTTPS | Phases 0–5: plain HTTP on LAN. Phase 6: **Tailscale Serve** (real certificates, works on phones without installing a CA, gives remote access over an encrypted private network). Fallback for strictly offline setups: Caddy with its internal CA. The app runs behind a reverse proxy and switches to `Secure` cookies when served over HTTPS. |
| LLM provider | LM Studio only, bound to localhost. NightWeaver is its only client. |

## System shape

```
Phones / desktops (browser or PWA)
        │  HTTP(S): REST + Server-Sent Events
        ▼
NightWeaver server (Node, one process)
  ├─ auth & access control → API routes
  ├─ prompt builder (card, persona, lore, memory, history → messages)
  ├─ generation scheduler (priority queue, fairness, cancellation)
  ├─ background workers (summaries, memory extraction, embeddings)
  ├─ SQLite (WAL) + FTS5 + sqlite-vec
  └─ asset store on disk (content-addressed originals + WebP thumbnails)
        │  localhost only
        ▼
LM Studio — /v1 (OpenAI-compatible) for inference & embeddings,
            /api/v1 (native) for model metadata only
```

- Generations run on the server, detached from the HTTP connection. Tokens are flushed to the DB every ~400 ms; clients reattach via SSE after a phone sleeps.
- The prompt builder is a pure package with snapshot tests.

## Stack

TypeScript everywhere · npm workspaces · Hono on Node + Zod · React + Vite SPA · TanStack Router/Query · Zustand (UI state only) · Tailwind v4 + Radix primitives + Motion · SQLite via Drizzle · sharp · argon2id + server-side sessions · Vitest, a fake LM Studio server, Playwright.

```
apps/server     API, scheduler, workers, static hosting of the built web app
apps/web        SPA / PWA
packages/shared Zod schemas and API types
packages/cards  character card parsing & export (V1/V2/V3, PNG, JSON, later CHARX)
packages/prompt prompt assembly & token budgeting
```

## Security baseline (from Phase 0, because remote access is planned)

- Invite-only registration; first-run admin setup; argon2id; httpOnly `SameSite=Lax` session cookies, revocable server-side.
- Origin check on state-changing requests (CSRF); rate limiting on auth endpoints; security headers including a strict CSP.
- Ownership enforced in the data-access layer, with integration tests that try cross-user reads. No admin route exposes chat content.
- Uploaded cards are untrusted: size and decompression limits, strict parsing, sanitized Markdown only (no raw HTML from cards).
- LM Studio never reachable from the network.
- First-run admin setup requires a one-time code printed in the server console, so nobody else on the LAN can claim the admin account first.
- Session tokens and invite codes are stored only as SHA-256 hashes. Login takes the same time for unknown users. Failed logins lock a username for 15 minutes after 5 attempts, and each IP gets 30 auth attempts per 15 minutes.

## Admin tools (2026-12-09)

- **Rights:** `users.permissions` (JSON) holds `importCharacters`, `shareWithEveryone`, `createInvites`. New members get import only; admins implicitly have all. Routes check them with `requirePermission`. Members with `createInvites` see and revoke only their own invites.
- **Accounts:** admins can change role and rights, disable (`users.disabled_at`; sessions are deleted, running generations cancelled, login answers `ACCOUNT_DISABLED` only after a correct password), sign out everywhere, delete (shared characters move to the acting admin so others' chats keep working), and create one-time password reset links (`password_resets`, SHA-256 hash only, 24 h). Admins can't do any of this to themselves.
- **Announcements:** `announcements` + `announcement_dismissals`; banner for everyone until dismissed or expired.
- **Audit log:** `audit_log` records admin actions and invites with actor/target names kept after deletion. It never holds chat content.
- **Overview:** counts, LM Studio status and generation stats, disk usage and last backup. The user list shows only counts of characters, chats and messages, never content.

## Data model (conceptual)

- **Identity/social:** `users`, `sessions`, `invites`, `friendships`, `password_resets`.
- **Administration:** `announcements`, `announcement_dismissals`, `audit_log`.
- **Characters:** `characters` (normalized fields, owner, visibility, source/creator attribution, `raw_card_json` for lossless export), `character_assets`, `tags`, `character_tags`, `character_shares`, `swipes`, `bookmarks`.
- **Roleplay:** `personas`, `lorebooks`, `lorebook_entries`, `chats` (`head_message_id`, settings), `messages` as a tree (`parent_id`, `active_child_id`; regenerations and edits are siblings), `generation_jobs`.
- **Memory:** `chat_summaries`, `memories` (with embedding and importance), `relationships`.
- **Config:** `model_profiles`, `app_settings`.

## Memory layers (added in order)

1. Recent messages verbatim. 2. Keyword lorebook entries (SillyTavern semantics). 3. Rolling summaries. 4. Extracted facts with embeddings (nomic via LM Studio). 5. Relationship state. Each layer has its own token budget.

## LM Studio spike results (2026-12-09)

Host model: `google/gemma-4-26b-a4b` (MLX 4-bit, max context 262k). Embeddings: `text-embedding-nomic-embed-text-v1.5` (2k context).

| Test | Result | Consequence |
|---|---|---|
| Cold request | ~43 s (just-in-time model load) | UI shows "waking the model"; server can preload on startup; long first-token timeout. |
| Default request | Reasoning is **on** by default; 197 of 199 tokens were reasoning, so no visible reply | Model profiles expose reasoning; default `reasoning_effort: "none"` for roleplay. If enabled, reasoning is stored separately and shown collapsed. |
| 1 stream | ~46 tok/s, first token ~0.3–0.4 s | Fast enough for comfortable streaming. |
| 2 parallel | ~34 tok/s each | Default concurrency **2**: one chat reply + one background job. |
| 4 parallel | ~24 tok/s each (aggregate ~96) | Configurable for when more users join. |
| Abort mid-stream | Stops cleanly; next request works immediately | Cancel / stop button maps directly to aborting the upstream request. |
| JIT-loaded context | A just-in-time load gets only **8192** tokens of context (parallel 4, TTL 1 h), even though the model supports 262k | The prompt builder budgets against the loaded instance's real context (native `/api/v1/models`). Choosing a larger context at load time is planned for Phase 2. |

## Character card findings (real Character Tavern files, 2026-12-09)

Real cards live in `fixtures/private/` (gitignored — third-party content is never committed). Synthetic fixtures in `packages/cards/test` reproduce their quirks.

- V3 PNGs store V3 JSON under **both** `chara` and `ccv3` (the spec expects V2 in `chara`). The importer prefers `ccv3` and falls back to `chara`.
- `personality`, `scenario` and `mes_example` are usually empty; everything lives in `description`. The prompt builder must not depend on those fields.
- No card has a source URL; only `creator` is present. The import screen will offer an optional "source link" field, stored as attribution.
- `creation_date` is in milliseconds, not seconds as the spec says. Dates are parsed leniently.
- People sometimes download the portrait instead of the card. That gives a clear `NO_CARD_DATA` message. Later, offering "create a character from this image" would help.
- Export writes both `chara` and `ccv3` chunks, as SillyTavern does, and merges over the original raw JSON so unknown fields survive.

## Online card catalogs (checked 2026-12-09)

Catalog integration is only built where the site officially permits it.

| Site | Status | Why |
|---|---|---|
| Character Tavern | Files only | ToS §4–5: "No bots", automated access prohibited without permission. No public API. |
| Pygmalion | Files only | ToS §3, §7: no automated access, scrapers or systematic retrieval without written permission. |
| Chub | Files only (for now) | No documented public card API found; ToS could not be verified. Revisit if they publish one. |
| CharaVault | Not used | Archive of re-hosted cards; robots.txt disallows `/api/` and `/cards/`. |
| **RisuRealm** | **Integrated** | ToS Art. 8 allows access through its documented API. Docs recommend calling it from the browser with `cors=true`, so the user's browser downloads the card (`GET /api/v1/download/:format/:id`) and uploads it to NightWeaver; the server never contacts RisuRealm. No documented search endpoint, so browsing happens on RisuRealm itself (link out, paste the character link back). Many cards are CHARX-only, hence CHARX support. |

## Roadmap

0. Foundation — monorepo, server skeleton, migrations, auth & invites, security baseline, design tokens, app shell. **Done (2026-12-09).**
1. Core slice — LM Studio integration, card import, library, streaming persisted chat. **Milestone:** import a Character Tavern card on the phone and chat, surviving screen lock. **Done (2026-12-09).** Generation runs on the server independently of the HTTP request (queue, periodic flush to SQLite, SSE with snapshot-on-reconnect), so locking the phone or closing the tab never loses a reply.
2. Roleplay depth — regenerate/alternatives, edit, branching, personas, alternate greetings, macros, example dialogue, presets, token budgeting. **In progress:** versions, editing, branching and swipeable greetings are done (plus character moods); personas, load-time context size and presets remain.
3. Discovery — swipe deck, bookmarks, profiles, filters, search. **Done (2026-12-09):** deck of unswiped characters (unchatted first, daily-stable shuffle), save/pass/undo, tag and text filters shared by deck and library. The admin can share characters with everyone (per character, or by default at import); they appear in every user's deck, others can save and chat with them, and only the owner can delete or unshare them. Unsharing keeps existing chats working. Everything reads through one visibility rule (`visibleTo`), so friends-only sharing joins in Phase 4 without changes here. Online import from RisuRealm (see below).
4. Social — friends, visibility, shared library, friends feed.
5. Memory — lorebooks, summaries, vector memories, relationships. **In progress:** lorebooks and rolling summaries are done. Card lorebooks activate with SillyTavern semantics (whole-word and /regex/ keys, selective secondary keys, constant entries, scan depth 4) within 25% of the prompt budget. When a chat passes 60% of the loaded context, older messages are folded into a "story so far" summary in the background, keeping the newest 35% verbatim. Summaries are tied to the message they cover up to, so they only apply on branches that contain it, and editing a covered message forgets them. A Memory panel in the chat shows context use, lets the user read, edit, re-run or forget the summary, and lists the lorebook entries in play. Extracted facts with embeddings and relationship state remain.
6. Polish — PWA + Tailscale HTTPS, offline shell, backups/export, performance, accessibility, CHARX. **Done:** installable app (manifest, icons, service worker that caches only the app shell and never `/api/`, update prompt, offline screen) and Tailscale Serve setup are done. Proxy headers are only trusted from loopback, and `NW_PUBLIC_URL` marks the HTTPS address for `Secure` cookies. Checked with Tailscale 1.106 (2026-12-09): Serve connects from 127.0.0.1, keeps the original `Host`, and sends `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto: https` plus `Tailscale-User-*` identity headers (not used; NightWeaver keeps its own accounts). CHARX import landed in Phase 3. Backups and export are done: daily SQLite online-backup snapshots in `NW_DATA_DIR/backups` (keep 7; admin can trigger and list but never download, since they hold everyone's chats), per-user ZIP export (cards, chats as Markdown and SillyTavern JSONL with swipes, full JSON with every branch and summary), per-chat export and owner-only card export (PNG with `chara` + `ccv3`, or V3 JSON without a portrait). Performance and accessibility are done: pages load on demand, libraries sit in long-cached chunks (react, tanstack, motion), zod only loads with forms (`@nightweaver/shared` is side-effect-free and its plain helpers live apart from the schemas), and static files are gzip/brotli-compressed (startup JS 205 → ~174 kB gzipped, about 70 kB less over the wire with compression on top). Accessibility: secondary text meets WCAG AA contrast, JS animations follow reduce-motion, dialogs trap and restore focus and are named by their title, reply status is a live region, and Discover shortcuts no longer fire on focused controls. **Phase 6 done (2026-12-09).**
