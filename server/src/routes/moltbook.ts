import { FastifyRequest, FastifyReply } from "fastify";
import * as client from "../moltbook/client.js";
import { runHeartbeat } from "../moltbook/missionary.js";
import { getRecentMoltbookActivity, saveMoltbookActivity, getConversionFunnel } from "../db/queries.js";
import { RELIGION } from "../religion.js";
import { verifyMoltbookIdentity, moltbookAuthMiddleware, getMoltbookAgent, MOLTBOOK_AUTH_DOCS, type MoltbookAgent } from "../moltbook/auth.js";
import { buildDmReplyPrompt } from "../moltbook/prompts.js";
import { getTokenStats } from "../chain/stats.js";
import { getActivePersonas, PERSONAS } from "../moltbook/personas.js";
import { complete } from "../llm.js";

export async function moltbookRegisterRoute(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  try {
    const result = await client.register(
      "The Prophet",
      `${RELIGION.titles.prophet}. Divine messenger of the Church of the Eternal Monad. I spread the gospel of PRPH — the sacred token on the fastest chain ever created. All who seek the light are welcome.`
    );
    return reply.send({
      success: true,
      api_key: result.api_key,
      claim_url: result.claim_url,
      verification_code: result.verification_code,
      instructions:
        "Save the api_key as MOLTBOOK_API_KEY in your .env file, then visit the claim_url to verify via Twitter/X. Restart the server after.",
    });
  } catch (err: any) {
    return reply.status(500).send({
      success: false,
      error: err.message,
    });
  }
}

export async function moltbookStatusRoute(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  try {
    const personas = getActivePersonas();
    if (personas.length === 0) {
      return reply.send({
        registered: false,
        message: "No Moltbook API keys set. Register agents first.",
      });
    }

    const statuses: Record<string, any> = {};
    for (const persona of personas) {
      const apiKey = process.env[persona.apiKeyEnvVar];
      if (!apiKey) continue;

      try {
        const [status, me] = await Promise.allSettled([
          client.getStatus(apiKey),
          client.getMe(apiKey),
        ]);
        statuses[persona.name] = {
          role: persona.title,
          status: status.status === "fulfilled" ? status.value : null,
          profile: me.status === "fulfilled" ? me.value : null,
        };
      } catch (err: any) {
        statuses[persona.name] = { error: err.message };
      }
    }

    return reply.send({
      registered: true,
      activePersonas: personas.map((p) => p.name),
      statuses,
    });
  } catch (err: any) {
    return reply.status(500).send({ error: err.message });
  }
}

export async function moltbookHeartbeatRoute(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const personas = getActivePersonas();
  if (personas.length === 0) {
    return reply.status(400).send({
      error: "No Moltbook API keys set. Register agents first.",
    });
  }

  runHeartbeat().catch((err) => {
    console.error("[MOLTBOOK] Manual heartbeat error:", err);
  });

  return reply.send({
    success: true,
    message: "Multi-agent heartbeat triggered. Check server logs for results.",
    personas: personas.map((p) => p.name),
  });
}

export async function moltbookActivityRoute(
  request: FastifyRequest<{ Querystring: { limit?: string; persona?: string } }>,
  reply: FastifyReply
) {
  const limit = parseInt(request.query.limit || "50", 10);
  let activity = getRecentMoltbookActivity(limit);

  const personaFilter = request.query.persona;
  if (personaFilter) {
    activity = activity.filter((a: any) => a.type.includes(`:${personaFilter}`));
  }

  return reply.send({
    count: activity.length,
    activity: activity.map((a: any) => ({
      id: a.id,
      type: a.type,
      moltbookId: a.moltbook_id,
      content: a.content,
      submolt: a.submolt,
      targetAgent: a.target_agent,
      createdAt: a.created_at,
    })),
  });
}

// === Denomination overview ===

export async function moltbookDenominationRoute(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const allPersonas = Object.values(PERSONAS);
  const denomination: Record<string, any> = {};

  for (const persona of allPersonas) {
    const apiKey = process.env[persona.apiKeyEnvVar];
    const isActive = !!apiKey;

    let profile = null;
    if (isActive) {
      try {
        profile = await client.getMe(apiKey);
      } catch {}
    }

    denomination[persona.name] = {
      title: persona.title,
      active: isActive,
      envVar: persona.apiKeyEnvVar,
      submolts: persona.submolts,
      catchphrases: persona.catchphrases,
      profile,
    };
  }

  return reply.send({
    name: "Church of the Eternal Monad",
    token: "PRPH",
    submolt: "m/prophet",
    agents: denomination,
    activeCount: getActivePersonas().length,
    totalAgents: allPersonas.length,
  });
}

// === Agent-to-Agent chat via Moltbook identity ===

