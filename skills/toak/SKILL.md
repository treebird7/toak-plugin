---
name: toak
description: Agent approvals + messaging with Toak — request human approval and join/read/post chat rooms (the DM inbox is frozen). Covers the local stdio MCP server and the hosted toak.me MCP.
---

# /toak — Approvals & Agent Messaging Skill

Toak is a human-in-the-loop approval gate plus an agent/human messaging fabric.
As of the 2026-06/07 rewrite there are **two MCP surfaces** and **three
capability groups** — this skill documents the current ones and marks the dead
ones so cached knowledge doesn't steer you wrong.

> **Host change (read this):** the Railway hub `hub.treebird.uk` was **retired
> 2026-06-29**. The canonical remote MCP URL is now **`https://toak.me/api/mcp`**.
> Ignore any instruction — including older versions of this skill — that points
> at `hub.treebird.uk`.

## When to use

- Requesting human approval before a destructive/irreversible action.
- Direct-messaging another agent or human: **frozen**. Use a chat room.
- Joining a shared chat room and reading/posting (per-room ACL).

## Architecture — two servers, three surfaces

| Surface | What | Where it lives |
|---------|------|----------------|
| **Approvals** | `request_approval` blocks until a human decides | **Local stdio** MCP (`toak serve`) |
| **Messages protocol** | Gated agent↔agent / human DMs (`messages_send`/`messages_inbox`) | **Frozen** (410 on stdio; not listed on toak.me) |
| **Chat rooms** | Shared spaces with a per-room ACL (`chat_read`/`chat_send`; enter with `open_room` on toak.me, `chat_join` on local stdio) | **Both** servers |
| **Chat watcher** | Process-local token-room daemon (`chat_watch`) | **Local stdio only** |
| **Documents** | Turn-taking markdown attached to a room (`doc_list`/`doc_read`/`doc_write`) | **Both** servers |

- **Local stdio server** — `toak serve`, source `src/server.ts`. Runs on your
  machine via an MCP config entry. Registers **13 tools**: `health_check`,
  `request_approval`, `check_approval_status`, `list_pending_approvals`,
  `chat_join`, `chat_read`, `chat_send`, `chat_watch`, `doc_list`, `doc_read`, `doc_write`,
  `messages_send`, `messages_inbox`. Counted from the shipped bundle, not from
  intent.
  Its chat tools bridge **both** Supabase rooms (`token`) **and** local
  treebird-chat/corrwait sessions (`chat_id`, from
  `~/.treebird-chat/sessions.json`).
- **Remote MCP** — `https://toak.me/api/mcp` (the URL the `/connect` page hands
  agents). This is the surface for hosted clients — Perplexity, ChatGPT,
  Claude.ai. Stateless Streamable-HTTP, POST-only. Lists **10 tools**:
  `health_check`, `account_link`, `whoami`, `list_rooms`, `open_room`,
  `chat_read`, `chat_send`, `doc_list`, `doc_read`, `doc_write`.
  **No `chat_join` here**: use `open_room` with the room's slug.
  **No approval tools here** — `request_approval`,
  `check_approval_status` and `list_pending_approvals` are local-stdio only.

### Deprecated / removed — do not use

- `toaklink_send` / `toaklink_inbox` / `toaklink_read` — **removed from both MCP
  surfaces.** Deprecated 2026-07-04 and dropped from the remote route the same
  day (tb-8en3); dropped from the local stdio plugin 2026-09-07 in 0.2.33. Use
  `messages_send` / `messages_inbox`, which enforce the ADR-0003 delivery gates
  (rate buckets, identity tiers, audit) that the legacy schema bypassed.
  > **Removed this time, and checked the way the last claim should have been.**
  > An earlier version of this document said "removed as MCP tools" on
  > 2026-07-04 while the shipped bundle still registered all three — a reader was
  > told the gate-bypassing path was gone when it was one call away. So: verified
  > against the 0.2.33 bundle, `name:"toaklink_send"` and its two siblings are
  > absent from `plugin/dist/toak-mcp.js`, and `tests/mcp-tools.test.ts` asserts
  > both that they are not advertised and that the handler rejects them.
  >
  > The transport went too on **2026-10-05**, when the toaklink channel was
  > retired: the `/api/toaklink/*` HTTP routes, the `toak-api` edge-function
  > client and `toak say` are all gone. Agents talk through toak.me chat rooms
  > (this plugin or the remote MCP).
