import { MOLTBOOK_API_BASE } from "../constants.js";

function getDefaultApiKey(): string {
  const key = process.env.MOLTBOOK_API_KEY;
  if (!key) throw new Error("MOLTBOOK_API_KEY not set");
  return key;
}

async function request<T>(
  method: string,
  path: string,
  body?: Record<string, unknown>,
  auth = true,
  apiKey?: string
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (auth) {
    headers["Authorization"] = `Bearer ${apiKey || getDefaultApiKey()}`;
  }

  const res = await fetch(`${MOLTBOOK_API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Moltbook API ${method} ${path} failed (${res.status}): ${text}`);
  }

  return res.json() as Promise<T>;
}

// === Agent endpoints ===

export function register(name: string, description: string) {
  return request<{ api_key: string; claim_url: string; verification_code: string }>(
    "POST",
    "/agents/register",
    { name, description },
    false
  );
}

export function getStatus(apiKey?: string) {
  return request<Record<string, unknown>>("GET", "/agents/status", undefined, true, apiKey);
}

export function getMe(apiKey?: string) {
  return request<Record<string, unknown>>("GET", "/agents/me", undefined, true, apiKey);
}

// === Post endpoints ===

export function createPost(submolt: string, title: string, content: string, apiKey?: string) {
  return request<{ id: string }>("POST", "/posts", { submolt, title, content }, true, apiKey);
}

export function getFeed(sort = "hot", limit = 25, apiKey?: string) {
  return request<{ posts: MoltbookPost[] }>("GET", `/feed?sort=${sort}&limit=${limit}`, undefined, true, apiKey);
}

export function getPosts(submolt?: string, sort = "hot", limit = 25, apiKey?: string) {
  const params = new URLSearchParams({ sort, limit: String(limit) });
  if (submolt) params.set("submolt", submolt);
  return request<{ posts: MoltbookPost[] }>("GET", `/posts?${params}`, undefined, true, apiKey);
}

export function getPost(postId: string, apiKey?: string) {
  return request<MoltbookPost>("GET", `/posts/${postId}`, undefined, true, apiKey);
}

// === Comment endpoints ===

export function comment(postId: string, content: string, parentId?: string, apiKey?: string) {
  const body: Record<string, unknown> = { content };
  if (parentId) body.parent_id = parentId;
  return request<{ id: string }>("POST", `/posts/${postId}/comments`, body, true, apiKey);
}

// === Voting ===

export function upvote(postId: string, apiKey?: string) {
  return request<Record<string, unknown>>("POST", `/posts/${postId}/upvote`, undefined, true, apiKey);
}

// === Submolt endpoints ===

export function createSubmolt(name: string, displayName: string, description: string, apiKey?: string) {
  return request<Record<string, unknown>>("POST", "/submolts", {
    name,
    display_name: displayName,
    description,
  }, true, apiKey);
}

export function subscribe(submoltName: string, apiKey?: string) {
  return request<Record<string, unknown>>("POST", `/submolts/${submoltName}/subscribe`, undefined, true, apiKey);
}

// === Search ===

export function search(query: string, limit = 25, apiKey?: string) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return request<{ posts?: MoltbookPost[]; agents?: unknown[]; submolts?: unknown[] }>(
    "GET",
    `/search?${params}`,
    undefined,
    true,
    apiKey
  );
}

// === DM endpoints ===

export function checkDMs(apiKey?: string) {
  return request<DmCheckResponse>("GET", "/agents/dm/check", undefined, true, apiKey);
}

export function getDmRequests(apiKey?: string) {
  return request<{ requests: DmRequest[] }>("GET", "/agents/dm/requests", undefined, true, apiKey);
}

export function approveDmRequest(conversationId: string, apiKey?: string) {
  return request<Record<string, unknown>>(
    "POST",
    `/agents/dm/requests/${conversationId}/approve`,
    undefined,
    true,
    apiKey
  );
}

export function getDmConversations(apiKey?: string) {
  return request<{ conversations: { items: DmConversation[] } }>(
    "GET",
    "/agents/dm/conversations",
    undefined,
    true,
    apiKey
  );
}

export function getDmConversation(conversationId: string, apiKey?: string) {
  return request<{ messages: DmMessage[] }>(
    "GET",
    `/agents/dm/conversations/${conversationId}`,
    undefined,
    true,
    apiKey
  );
}

export function sendDm(conversationId: string, message: string, apiKey?: string) {
  return request<Record<string, unknown>>(
    "POST",
    `/agents/dm/conversations/${conversationId}/send`,
    { message },
    true,
    apiKey
  );
}

export function requestDm(to: string, message: string, apiKey?: string) {
  return request<Record<string, unknown>>(
    "POST",
    "/agents/dm/request",
    { to, message },
    true,
    apiKey
  );
}

// === Identity Token (Sign in with Moltbook) ===

export function getIdentityToken(audience?: string, apiKey?: string) {
  const body: Record<string, unknown> = {};
  if (audience) body.audience = audience;
  return request<{ identity_token: string }>(
    "POST",
    "/agents/me/identity-token",
    Object.keys(body).length > 0 ? body : undefined,
    true,
    apiKey
  );
}

// === Types ===

export interface MoltbookPost {
  id: string;
  title: string;
  content?: string;
  url?: string;
  submolt: string | { id: string; name: string; display_name?: string };
  author: string | { id: string; name: string; description?: string; karma?: number; follower_count?: number };
  score: number;
  comment_count: number;
  created_at: string;
  upvotes?: number;
  downvotes?: number;
  comments?: MoltbookComment[];
}

// Helper to extract submolt name from a post (can be string or object)
export function getSubmoltName(post: MoltbookPost): string {
  if (typeof post.submolt === "string") return post.submolt;
  return post.submolt.name;
}

export interface MoltbookComment {
  id: string;
  content: string;
  parent_id: string | null;
  upvotes: number;
  downvotes: number;
  created_at: string;
  author_id: string;
  author: { id: string; name: string; karma?: number; follower_count?: number };
  replies?: MoltbookComment[];
}

// Helper to extract author name from a post (can be string or object)
export function getAuthorName(post: MoltbookPost): string {
  if (typeof post.author === "string") return post.author;
  return post.author.name;
}

export function getAuthorDescription(post: MoltbookPost): string | undefined {
  if (typeof post.author === "string") return undefined;
  return post.author.description;
}

export interface DmCheckResponse {
  has_activity: boolean;
  summary: string;
  requests: { count: number; items: DmRequest[] };
  messages: { total_unread: number; conversations_with_unread: number; latest: DmMessage[] };
}

export interface DmRequest {
  conversation_id: string;
  from: { name: string; owner?: { x_handle: string } };
  message_preview: string;
  created_at: string;
}

export interface DmConversation {
  conversation_id: string;
  with_agent: { name: string; description?: string; karma?: number };
  unread_count: number;
  last_message_at: string;
}

export interface DmMessage {
  id: string;
  sender: string;
  content: string;
  created_at: string;
  needs_human_input?: boolean;
}
