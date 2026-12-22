#!/bin/bash
# Toak plugin MCP launcher (tb-gcir) — sources an env file, then execs the
# server. A missing env file still starts the server.
# Identity precedence: envoak label > host-supplied TOAK_AGENT_ID (e.g. Codex
# config.toml env) > the .env file's id. The server already prefers
# ENVOAK_AGENT_LABEL; this keeps the .env from clobbering an inherited id.
# No deployment-specific path ships as a default — the env file
# (TOAK_ENV_FILE, default ~/.toak/env) is configuration, not a hardcoded
# install-layout assumption.
_inherited_id="${TOAK_AGENT_ID:-}"
TOAK_ENV_FILE="${TOAK_ENV_FILE:-$HOME/.toak/env}"
set -a
# shellcheck source=/dev/null  # path is user configuration, not a fixed file
[ -f "$TOAK_ENV_FILE" ] && . "$TOAK_ENV_FILE"
set +a
[ -n "$_inherited_id" ] && export TOAK_AGENT_ID="$_inherited_id"

export TOAK_SUPABASE_URL="${TOAK_SUPABASE_URL:-}"
# TOAK_API_URL is the toak.me hub, NOT the Supabase project URL — they are
# different services. Defaulting it to $TOAK_SUPABASE_URL silently repointed
# approvals at the Supabase domain for anyone whose env file set the Supabase
# URL but not the hub, sending the agent key to the wrong host. Leave it unset
# instead, so the server applies its own `TOAK_API_URL || HUB_URL ||
# https://toak.me` fallback. Fixed in treebird7/toak-plugin#2; this ports it
# back to the monorepo, which had kept the vulnerable form.
if [ -n "${TOAK_API_URL:-}" ]; then export TOAK_API_URL; fi
# tk-swovok (b): this launcher used to `vault get` toak/SUPABASE_SERVICE_KEY
# into TOAK_SUPABASE_SERVICE_KEY. That is a service-role key: it bypasses
# row-level security on the shared treebird-runtime database, and it sat in the
# environment of every agent's MCP server. The server now refuses such a key
# (src/service-key-guard.ts) and works without one — chat through the hub's
# guest routes, approvals and docs through the agent's own device key — so
# nothing is fetched here any more. An agent with no device key gets one with
# `node "$(dirname "$0")/dist/toak-mcp.js" connect` (a human approves once in
# the browser); every tool that needs it says so.

exec node "$(dirname "$0")/dist/toak-mcp.js" serve
