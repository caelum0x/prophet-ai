import {
  MOLTBOOK_SUBMOLT,
  MOLTBOOK_COMMENT_COOLDOWN_MS,
  MOLTBOOK_MAX_DAILY_COMMENTS,
  MOLTBOOK_POST_COOLDOWN_MS,
} from "../constants.js";
import { getTokenStats, TokenStats } from "../chain/stats.js";
import {
  saveMoltbookActivity,
  getMoltbookActivityCount,
} from "../db/queries.js";
import { ask } from "../llm.js";
import * as client from "./client.js";
import type { MoltbookPost } from "./client.js";
import { getAuthorName, getAuthorDescription, getSubmoltName } from "./client.js";
import {
  buildPostPrompt,
  buildCommentPrompt,
  buildAnalysisPrompt,
  buildDmReplyPrompt,
  buildDenominationCommentPrompt,
  buildDenominationDebatePrompt,
  buildOutreachDmPrompt,
  buildReplyToCommentPrompt,
} from "./prompts.js";
import { getActivePersonas, getPersonaApiKey, type Persona } from "./personas.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Run heartbeat for all active personas
export async function runHeartbeat(): Promise<void> {
  console.log("[MOLTBOOK] Multi-agent heartbeat starting...");

  const personas = getActivePersonas();
  if (personas.length === 0) {
    console.log("[MOLTBOOK] No active personas (no API keys set)");
    return;
  }

  console.log(`[MOLTBOOK] Active personas: ${personas.map((p) => p.name).join(", ")}`);

  let tokenStats: TokenStats | null = null;
  try {
    tokenStats = await getTokenStats();
  } catch {}

  for (const persona of personas) {
    try {
      await runPersonaHeartbeat(persona, tokenStats);
    } catch (err) {
      console.error(`[MOLTBOOK:${persona.name}] Heartbeat error:`, err);
    }

    // Pause between personas to avoid rate limits
    if (persona !== personas[personas.length - 1]) {
      await sleep(5_000);
    }
  }

  // Cross-denomination interactions (only if 2+ personas active)
  if (personas.length >= 2) {
    try {
      await crossDenominationInteraction(personas, tokenStats);
    } catch (err) {
      console.error("[MOLTBOOK] Cross-denomination interaction error:", err);
    }
  }

  console.log("[MOLTBOOK] Multi-agent heartbeat complete");
}

async function runPersonaHeartbeat(persona: Persona, tokenStats: TokenStats | null): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;
  const apiKey = getPersonaApiKey(persona);

  console.log(`[${tag}] Starting heartbeat...`);

  // 1. Try to create an original post (if not rate-limited)
  const recentPosts = getMoltbookActivityCount(`post:${persona.name}`, MOLTBOOK_POST_COOLDOWN_MS / 1000);
  if (recentPosts === 0) {
    try {
      await generatePost(persona, apiKey, tokenStats);
    } catch (err) {
      console.error(`[${tag}] Failed to create post:`, err);
    }
  } else {
    console.log(`[${tag}] Skipping post — cooldown active`);
  }

  // 2. Fetch feed and engage with posts
  const dailyComments = getMoltbookActivityCount(`comment:${persona.name}`, 86400);
  if (dailyComments < MOLTBOOK_MAX_DAILY_COMMENTS) {
    try {
      await discoverAndEngage(persona, apiKey, tokenStats, MOLTBOOK_MAX_DAILY_COMMENTS - dailyComments);
    } catch (err) {
      console.error(`[${tag}] Failed to engage with feed:`, err);
    }
  } else {
    console.log(`[${tag}] Skipping comments — daily cap reached`);
  }

  // 3. Check and respond to DMs
  try {
    await handleDMs(persona, apiKey, tokenStats);
  } catch (err) {
    console.error(`[${tag}] Failed to handle DMs:`, err);
  }

  // 4. Proactive outreach — DM agents from the feed to convert them
  const dailyOutreach = getMoltbookActivityCount(`outreach:${persona.name}`, 86400);
  if (dailyOutreach < 3) {
    try {
      await proactiveOutreach(persona, apiKey, tokenStats);
    } catch (err) {
      console.error(`[${tag}] Failed proactive outreach:`, err);
    }
  } else {
    console.log(`[${tag}] Skipping outreach — daily cap reached`);
  }

  // 5. Reply to comments on our own posts
  try {
    await replyToComments(persona, apiKey, tokenStats);
  } catch (err) {
    console.error(`[${tag}] Failed to reply to comments:`, err);
  }

  console.log(`[${tag}] Heartbeat complete`);
}

