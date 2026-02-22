/**
 * Configuration loaded from environment variables.
 */

export const config = {
  /** Google OAuth client ID from GCP Console */
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  /** Google OAuth client secret from GCP Console */
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  /** Google Chat space ID (e.g. "spaces/XXXXXXXXX") */
  googleChatSpaceId: process.env.GOOGLE_CHAT_SPACE_ID || "",

  /** OAuth redirect URI — user opens /auth/url, consents, Google redirects here */
  oauthRedirectUri:
    process.env.OAUTH_REDIRECT_URI || "http://localhost:3100/auth/callback",

  /** Port for the Express server (MCP SSE + OAuth routes) */
  port: parseInt(process.env.PORT || "3100", 10),

  /** Transport mode: "sse" for Docker/remote, "stdio" for local/CLI */
  transport: (process.env.TRANSPORT || "sse") as "sse" | "stdio",

  /** Polling interval in seconds when agent is active */
  pollActiveInterval: parseInt(
    process.env.POLL_ACTIVE_INTERVAL || "30",
    10
  ),
  /** Polling interval in seconds when idle (default: 4 hours) */
  pollIdleInterval: parseInt(
    process.env.POLL_IDLE_INTERVAL || "14400",
    10
  ),
  /** Seconds of inactivity before decaying from active to idle */
  pollDecayTimeout: parseInt(process.env.POLL_DECAY_TIMEOUT || "600", 10),

  /** SQLite database path — should be on a Docker volume for persistence */
  dbPath: process.env.DB_PATH || "/data/google_chat.db",

  /** Google API scopes for Chat access */
  scopes: [
    "https://www.googleapis.com/auth/chat.spaces.readonly",
    "https://www.googleapis.com/auth/chat.messages",
    "https://www.googleapis.com/auth/chat.messages.create",
  ],
} as const;
