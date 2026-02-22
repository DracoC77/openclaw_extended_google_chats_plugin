/**
 * OpenClaw Google Chat Monitor Plugin
 *
 * A native OpenClaw plugin that passively monitors a Google Chat group
 * and exposes tools for reading, sending, and managing messages.
 *
 * Capabilities:
 *   - 4 agent tools (read, unread, send, status)
 *   - Background adaptive polling via registerService()
 *   - OAuth callback via registerHttpHandler()
 *   - SQLite message storage
 *   - Messages appear as the user (User OAuth, not a bot)
 */

import type { OpenClawPluginApi, OpenClawPluginDefinition } from "./plugin-types.js";
import { resolveConfig } from "./config.js";
import { ChatDatabase } from "./db.js";
import { Poller } from "./poller.js";
import { registerTools } from "./tools.js";
import { createHttpHandler } from "./http-handler.js";

// Read the config schema from the JSON manifest
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

let configSchema: Record<string, unknown> = {};
try {
  const dir = dirname(fileURLToPath(import.meta.url));
  const manifest = JSON.parse(
    readFileSync(join(dir, "..", "openclaw.plugin.json"), "utf-8")
  );
  configSchema = manifest.configSchema || {};
} catch {
  // Fallback — config schema will be empty
}

const plugin: OpenClawPluginDefinition = {
  id: "google-chat-monitor",
  name: "Google Chat Monitor",
  description:
    "Passively monitors a Google Chat group and exposes tools for " +
    "reading, sending, and managing messages as the authenticated user.",
  configSchema,

  register(api: OpenClawPluginApi) {
    const cfg = resolveConfig(api.pluginConfig);

    if (!cfg.googleClientId || !cfg.googleClientSecret || !cfg.googleChatSpaceId) {
      api.logger.warn(
        "google-chat-monitor: Missing required config " +
        "(googleClientId, googleClientSecret, googleChatSpaceId). " +
        "Plugin tools will be registered but won't work until configured."
      );
    }

    api.logger.info(`google-chat-monitor: Space ${cfg.googleChatSpaceId}`);
    api.logger.info(`google-chat-monitor: DB ${cfg.dbPath}`);

    // Initialize database
    const db = new ChatDatabase(cfg.dbPath);

    // Initialize adaptive poller
    const poller = new Poller(cfg, db, {
      info: (msg) => api.logger.info(`google-chat-monitor: ${msg}`),
      error: (msg) => api.logger.error(`google-chat-monitor: ${msg}`),
    });

    // Register agent tools
    registerTools(api, cfg, db, poller);

    // Register OAuth HTTP handler on the Gateway
    api.registerHttpHandler(
      createHttpHandler(cfg, db, poller, {
        info: (msg) => api.logger.info(`google-chat-monitor: ${msg}`),
        error: (msg) => api.logger.error(`google-chat-monitor: ${msg}`),
      })
    );

    // Register background polling service
    api.registerService({
      id: "google-chat-monitor",
      start() {
        poller.start();
        api.logger.info(
          "google-chat-monitor: Background polling service started"
        );
      },
      stop() {
        poller.stop();
        api.logger.info(
          "google-chat-monitor: Background polling service stopped"
        );
      },
    });
  },
};

export default plugin;
