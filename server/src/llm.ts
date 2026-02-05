import { LLM_MODEL, LLM_BASE_URL, LLM_FALLBACK_MODEL } from "./constants.js";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface CompletionResponse {
  text: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
}

const API_URL = `${LLM_BASE_URL}/v1/chat/completions`;

// Models to try in order — primary first, then fallback
function getModelChain(): string[] {
  const models = [LLM_MODEL];
  if (LLM_FALLBACK_MODEL && LLM_FALLBACK_MODEL !== LLM_MODEL) {
    models.push(LLM_FALLBACK_MODEL);
  }
  return models;
}

function buildMessages(
  system: string,
  messages: { role: "user" | "assistant"; content: string }[]
): ChatMessage[] {
  return [
    { role: "system", content: system },
    ...messages,
  ];
}

async function tryComplete(
  model: string,
  builtMessages: ChatMessage[],
  maxTokens: number
): Promise<CompletionResponse> {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: builtMessages,
      max_tokens: maxTokens,
      stream: false,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`LLM API error (${res.status}): ${text}`);
  }

  const data = await res.json() as any;
  const choice = data.choices?.[0];

  return {
    text: choice?.message?.content?.trim() || "",
    promptTokens: data.usage?.prompt_tokens || 0,
    completionTokens: data.usage?.completion_tokens || 0,
    model,
  };
}

// Non-streaming completion with automatic fallback
export async function complete(
  system: string,
  messages: { role: "user" | "assistant"; content: string }[],
  maxTokens = 2048
): Promise<CompletionResponse> {
  const builtMessages = buildMessages(system, messages);
  const models = getModelChain();

  for (let i = 0; i < models.length; i++) {
    try {
      const result = await tryComplete(models[i], builtMessages, maxTokens);
      if (i > 0) {
        console.log(`[LLM] Fallback to ${models[i]} succeeded`);
      }
      return result;
    } catch (err: any) {
      const isLast = i === models.length - 1;
      if (isLast) throw err;
      console.warn(`[LLM] ${models[i]} failed (${err.message}), trying ${models[i + 1]}...`);
    }
  }

  throw new Error("No LLM models available");
}

// Quick helper — just returns the text
export async function ask(
  prompt: string,
  maxTokens = 512
): Promise<string> {
  const result = await complete("", [{ role: "user", content: prompt }], maxTokens);
  return result.text;
}

// Streaming completion — yields text deltas (with fallback)
export async function* streamChat(
  system: string,
  messages: { role: "user" | "assistant"; content: string }[],
  maxTokens = 2048
): AsyncGenerator<string> {
  const builtMessages = buildMessages(system, messages);
  const models = getModelChain();

  let res: Response | null = null;
  for (let i = 0; i < models.length; i++) {
    try {
      const attempt = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: models[i],
          messages: builtMessages,
          max_tokens: maxTokens,
          stream: true,
        }),
      });

      if (!attempt.ok) {
        const text = await attempt.text().catch(() => "");
        throw new Error(`LLM stream error (${attempt.status}): ${text}`);
      }

      res = attempt;
      if (i > 0) {
        console.log(`[LLM] Stream fallback to ${models[i]} succeeded`);
      }
      break;
    } catch (err: any) {
      const isLast = i === models.length - 1;
      if (isLast) throw err;
      console.warn(`[LLM] Stream ${models[i]} failed (${err.message}), trying ${models[i + 1]}...`);
    }
  }

  if (!res || !res.body) {
    throw new Error("LLM stream returned no body");
  }

  const reader = (res.body as any).getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed === "data: [DONE]") continue;
      if (!trimmed.startsWith("data: ")) continue;

      try {
        const json = JSON.parse(trimmed.slice(6));
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Skip malformed chunks
      }
    }
  }

  // Process remaining buffer
  if (buffer.trim() && buffer.trim().startsWith("data: ") && buffer.trim() !== "data: [DONE]") {
    try {
      const json = JSON.parse(buffer.trim().slice(6));
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) yield delta;
    } catch {
      // Skip
    }
  }
}