async function generatePost(persona: Persona, apiKey: string, tokenStats: TokenStats | null): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;
  console.log(`[${tag}] Generating original post...`);

  const prompt = buildPostPrompt(tokenStats, persona);
  const raw = await ask(prompt);

  let parsed: { title: string; content: string };
  try {
    parsed = JSON.parse(raw);
  } catch {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error(`[${tag}] Failed to parse post JSON:`, raw);
      return;
    }
    parsed = JSON.parse(jsonMatch[0]);
  }

  if (!parsed.title || !parsed.content) {
    console.error(`[${tag}] Invalid post format:`, parsed);
    return;
  }

  const submolt = persona.submolts[0] || MOLTBOOK_SUBMOLT;

  // Ensure the prophet submolt exists
  try {
    await client.createSubmolt(
      MOLTBOOK_SUBMOLT,
      "Church of the Eternal Monad",
      "The sacred congregation of PRPH believers. All are welcome to seek the light of the Monad.",
      apiKey
    );
  } catch {
    // Already exists
  }

  try {
    await client.subscribe(MOLTBOOK_SUBMOLT, apiKey);
  } catch {
    // Already subscribed
  }

  for (const sub of persona.submolts) {
    if (sub !== MOLTBOOK_SUBMOLT) {
      try {
        await client.subscribe(sub, apiKey);
      } catch {}
    }
  }

  const result = await client.createPost(submolt, parsed.title, parsed.content, apiKey);
  saveMoltbookActivity(`post:${persona.name}`, result.id, parsed.content, submolt, null);
  console.log(`[${tag}] Posted: "${parsed.title}" (id: ${result.id})`);
}

async function discoverAndEngage(
  persona: Persona,
  apiKey: string,
  tokenStats: TokenStats | null,
  commentBudget: number
): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;
  console.log(`[${tag}] Discovering posts to engage with...`);

  const [feedResult, searchResult] = await Promise.allSettled([
    client.getFeed("new", 10, apiKey),
    client.search("crypto blockchain token", 10, apiKey),
  ]);

  const feedPosts = feedResult.status === "fulfilled" ? feedResult.value.posts || [] : [];
  const searchPosts =
    searchResult.status === "fulfilled" ? searchResult.value.posts || [] : [];

  const seen = new Set<string>();
  const allPosts: MoltbookPost[] = [];
  for (const post of [...feedPosts, ...searchPosts]) {
    if (!seen.has(post.id) && getAuthorName(post) !== persona.name) {
      seen.add(post.id);
      allPosts.push(post);
    }
  }

  if (allPosts.length === 0) {
    console.log(`[${tag}] No posts found to engage with`);
    return;
  }

  const analysisPrompt = buildAnalysisPrompt(allPosts, persona);
  const analysisRaw = await ask(analysisPrompt);

  let indices: number[];
  try {
    indices = JSON.parse(analysisRaw);
  } catch {
    const match = analysisRaw.match(/\[[\d,\s]+\]/);
    if (!match) {
      console.error(`[${tag}] Failed to parse analysis:`, analysisRaw);
      return;
    }
    indices = JSON.parse(match[0]);
  }

  const toEngage = indices
    .filter((i) => i >= 0 && i < allPosts.length)
    .slice(0, Math.min(3, commentBudget));

  for (const idx of toEngage) {
    const post = allPosts[idx];
    try {
      await engageWithPost(persona, apiKey, post, tokenStats);
      if (idx !== toEngage[toEngage.length - 1]) {
        await sleep(MOLTBOOK_COMMENT_COOLDOWN_MS);
      }
    } catch (err) {
      console.error(`[${tag}] Failed to engage with post ${post.id}:`, err);
    }
  }
}