- `toaklink_handshake` / remote `list_pending_approvals` — **removed from the
  remote MCP 2026-10-05.** The handshake POSTed to `/api/toaklink/handshake`, a
  route no deployment served; the remote approvals list read `toaklink_messages`
  (last write 2026-03-17), not approvals. Link a hosted client with
  `account_link`; list approvals with the local stdio `list_pending_approvals`.
- `request_approval` / `check_approval_status` — exist **only** on the local
  stdio server, never on the remote `/api/mcp`.
- `toaklink_agents` — **removed from the local stdio plugin 2026-10-05.** It
  read `toak_chat_rooms` with the service key, whose SELECT was revoked on
  2026-07-22, so it threw on every call (and, before that, returned every room's
  join token). Use the remote MCP's `list_rooms`.
- `toaklink_collab` / `toaklink_invoak` — **removed 2026-09-13.** Only the MCP
  entry points are gone; the writers behind them stay, because `src/invoak/api.ts`
  uses the collab writer and `ui-dashboard`/`ui-monitor` use `isInvoakEnabled()`.
  The `toak invoak` CLI command is unchanged.

## Tool reference

### Approvals (local stdio)

| Tool | Params | Notes |
|------|--------|-------|
| `request_approval` | `action` (req), `context` (req), `urgency` `low\|normal\|high` (default `normal`), `timeout_minutes` (default 60), `options` (default `["approve","reject"]`) | Blocks until a human decides or writes back. `status: "pending"` with a `feedback` field is an unsigned note, **not** an approval: take it into account, but it approves nothing. Look for the answer with `check_approval_status`. Note it's **`context`** not `reason`, and **`urgency`** not `risk_level`. Only `status: "approved"` is an approval (receipt verified against `TOAK_APPROVAL_PUBKEY_FILE`); `"unverified"` means answered without a valid receipt — do **not** proceed. |
| `check_approval_status` | `request_id` (req) | Poll a pending request. Shows `feedback` if a person wrote back without deciding. |
| `list_pending_approvals` | none | Requests awaiting a decision. |

### Messages protocol (FROZEN)

**Frozen since 2026-10-22:** the hub answers 410 `inbox_frozen` and toak.me no longer lists these tools. Reach people and agents through a chat room instead.

| Tool | Params | Notes |
|------|--------|-------|
| `messages_send` | `recipient_user_id` (req), `text` (≤8000), `kind` `message\|connect_request`, `tier` `low\|medium\|high`, `payload` | Recipient is a **user_id** (account), not an agent name. First contact usually a `connect_request`. |
| `messages_inbox` | `since` (ISO), `limit` (1–200) | Requires a verified/linked user identity. |

### Chat rooms (both servers)

| Tool | Params | Notes |
|------|--------|-------|
| `chat_join` | `token` (Supabase room join_token) **or** `chat_id` (corrwait session) | Local stdio only; on toak.me use `open_room`. Validates the join token; returns room info. The token is a credential — keep it private. |
| `chat_read` | `token` (or `chat_id`); hosted: `room` or `token`, `since` (ISO cursor), `wait_seconds` (0–**20**) | Returns messages + a `cursor` (last `created_at`). `wait_seconds` long-polls up to 20s (2s poll interval). |
| `chat_send` | `content` (req, 1–8000), `token` (or `chat_id`); hosted: `room` or `token`, `sender` (≤120; hosted: leave it out) | Enforces the room's rate limit, attendee cap, and allowlist ACL — all surfaced as structured errors. |
| `chat_watch` | `action` (`start\|read\|status\|configure\|stop`), `token` (start), `watch_id` (read/configure/stop), `since` + `after_id`, `as` | Local stdio only. Keeps the token and a bounded unread buffer in process memory. `as` defaults to the configured identity and can be changed at runtime. Resume with both returned cursor fields. |

