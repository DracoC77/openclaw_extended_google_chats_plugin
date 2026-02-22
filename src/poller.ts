/**
 * Adaptive polling engine for Google Chat messages.
 *
 * State machine:
 *     IDLE  ──(tool call)──►  ACTIVE
 *     (4h)                     (30s)
 *      ▲                         │
 *      └──(10min no calls)───────┘
 */

import type { PluginConfig } from "./config.js";
import type { ChatDatabase } from "./db.js";
import { listMessages } from "./chat-api.js";

export type PollMode = "idle" | "active";

export interface PollerLogger {
  info: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
}

export class Poller {
  private cfg: PluginConfig;
  private db: ChatDatabase;
  private log: PollerLogger;
  private mode: PollMode = "idle";
  private lastToolTouch = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(cfg: PluginConfig, db: ChatDatabase, log: PollerLogger) {
    this.cfg = cfg;
    this.db = db;
    this.log = log;
  }

  get currentMode(): PollMode {
    return this.mode;
  }

  /**
   * Called when a tool is invoked — boosts to ACTIVE polling.
   */
  touch(): void {
    this.lastToolTouch = Date.now();
    if (this.mode !== "active") {
      this.log.info("Polling boosted to ACTIVE");
      this.mode = "active";
      this.scheduleNext();
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.log.info(`Poller started in ${this.mode} mode`);
    this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.log.info("Poller stopped");
  }

  private async poll(): Promise<void> {
    if (!this.running) return;

    // Check for decay: ACTIVE → IDLE after timeout
    if (this.mode === "active" && this.lastToolTouch > 0) {
      const elapsed = (Date.now() - this.lastToolTouch) / 1000;
      if (elapsed > this.cfg.pollDecayTimeout) {
        this.log.info(
          `No tool activity for ${Math.round(elapsed)}s, decaying to IDLE`
        );
        this.mode = "idle";
      }
    }

    // Perform the poll
    try {
      const latest = this.db.latestMessageTime();
      const after = latest ? new Date(latest) : undefined;
      const messages = await listMessages(this.cfg, this.db, { after });

      this.db.setState("last_poll_at", new Date().toISOString());

      if (messages.length > 0) {
        const inserted = this.db.upsertMessages(messages);
        if (inserted > 0) {
          this.log.info(`Fetched ${inserted} new message(s)`);
        }
      }
    } catch (err: any) {
      if (err.message?.includes("Not authenticated")) {
        // Silently skip — not authenticated yet
      } else {
        this.log.error(`Poll cycle failed: ${err.message || err}`);
      }
    }

    this.scheduleNext();
  }

  private scheduleNext(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    if (!this.running) return;

    const interval =
      this.mode === "active"
        ? this.cfg.pollActiveInterval
        : this.cfg.pollIdleInterval;

    this.timer = setTimeout(() => this.poll(), interval * 1000);
  }
}
