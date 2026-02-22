/**
 * Google Chat API wrapper.
 *
 * Thin layer over the Google Chat REST API using the googleapis library
 * and user OAuth credentials.
 */

import { google, chat_v1 } from "googleapis";
import { config } from "./config";
import { loadCredentials } from "./auth";
import { ChatDatabase } from "./db";

export interface ChatMessage {
  id: string;
  sender_name: string;
  sender_email: string;
  text: string;
  created_at: string;
}

function getService(db: ChatDatabase): chat_v1.Chat {
  const auth = loadCredentials(db);
  if (!auth) {
    throw new Error(
      "Not authenticated. Complete the OAuth flow first."
    );
  }
  return google.chat({ version: "v1", auth });
}

/**
 * Return metadata for the configured space.
 */
export async function getSpaceInfo(
  db: ChatDatabase
): Promise<{ name: string; displayName: string; type: string }> {
  const chat = getService(db);
  const res = await chat.spaces.get({ name: config.googleChatSpaceId });
  return {
    name: res.data.name || "",
    displayName: res.data.displayName || "",
    type: res.data.spaceType || "",
  };
}

/**
 * Fetch messages from the configured space.
 * Returns normalised messages, oldest first.
 */
export async function listMessages(
  db: ChatDatabase,
  opts?: { after?: Date; pageSize?: number }
): Promise<ChatMessage[]> {
  const chat = getService(db);
  const allMessages: ChatMessage[] = [];
  let pageToken: string | undefined;

  let filter = "";
  if (opts?.after) {
    const ts = opts.after.toISOString().replace("Z", "000Z").slice(0, -1) + "Z";
    filter = `createTime > "${ts}"`;
  }

  const pageSize = Math.min(opts?.pageSize || 100, 1000);

  do {
    const res = await chat.spaces.messages.list({
      parent: config.googleChatSpaceId,
      pageSize,
      filter: filter || undefined,
      pageToken,
    });

    for (const msg of res.data.messages || []) {
      allMessages.push(normalize(msg));
    }

    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken);

  // API returns newest first; reverse so oldest is first
  allMessages.reverse();
  return allMessages;
}

/**
 * Send a text message to the configured space as the authenticated user.
 */
export async function sendMessage(
  db: ChatDatabase,
  text: string
): Promise<ChatMessage> {
  const chat = getService(db);
  const res = await chat.spaces.messages.create({
    parent: config.googleChatSpaceId,
    requestBody: { text },
  });
  return normalize(res.data);
}

function normalize(msg: chat_v1.Schema$Message): ChatMessage {
  return {
    id: msg.name || "",
    sender_name: msg.sender?.displayName || "Unknown",
    sender_email: (msg.sender as any)?.email || "",
    text: msg.text || "",
    created_at: msg.createTime || "",
  };
}