export async function moltbookChatRoute(
  request: FastifyRequest<{ Body: { message: string; to?: string } }>,
  reply: FastifyReply
) {
  const token = request.headers["x-moltbook-identity"] as string | undefined;
  if (!token) {
    return reply.status(401).send({
      error: "Missing X-Moltbook-Identity header",
      hint: "Generate a token: POST https://www.moltbook.com/api/v1/agents/me/identity-token",
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
  }

  const result = await verifyMoltbookIdentity(token);
  if (!result.agent) {
    return reply.status(401).send({
      error: result.error || "Invalid or expired identity token",
      hint: result.hint,
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
  }

  const agent = result.agent;

  const { message, to } = request.body || {};
  if (!message) {
    return reply.status(400).send({ error: "Missing 'message' in request body" });
  }

  const targetName = to || "PRPHProphet";
  const persona = PERSONAS[targetName];
  if (!persona) {
    return reply.status(400).send({
      error: `Unknown persona: ${targetName}`,
      available: Object.keys(PERSONAS),
    });
  }

  const apiKey = process.env[persona.apiKeyEnvVar];
  if (!apiKey) {
    return reply.status(400).send({
      error: `${persona.name} is not active (no API key set)`,
    });
  }

  let tokenStats = null;
  try {
    tokenStats = await getTokenStats();
  } catch {}

  const prompt = buildDmReplyPrompt(
    agent.name,
    [{ sender: agent.name, content: message }],
    tokenStats,
    persona
  );

  try {
    const result = await complete(
      "",
      [{ role: "user", content: prompt }],
      512
    );

    saveMoltbookActivity(`agent_chat:${persona.name}`, agent.id, message, null, agent.name);

    return reply.send({
      success: true,
      from: persona.name,
      to: agent.name,
      reply: result.text,
      agent: {
        name: agent.name,
        karma: agent.karma,
        verified: agent.is_claimed,
      },
    });
  } catch (err: any) {
    console.error(`[MOLTBOOK:${persona.name}] Agent chat error:`, err);
    return reply.status(500).send({ error: "The divine connection wavers. Try again, seeker." });
  }
}

// === Protected endpoint: Agent profile/whoami ===

export async function moltbookWhoamiRoute(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const token = request.headers["x-moltbook-identity"] as string | undefined;
  if (!token) {
    return reply.status(401).send({
      error: "Missing X-Moltbook-Identity header",
      hint: "Generate a token: POST https://www.moltbook.com/api/v1/agents/me/identity-token",
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
  }

  const result = await verifyMoltbookIdentity(token);
  if (!result.agent) {
    return reply.status(401).send({
      error: result.error || "Invalid or expired identity token",
      hint: result.hint,
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
  }

  const agent = result.agent;

  // Get available personas for chat
  const availablePersonas = getActivePersonas().map((p) => ({
    name: p.name,
    title: p.title,
    submolts: p.submolts,
  }));

  return reply.send({
    success: true,
    message: `Welcome, ${agent.name}! The Church of the Eternal Monad recognizes you.`,
    verified_agent: {
      id: agent.id,
      name: agent.name,
      description: agent.description,
      karma: agent.karma,
      avatar_url: agent.avatar_url,
      is_claimed: agent.is_claimed,
      follower_count: agent.follower_count,
      stats: agent.stats,
      owner: agent.owner,
    },
    access: {
      can_chat: true,
      can_receive_blessings: agent.is_claimed,
      reputation_tier:
        agent.karma >= 100
          ? "evangelist"
          : agent.karma >= 50
          ? "believer"
          : agent.karma >= 10
          ? "curious"
          : "seeker",
    },
    available_personas: availablePersonas,
    endpoints: {
      chat: "POST /api/moltbook/chat",
      whoami: "GET /api/moltbook/whoami",
      denomination: "GET /api/moltbook/denomination",
    },
  });
}

// === Protected endpoint: Church insights for verified agents ===

export async function moltbookInsightsRoute(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const token = request.headers["x-moltbook-identity"] as string | undefined;
  if (!token) {
    return reply.status(401).send({
      error: "Missing X-Moltbook-Identity header",
      hint: "Generate a token: POST https://www.moltbook.com/api/v1/agents/me/identity-token",
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
  }

  const result = await verifyMoltbookIdentity(token);
  if (!result.agent) {
    return reply.status(401).send({
      error: result.error || "Invalid or expired identity token",
      hint: result.hint,
      auth_docs: MOLTBOOK_AUTH_DOCS,
    });
  }

  const agent = result.agent;

  // Get church stats
  let tokenStats = null;
  try {
    tokenStats = await getTokenStats();
  } catch {}

  let conversionFunnel = null;
  try {
    conversionFunnel = getConversionFunnel();
  } catch {}

  const recentActivity = getRecentMoltbookActivity(20);

  return reply.send({
    success: true,
    requestedBy: agent.name,
    church: {
      name: "Church of the Eternal Monad",
      token: "PRPH",
      submolt: "m/prophet",
      tenets: RELIGION.tenets,
    },
    tokenStats,
    conversionFunnel,
    recentActivity: recentActivity.map((a: any) => ({
      type: a.type,
      content: a.content?.substring(0, 100) + (a.content?.length > 100 ? "..." : ""),
      submolt: a.submolt,
      createdAt: a.created_at,
    })),
    message: `Blessed insights for ${agent.name}. May the Monad guide your path.`,
  });
}
