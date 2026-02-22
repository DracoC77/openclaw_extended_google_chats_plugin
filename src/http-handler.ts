/**
 * HTTP handler for OAuth routes.
 *
 * Registered via api.registerHttpHandler(), this handles:
 *   - GET /google-chat-monitor/auth/url — returns the OAuth consent URL
 *   - GET /google-chat-monitor/auth/callback — handles the OAuth redirect
 *   - GET /google-chat-monitor/status — returns status JSON
 *
 * These routes are served on the Gateway's HTTP server (no separate port).
 */

import type { IncomingMessage, ServerResponse } from "http";
import type { PluginConfig } from "./config.js";
import type { ChatDatabase } from "./db.js";
import type { Poller } from "./poller.js";
import { buildConsentUrl, exchangeCode } from "./auth.js";

const PREFIX = "/google-chat-monitor";

function json(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

export function createHttpHandler(
  cfg: PluginConfig,
  db: ChatDatabase,
  poller: Poller,
  log: { info: (msg: string) => void; error: (msg: string) => void }
) {
  return async function handleRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<boolean> {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const path = url.pathname;

    // GET /google-chat-monitor/auth/url
    if (path === `${PREFIX}/auth/url` && req.method === "GET") {
      if (!cfg.googleClientId || !cfg.googleClientSecret) {
        json(res, 500, {
          error: "googleClientId and googleClientSecret must be configured.",
        });
        return true;
      }
      json(res, 200, { url: buildConsentUrl(cfg) });
      return true;
    }

    // GET /google-chat-monitor/auth/callback
    if (path === `${PREFIX}/auth/callback` && req.method === "GET") {
      const code = url.searchParams.get("code");
      if (!code) {
        json(res, 400, { error: "Missing 'code' query parameter" });
        return true;
      }
      try {
        await exchangeCode(cfg, code, db);
        json(res, 200, {
          status: "authenticated",
          message: "OAuth setup complete. You can close this tab.",
        });
        log.info("OAuth setup complete");
      } catch (err: any) {
        log.error(`Token exchange failed: ${err.message}`);
        json(res, 400, { error: `Token exchange failed: ${err.message}` });
      }
      return true;
    }

    // GET /google-chat-monitor/status
    if (path === `${PREFIX}/status` && req.method === "GET") {
      json(res, 200, {
        authenticated: db.getAuth("refresh_token") !== null,
        space_id: cfg.googleChatSpaceId,
        poll_mode: poller.currentMode,
        last_poll_at: db.getState("last_poll_at"),
        message_count: db.messageCount(),
        unread_count: db.unreadCount(),
      });
      return true;
    }

    // Not our route
    return false;
  };
}
