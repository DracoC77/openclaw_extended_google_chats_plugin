# OpenClaw Google Chat Monitor

An MCP (Model Context Protocol) server that lets your LibreChat/OpenClaw agent
passively monitor and interact with a Google Chat group — reading messages,
catching up on conversations, and sending replies as you.

## What It Does

- **Read messages**: "What did I miss in the group chat?"
- **Catch up**: "Summarize today's conversation"
- **Reply**: "Tell them I'll be there at 7"
- **Check status**: "Is the chat integration connected?"

Messages appear as coming from your Google account (via User OAuth), not a bot.

## How It Works

This is a refactor of the [original sidecar + skill architecture](https://github.com/DracoC77/openclaw_google_chats_interface)
into a single **MCP server** that LibreChat connects to natively.

```
┌──────────────────┐   MCP (SSE)   ┌──────────────────────────┐
│   LibreChat /    │◄─────────────►│  Google Chat Monitor     │
│   OpenClaw       │               │  (MCP Server + SQLite)   │
└──────────────────┘               └──────────┬───────────────┘
                                              │ Google Chat API
                                              ▼
                                       Your Group Chat
```

**Key differences from the original:**

| Aspect | Original (Sidecar) | This (MCP Server) |
|--------|-------------------|-------------------|
| Architecture | Python sidecar + TypeScript skill | Single TypeScript MCP server |
| Integration | REST API between skill and sidecar | Native MCP protocol — LibreChat connects directly |
| Configuration | Separate `.env` + skill install | `librechat.yaml` mcpServers entry |
| Dependencies | Python + Node.js | Node.js only |
| Communication | HTTP REST calls | MCP tool calls over SSE |

**Adaptive polling** is preserved: polls every 30s when you're actively chatting
with the agent, decays to every 4h when idle.

## Agent Tools

| Tool | Description |
|------|-------------|
| `google_chat_read` | Read recent messages (optionally filtered by time/sender) |
| `google_chat_unread` | Get unread messages since last check, auto-marks as read |
| `google_chat_send` | Send a message to the group chat as your Google account |
| `google_chat_status` | Check authentication status, polling mode, unread count |

## Project Structure

```
├── src/
│   ├── index.ts        Entry point — Express + MCP server setup
│   ├── config.ts       Environment variable configuration
│   ├── auth.ts         Google OAuth flow + token management
│   ├── chat-api.ts     Google Chat API wrapper (googleapis)
│   ├── db.ts           SQLite storage (better-sqlite3)
│   ├── poller.ts       Adaptive polling engine
│   └── tools.ts        MCP tool registrations
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── package.json
└── tsconfig.json
```

---

## Installation

### Prerequisites

- A Google account that is a member of the target group chat
- A Google Cloud project with the Chat API enabled
- Docker (for containerized deployment) or Node.js >= 20 (for local)

### Step 1: Google Cloud Project Setup

#### If you already have a GCP project

1. Go to [APIs & Services > Library](https://console.cloud.google.com/apis/library)
2. Search for **Google Chat API** and click **Enable**
3. Skip to Step 2

#### Starting from scratch

1. Go to [console.cloud.google.com](https://console.cloud.google.com/)
2. Click **Select a project** > **New Project**
3. Name it (e.g. `openclaw-google-chat`) and create it
4. Go to **APIs & Services > Library**
5. Search for **Google Chat API** and click **Enable**

### Step 2: OAuth Consent Screen

1. Go to **APIs & Services > OAuth consent screen**
2. Choose **External** user type (required for consumer Gmail)
3. Fill in the required fields:
   - **App name**: e.g. `OpenClaw Chat Bridge`
   - **User support email**: your email
   - **Developer contact email**: your email
4. Click **Save and Continue**
5. On the **Scopes** page, click **Add or Remove Scopes** and add:
   - `https://www.googleapis.com/auth/chat.spaces.readonly`
   - `https://www.googleapis.com/auth/chat.messages`
   - `https://www.googleapis.com/auth/chat.messages.create`
6. Click **Save and Continue**
7. On the **Test users** page, add your Gmail address
8. Click **Save and Continue** > **Back to Dashboard**

> While the app is in "Testing" mode, only the test users you added can
> complete the OAuth flow. This is fine for personal use.

### Step 3: Create OAuth Credentials

1. Go to **APIs & Services > Credentials**
2. Click **Create Credentials > OAuth client ID**
3. Application type: **Web application**
4. Name: e.g. `OpenClaw Chat Monitor`
5. Under **Authorized redirect URIs**, add:
   ```
   http://localhost:3100/auth/callback
   ```
   (Replace `localhost` with your server's IP/hostname if deploying remotely)
6. Click **Create**
7. Copy the **Client ID** and **Client Secret**

### Step 4: Find Your Google Chat Space ID

1. Open [Google Chat](https://mail.google.com/chat/) in a browser
2. Navigate to your group chat
3. Look at the URL — it will contain something like:
   ```
   https://mail.google.com/chat/u/0/#chat/space/AAAA_BBBBBB
   ```
4. Your space ID is `spaces/AAAA_BBBBBB`

---

## Deployment

### Option A: Docker (Recommended)

```bash
# Clone this repo
git clone https://github.com/DracoC77/openclaw_extended_google_chats_plugin.git
cd openclaw_extended_google_chats_plugin

# Configure
cp .env.example .env
# Edit .env with your Google Client ID, Client Secret, and Space ID

# Build and start
docker compose up -d

# Complete OAuth (one-time)
curl http://localhost:3100/auth/url
# Open the returned URL in your browser and grant consent
```

### Option B: Local Node.js

```bash
git clone https://github.com/DracoC77/openclaw_extended_google_chats_plugin.git
cd openclaw_extended_google_chats_plugin

npm install
npm run build

# Configure environment
cp .env.example .env
# Edit .env — set DB_PATH to a local path like ./data/google_chat.db

# Start the server
npm start

# Complete OAuth (one-time)
curl http://localhost:3100/auth/url
# Open the returned URL in your browser
```

---

## Connecting to LibreChat/OpenClaw (Docker)

### 1. Shared Docker Network

Put both LibreChat and this server on the same Docker network.

In **this project's** `docker-compose.yml`, add:
```yaml
networks:
  default:
    name: librechat-network
    external: true
```

In **LibreChat's** `docker-compose.yml` (or `docker-compose.override.yml`), add:
```yaml
networks:
  default:
    name: librechat-network
```

### 2. Configure librechat.yaml

Add the MCP server to your `librechat.yaml`:

```yaml
mcpServers:
  google-chat:
    url: http://openclaw-google-chat-monitor:3100/sse
```

If LibreChat runs on the host (not Docker), use:
```yaml
mcpServers:
  google-chat:
    url: http://localhost:3100/sse
```

### 3. Map librechat.yaml into the container

In your LibreChat `docker-compose.override.yml`:
```yaml
services:
  api:
    volumes:
      - type: bind
        source: ./librechat.yaml
        target: /app/librechat.yaml
```

### 4. Allow internal Docker networking (if needed)

If you get SSRF errors, add the container hostname to allowed domains in
`librechat.yaml`:

```yaml
mcpSettings:
  allowedDomains:
    - "openclaw-google-chat-monitor"
```

### 5. Restart LibreChat

```bash
docker compose restart
```

The `google_chat_*` tools should now be available to your agents.

---

## Using stdio Transport (Advanced)

For local CLI usage or integration with tools that prefer stdio:

```bash
TRANSPORT=stdio DB_PATH=./data/google_chat.db node dist/index.js
```

In `librechat.yaml`:
```yaml
mcpServers:
  google-chat:
    command: node
    args:
      - /path/to/openclaw_extended_google_chats_plugin/dist/index.js
    env:
      GOOGLE_CLIENT_ID: "your-client-id"
      GOOGLE_CLIENT_SECRET: "your-secret"
      GOOGLE_CHAT_SPACE_ID: "spaces/XXXXXXXXX"
      TRANSPORT: "stdio"
      DB_PATH: "/data/google_chat.db"
```

> Note: stdio mode doesn't serve HTTP routes, so you'll need to complete
> the OAuth flow separately (via SSE mode first, or by manually setting
> tokens in the database).

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `GOOGLE_CLIENT_ID` | (required) | OAuth client ID from GCP |
| `GOOGLE_CLIENT_SECRET` | (required) | OAuth client secret from GCP |
| `GOOGLE_CHAT_SPACE_ID` | (required) | Space ID, e.g. `spaces/XXXXXXXXX` |
| `OAUTH_REDIRECT_URI` | `http://localhost:3100/auth/callback` | Must match GCP config |
| `PORT` | `3100` | Server port (SSE mode) |
| `TRANSPORT` | `sse` | `sse` or `stdio` |
| `POLL_ACTIVE_INTERVAL` | `30` | Active polling interval (seconds) |
| `POLL_IDLE_INTERVAL` | `14400` | Idle polling interval (seconds, default 4h) |
| `POLL_DECAY_TIMEOUT` | `600` | Inactivity before decay to idle (seconds) |
| `DB_PATH` | `/data/google_chat.db` | SQLite database path |

## HTTP Endpoints (SSE mode)

In addition to the MCP SSE endpoint, the server exposes:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/sse` | MCP SSE connection endpoint |
| POST | `/messages` | MCP message handler |
| GET | `/auth/url` | Get OAuth consent URL |
| GET | `/auth/callback` | OAuth redirect handler |
| GET | `/status` | Health and connection info (JSON) |
| GET | `/health` | Health check |

## Verify Everything Works

Ask your LibreChat/OpenClaw agent:

> "Check my Google Chat — what have I missed?"

The agent should invoke `google_chat_unread` and return your recent messages.

Try sending:

> "Tell my friends I'll be 10 minutes late"

The agent should invoke `google_chat_send` with an appropriate message.

## Troubleshooting

### "Not authenticated" errors
Re-run the OAuth flow. Visit `http://localhost:3100/auth/url` and complete consent.

### No messages returned
- Verify the space ID: `curl http://localhost:3100/status`
- Check that the authenticated account is a member of the target space
- Check GCP Console for API errors

### Token refresh failures
Google OAuth refresh tokens for apps in "Testing" mode expire after 7 days.
Publish the app or re-authorize periodically.

### LibreChat can't connect to MCP server
- Verify both containers are on the same Docker network
- Check `docker logs openclaw-google-chat-monitor`
- Ensure the MCP server is listed in `librechat.yaml` under `mcpServers`
- Add the hostname to `mcpSettings.allowedDomains` if using SSRF protection

### Container can't reach Google APIs
Ensure the Docker container has internet access and DNS resolution.

## License

MIT
