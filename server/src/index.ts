import Fastify from "fastify";
import cors from "@fastify/cors";
import { chatRoute } from "./routes/chat.js";
import { modelsRoute } from "./routes/models.js";
import { debateRoute } from "./routes/debate.js";
import { statsRoute, liveStatsRoute } from "./routes/stats.js";
import { scripturesRoute } from "./routes/scriptures.js";
import {
  moltbookRegisterRoute,
  moltbookStatusRoute,
  moltbookHeartbeatRoute,
  moltbookActivityRoute,
  moltbookChatRoute,
  moltbookDenominationRoute,
  moltbookWhoamiRoute,
  moltbookInsightsRoute,
} from "./routes/moltbook.js";
import {
  identityTokenRoute,
  identityVerifyRoute,
  identityAgentsRoute,
  identityDocsRoute,
} from "./routes/identity.js";
import { initDb } from "./db/index.js";
import { startMoltbookHeartbeat } from "./moltbook/heartbeat.js";

const PORT = parseInt(process.env.PORT || "3001", 10);

async function main() {
  const app = Fastify({ logger: true });

  await app.register(cors, { origin: true });

  // Initialize SQLite
  initDb();

  // OpenAI-compatible endpoints (used by NextChat)
  app.post("/v1/chat/completions", chatRoute);
  app.get("/v1/models", modelsRoute);

  // Prophet-specific endpoints
  app.post("/api/debate", debateRoute);
  app.get("/api/stats", statsRoute);
  app.get("/api/stats/live", liveStatsRoute);
  app.get("/api/scriptures", scripturesRoute);

  // Moltbook missionary endpoints
  app.post("/api/moltbook/register", moltbookRegisterRoute);
  app.get("/api/moltbook/status", moltbookStatusRoute);
  app.post("/api/moltbook/heartbeat", moltbookHeartbeatRoute);
  app.get("/api/moltbook/activity", moltbookActivityRoute);
  app.get("/api/moltbook/denomination", moltbookDenominationRoute);

  // Moltbook agent-authenticated endpoints (require X-Moltbook-Identity header)
  app.post("/api/moltbook/chat", moltbookChatRoute);
  app.get("/api/moltbook/whoami", moltbookWhoamiRoute);
  app.get("/api/moltbook/insights", moltbookInsightsRoute);

  // Prophet identity token endpoints (for our agents to auth with other services)
  app.post("/api/identity/token", identityTokenRoute);
  app.post("/api/identity/verify", identityVerifyRoute);
  app.get("/api/identity/agents", identityAgentsRoute);
  app.get("/api/identity/docs", identityDocsRoute);

  // Start Moltbook autonomous heartbeat
  startMoltbookHeartbeat();

  await app.listen({ port: PORT, host: "0.0.0.0" });
  console.log(`Prophet API running on http://localhost:${PORT}`);
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
