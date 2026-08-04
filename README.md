# Jean (product-decider)

**Jean** is the Slack app name for this personal product-decider bot. In Slack you talk to `@Jean`. The GitHub repo remains `product-decider`.

Jean represents **one person**. She bootstraps memory from Slack backfill + markdown imports, then gives on-demand decision feedback when `@mentioned` in a quiet channel with a thread link.

Replies stay in the quiet channel only (never the original thread) while you fine-tune.

## What v1 does

1. **Import memories** from markdown (principles, style, opinions).
2. **Backfill** the owner's Slack messages (user token) and extract opinions with Claude.
3. **Decide on demand**: in the quiet channel, `@Jean https://…slack.com/archives/…/p…` → Jean reads that thread and posts a take in the quiet channel.
4. **Capture feedback**: reply in that quiet-channel decision thread and `@Jean` → the correction is stored for a future learning session.
5. **Hand work to Linear**: when an issue should be tracked, Jean posts `@linear ticket this issue under Go -> Context Graph` in the decision thread.

Deferred: applying captured feedback to memory and daily digest.

## Stack

- TypeScript + Slack Bolt (Socket Mode)
- Anthropic Claude
- SQLite (`better-sqlite3`) with FTS5 retrieval

## Setup

### 1. Slack app

Create a Slack app with **Socket Mode** enabled.

**Bot token scopes**

- `app_mentions:read`
- `chat:write`
- `channels:history`
- `groups:history`
- `im:history`
- `mpim:history`
- `channels:read`
- `groups:read`

**User token scopes** (for backfill + reading threads the bot cannot see)

- `search:read`
- `channels:history`
- `groups:history`
- `im:history`
- `mpim:history`

Install the app to your workspace. Set the Slack app display name to **Jean**. Invite Jean to your quiet channel.

Collect:

- Bot token (`xoxb-…`)
- User token (`xoxp-…`)
- App-level token with `connections:write` (`xapp-…`)
- Signing secret
- Your user id (`OWNER_USER_ID`)
- Quiet channel id (`QUIET_CHANNEL_ID`)
- Linear app Slack user id (`LINEAR_SLACK_USER_ID`; `U02A7BL99TQ` in the vseven workspace)

### 2. Local config

```bash
pnpm install
cp .env.example .env
# fill in tokens / ids / ANTHROPIC_API_KEY
```

### 3. Bootstrap memory

```bash
# curated principles / style
pnpm memory:import data/memories.example.md

# Slack opinion backfill (uses user token + Claude)
pnpm backfill
# optional: pnpm backfill --days=30 --no-extract
```

Optional env:

- `BACKFILL_DAYS` (default `90`)
- `BACKFILL_CHANNEL_IDS` comma-separated allowlist

### 4. Run the bot

```bash
pnpm bot
```

In the quiet channel:

```text
@Jean https://yourworkspace.slack.com/archives/C…/p…?thread_ts=…
```

Jean replies in a thread under that mention with recommendation, rationale, open questions, and confidence. She never posts to the source thread.

When Jean determines that the issue contains concrete follow-up work, she posts
this fixed handoff in the same quiet-channel thread:

```text
@linear ticket this issue under Go -> Context Graph
```

Slack renders the mention from `LINEAR_SLACK_USER_ID`; the Linear app owns the
resulting ticket creation.

To record a correction without updating memory immediately, reply under that
quiet-channel decision and mention Jean:

```text
@Jean This missed the customer migration risk. I would not ship it yet.
```

Jean associates the reply with the decision run and stores the complete Slack
event in `feedback_events`. A mention containing a Slack permalink starts a new
decision instead, even when posted in an existing thread. Only feedback from
`OWNER_USER_ID` is captured.

List captured feedback (does not change memory yet):

```bash
pnpm feedback:list
```

## CLI

| Command | Purpose |
| --- | --- |
| `pnpm memory:import <file.md>` | Import markdown memories |
| `pnpm backfill` | Fetch owner Slack messages + extract memories |
| `pnpm bot` | Start Socket Mode Jean bot |
| `pnpm feedback:list` | Print captured `feedback_events` from the local DB |
| `pnpm typecheck` | TypeScript check |

## Markdown memory format

Headings set the kind; bullets become memories:

```md
# Product principles
- Prefer shipping a thin vertical slice…

# Style
- Be direct and concise…

# Opinions
- Metrics without a decision owner are noise.
```

Supported headings: `principles`, `style`, `opinions`, `facts` (and singular forms).

## Data

SQLite path defaults to `./data/decider.db` (gitignored).

Tables:

- `memories` + `memories_fts`
- `raw_messages` (Slack backfill)
- `decision_runs` (every quiet-channel decision; `actual_response` reserved for the learning loop)
- `feedback_events` (owner corrections linked to a decision run; not applied to memory)

## Smoke test

1. Import the example markdown file.
2. Start `pnpm bot`.
3. In the quiet channel, `@Jean` with a thread you can access.
4. Confirm the reply appears only under your quiet-channel mention.
5. Use a thread with concrete follow-up work and confirm Jean posts the Linear handoff in the same thread.
6. Reply with `@Jean …` feedback and confirm `pnpm feedback:list` shows the event.
