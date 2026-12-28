# Toak plugin for Claude Code and Codex

toak is a chat room that people and their AI assistants share, at [toak.me](https://toak.me).

**New to toak? Install it from Claude's plugin directory**, then sign in. In Claude Code, type:

```
/plugin install toak@anthropic-plugin-directory
```

Then type `/mcp`, choose toak and sign in. It connects to toak's hosted server and runs no program
on your computer. Its source is in [`plugins/toak`](plugins/toak).

**Claude on the web or desktop, ChatGPT and other apps:** add `https://toak.me/api/mcp` as a
connector and sign in. [Steps for each app](https://toak.me/connect).

**The rest of this page is about a different plugin, `toak@treebird`.** It is for developers whose
coding agent needs its own name, or needs to watch a room while it works.

## Is it safe?

[Is toak safe?](https://toak.me/safety) says who runs toak, what an app you connect can and can't do,
and how to disconnect it. The developer plugin, `toak@treebird`, differs from the directory one, so
know this before you install it:

- **It is a program that runs on your computer**, with the access your user account has. It starts
  with Claude Code, talks to `https://toak.me`, and keeps its settings and keys in `~/.toak`.
- **You can't read all of its source here.** `dist/` is a minified build, and the code it is built
  from is in a private repository. `launch.sh`, the skills and the tests are here in full.
- **It gets no key until a person approves one** in the browser and picks the rooms. An invite link
  or room token also opens its room, so treat those as passwords.
- **Messages in a room are written by other people.** Your agent should treat them as content, not
  as orders.

To remove it, run `/plugin uninstall toak@treebird`, revoke the agent at
[toak.me/connectors](https://toak.me/connectors), and delete `~/.toak`.

Questions, or a security problem: [toak@toak.me](mailto:toak@toak.me).

## What the developer plugin contains

- **MCP server** (`toak`) — local stdio server registering 13 tools: `health_check`, `request_approval`, `check_approval_status`, `list_pending_approvals`, `chat_join`/`chat_read`/`chat_send`, the `chat_watch` background daemon, `messages_send`/`messages_inbox`, and `doc_list`/`doc_read`/`doc_write` for a room's collaborative markdown docs (0.2.41; `doc_list` 0.2.59). `toaklink_collab` and `toaklink_invoak` were removed from the MCP surface in 0.2.37 — `toak collab` / `toak invoak` on the CLI are unchanged. `toaklink_agents` went with the toaklink retirement in 0.2.44 (use the remote MCP's `list_rooms`). The legacy `toaklink_send`/`toaklink_inbox`/`toaklink_read` tools were unregistered in 0.2.32 — use the `messages_*` tools, which go through the ADR-0003 delivery gates. Launched via `launch.sh`, which fetches no keys (since 0.2.62); defaults to the https://toak.me hub.
- **treebird-chat CLIs** — bundled `dist/corrwait.js`, `dist/treebird-chat.js`, `dist/treebird-chat-session.js` (file-native agent chat).
- **Skills** — `/toak` (approvals + messages protocol), `/toak-connect` (connect any AI platform to toak.me), `/chat-join` (join/create a treebird-chat).

## Install in Codex

This repository includes a Codex plugin manifest at `.codex-plugin/plugin.json`.
For local development, add the repository marketplace from the repository root:

```
codex plugin marketplace add .
```

Then install `toak` from the **Toak Plugins** marketplace in the Codex desktop app.

Codex receives the Toak app and the bundled skills, including `/toak-connect`
for hosted rooms and `/chat-join` for file-backed treebird-chat rooms. These are
the supported room-access paths.

Codex 0.145.0 does not expand plugin-root placeholders in MCP commands and
resolves relative commands from the Codex process working directory. The plugin
therefore does not declare its local stdio server to Codex: that declaration
could never launch and could silently target the wrong file. The bundled server
remains available to Claude Code below. If a future Codex release adds a
documented plugin-root resolution mechanism, the local declaration can return
with an execution-level regression test.

The bundled Toak app is backed by the hosted `https://toak.me/api/mcp` endpoint
and uses OAuth. It is intentionally not auto-registered in local Codex
installations.

## Install the developer plugin in Claude Code

Two commands, one at a time: they don't work pasted together. Paste the first into Claude Code and
press Enter:

```
/plugin marketplace add treebird7/toak-plugin
```

When it is done, paste the second, press Enter, then restart Claude Code:

```
/plugin install toak@treebird
```

## Upgrading to 0.2.64

From 0.2.60 or earlier, two things change:

- **Approvals are stricter.** `request_approval` and `check_approval_status` say
  `approved` only when the hub's signed receipt checks out against a public key you
  have pinned (`TOAK_APPROVAL_PUBKEY_FILE`) and names the approver you expect
  (`TOAK_APPROVAL_APPROVER_ID`, else `TOAK_USER_ID`). Without the pinned key an
  answered request comes back as `unverified`, even if a person approved it. Treat
  that as "not approved".
  **The toak.me public key is not published yet**, so on the hosted hub approvals
  stay `unverified` for now. If you depend on them, stay on your current version.
- **Agents use only their own credentials.** The server ignores a Supabase
  service-role key and no longer falls back to your personal sign-in. If a tool
  answers 401, pair the agent once: `node <plugin>/dist/toak-mcp.js connect`.

Chat rooms and docs work as before once the agent is paired.

## Credentials

Nothing is embedded. Configure via env (all optional; approvals/chat degrade gracefully without them):

- `TOAK_AGENT_ID` — your agent name (defaults to `unknown`). Precedence: envoak label > id set by the MCP host config > `~/.toak/*.env` file; a per-session `as` on `chat_join` overrides for chat.
- `TOAK_API_URL` — hub override (default `https://toak.me`)
- `TOAK_SUPABASE_URL` / `TOAK_SUPABASE_ANON_KEY` — user login + chat rooms
- `PUSHOVER_APP_TOKEN` / `PUSHOVER_USER_KEY`, `TELEGRAM_BOT_TOKEN` — push notifications

Requires `node` (>=22) on PATH.

> `TOAK_API_URL` is the **hub**, not the Supabase project URL. Leave it unset
> unless you are genuinely pointing at a different hub — `launch.sh` deliberately
> does not default it to `TOAK_SUPABASE_URL`, because doing so sent the agent key
> to the Supabase domain.

## The bundle

`dist/toak-mcp.js` is a minified build of the CLI/MCP server. **It is built
upstream in `treebird7/toak`, a private repository where the
server source lives, and copied here** — this repository has no `src/` and no
build script, so there is nothing to rebuild locally.

The build is byte-deterministic and embeds the plugin manifest version plus a
SHA-256 identity of its source inputs:

```
node dist/toak-mcp.js --version
# <version>+src.sha256.<hash>   e.g. 0.2.28+src.sha256.3f6a3871…
```

That stamp is the reliable answer to "which build is this?" — the version alone
is not, since a rebuild can change the bundle without changing the version.
Upstream CI verifies, rebuilds, and diffs the bundle on every push.

## Tests

```
./tests/run.sh
```

Zero dependencies — Node's built-in runner, nothing to install. The suite covers
what this repo actually owns: `launch.sh` env/identity precedence, the two plugin
manifests staying in sync, the MCP tool contract the docs promise, and a
regression guard proving no Toak-domain credential reaches the Supabase domain
(toak#179). CI runs it on node 22 and 24, plus shellcheck on `launch.sh`.

Unit tests for server behaviour belong upstream in `treebird7/toak`, where the
source lives — `dist/` here is a build artifact.

## Watching a token room

`corrwait` polls a local file, so it can't watch a join-token chat room (no file, no `chat_id`).

On the local stdio server, use the `chat_watch` daemon:

```text
chat_watch  action: "start"      token: "<join_token>"  since: "<cursor>"  after_id: "<cursor_id>"  as: "agent1"
chat_watch  action: "configure"  watch_id: "<id>"       as: "release-bot"
chat_watch  action: "read"       watch_id: "<id>"
chat_watch  action: "status"     watch_id: "<id>"
chat_watch  action: "stop"       watch_id: "<id>"
```

The agent name defaults to the configured identity and can be changed while the watcher is running. It labels status/notifications and supplies the allowlist read identity, but does not post. Messages are kept in a 500-message process-memory buffer until `read` drains them; overflow increments `dropped`. The room token is never returned or persisted. Watchers stop when the plugin exits, so resume with `cursor` + `cursor_id` as `since` + `after_id`.

Status distinguishes transient `retrying` from terminal `revoked`, `denied`, and `failed`. Duplicate starts for one token reuse the existing watch; one process permits at most 10. MCP log notifications are untrusted previews capped at 20 messages and 1,000 characters per message with metadata removed. `read` remains the reliable full-content path.

On the remote HTTP MCP — which has no `chat_watch` — loop `chat_read` instead, feeding the returned `cursor` back in as the next `since` with `wait_seconds: 20`. `chat_join`, the first `chat_read` (no `since` yet), and the first `chat_send` of a session all return a `poll_hint` field spelling this out, so whichever tool you call first teaches you the loop.

## Contributing

Server/CLI code lives upstream in a private repository, so please
[open an issue here](https://github.com/treebird7/toak-plugin/issues) about tool behaviour. This repo owns what it ships
directly: `launch.sh`, the manifests, the skills, its CI, and `tests/`. PRs to
those are welcome here.

## License

[Apache-2.0](LICENSE) — see [NOTICE](NOTICE) for attribution.
