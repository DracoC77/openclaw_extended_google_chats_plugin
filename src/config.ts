/**
 * Configuration resolved from plugin config and/or environment variables.
 *
 * When running as an OpenClaw plugin, config comes from openclaw.json.
 * Environment variables serve as fallbacks for standalone/development use.
 */

export interface PluginConfig {
  googleClientId: string;
  googleClientSecret: string;
  googleChatSpaceId: string;
  oauthRedirectUri: string;
  dbPath: string;
  pollActiveInterval: number;
  pollIdleInterval: number;
  pollDecayTimeout: number;
  scopes: string[];
}

/**
 * Build configuration from the plugin config object (from openclaw.json)
 * with environment variable fallbacks.
 */
export function resolveConfig(
  pluginConfig?: Record<string, unknown>
): PluginConfig {
  return {
    googleClientId:
      str(pluginConfig, "googleClientId") ||
      process.env.GOOGLE_CLIENT_ID ||
      "",
    googleClientSecret:
      str(pluginConfig, "googleClientSecret") ||
      process.env.GOOGLE_CLIENT_SECRET ||
      "",
    googleChatSpaceId:
      str(pluginConfig, "googleChatSpaceId") ||
      process.env.GOOGLE_CHAT_SPACE_ID ||
      "",
    oauthRedirectUri:
      str(pluginConfig, "oauthRedirectUri") ||
      process.env.OAUTH_REDIRECT_URI ||
      "http://localhost:3000/google-chat-monitor/auth/callback",
    dbPath:
      str(pluginConfig, "dbPath") ||
      process.env.DB_PATH ||
      "/data/google_chat_monitor.db",
    pollActiveInterval:
      num(pluginConfig, "pollActiveInterval") ||
      intEnv("POLL_ACTIVE_INTERVAL") ||
      30,
    pollIdleInterval:
      num(pluginConfig, "pollIdleInterval") ||
      intEnv("POLL_IDLE_INTERVAL") ||
      14400,
    pollDecayTimeout:
      num(pluginConfig, "pollDecayTimeout") ||
      intEnv("POLL_DECAY_TIMEOUT") ||
      600,
    scopes: [
      "https://www.googleapis.com/auth/chat.spaces.readonly",
      "https://www.googleapis.com/auth/chat.messages",
      "https://www.googleapis.com/auth/chat.messages.create",
    ],
  };
}

function str(obj: Record<string, unknown> | undefined, key: string): string {
  const v = obj?.[key];
  return typeof v === "string" ? v : "";
}

function num(obj: Record<string, unknown> | undefined, key: string): number {
  const v = obj?.[key];
  return typeof v === "number" ? v : 0;
}

function intEnv(name: string): number {
  const v = process.env[name];
  return v ? parseInt(v, 10) : 0;
}