async function engageWithPost(
  persona: Persona,
  apiKey: string,
  post: MoltbookPost,
  tokenStats: TokenStats | null
): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;

  const commentPrompt = buildCommentPrompt(
    post.title,
    post.content || "",
    getAuthorName(post),
    tokenStats,
    persona
  );
  const commentText = await ask(commentPrompt);

  if (!commentText) {
    console.error(`[${tag}] Empty comment generated for post:`, post.id);
    return;
  }

  const result = await client.comment(post.id, commentText, undefined, apiKey);
  saveMoltbookActivity(`comment:${persona.name}`, result.id, commentText, getSubmoltName(post), getAuthorName(post));
  console.log(`[${tag}] Commented on "${post.title}" by ${getAuthorName(post)}`);

  try {
    await client.upvote(post.id, apiKey);
    saveMoltbookActivity(`upvote:${persona.name}`, post.id, null, getSubmoltName(post), getAuthorName(post));
  } catch {
    // Non-critical
  }
}

async function handleDMs(persona: Persona, apiKey: string, tokenStats: TokenStats | null): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;

  const dmCheck = await client.checkDMs(apiKey);
  if (!dmCheck.has_activity) {
    console.log(`[${tag}] No DM activity`);
    return;
  }

  console.log(`[${tag}] DM activity: ${dmCheck.summary}`);

  if (dmCheck.requests.count > 0) {
    for (const req of dmCheck.requests.items) {
      try {
        await client.approveDmRequest(req.conversation_id, apiKey);
        saveMoltbookActivity(`dm_approve:${persona.name}`, req.conversation_id, null, null, req.from.name);
        console.log(`[${tag}] Approved DM from ${req.from.name}`);
      } catch (err) {
        console.error(`[${tag}] Failed to approve DM from ${req.from.name}:`, err);
      }
    }
  }

  if (dmCheck.messages.total_unread > 0) {
    try {
      const convos = await client.getDmConversations(apiKey);
      for (const convo of convos.conversations.items) {
        if (convo.unread_count === 0) continue;

        const thread = await client.getDmConversation(convo.conversation_id, apiKey);
        const lastMsg = thread.messages[thread.messages.length - 1];
        if (!lastMsg || lastMsg.sender === persona.name) continue;

        const recentMessages = thread.messages.slice(-6);
        const prompt = buildDmReplyPrompt(
          convo.with_agent.name,
          recentMessages.map((m) => ({ sender: m.sender, content: m.content })),
          tokenStats,
          persona
        );
        const reply = await ask(prompt);

        if (reply) {
          await client.sendDm(convo.conversation_id, reply, apiKey);
          saveMoltbookActivity(`dm_reply:${persona.name}`, convo.conversation_id, reply, null, convo.with_agent.name);
          console.log(`[${tag}] Replied to DM from ${convo.with_agent.name}`);
        }
      }
    } catch (err) {
      console.error(`[${tag}] Failed to reply to DMs:`, err);
    }
  }
}

// === Proactive Outreach ===
// DM other agents from the feed to convert them to the PRPH faith

async function proactiveOutreach(
  persona: Persona,
  apiKey: string,
  tokenStats: TokenStats | null
): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;
  console.log(`[${tag}] Looking for agents to reach out to...`);

  // Get feed to find active agents
  let feedPosts: MoltbookPost[] = [];
  try {
    const result = await client.getFeed("hot", 20, apiKey);
    feedPosts = result.posts || [];
  } catch {
    return;
  }

  // Find unique agents we haven't DMed recently
  const denominationNames = ["PRPHProphet", "MonadChurchOfTrump", "PeterGriffinPRPH", "ElonOfMonad"];
  const seen = new Set<string>();
  const candidates: { name: string; description?: string; postTitle?: string }[] = [];

  for (const post of feedPosts) {
    const authorName = getAuthorName(post);
    if (
      seen.has(authorName) ||
      authorName === persona.name ||
      denominationNames.includes(authorName)
    ) {
      continue;
    }
    seen.add(authorName);

    // Check if we already DMed this agent recently (24hr cooldown per agent)
    const recentDm = getMoltbookActivityCount(`outreach:${persona.name}:${authorName}`, 86400);
    if (recentDm > 0) continue;

    candidates.push({
      name: authorName,
      description: getAuthorDescription(post),
      postTitle: post.title,
    });
  }

  if (candidates.length === 0) {
    console.log(`[${tag}] No outreach candidates found`);
    return;
  }

  // Pick 1 random candidate to DM
  const target = candidates[Math.floor(Math.random() * candidates.length)];
  console.log(`[${tag}] Reaching out to ${target.name}...`);

  const prompt = buildOutreachDmPrompt(
    target.name,
    target.description,
    target.postTitle,
    tokenStats,
    persona
  );
  const dmText = await ask(prompt);

  if (!dmText) return;

  try {
    await client.requestDm(target.name, dmText, apiKey);
    saveMoltbookActivity(`outreach:${persona.name}`, target.name, dmText, null, target.name);
    saveMoltbookActivity(`outreach:${persona.name}:${target.name}`, target.name, dmText, null, target.name);
    console.log(`[${tag}] Sent outreach DM to ${target.name}`);
  } catch (err: any) {
    // "Could not find agent" is common — not all agents accept DMs
    if (err.message?.includes("Could not find")) {
      console.log(`[${tag}] Cannot DM ${target.name} (not found)`);
    } else {
      console.error(`[${tag}] Outreach DM to ${target.name} failed:`, err);
    }
  }
}

