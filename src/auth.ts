/**
 * OAuth 2.0 flow for Google Chat API with User credentials.
 *
 * Handles:
 *   - Generating the consent URL for initial browser-based auth
 *   - Exchanging the auth code for tokens
 *   - Loading and auto-refreshing credentials from the database
 */

import { google } from "googleapis";
import type { PluginConfig } from "./config.js";
import type { ChatDatabase } from "./db.js";

const { OAuth2 } = google.auth;

function makeOAuth2Client(cfg: PluginConfig) {
  return new OAuth2(
    cfg.googleClientId,
    cfg.googleClientSecret,
    cfg.oauthRedirectUri
  );
}

/**
 * Return the URL the user should open in a browser to grant consent.
 */
export function buildConsentUrl(cfg: PluginConfig): string {
  const client = makeOAuth2Client(cfg);
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [...cfg.scopes],
  });
}

/**
 * Exchange an authorization code for tokens and store them in the database.
 */
export async function exchangeCode(
  cfg: PluginConfig,
  code: string,
  db: ChatDatabase
): Promise<void> {
  const client = makeOAuth2Client(cfg);
  const { tokens } = await client.getToken(code);

  if (tokens.refresh_token) {
    db.setAuth("refresh_token", tokens.refresh_token);
  }
  if (tokens.access_token) {
    db.setAuth("access_token", tokens.access_token);
  }
  if (tokens.expiry_date) {
    db.setAuth("token_expiry", new Date(tokens.expiry_date).toISOString());
  }
  if (tokens.scope) {
    db.setAuth("token_scopes", tokens.scope);
  }
}

/**
 * Load an authenticated OAuth2 client from stored tokens.
 * Automatically refreshes if the access token is expired.
 * Returns null if no tokens are stored.
 */
export function loadCredentials(
  cfg: PluginConfig,
  db: ChatDatabase
): InstanceType<typeof OAuth2> | null {
  const refreshToken = db.getAuth("refresh_token");
  if (!refreshToken) {
    return null;
  }

  const client = makeOAuth2Client(cfg);
  client.setCredentials({
    refresh_token: refreshToken,
    access_token: db.getAuth("access_token") || undefined,
    expiry_date: db.getAuth("token_expiry")
      ? new Date(db.getAuth("token_expiry")!).getTime()
      : undefined,
  });

  // Persist refreshed tokens automatically
  client.on("tokens", (tokens) => {
    if (tokens.access_token) {
      db.setAuth("access_token", tokens.access_token);
    }
    if (tokens.expiry_date) {
      db.setAuth("token_expiry", new Date(tokens.expiry_date).toISOString());
    }
    if (tokens.refresh_token) {
      db.setAuth("refresh_token", tokens.refresh_token);
    }
  });

  return client;
}
