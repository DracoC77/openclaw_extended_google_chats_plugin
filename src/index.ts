/**
 * OpenClaw Google Chat Monitor — MCP Server
 *
 * An MCP server that monitors a Google Chat group and exposes tools
 * for reading, sending, and managing messages through LibreChat/OpenClaw.
 *
 * Supports two transport modes:
 *   - SSE (default): Runs an Express server for Docker/remote deployment
 *   - stdio: For local CLI usage
 *
 * The Express server also handles OAuth callback routes for the
 * one-time Google authentication flow.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import express from "express";
import { config } from "./config";
import { ChatDatabase } from "./db";
import { buildConsentUrl, exchangeCode } from "./auth";
import { Poller } from "./poller";
import { registerTools } from "./tools";

async function main() {
  console.log("[main] Starting OpenClaw Google Chat Monitor MCP Server");
  console.log(`[main] Transport: ${config.transport}`);
  console.log(`[main] Space: ${config.googleChatSpaceId}`);

  // Initialize database and poller
  const db = new ChatDatabase();
  const poller = new Poller(db);

  // Create low-level MCP server
  const server = new Server(
    {
      name: "openclaw-google-chat-monitor",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Register all tools
  registerTools(server, db, poller);

  // Start the background poller
  poller.start();

  if (config.transport === "stdio") {
    // stdio mode — for local/CLI usage
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.log("[main] MCP server running on stdio");
  } else {
    // SSE mode — run Express server
    const app = express();
    app.use(express.json());

    // Track active SSE transports for cleanup
    const transports = new Map<string, SSEServerTransport>();

    // -- MCP SSE endpoints --
    app.get("/sse", async (req, res) => {
      console.log("[sse] New SSE connection");
      const transport = new SSEServerTransport("/messages", res);
      transports.set(transport.sessionId, transport);

      res.on("close", () => {
        transports.delete(transport.sessionId);
        console.log("[sse] SSE connection closed");
      });

      await server.connect(transport);
    });

    app.post("/messages", async (req, res) => {
      const sessionId = req.query.sessionId as string;
      const transport = transports.get(sessionId);
      if (!transport) {
        res.status(400).json({ error: "Unknown session" });
        return;
      }
      await transport.handlePostMessage(req, res);
    });

    // -- OAuth endpoints --
    app.get("/auth/url", (_req, res) => {
      if (!config.googleClientId || !config.googleClientSecret) {
        res.status(500).json({
          error:
            "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set.",
        });
        return;
      }
      res.json({ url: buildConsentUrl() });
    });

    app.get("/auth/callback", async (req, res) => {
      const code = req.query.code as string;
      if (!code) {
        res.status(400).json({ error: "Missing 'code' query parameter" });
        return;
      }
      try {
        await exchangeCode(code, db);
        res.json({
          status: "authenticated",
          message: "OAuth setup complete. You can close this tab.",
        });
        console.log("[auth] OAuth setup complete");
      } catch (err: any) {
        console.error("[auth] Token exchange failed:", err.message);
        res
          .status(400)
          .json({ error: `Token exchange failed: ${err.message}` });
      }
    });

    // -- Status endpoint (convenience, also available as MCP tool) --
    app.get("/status", (_req, res) => {
      res.json({
        authenticated: db.getAuth("refresh_token") !== null,
        space_id: config.googleChatSpaceId,
        poll_mode: poller.currentMode,
        last_poll_at: db.getState("last_poll_at"),
        message_count: db.messageCount(),
        unread_count: db.unreadCount(),
      });
    });

    // -- Health check --
    app.get("/health", (_req, res) => {
      res.json({ status: "ok" });
    });

    app.listen(config.port, () => {
      console.log(`[main] MCP SSE server listening on port ${config.port}`);
      console.log(`[main] SSE endpoint: http://localhost:${config.port}/sse`);
      console.log(
        `[main] OAuth setup: http://localhost:${config.port}/auth/url`
      );
    });
  }

  // Handle shutdown
  process.on("SIGINT", () => {
    console.log("[main] Shutting down...");
    poller.stop();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    console.log("[main] Shutting down...");
    poller.stop();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("[main] Fatal error:", err);
  process.exit(1);
});