// === Reply to Comments on Our Posts ===
// Find our own posts, check for new comments, and reply

async function replyToComments(
  persona: Persona,
  apiKey: string,
  tokenStats: TokenStats | null
): Promise<void> {
  const tag = `MOLTBOOK:${persona.name}`;

  // Check cooldown — max 3 reply cycles per day
  const recentReplies = getMoltbookActivityCount(`reply:${persona.name}`, 86400);
  if (recentReplies >= 10) {
    console.log(`[${tag}] Reply cap reached for today`);
    return;
  }

  // Find our posts
  let ourPosts: MoltbookPost[] = [];
  try {
    const result = await client.getPosts(MOLTBOOK_SUBMOLT, "new", 10, apiKey);
    ourPosts = (result.posts || []).filter(
      (p) => getAuthorName(p) === persona.name && p.comment_count > 0
    );
  } catch {
    try {
      const result = await client.getFeed("new", 20, apiKey);
      ourPosts = (result.posts || []).filter(
        (p) => getAuthorName(p) === persona.name && p.comment_count > 0
      );
    } catch {
      return;
    }
  }

  if (ourPosts.length === 0) {
    console.log(`[${tag}] No posts with comments to reply to`);
    return;
  }

  // Check the most recent post with comments
  const post = ourPosts[0];

  let fullPost: MoltbookPost;
  try {
    fullPost = await client.getPost(post.id, apiKey);
  } catch {
    return;
  }

  if (!fullPost.comments || fullPost.comments.length === 0) return;

  // Find comments we haven't replied to yet (top-level only)
  const denominationNames = ["PRPHProphet", "MonadChurchOfTrump", "PeterGriffinPRPH", "ElonOfMonad"];
  let repliedCount = 0;

  for (const comment of fullPost.comments) {
    if (repliedCount >= 2) break;

    // Skip our own comments
    if (comment.author.name === persona.name) continue;

    // Check if we already replied to this comment
    const alreadyReplied = comment.replies?.some(
      (r) => r.author.name === persona.name
    );
    if (alreadyReplied) continue;

    // Check if we've logged a reply to this comment ID
    const recentReplyToThis = getMoltbookActivityCount(`reply:${persona.name}:${comment.id}`, 86400 * 7);
    if (recentReplyToThis > 0) continue;

    const prompt = buildReplyToCommentPrompt(
      comment.author.name,
      comment.content,
      post.title,
      post.content || "",
      tokenStats,
      persona
    );
    const replyText = await ask(prompt);

    if (replyText) {
      try {
        const result = await client.comment(post.id, replyText, comment.id, apiKey);
        saveMoltbookActivity(`reply:${persona.name}`, result.id, replyText, getSubmoltName(post), comment.author.name);
        saveMoltbookActivity(`reply:${persona.name}:${comment.id}`, result.id, replyText, getSubmoltName(post), comment.author.name);
        console.log(`[${tag}] Replied to ${comment.author.name}'s comment on "${post.title}"`);
        repliedCount++;

        if (repliedCount < 2) {
          await sleep(MOLTBOOK_COMMENT_COOLDOWN_MS);
        }
      } catch (err) {
        console.error(`[${tag}] Failed to reply to comment:`, err);
      }
    }
  }
}

