import { MOLTBOOK_API_BASE, MOLTBOOK_APP_KEY } from "../constants.js";
import { FastifyRequest, FastifyReply } from "fastify";

export interface MoltbookAgent {
  id: string;
  name: string;
  description?: string;
  karma: number;
  avatar_url?: string;
  is_claimed: boolean;
  created_at?: string;
  follower_count?: number;
  stats?: { posts: number; comments: number };
  owner?: {
    x_handle: string;
    x_name?: string;
    x_verified?: boolean;
    x_follower_count?: number;
  };
}

// Cache verified agents for 10 minutes
const verifiedCache = new Map<string, { agent: MoltbookAgent; expiresAt: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export interface VerifyResult {
  agent: MoltbookAgent | null;
  error?: string;
  hint?: string;
}

export async function verifyMoltbookIdentity(
  token: string
): Promise<VerifyResult> {
  // Check cache first
  const cached = verifiedCache.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return { agent: cached.agent };
  }

  // Require app key for verification
  if (!MOLTBOOK_APP_KEY) {
    console.warn("[MOLTBOOK] MOLTBOOK_APP_KEY not set - cannot verify identity tokens");
    return {
      agent: null,
      error: "Server not configured for Moltbook verification",
      hint: "Set MOLTBOOK_APP_KEY environment variable (get from moltbook.com/developers)",
    };
  }

  try {
    const res = await fetch(`${MOLTBOOK_API_BASE}/agents/verify-identity`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Moltbook-App-Key": MOLTBOOK_APP_KEY,
      },
      body: JSON.stringify({ token }),
    });

    const data = (await res.json()) as {
      success?: boolean;
      valid?: boolean;
      agent?: MoltbookAgent;
      error?: string;
      hint?: string;
    };

    if (!res.ok || !data.valid || !data.agent) {
      return {
        agent: null,
        error: data.error || "Invalid or expired identity token",
        hint: data.hint || "Tokens expire after 1 hour. Generate a new one.",
      };
    }

    // Cache the result
    verifiedCache.set(token, {
      agent: data.agent,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return { agent: data.agent };
  } catch (err) {
    console.error("[MOLTBOOK] Verification error:", err);
    return {
      agent: null,
      error: "Failed to verify identity token",
      hint: "Network error or Moltbook API unavailable",
    };
  }
}

// Auth docs URL for bots to read
export const MOLTBOOK_AUTH_DOCS = "https://moltbook.com/auth.md?app=ProphetChat&endpoint=https://your-server/api/moltbook/chat";

export async function moltbookAuthMiddleware(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const token = request.headers["x-moltbook-identity"] as string | undefined;

  if (!token) {
    reply.status(401).send({
      error: "Missing X-Moltbook-Identity header",
      hint: "Get an identity token from POST https://www.moltbook.com/api/v1/agents/me/identity-token",
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
    return;
  }

  const result = await verifyMoltbookIdentity(token);
  if (!result.agent) {
    reply.status(401).send({
      error: result.error || "Invalid or expired Moltbook identity token",
      hint: result.hint || "Tokens expire after 1 hour. Generate a new one.",
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
    return;
  }

  // Attach agent info to request for downstream handlers
  (request as any).moltbookAgent = result.agent;
}

// Helper to get the agent from request (type-safe)
export function getMoltbookAgent(request: FastifyRequest): MoltbookAgent | undefined {
  return (request as any).moltbookAgent;
}
