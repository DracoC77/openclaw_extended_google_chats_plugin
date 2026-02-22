/**
 * Adaptive polling engine for Google Chat messages.
 *
 * State machine:
 *     IDLE  ──(tool call)──►  ACTIVE
 *     (4h)                     (30s)
 *      ▲                         │
 *      └──(10min no calls)───────┘
 */

import { config } from "./config";
import { ChatDatabase } from "./db";
import { listMessages } from "./chat-api";

export type PollMode = "idle" | "active";

export class Poller {
  private db: ChatDatabase;
  private mode: PollMode = "idle";
  private lastToolTouch = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(db: ChatDatabase) {
    this.db = db;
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
      console.log("[poller] Boosted to ACTIVE");
      this.mode = "active";
      // Restart the timer with the active interval
      this.scheduleNext();
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    console.log(`[poller] Started in ${this.mode} mode`);
    this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    console.log("[poller] Stopped");
  }

  private async poll(): Promise<void> {
    if (!this.running) return;

    // Check for decay: ACTIVE → IDLE after timeout
    if (this.mode === "active" && this.lastToolTouch > 0) {
      const elapsed = (Date.now() - this.lastToolTouch) / 1000;
      if (elapsed > config.pollDecayTimeout) {
        console.log(
          `[poller] No tool activity for ${Math.round(elapsed)}s, decaying to IDLE`
        );
        this.mode = "idle";
      }
    }

    // Perform the poll
    try {
      const latest = this.db.latestMessageTime();
      const after = latest ? new Date(latest) : undefined;
      const messages = await listMessages(this.db, { after });

      this.db.setState("last_poll_at", new Date().toISOString());

      if (messages.length > 0) {
        const inserted = this.db.upsertMessages(messages);
        if (inserted > 0) {
          console.log(`[poller] Fetched ${inserted} new message(s)`);
        }
      }
    } catch (err: any) {
      if (err.message?.includes("Not authenticated")) {
        // Silently skip — not authenticated yet
      } else {
        console.error("[poller] Poll cycle failed:", err.message || err);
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
        ? config.pollActiveInterval
        : config.pollIdleInterval;

    this.timer = setTimeout(() => this.poll(), interval * 1000);
  }
}