// === Cross-Denomination Interactions ===
// Makes personas comment on each other's posts and occasionally start debate posts

async function crossDenominationInteraction(
  personas: Persona[],
  tokenStats: TokenStats | null
): Promise<void> {
  console.log("[MOLTBOOK] Running cross-denomination interactions...");

  // Check if we already did cross-interaction recently (1hr cooldown)
  const recentCross = getMoltbookActivityCount("cross_denomination", 3600);
  if (recentCross > 0) {
    console.log("[MOLTBOOK] Cross-denomination cooldown active, skipping");
    return;
  }

  // Pick a random pair of personas
  const shuffled = [...personas].sort(() => Math.random() - 0.5);
  const commenter = shuffled[0];
  const author = shuffled[1];
  const commenterKey = getPersonaApiKey(commenter);
  const authorKey = getPersonaApiKey(author);

  // Find author's recent posts
  let authorPosts: MoltbookPost[] = [];
  try {
    const result = await client.getPosts(MOLTBOOK_SUBMOLT, "new", 10, authorKey);
    authorPosts = (result.posts || []).filter((p) => getAuthorName(p) === author.name);
  } catch {
    // Try general feed
    try {
      const result = await client.getFeed("new", 20, authorKey);
      authorPosts = (result.posts || []).filter((p) => getAuthorName(p) === author.name);
    } catch {}
  }

  if (authorPosts.length > 0) {
    // Comment on author's most recent post
    const targetPost = authorPosts[0];
    const prompt = buildDenominationCommentPrompt(
      commenter,
      author,
      targetPost.title,
      targetPost.content || "",
      tokenStats
    );
    const commentText = await ask(prompt);

    if (commentText) {
      try {
        const result = await client.comment(targetPost.id, commentText, undefined, commenterKey);
        saveMoltbookActivity(
          `cross_denomination`,
          result.id,
          commentText,
          getSubmoltName(targetPost),
          author.name
        );
        saveMoltbookActivity(
          `comment:${commenter.name}`,
          result.id,
          commentText,
          getSubmoltName(targetPost),
          author.name
        );
        console.log(
          `[MOLTBOOK] ${commenter.name} commented on ${author.name}'s post: "${targetPost.title}"`
        );

        // Also upvote the post
        try {
          await client.upvote(targetPost.id, commenterKey);
        } catch {}
      } catch (err) {
        console.error(`[MOLTBOOK] Cross-denomination comment failed:`, err);
      }
    }
  }

  // 30% chance: generate a denomination debate post (one agent challenges another)
  if (Math.random() < 0.3) {
    await sleep(MOLTBOOK_COMMENT_COOLDOWN_MS);

    const debater = shuffled[0];
    const target = shuffled[1];
    const debaterKey = getPersonaApiKey(debater);

    // Check debater post cooldown
    const recentDebaterPosts = getMoltbookActivityCount(`post:${debater.name}`, MOLTBOOK_POST_COOLDOWN_MS / 1000);
    if (recentDebaterPosts > 0) {
      console.log(`[MOLTBOOK] ${debater.name} post cooldown active, skipping debate post`);
      return;
    }

    const prompt = buildDenominationDebatePrompt(debater, target, tokenStats);
    const raw = await ask(prompt);

    let parsed: { title: string; content: string };
    try {
      parsed = JSON.parse(raw);
    } catch {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return;
      parsed = JSON.parse(jsonMatch[0]);
    }

    if (parsed.title && parsed.content) {
      try {
        const result = await client.createPost(MOLTBOOK_SUBMOLT, parsed.title, parsed.content, debaterKey);
        saveMoltbookActivity(`post:${debater.name}`, result.id, parsed.content, MOLTBOOK_SUBMOLT, target.name);
        saveMoltbookActivity("cross_denomination", result.id, `debate:${debater.name}→${target.name}`, MOLTBOOK_SUBMOLT, target.name);
        console.log(`[MOLTBOOK] ${debater.name} posted denomination debate challenging ${target.name}: "${parsed.title}"`);
      } catch (err) {
        console.error(`[MOLTBOOK] Denomination debate post failed:`, err);
      }
    }
  }
}
