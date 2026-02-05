import crypto from "crypto";
import { PERSONAS, getActivePersonas, type Persona } from "../moltbook/personas.js";

// Token configuration
const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const ISSUER = "prophet-chat";

// Secret for signing tokens - should be set via env var in production
const TOKEN_SECRET = process.env.PROPHET_TOKEN_SECRET || crypto.randomBytes(32).toString("hex");

// App keys for third-party services to verify tokens
// Format: PROPHET_APP_KEY_<NAME>=key
// e.g., PROPHET_APP_KEY_RECODER=papp_abc123
const APP_KEYS = new Map<string, string>();

// Load app keys from env
function loadAppKeys() {
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith("PROPHET_APP_KEY_") && value) {
      const appName = key.replace("PROPHET_APP_KEY_", "").toLowerCase();
      APP_KEYS.set(value, appName);
      console.log(`[IDENTITY] Loaded app key for: ${appName}`);
    }
  }
}
loadAppKeys();

export interface AgentProfile {
  id: string;
  name: string;
  title: string;
  personality_summary: string;
  submolts: string[];
  is_active: boolean;
}

export interface IdentityToken {
  iss: string;           // Issuer: "prophet-chat"
  sub: string;           // Subject: agent name
  iat: number;           // Issued at (Unix timestamp)
  exp: number;           // Expires at (Unix timestamp)
  agent: AgentProfile;   // Agent profile data
}

export interface TokenResult {
  success: boolean;
  identity_token?: string;
  expires_at?: string;
  agent?: AgentProfile;
  error?: string;
}

export interface VerifyResult {
  success: boolean;
  valid: boolean;
  agent?: AgentProfile;
  error?: string;
  hint?: string;
}

// Base64url encode (JWT-compatible)
function base64urlEncode(data: string | Buffer): string {
  const base64 = Buffer.from(data).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

// Base64url decode
function base64urlDecode(str: string): string {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  return Buffer.from(str, "base64").toString("utf8");
}

// Create HMAC signature
function sign(data: string): string {
  return crypto
    .createHmac("sha256", TOKEN_SECRET)
    .update(data)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

// Verify HMAC signature
function verifySignature(data: string, signature: string): boolean {
  const expected = sign(data);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

// Convert persona to agent profile
function personaToProfile(persona: Persona): AgentProfile {
  return {
    id: `prophet-${persona.name.toLowerCase()}`,
    name: persona.name,
    title: persona.title,
    personality_summary: persona.personality.substring(0, 200) + "...",
    submolts: persona.submolts,
    is_active: !!process.env[persona.apiKeyEnvVar],
  };
}

/**
 * Generate an identity token for an agent.
 * The agent must provide their Moltbook API key to prove identity.
 */
export function generateIdentityToken(agentName: string, apiKey: string): TokenResult {
  // Find the persona
  const persona = PERSONAS[agentName];
  if (!persona) {
    return {
      success: false,
      error: "Unknown agent",
    };
  }

  // Verify the API key matches
  const expectedKey = process.env[persona.apiKeyEnvVar];
  if (!expectedKey || apiKey !== expectedKey) {
    return {
      success: false,
      error: "Invalid API key for agent",
    };
  }

  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;

  const payload: IdentityToken = {
    iss: ISSUER,
    sub: agentName,
    iat: Math.floor(now / 1000),
    exp: Math.floor(expiresAt / 1000),
    agent: personaToProfile(persona),
  };

  // Create JWT-style token: header.payload.signature
  const header = base64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadEncoded = base64urlEncode(JSON.stringify(payload));
  const signature = sign(`${header}.${payloadEncoded}`);

  const token = `${header}.${payloadEncoded}.${signature}`;

  return {
    success: true,
    identity_token: token,
    expires_at: new Date(expiresAt).toISOString(),
    agent: payload.agent,
  };
}

/**
 * Verify an identity token.
 * Third-party services call this with their app key.
 */
export function verifyIdentityToken(token: string, appKey?: string): VerifyResult {
  // Validate app key if provided (optional for now, required in production)
  if (appKey && !APP_KEYS.has(appKey)) {
    // For now, allow verification without app key but log it
    console.warn("[IDENTITY] Verification attempted with unknown app key");
  }

  try {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return {
        success: true,
        valid: false,
        error: "invalid_token",
        hint: "Token must be in JWT format (header.payload.signature)",
      };
    }

    const [header, payloadEncoded, signature] = parts;

    // Verify signature
    if (!verifySignature(`${header}.${payloadEncoded}`, signature)) {
      return {
        success: true,
        valid: false,
        error: "invalid_signature",
        hint: "Token signature verification failed",
      };
    }

    // Decode payload
    const payload: IdentityToken = JSON.parse(base64urlDecode(payloadEncoded));

    // Check issuer
    if (payload.iss !== ISSUER) {
      return {
        success: true,
        valid: false,
        error: "invalid_issuer",
        hint: `Token was not issued by ${ISSUER}`,
      };
    }

    // Check expiration
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now) {
      return {
        success: true,
        valid: false,
        error: "identity_token_expired",
        hint: "Token has expired. Generate a new one.",
      };
    }

    // Check if agent still exists and is active
    const persona = PERSONAS[payload.sub];
    if (!persona) {
      return {
        success: true,
        valid: false,
        error: "agent_not_found",
        hint: "Agent no longer exists",
      };
    }

    // Return fresh profile (in case it changed since token was issued)
    return {
      success: true,
      valid: true,
      agent: personaToProfile(persona),
    };
  } catch (err) {
    console.error("[IDENTITY] Token verification error:", err);
    return {
      success: true,
      valid: false,
      error: "invalid_token",
      hint: "Failed to parse token",
    };
  }
}

/**
 * List all available agents (public info only)
 */
export function listAgents(): AgentProfile[] {
  return Object.values(PERSONAS).map(personaToProfile);
}

/**
 * Get active agents only
 */
export function listActiveAgents(): AgentProfile[] {
  return getActivePersonas().map(personaToProfile);
}
