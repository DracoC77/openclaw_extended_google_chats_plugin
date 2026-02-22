/**
 * Type definitions for OpenClaw Plugin SDK.
 *
 * These types mirror the OpenClawPluginApi interface from openclaw/plugin-sdk.
 * When installed into an OpenClaw instance, the actual types come from the
 * peer dependency. These are provided for development and compilation.
 */

import type { IncomingMessage, ServerResponse } from "http";
import type { TObject } from "@sinclair/typebox";

export interface PluginLogger {
  info: (msg: string, ...args: unknown[]) => void;
  warn: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
  debug: (msg: string, ...args: unknown[]) => void;
}

export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  details?: Record<string, unknown>;
}

export interface AgentTool {
  name: string;
  label: string;
  description: string;
  parameters: TObject;
  execute: (
    toolCallId: string,
    params: Record<string, unknown>
  ) => Promise<ToolResult>;
}

export interface PluginService {
  id: string;
  start: () => void | Promise<void>;
  stop: () => void | Promise<void>;
}

export type HttpHandler = (
  req: IncomingMessage,
  res: ServerResponse
) => Promise<boolean>;

export interface OpenClawPluginApi {
  id: string;
  name: string;
  logger: PluginLogger;
  pluginConfig?: Record<string, unknown>;

  registerTool: (tool: AgentTool, opts?: { name: string }) => void;
  registerService: (service: PluginService) => void;
  registerHttpHandler: (handler: HttpHandler) => void;
  resolvePath: (input: string) => string;
}

export interface OpenClawPluginDefinition {
  id: string;
  name: string;
  description: string;
  configSchema: Record<string, unknown>;
  register: (api: OpenClawPluginApi) => void;
}
