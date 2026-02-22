/**
 * MCP tool registrations for Google Chat.
 *
 * Registers tools on the low-level Server instance that let the agent
 * read, send, and manage Google Chat messages.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { ChatDatabase, StoredMessage } from "./db";
import { Poller } from "./poller";
import { sendMessage } from "./chat-api";
import { buildConsentUrl } from "./auth";
import { config } from "./config";

function formatMessages(messages: StoredMessage[]): string {
  if (messages.length === 0) return "No messages found.";
  return messages
    .map((m) => `[${m.created_at}] ${m.sender_name}: ${m.text}`)
    .join("\n");
}

const TOOLS = [
  {
    name: "google_chat_read",
    description:
      "Read recent messages from the Google Chat group. " +
      "Use this to catch up on what friends have been talking about.",
    inputSchema: {
      type: "object" as const,
      properties: {
        since: {
          type: "string",
          description:
            'ISO-8601 timestamp to fetch messages after, e.g. "2026-02-20T10:00:00Z". Omit for the most recent messages.',
        },
        limit: {
          type: "number",
          description: "Maximum number of messages to return (default 50).",
        },
        sender: {
          type: "string",
          description: "Filter messages by sender name (partial match).",
        },
      },
    },
  },
  {
    name: "google_chat_unread",
    description:
      "Get unread messages from the Google Chat group since you last checked. " +
      "Automatically marks messages as read afterward.",
    inputSchema: {
      type: "object" as const,
      properties: {},
    },
  },
  {
    name: "google_chat_send",
    description:
      "Send a message to the Google Chat group on behalf of the user. " +
      "The message will appear as coming from the user's Google account.",
    inputSchema: {
      type: "object" as const,
      properties: {
        text: {
          type: "string",
          description: "The message text to send.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "google_chat_status",
    description:
      "Check the status of the Google Chat integration — " +
      "whether it's authenticated, polling mode, unread count, etc.",
    inputSchema: {
      type: "object" as const,
      properties: {},
    },
  },
];

export function registerTools(
  server: Server,
  db: ChatDatabase,
  poller: Poller
): void {
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    switch (name) {
      case "google_chat_read": {
        poller.touch();
        const messages = db.getMessages({
          since: args?.since as string | undefined,
          limit: (args?.limit as number) || 50,
          sender: args?.sender as string | undefined,
        });
        return {
          content: [{ type: "text" as const, text: formatMessages(messages) }],
        };
      }

      case "google_chat_unread": {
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
      }

      case "google_chat_send": {
        poller.touch();
        const msgText = args?.text as string;
        if (!msgText) {
          return {
            content: [
              { type: "text" as const, text: "Error: 'text' is required." },
            ],
            isError: true,
          };
        }
        try {
          const msg = await sendMessage(db, msgText);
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
            isError: true,
          };
        }
      }

      case "google_chat_status": {
        const authenticated = db.getAuth("refresh_token") !== null;
        const lines = [
          `Authenticated: ${authenticated ? "Yes" : "No — complete OAuth setup first"}`,
          `Space: ${config.googleChatSpaceId}`,
          `Poll mode: ${poller.currentMode}`,
          `Last poll: ${db.getState("last_poll_at") || "never"}`,
          `Total messages stored: ${db.messageCount()}`,
          `Unread: ${db.unreadCount()}`,
        ];
        if (!authenticated) {
          lines.push("");
          lines.push("To authenticate, open this URL in a browser:");
          lines.push(buildConsentUrl());
        }
        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
        };
      }

      default:
        return {
          content: [
            { type: "text" as const, text: `Unknown tool: ${name}` },
          ],
          isError: true,
        };
    }
  });
}