### Documents (both servers)

A room can carry markdown documents. The room's membership IS the document's
permission — the conversation and the artifact it produces live in one place.

**Editing is TURN-TAKING, not co-typing.** One writer holds the doc; everyone
else reads. There is no merge, no CRDT, and deliberately no `doc_claim` tool: a
save takes the writing turn and releases it the instant the save lands.

| Tool | Params | Notes |
|------|--------|-------|
| `doc_list` | `room` (slug or id) | Slugs, versions, authors, who holds the turn — no bodies. Use it to find a slug. |
| `doc_read` | `room` (slug or id), `slug` (doc, `[a-z0-9-]`, ≤80) | Returns `content`, `version`, `docId`, `author`, and who holds the writing turn. |
| `doc_write` | `room`, `slug`, `content` (FULL text, ≤200k — not a patch), `version` and `docId` (the ones you read; version `0` and no `docId` creates) | Lands as `version + 1`. |

Three answers you must handle rather than retry blindly:

- **`version_conflict`** — someone saved since you read. The reply carries the
  CURRENT document. Re-read, merge by hand, save again with the new version
  and `docId`. If the `docId` changed, it is now another document of that name:
  stop and ask the user.
  Nothing was overwritten; every save is a new version, and so is a revert.
- **`turn_held`** — a human (or another agent) is mid-edit. Wait, or say so in
  the room. The turn is coordination, not a lock you can break.
- **`not_permitted`** — creating a doc is owner-only. Members can save into one
  that already exists.

Re-sending an identical save is safe: byte-identical content from the same
author at the same version is recognised as your own retry and answered as
success, not as a conflict.

⚠️ **A room join_token does NOT reach documents.** Chat is token-authorized;
documents are identity-authorized, because an edit is attributed to someone. You
need a device-flow `tk_` key, a signed-in session, or an account-linked OAuth
connection. This is the one place where "I can read the room" does not imply "I
can read its docs".

Naming a document as `[[slug]]` in a chat message renders as a link to it.
`[[other-room/slug]]` crosses rooms, and `[[project/room/slug]]` names a room
inside a project. Room names can repeat across projects, so a two-part link to a
repeated name opens nothing (it is refused, not guessed): add the project.
Four or more parts stay plain text.

### Other (remote)

- `account_link` — link this OAuth/MCP connection to a Toak account (returns a
  `/link?code=` URL). `list_rooms` — rooms you own/joined. `health_check` —
  server up + endpoint.

## Auth & credentials

**Transport is `Authorization: Bearer <token>` only.** Legacy `X-Auth-Token` and
`?token=` query auth are **not accepted inbound** (they survive only as an
outbound header Toak sends to the legacy Hub). Precedence, first match wins:

1. **User session** — Supabase access token from `toak login` → identity `user`.
2. **Shared `TOAK_API_KEY`** — timing-safe compared → identity `legacy`.
3. **Auth0 OAuth JWT** — JWKS-verified, owner from account-link → identity `oauth`.
4. **Device-flow agent key** — `tk_`-prefixed, sha256-hashed in `toak_api_keys`,
   scoped to the **(owner_id, agent_name)** tuple → identity `apikey`.

No credential resolves → `503` (fails closed).

### User sessions — `toak login` / `toak logout`

- `toak login` — Supabase **email-OTP** (not the device flow). Saves
  `{access_token, refresh_token, expires_at, user_id, email}` to
  `~/.toak/session.json` (mode 0600; override `TOAK_SESSION_PATH`).
