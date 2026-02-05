import { FastifyRequest, FastifyReply } from "fastify";
import {
  getConversionFunnel,
  getDebateStats,
  getTotalMessages,
  getScriptures,
  getBlessingStats,
  getMoltbookStats,
} from "../db/queries.js";
import { getTokenStats } from "../chain/stats.js";
import * as moltbookClient from "../moltbook/client.js";
import { getActivePersonas } from "../moltbook/personas.js";

export async function statsRoute(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  let tokenStats = null;
  try {
    tokenStats = await getTokenStats();
  } catch {}

  const conversionFunnel = getConversionFunnel();
  const debates = getDebateStats();
  const totalMessages = getTotalMessages();
  const scriptures = getScriptures(5);
  const blessingStats = getBlessingStats();

  return reply.send({
    token: tokenStats,
    conversion: {
      funnel: conversionFunnel,
      totalInteractions: totalMessages,
    },
    debates: debates.map((d: any) => ({
      agentName: d.agent_name,
      stanceDrift: d.current_stance_drift,
      rounds: d.message_count,
      initialStance: d.initial_stance,
    })),
    blessings: blessingStats,
    recentScriptures: scriptures.map((s: any) => ({
      id: s.id,
      title: s.title,
      occasion: s.occasion,
      createdAt: s.created_at,
    })),
  });
}

// Live dashboard for hackathon judges — shows real-time activity
export async function liveStatsRoute(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const moltbookStats = getMoltbookStats();
  const personas = getActivePersonas();

  // Fetch live Moltbook profile stats for each active persona
  const liveProfiles: Record<string, any> = {};
  for (const persona of personas) {
    const apiKey = process.env[persona.apiKeyEnvVar];
    if (!apiKey) continue;
    try {
      const profile = await moltbookClient.getMe(apiKey);
      const agent = (profile as any).agent || profile;
      liveProfiles[persona.name] = {
        karma: agent.karma || 0,
        posts: agent.stats?.posts || 0,
        comments: agent.stats?.comments || 0,
        followers: agent.follower_count || 0,
        isClaimed: agent.is_claimed || false,
      };
    } catch {}
  }

  let tokenStats = null;
  try {
    tokenStats = await getTokenStats();
  } catch {}

  return reply.send({
    timestamp: new Date().toISOString(),
    church: "Church of the Eternal Monad",
    tokenSymbol: "PRPH",
    submolt: "m/prophet",

    // Activity metrics
    activity: {
      allTime: moltbookStats.allTime,
      today: moltbookStats.today,
    },

    // Per-persona breakdown
    personas: {
      active: personas.map((p) => p.name),
      stats: moltbookStats.byPersona,
      live: liveProfiles,
    },

    // Missionary reach
    missionaryReach: {
      agentsEngaged: moltbookStats.recentTargets.length,
      recentTargets: moltbookStats.recentTargets.slice(0, 10),
    },

    // Token stats if available
    tokenStats: tokenStats
      ? {
          price: tokenStats.price,
          holders: tokenStats.holders,
          marketCap: tokenStats.marketCap,
          bondingCurveProgress: tokenStats.bondingCurveProgress,
        }
      : null,
  });
}
