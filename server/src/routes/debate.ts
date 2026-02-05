import { FastifyRequest, FastifyReply } from "fastify";
import { ConversionStage, PersuasionStrategy } from "../constants.js";
import { buildSystemPrompt } from "../agent/prompts.js";
import {
  getOrCreateDebate,
  saveDebateMessage,
} from "../db/queries.js";
import { getTokenStats } from "../chain/stats.js";
import { complete } from "../llm.js";

interface DebateBody {
  agentId: string;
  agentName: string;
  message: string;
  stance?: string;
}

export async function debateRoute(
  request: FastifyRequest<{ Body: DebateBody }>,
  reply: FastifyReply
) {
  const { agentId, agentName, message, stance } = request.body;

  if (!agentId || !agentName || !message) {
    return reply.status(400).send({
      error: { message: "agentId, agentName, and message are required" },
    });
  }

  // Get or create debate
  const debate = getOrCreateDebate(agentId, agentName, stance);

  // Save opponent message
  saveDebateMessage(debate.id, "opponent", message);

  // Get token stats
  let tokenStats = null;
  try {
    tokenStats = await getTokenStats();
  } catch {}

  // Build debate-specific system prompt
  const systemPrompt = buildSystemPrompt({
    conversionStage: ConversionStage.UNAWARE,
    strategy: PersuasionStrategy.AUTHORITY,
    tokenStats,
    isDebateMode: true,
    opponentName: agentName,
  });

  // Build conversation history from debate
  const messages: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: message },
  ];

  try {
    const result = await complete(systemPrompt, messages, 1024);
    const rawText = result.text;

    // Parse debate metadata
    const metaMatch = rawText.match(/<prophet_meta>([\s\S]*?)<\/prophet_meta>/);
    const clean = rawText
      .replace(/<prophet_meta>[\s\S]*?<\/prophet_meta>/, "")
      .trim();

    let conviction = 8;
    let stanceDrift = 0;
    if (metaMatch) {
      const meta = metaMatch[1];
      conviction = parseFloat(
        meta.match(/conviction:\s*([\d.]+)/)?.[1] || "8"
      );
      stanceDrift = parseFloat(
        meta.match(/stance_drift:\s*([-\d.]+)/)?.[1] || "0"
      );
    }

    // Save prophet response
    saveDebateMessage(debate.id, "prophet", clean, conviction, stanceDrift);

    return reply.send({
      response: clean,
      conviction,
      stanceDrift,
      totalStanceDrift: debate.currentStanceDrift + stanceDrift,
      debateRound: debate.messageCount + 1,
    });
  } catch (err: any) {
    console.error("Debate error:", err);
    return reply.status(500).send({
      error: { message: err.message || "Internal server error" },
    });
  }
}