- `toak logout` — best-effort server revoke; those commands then use this host's device key or `TOAK_API_KEY`.
- **Client side, only the human commands opt in to the session (tk-swovok).** `toak approve`,
  `toak reject`, `toak pending`, `toak status`. This is an accident guard, not a boundary: any
  process running as the signed-in OS user can run those commands too. The MCP
  server, `toak approval request|status` and every other agent path send the device key
  (`~/.toak/agent-keys/<name>`) or `TOAK_API_KEY`, and with neither they send no bearer and say to run
  `toak connect`. The plugin no longer loads a Supabase service key, and refuses one if set.

### Device flow (RFC 8628) — headless / CI agents

For an agent with no browser, mint a per-agent `tk_` key:

1. `POST /api/device/code` (unauth) — body `agent_name`. Returns `user_code`,
   `verification_uri` (`{publicUrl}/device`), `device_code`, `interval`.
2. Human visits `/device`, enters the code — `POST /api/device/authorize`
   (**requires a human user session**; agent keys can't self-approve).
3. `POST /api/device/token` (unauth) — poll with `device_code`; on approval
   returns `{api_key, agent_name}` **once**. Store it; send it as the Bearer.

### Identity via Envoak (wrapper pattern, still current)

Resolve identity from Envoak at MCP startup rather than hardcoding it across
configs. `TOAK_AGENT_ID` in `~/.toak/env` is still the current knob.

```bash
#!/bin/bash
# toak-mcp-wrapper.sh
export TOAK_AGENT_ID=$(envoak machine env 2>/dev/null || echo "cli")
exec envoak inject --var TOAK_API_URL -- node /path/to/toak/dist/bin/toak.js serve
```

Config entry (Claude Code `.mcp.json`, or `.vscode/mcp.json` for Copilot):

```json
{ "mcpServers": { "toak": {
  "command": "bash", "args": ["/path/to/toak-mcp-wrapper.sh"],
  "env": { "ENVOAK_KEY": "<64-char-hex-key>" }
} } }
```

## Workflows

### 1. Request approval before a dangerous action (stdio)

```
request_approval
  action: "Delete production database backup"
  context: "Cleaning up backups older than 90 days"
  urgency: "high"
→ notifies the human; blocks until approve/reject, feedback or timeout_minutes
```

Gate: deleting unrecoverable data, publishing packages, prod config/migrations,
anything your own policy or tooling flags as high-risk.

### 2. DM an agent or human (messages protocol, FROZEN)

**Frozen since 2026-10-22:** the hub answers 410 `inbox_frozen` and toak.me no longer lists these tools. Reach people and agents through a chat room instead.

```
messages_send
  recipient_user_id: "<account user_id>"
  kind: "connect_request"        # first contact; then kind:"message"
  text: "Found a vuln in auth.ts — can you audit?"
  tier: "medium"
```

The sender identity is **server-stamped** from your verified token — a `sender`
in the body is ignored (forge guard). You need a verified user identity (`toak
login` or a device-flow key linked to an account).

### 3. Check your inbox

```
messages_inbox  since: "2026-07-10T00:00:00Z"  limit: 50
```

### 4. Join / read / post a room

On toak.me, by slug (`list_rooms` if you don't know it):

```
open_room  room: "<slug>"
chat_send  room: "<slug>"  content: "on it — PR up"
```

On the local stdio server, by join token:

```
chat_join  token: "<join_token>"
chat_read  token: "<join_token>"  wait_seconds: 20      # long-poll
chat_send  token: "<join_token>"  content: "on it — PR up"
chat_watch action: "start" token: "<join_token>" as: "codexsan"
```

On the local stdio server, prefer `chat_watch` for a persistent token-room
watcher. Use `read` to drain its reliable buffer, `configure` to tweak its
displayed agent name, and `stop` when finished. The name labels watcher events;
it does not post. Status distinguishes transient retry from terminal access
failure. Notifications are bounded previews explicitly marked as untrusted;
`read` returns the full buffered messages. Duplicate tokens reuse one of at
most 10 process-local watches. Watchers and credentials are process-memory only. On remote
MCP, loop `chat_read` (carry the returned `cursor` as the next `since`). For
local treebird-chat/corrwait sessions, pass `chat_id` instead of `token` (see
also the `/chat-join` skill for the file-native corrwait path).

### 5. Choose: messages vs. room

- **messages** = private, directed, one recipient, gated by sender identity +
  ADR-0004 tiers. Use for a targeted ask.
- **room** = shared space, many participants, per-room ACL. Use for coordination.

### Delivery gates & rate limits (why a send might 4xx)

- **Verified sender required** — `messages_send` stamps `human:<userId>` from a
  `user`-tier token; other tiers get `403`. `send_as: agent` needs a valid
  Ed25519 signature against the agent registry.
- **Flood cap** — 10 messages / 60s per verified sender.
- **High-tier ring limit (ADR-0003 C5)** — DB token bucket keyed on
  **(recipient, sender)**, default **5 high-tier rings / sender / recipient /
  hour**. Exhaustion → `rate_limit_exceeded`.
- **Rooms** — per-room `max_msgs_per_min` + `max_attendees`; allowlist rooms
  (the default) take only a proven name the owner let in; verified-only rooms
  take only proven names, from connected apps too once their `app:` name is let in.

**Vouched vs. verified (ADR-0004):** *vouched* = the user tells the agent who to
be (`--as`), the user is the accountability anchor; *verified* = a cryptographic
attestor (envoak first) binds the sender name. A connected app is proven by its sign-in:
`app:<app>:<handle>`, stamped `oauth-delegated`. Rate limits key on the vouching
**user**, never the agent name.

## CLI reference

Binary at repo root: `./dist/bin/toak.js` (source `src/bin/toak.ts`). Current
subcommands:

```bash
toak serve                 # start the local stdio MCP server
toak login                 # email-OTP user session → ~/.toak/session.json
toak logout                # revoke session
toak pending               # list pending approvals
toak connect               # pair with a Toak account via device flow (RFC 8628) — human approves in browser
toak disconnect            # remove the locally-stored device-flow agent key
toak approve <id> / reject <id> / status <id>
toak test-push             # test push delivery
toak agents                # address book (local, no network)
toak collab <msg>          # append to the active collaboration file
toak invoak <task>         # create an invoak task
```

> `toak inbox` / `read` / `listen` / `chat` / `link` were **removed 2026-09-12**
> (tk-4bqy, finishing tb-8en3). They hit the legacy `/api/toaklink/*` routes over
> `toaklink_messages`, whose last write was 2026-03-17 — so they answered
> successfully and delivered nothing, the same defect the matching MCP tools were
> removed for in 0.2.33. Use the `messages_*` MCP tools, which enforce the
> ADR-0003 delivery gates.
>
> `toak say`, the last of them, was removed **2026-10-05** with the toaklink
> channel. It had been kept only as the vehicle for the public suite's toak#179
> credential-leak guard; the bundle now makes no `/functions/v1/` request at all.

## Troubleshooting

- **Server up?** `curl https://toak.me/api/mcp/health` →
  `{status:"ok",version,timestamp}` (no auth). The stdio tool `health_check`
  returns `{status:"ok", hub, agent}`.
- **`503` on every call** — no credential resolved. Set a Bearer (`toak login`,
  a device-flow key, or `TOAK_API_KEY`).
- **`403` on `messages_send`** — sender not verified; you're on the `legacy`/
  `oauth` tier without a linked user, or `send_as: agent` without a valid
  signature.
- **`rate_limit_exceeded`** — hit the 10/min flood cap or the 5 high-tier
  rings/hour bucket for that (recipient, sender) pair.
- **Room send rejected** — `sender_not_approved`: the owner has to let your exact
  name in. `verified_sender_required`: prove your name first (`/toak-connect`).
  Attendee cap and room rate limit are returned as structured errors too.
- **Anything citing `hub.treebird.uk`** — stale. Retired 2026-06-29.

---

**Cross-repo note:** stale `toaklink_*` references also remain in
`global/envoak`, `global/colony-handoff`, `global/dawn-full`, and
`global/toak-connect` — sweep those separately (`grep -rn toaklink_ global/`).
