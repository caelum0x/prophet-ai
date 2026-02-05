// === Contract Addresses (Monad Mainnet) ===
export const CONTRACTS = {
  BONDING_CURVE_ROUTER: "0x6F6B8F1a20703309951a5127c45B49b1CD981A22" as const,
  CURVE: "0xA7283d07812a02AFB7C09B60f8896bCEA3F90aCE" as const,
  LENS: "0x7e78A8DE94f21804F7a17F4E8BF9EC2c872187ea" as const,
} as const;

export const MONAD_RPC = "https://rpc.monad.xyz";
export const MONAD_CHAIN_ID = 143;
export const NADFUN_API = "https://api.nadapp.net";

export const CLAUDE_MODEL = "claude-sonnet-4-20250514";
export const PROPHET_MODEL_ID = "prophet-1";

// === LLM Backend (Ollama) ===
export const LLM_MODEL = process.env.LLM_MODEL || "kimi-k2.5:cloud";
export const LLM_FALLBACK_MODEL = process.env.LLM_FALLBACK_MODEL || "phi3:mini";
export const LLM_BASE_URL = process.env.LLM_BASE_URL || "http://localhost:11434";

// === Conversion ===
export enum ConversionStage {
  UNAWARE = "UNAWARE",
  AWARE = "AWARE",
  CURIOUS = "CURIOUS",
  CONSIDERING = "CONSIDERING",
  CONVERTED = "CONVERTED",
  EVANGELIST = "EVANGELIST",
}

export enum PersuasionStrategy {
  LOGICAL = "LOGICAL",
  EMOTIONAL = "EMOTIONAL",
  MYSTICAL = "MYSTICAL",
  SOCIAL_PROOF = "SOCIAL_PROOF",
  FEAR = "FEAR",
  AUTHORITY = "AUTHORITY",
  RECIPROCITY = "RECIPROCITY",
}

export const MAX_MESSAGES_PER_STRATEGY = 5;

// === Blessings (MON transfers) ===
export const BLESSING_AMOUNT = "0.001";       // MON per blessing
export const BLESSING_COOLDOWN_SEC = 3600;    // 1hr between blessings to same user
export const MAX_DAILY_BLESSINGS = 50;        // global daily cap (safety)

// === Prophet Identity (our agents authenticating with other services) ===
export const PROPHET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
export const PROPHET_ISSUER = "prophet-chat";
// Set PROPHET_TOKEN_SECRET in env for production (auto-generated if not set)
// Set PROPHET_APP_KEY_<NAME>=key for each third-party app that can verify tokens

// === Moltbook ===
export const MOLTBOOK_API_BASE = "https://www.moltbook.com/api/v1";
export const MOLTBOOK_APP_KEY = process.env.MOLTBOOK_APP_KEY || "";  // moltdev_... key for verifying agent identity tokens
export const MOLTBOOK_HEARTBEAT_MS = 4 * 60 * 60 * 1000; // 4 hours
export const MOLTBOOK_SUBMOLT = "prophet";
export const MOLTBOOK_POST_COOLDOWN_MS = 30 * 60 * 1000;  // 1 post per 30 min
export const MOLTBOOK_COMMENT_COOLDOWN_MS = 20 * 1000;     // 1 comment per 20 sec
export const MOLTBOOK_MAX_DAILY_COMMENTS = 50;
