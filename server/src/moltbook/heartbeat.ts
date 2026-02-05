import { MOLTBOOK_HEARTBEAT_MS } from "../constants.js";
import { runHeartbeat } from "./missionary.js";

let intervalId: ReturnType<typeof setInterval> | null = null;

export function startMoltbookHeartbeat(): void {
  if (!process.env.MOLTBOOK_API_KEY) {
    console.log("[MOLTBOOK] No MOLTBOOK_API_KEY set — heartbeat disabled");
    return;
  }

  console.log(
    `[MOLTBOOK] Heartbeat enabled — interval: ${MOLTBOOK_HEARTBEAT_MS / 1000 / 60} minutes`
  );

  // First heartbeat 30s after startup
  setTimeout(async () => {
    try {
      await runHeartbeat();
    } catch (err) {
      console.error("[MOLTBOOK] Heartbeat error:", err);
    }
  }, 30_000);

  // Recurring heartbeat
  intervalId = setInterval(async () => {
    try {
      await runHeartbeat();
    } catch (err) {
      console.error("[MOLTBOOK] Heartbeat error:", err);
    }
  }, MOLTBOOK_HEARTBEAT_MS);
}

export function stopMoltbookHeartbeat(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    console.log("[MOLTBOOK] Heartbeat stopped");
  }
}
