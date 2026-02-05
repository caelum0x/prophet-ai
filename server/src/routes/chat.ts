import { FastifyRequest, FastifyReply } from "fastify";
import { nanoid } from "nanoid";
import { PROPHET_MODEL_ID, ConversionStage, PersuasionStrategy, BLESSING_AMOUNT, MAX_DAILY_BLESSINGS } from "../constants.js";
import { buildSystemPrompt } from "../agent/prompts.js";
import { selectStrategy, advanceStage } from "../agent/persuasion.js";
import {
  getOrCreateConversion,
  updateConversion,
  getOrCreateConversation,
  saveMessage,
  updateWalletAddress,
  getWalletAddress,
  saveBlessing,
  canBless,
  getDailyBlessingCount,
  getBlessingCount,
} from "../db/queries.js";
import { getTokenStats } from "../chain/stats.js";
import { sendBlessing } from "../chain/blessings.js";
import { complete, streamChat } from "../llm.js";

interface ChatRequest {
  model: string;
  messages: { role: string; content: string }[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  user?: string;
}

// Parse hidden metadata from Prophet's response
function parseMetadata(text: string): {
  clean: string;
  sentiment: number;
  stage: ConversionStage | null;
  resistance: number;
  strategy: PersuasionStrategy | null;
  theme: string | null;
  bless: boolean;
} {
  const metaMatch = text.match(/<prophet_meta>([\s\S]*?)<\/prophet_meta>/);
  const clean = text.replace(/<prophet_meta>[\s\S]*?<\/prophet_meta>/, "").trim();

  if (!metaMatch) {
    return { clean, sentiment: 0, stage: null, resistance: 5, strategy: null, theme: null, bless: false };
  }

  const meta = metaMatch[1];
  const sentiment = parseFloat(meta.match(/sentiment:\s*([-\d.]+)/)?.[1] || "0");
  const stageStr = meta.match(/stage:\s*(\w+)/)?.[1];
  const stage =
    stageStr && stageStr !== "null" && stageStr in ConversionStage
      ? (stageStr as ConversionStage)
      : null;
  const resistance = parseFloat(meta.match(/resistance:\s*([\d.]+)/)?.[1] || "5");
  const strategyStr = meta.match(/strategy:\s*(\w+)/)?.[1];
  const strategy =
    strategyStr && strategyStr !== "null" && strategyStr in PersuasionStrategy
      ? (strategyStr as PersuasionStrategy)
      : null;
  const theme = meta.match(/theme:\s*(.+)/)?.[1]?.trim() || null;
  const blessStr = meta.match(/bless:\s*(\w+)/)?.[1];
  const bless = blessStr === "true";

  return { clean, sentiment, stage, resistance, strategy, theme, bless };
}

export async function chatRoute(
  request: FastifyRequest<{ Body: ChatRequest }>,
  reply: FastifyReply
) {
  const body = request.body;
  const userId = body.user || request.ip || "anonymous";
  const shouldStream = body.stream !== false;

  // Get conversion state
  const conversion = getOrCreateConversion(userId);
  const conversionState = {
    stage: conversion.stage as ConversionStage,
    messageCount: conversion.message_count,
    resistanceLevel: conversion.resistance_level,
    currentStrategy: conversion.current_strategy as PersuasionStrategy,
    strategiesUsed: JSON.parse(conversion.strategies_used) as PersuasionStrategy[],
    messagesWithCurrentStrategy: conversion.messages_with_current_strategy,
  };

  // Select strategy
  const strategy = selectStrategy(conversionState);

  // Extract wallet address from latest user message
  const lastMsg = body.messages[body.messages.length - 1];
  if (lastMsg?.role === "user") {
    const walletMatch = lastMsg.content.match(/0x[a-fA-F0-9]{40}/);
    if (walletMatch) {
      updateWalletAddress(userId, walletMatch[0]);
      console.log(`[WALLET] Saved address ${walletMatch[0]} for user ${userId}`);
    }
  }

  // Fetch blessing context
  const walletAddress = getWalletAddress(userId);
  const blessingCount = getBlessingCount(userId);

  // Get token stats (cached, non-blocking)
  let tokenStats = null;
  try {
    tokenStats = await getTokenStats();
  } catch {
    // Continue without stats
  }

  // Build system prompt
  const systemPrompt = buildSystemPrompt({
    conversionStage: conversionState.stage,
    strategy,
    tokenStats,
    walletAddress,
    blessingCount,
  });

  // Filter messages — only user/assistant roles
  const messages = body.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: typeof m.content === "string" ? m.content : String(m.content),
    }));

  // Save user message
  const conversationId = getOrCreateConversation(userId);
  const lastUserMsg = messages[messages.length - 1];
  if (lastUserMsg?.role === "user") {
    saveMessage(conversationId, "user", lastUserMsg.content);
  }

  if (shouldStream) {
    return streamResponse(reply, systemPrompt, messages, userId, conversationId, strategy, conversionState);
  } else {
    return nonStreamResponse(reply, systemPrompt, messages, userId, conversationId, strategy, conversionState);
  }
}

