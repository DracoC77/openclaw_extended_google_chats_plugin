# OpenClaw Google Chat Monitor

A native OpenClaw plugin that passively monitors a Google Chat group and
exposes tools for reading, sending, and managing messages — all as your
Google account (not a bot).

## What It Does

- **Read messages**: "What did I miss in the group chat?"
- **Catch up**: "Summarize today's conversation"
- **Reply**: "Tell them I'll be there at 7"
- **Check status**: "Is the chat integration connected?"

Messages appear as coming from your Google account via User OAuth.

## Architecture

This is a refactor of the [original sidecar + skill architecture](https://github.com/DracoC77/openclaw_google_chats_interface)
into a **native OpenClaw plugin** that runs in-process with the Gateway.

```
┌──────────────────────────────────────────────┐
│  OpenClaw Gateway                            │
│                                              │
│  ┌─────────────────────────────────────┐     │
│  │  Google Chat Monitor Plugin         │     │
│  │  - 4 agent tools (registerTool)     │     │
│  │  - Background poller (registerService)│   │
│  │  - OAuth routes (registerHttpHandler)│    │
│  │  - SQLite storage                   │     │
│  └──────────────┬──────────────────────┘     │
│                 │                             │
└─────────────────┼─────────────────────────────┘
                  │ Google Chat API
                  ▼
           Your Group Chat
```

**No separate container. No REST API. No inter-process communication.**
Everything runs inside the Gateway.

### Original vs Plugin

| Aspect | Original (Sidecar) | This (Native Plugin) |
|--------|-------------------|---------------------|
| Architecture | Python sidecar + TypeScript skill | Single TypeScript plugin |
| Integration | REST API between components | In-process function calls |
| Docker | Separate container | Part of the OpenClaw container |
| Config | Separate `.env` + skill install | `openclaw.json` plugins section |
| Lifecycle | Independent process | Starts/stops with the Gateway |
| Dependencies | Python + Node.js | Node.js only (already running) |

## Agent Tools

| Tool | Description |
|------|-------------|
| `google_chat_read` | Read recent messages (optionally filtered by time/sender) |
| `google_chat_unread` | Get unread messages since last check, auto-marks as read |
| `google_chat_send` | Send a message to the group chat as your Google account |
| `google_chat_status` | Check authentication status, polling mode, unread count |

**Adaptive polling**: Polls every 30s when the agent is actively chatting,
decays to every 4h when idle. No manual boost needed — tool calls
automatically activate fast polling.

## Project Structure

```
├── src/
│   ├── index.ts          Plugin entry point (register function)
│   ├── plugin-types.ts   OpenClaw Plugin SDK type definitions
│   ├── config.ts         Configuration resolution
│   ├── auth.ts           Google OAuth flow + token management
│   ├── chat-api.ts       Google Chat API wrapper (googleapis)
│   ├── db.ts             SQLite storage (better-sqlite3)
│   ├── poller.ts         Adaptive polling engine
│   ├── tools.ts          Tool registrations (api.registerTool)
│   └── http-handler.ts   OAuth HTTP routes (api.registerHttpHandler)
├── openclaw.plugin.json  Plugin manifest + config schema
├── package.json          Package manifest with openclaw.extensions
├── Dockerfile            Build helper
└── tsconfig.json
```

---

## Prerequisites

- OpenClaw running (Docker or local)
- A Google account that is a member of the target group chat
- A Google Cloud project with the Chat API enabled

---

## Step 1: Google Cloud Project Setup

### If you already have a GCP project

1. Go to [APIs & Services > Library](https://console.cloud.google.com/apis/library)
2. Search for **Google Chat API** and click **Enable**
3. Skip to Step 2

### Starting from scratch

1. Go to [console.cloud.google.com](https://console.cloud.google.com/)
2. Click **Select a project** > **New Project**
3. Name it (e.g. `openclaw-google-chat`) and create it
4. Go to **APIs & Services > Library**
5. Search for **Google Chat API** and click **Enable**

## Step 2: OAuth Consent Screen

1. Go to **APIs & Services > OAuth consent screen**
2. Choose **External** user type (required for consumer Gmail)
3. Fill in:
   - **App name**: e.g. `OpenClaw Chat Bridge`
   - **User support email**: your email
   - **Developer contact email**: your email
4. Click **Save and Continue**
5. On **Scopes**, add:
   - `https://www.googleapis.com/auth/chat.spaces.readonly`
   - `https://www.googleapis.com/auth/chat.messages`
   - `https://www.googleapis.com/auth/chat.messages.create`
6. On **Test users**, add your Gmail address
7. Click **Save and Continue** > **Back to Dashboard**

## Step 3: Create OAuth Credentials

1. Go to **APIs & Services > Credentials**
2. Click **Create Credentials > OAuth client ID**
3. Application type: **Web application**
4. Under **Authorized redirect URIs**, add:
   ```
   http://YOUR_OPENCLAW_HOST:3000/google-chat-monitor/auth/callback
   ```
   (Replace with your actual OpenClaw hostname/IP and port)
5. Click **Create**
6. Copy the **Client ID** and **Client Secret**

## Step 4: Find Your Google Chat Space ID

1. Open [Google Chat](https://mail.google.com/chat/) in a browser
2. Navigate to your group chat
3. Look at the URL:
   ```
   https://mail.google.com/chat/u/0/#chat/space/AAAA_BBBBBB
   ```
4. Your space ID is `spaces/AAAA_BBBBBB`

---

## Installation

### Option A: Volume mount (recommended for Docker)

```bash
# Clone this repo alongside your OpenClaw installation
git clone https://github.com/DracoC77/openclaw_extended_google_chats_plugin.git

# Build the plugin
cd openclaw_extended_google_chats_plugin
npm install
npm run build
```

Then mount it into your OpenClaw container. In your OpenClaw
`docker-compose.override.yml`:

```yaml
services:
  openclaw:
    volumes:
      # Mount the plugin into OpenClaw's extensions directory
      - /path/to/openclaw_extended_google_chats_plugin:/app/extensions/google-chat-monitor
      # Persistent volume for the SQLite database
      - google-chat-data:/data

volumes:
  google-chat-data:
```

### Option B: Install via CLI

```bash
openclaw plugins install -l /path/to/openclaw_extended_google_chats_plugin
```

### Option C: Copy into extensions directory

```bash
# Copy the built plugin into OpenClaw's user extensions
cp -r /path/to/openclaw_extended_google_chats_plugin ~/.openclaw/extensions/google-chat-monitor/
```

---

## Configuration

Add the plugin config to your `openclaw.json` (or `~/.openclaw/openclaw.json`):

```json
{
  "plugins": {
    "entries": {
      "google-chat-monitor": {
        "enabled": true,
        "config": {
          "googleClientId": "your-client-id.apps.googleusercontent.com",
          "googleClientSecret": "GOCSPX-xxxxxxxxxxxxx",
          "googleChatSpaceId": "spaces/AAAA_BBBBBB",
          "oauthRedirectUri": "http://YOUR_HOST:3000/google-chat-monitor/auth/callback",
          "dbPath": "/data/google_chat_monitor.db"
        }
      }
    }
  }
}
```

Alternatively, use environment variables (see `.env.example`). Plugin config
takes precedence over environment variables.

### Configuration Reference

| Key | Env Var | Default | Description |
|-----|---------|---------|-------------|
| `googleClientId` | `GOOGLE_CLIENT_ID` | (required) | OAuth client ID |
| `googleClientSecret` | `GOOGLE_CLIENT_SECRET` | (required) | OAuth client secret |
| `googleChatSpaceId` | `GOOGLE_CHAT_SPACE_ID` | (required) | Space ID |
| `oauthRedirectUri` | `OAUTH_REDIRECT_URI` | `http://localhost:3000/google-chat-monitor/auth/callback` | Must match GCP |
| `dbPath` | `DB_PATH` | `/data/google_chat_monitor.db` | SQLite path |
| `pollActiveInterval` | `POLL_ACTIVE_INTERVAL` | `30` | Active poll seconds |
| `pollIdleInterval` | `POLL_IDLE_INTERVAL` | `14400` | Idle poll seconds |
| `pollDecayTimeout` | `POLL_DECAY_TIMEOUT` | `600` | Decay timeout seconds |

---

## Complete the OAuth Flow (One-Time)

After installing and configuring, restart OpenClaw:

```bash
# Docker
docker compose restart

# Or CLI
openclaw gateway restart
```

Then complete the one-time OAuth consent:

1. Open in your browser:
   ```
   http://YOUR_OPENCLAW_HOST:3000/google-chat-monitor/auth/url
   ```
2. Click the URL returned in the JSON response
3. Sign in with your Google account and grant permissions
4. Google redirects back — you should see "OAuth setup complete"
5. Verify: visit `http://YOUR_OPENCLAW_HOST:3000/google-chat-monitor/status`

---

## Verify Everything Works

Ask your OpenClaw agent:

> "Check my Google Chat — what have I missed?"

The agent should invoke `google_chat_unread` and return your recent messages.

Try sending:

> "Tell my friends I'll be 10 minutes late"

The agent should invoke `google_chat_send` with an appropriate message.

---

## HTTP Endpoints

The plugin registers these routes on the Gateway's HTTP server:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/google-chat-monitor/auth/url` | Get OAuth consent URL |
| GET | `/google-chat-monitor/auth/callback` | OAuth redirect handler |
| GET | `/google-chat-monitor/status` | Status JSON |

---

## Troubleshooting

### "Not authenticated" errors
Visit `http://YOUR_HOST:3000/google-chat-monitor/auth/url` and complete the
OAuth flow.

### No messages returned
- Verify the space ID at `/google-chat-monitor/status`
- Check that the authenticated account is a member of the target space
- Check GCP Console for API errors

### Token refresh failures
Google OAuth refresh tokens for apps in "Testing" mode expire after 7 days.
Publish the app or re-authorize periodically.

### Plugin not loading
- Check `openclaw gateway status` or Docker logs
- Ensure `google-chat-monitor` is in `plugins.entries` with `enabled: true`
- Ensure the plugin directory contains `package.json` with `openclaw.extensions`
- Run `openclaw plugins list` to verify it's detected

### better-sqlite3 build failures
The plugin uses `better-sqlite3` which requires native compilation. If running
in Docker, ensure the OpenClaw image has build tools (`python3`, `make`, `g++`).
If not, build the plugin in a separate stage (see `Dockerfile`).

---

## Comparison with Built-in Google Chat Channel

OpenClaw ships with a built-in Google Chat **channel** (`@openclaw/googlechat`).
That's a different thing:

| | Built-in Channel | This Plugin |
|--|-----------------|-------------|
| Purpose | Chat with OpenClaw via Google Chat | OpenClaw monitors a Google Chat group |
| Direction | You → Bot → Agent → Bot → You | Agent reads/sends in a group on your behalf |
| Auth | Service account + JSON key | User OAuth (your personal credentials) |
| Messages appear as | A bot/app ("OpenClaw") | You (your Google account) |
| Visibility | Only messages directed at the bot | Reads all messages passively |
| History | None — only reacts to events | Full SQLite history |

They're complementary — you can run both.

## License

MIT
