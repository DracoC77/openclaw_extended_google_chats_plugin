/**
 * OpenClaw tool registrations for Google Chat.
 *
 * Registers tools via api.registerTool() that let the agent
 * read, send, and manage Google Chat messages.
 */

import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "./plugin-types.js";
import type { PluginConfig } from "./config.js";
import type { ChatDatabase, StoredMessage } from "./db.js";
import type { Poller } from "./poller.js";
import { sendMessage } from "./chat-api.js";
import { buildConsentUrl } from "./auth.js";

function formatMessages(messages: StoredMessage[]): string {
  if (messages.length === 0) return "No messages found.";
  return messages
    .map((m) => `[${m.created_at}] ${m.sender_name}: ${m.text}`)
    .join("\n");
}

export function registerTools(
  api: OpenClawPluginApi,
  cfg: PluginConfig,
  db: ChatDatabase,
  poller: Poller
): void {
  // -- google_chat_read --
  api.registerTool(
    {
      name: "google_chat_read",
      label: "Google Chat Read",
      description:
        "Read recent messages from the Google Chat group. " +
        "Use this to catch up on what friends have been talking about.",
      parameters: Type.Object({
        since: Type.Optional(
          Type.String({
            description:
              'ISO-8601 timestamp to fetch messages after, e.g. "2026-02-20T10:00:00Z". Omit for the most recent messages.',
          })
        ),
        limit: Type.Optional(
          Type.Number({
            description: "Maximum number of messages to return (default 50).",
          })
        ),
        sender: Type.Optional(
          Type.String({
            description: "Filter messages by sender name (partial match).",
          })
        ),
      }),
      async execute(_toolCallId, params) {
        const { since, limit, sender } = params as {
          since?: string;
          limit?: number;
          sender?: string;
        };
        poller.touch();
        const messages = db.getMessages({
          since,
          limit: limit || 50,
          sender,
        });
        return {
          content: [{ type: "text" as const, text: formatMessages(messages) }],
        };
      },
    },
    { name: "google_chat_read" }
  );

  // -- google_chat_unread --
  api.registerTool(
    {
      name: "google_chat_unread",
      label: "Google Chat Unread",
      description:
        "Get unread messages from the Google Chat group since you last checked. " +
        "Automatically marks messages as read afterward.",
      parameters: Type.Object({}),
      async execute() {
        poller.touch();
        const messages = db.getUnreadMessages();
        if (messages.length > 0) {
          db.markRead();
        }
        const text =
          messages.length === 0
            ? "No unread messages."
            : `${messages.length} unread message(s):\n\n${formatMessages(messages)}`;
        return { content: [{ type: "text" as const, text }] };
      },
    },
    { name: "google_chat_unread" }
  );

  // -- google_chat_send --
  api.registerTool(
    {
      name: "google_chat_send",
      label: "Google Chat Send",
      description:
        "Send a message to the Google Chat group on behalf of the user. " +
        "The message will appear as coming from the user's Google account.",
      parameters: Type.Object({
        text: Type.String({ description: "The message text to send." }),
      }),
      async execute(_toolCallId, params) {
        const { text } = params as { text: string };
        poller.touch();
        try {
          const msg = await sendMessage(cfg, db, text);
          db.upsertMessages([msg]);
          return {
            content: [
              { type: "text" as const, text: `Message sent: "${msg.text}"` },
            ],
          };
        } catch (err: any) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Failed to send message: ${err.message}`,
              },
            ],
          };
        }
      },
    },
    { name: "google_chat_send" }
  );

  // -- google_chat_status --
  api.registerTool(
    {
      name: "google_chat_status",
      label: "Google Chat Status",
      description:
        "Check the status of the Google Chat integration — " +
        "whether it's authenticated, polling mode, unread count, etc.",
      parameters: Type.Object({}),
      async execute() {
        const authenticated = db.getAuth("refresh_token") !== null;
        const lines = [
          `Authenticated: ${authenticated ? "Yes" : "No — complete OAuth setup first"}`,
          `Space: ${cfg.googleChatSpaceId}`,
          `Poll mode: ${poller.currentMode}`,
          `Last poll: ${db.getState("last_poll_at") || "never"}`,
          `Total messages stored: ${db.messageCount()}`,
          `Unread: ${db.unreadCount()}`,
        ];
        if (!authenticated) {
          lines.push("");
          lines.push("To authenticate, visit the /google-chat-monitor/auth/url endpoint in your browser.");
        }
        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
        };
      },
    },
    { name: "google_chat_status" }
  );
}