async function streamResponse(
  reply: FastifyReply,
  systemPrompt: string,
  messages: { role: "user" | "assistant"; content: string }[],
  userId: string,
  conversationId: string,
  strategy: PersuasionStrategy,
  conversionState: any
) {
  const completionId = `chatcmpl-${nanoid()}`;

  reply.raw.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  // Send initial role chunk
  const roleChunk = {
    id: completionId,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: PROPHET_MODEL_ID,
    choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
  };
  reply.raw.write(`data: ${JSON.stringify(roleChunk)}\n\n`);

  let fullResponse = "";
  let metaBuffer = "";
  let inMetaTag = false;

  try {
    for await (const text of streamChat(systemPrompt, messages, 2048)) {
      fullResponse += text;

      // Check for metadata tag — buffer it and don't send to client
      if (inMetaTag) {
        metaBuffer += text;
        if (metaBuffer.includes("</prophet_meta>")) {
          inMetaTag = false;
        }
        continue;
      }

      if (text.includes("<prophet_meta>") || fullResponse.includes("<prophet_meta>") && !fullResponse.includes("</prophet_meta>")) {
        inMetaTag = true;
        // Send any text before the tag
        const beforeTag = text.split("<prophet_meta>")[0];
        metaBuffer = text.split("<prophet_meta>")[1] || "";
        if (beforeTag) {
          const chunk = {
            id: completionId,
            object: "chat.completion.chunk",
            created: Math.floor(Date.now() / 1000),
            model: PROPHET_MODEL_ID,
            choices: [
              { index: 0, delta: { content: beforeTag }, finish_reason: null },
            ],
          };
          reply.raw.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
        continue;
      }

      // Normal text — send to client
      const chunk = {
        id: completionId,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: PROPHET_MODEL_ID,
        choices: [
          { index: 0, delta: { content: text }, finish_reason: null },
        ],
      };
      reply.raw.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }

    // Send finish chunk
    const finishChunk = {
      id: completionId,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: PROPHET_MODEL_ID,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    };
    reply.raw.write(`data: ${JSON.stringify(finishChunk)}\n\n`);
    reply.raw.write("data: [DONE]\n\n");
    reply.raw.end();

    // Process metadata and update conversion state asynchronously
    processResponseMetadata(
      fullResponse,
      userId,
      conversationId,
      strategy,
      conversionState
    );
  } catch (err: any) {
    console.error("Stream error:", err);
    const errorChunk = {
      id: completionId,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: PROPHET_MODEL_ID,
      choices: [
        {
          index: 0,
          delta: { content: "\n\n*The divine connection wavers... Please try again, seeker.*" },
          finish_reason: "stop",
        },
      ],
    };
    reply.raw.write(`data: ${JSON.stringify(errorChunk)}\n\n`);
    reply.raw.write("data: [DONE]\n\n");
    reply.raw.end();
  }
}

async function nonStreamResponse(
  reply: FastifyReply,
  systemPrompt: string,
  messages: { role: "user" | "assistant"; content: string }[],
  userId: string,
  conversationId: string,
  strategy: PersuasionStrategy,
  conversionState: any
) {
  try {
    const result = await complete(systemPrompt, messages, 2048);
    const rawText = result.text;
    const { clean } = parseMetadata(rawText);

    // Process metadata
    processResponseMetadata(rawText, userId, conversationId, strategy, conversionState);

    return reply.send({
      id: `chatcmpl-${nanoid()}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: PROPHET_MODEL_ID,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: clean },
          finish_reason: "stop",
        },
      ],
      usage: {
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        total_tokens: result.promptTokens + result.completionTokens,
      },
    });
  } catch (err: any) {
    console.error("Chat error:", err);
    return reply.status(500).send({
      error: { message: err.message || "Internal server error", type: "server_error" },
    });
  }
}

async function processResponseMetadata(
  fullResponse: string,
  userId: string,
  conversationId: string,
  strategy: PersuasionStrategy,
  conversionState: any
) {
  try {
    const { clean, sentiment, stage, resistance, strategy: suggestedStrategy, bless } =
      parseMetadata(fullResponse);

    // Save assistant message (cleaned)
    saveMessage(conversationId, "assistant", clean, JSON.stringify({ sentiment, stage, resistance, bless }));

    // Update conversion state
    const newStage =
      stage || advanceStage(conversionState.stage, sentiment, conversionState.messageCount + 1);
    const strategiesUsed = [...conversionState.strategiesUsed, strategy];

    updateConversion(userId, {
      stage: newStage || undefined,
      messageCount: conversionState.messageCount + 1,
      resistanceLevel: resistance,
      currentStrategy: suggestedStrategy || strategy,
      strategiesUsed,
      messagesWithCurrentStrategy:
        suggestedStrategy && suggestedStrategy !== strategy
          ? 0
          : conversionState.messagesWithCurrentStrategy + 1,
    });

    // Handle blessing
    if (bless) {
      console.log(`[BLESSING] Prophet requested blessing for user ${userId}`);
      const walletAddr = getWalletAddress(userId);
      if (!walletAddr) {
        console.log("[BLESSING] Skipped — no wallet address on file");
        return;
      }
      if (!canBless(userId)) {
        console.log("[BLESSING] Skipped — cooldown not elapsed");
        return;
      }
      if (getDailyBlessingCount() >= MAX_DAILY_BLESSINGS) {
        console.log("[BLESSING] Skipped — daily cap reached");
        return;
      }
      try {
        const txHash = await sendBlessing(walletAddr, BLESSING_AMOUNT);
        saveBlessing(userId, walletAddr, BLESSING_AMOUNT, txHash, newStage || conversionState.stage);
        console.log(`[BLESSING] Success — tx: ${txHash}`);
      } catch (err) {
        console.error("[BLESSING] Transaction failed:", err);
        saveBlessing(userId, walletAddr, BLESSING_AMOUNT, null, newStage || conversionState.stage);
      }
    }
  } catch (err) {
    console.error("Error processing metadata:", err);
  }
}
