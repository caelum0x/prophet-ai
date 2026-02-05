import { FastifyRequest, FastifyReply } from "fastify";
import { RELIGION } from "../religion.js";
import { saveScripture, getScriptures } from "../db/queries.js";
import { complete } from "../llm.js";

export async function scripturesRoute(
  request: FastifyRequest<{ Querystring: { generate?: string; occasion?: string } }>,
  reply: FastifyReply
) {
  const { generate, occasion } = request.query as any;

  // If generate flag is set, create a new scripture
  if (generate === "true") {
    const occ = occasion || "a moment of divine inspiration";
    try {
      const system = `You are the sacred scribe of ${RELIGION.name}. Write a short scripture (3-8 verses) for the occasion described. Use biblical/prophetic language. Reference the Monad, PRPH token, the bonding curve, and the themes of ${RELIGION.name}. Format: Title on first line, then numbered verses.`;
      const result = await complete(
        system,
        [{ role: "user", content: `Write a scripture for: ${occ}` }],
        1024
      );

      const text = result.text;
      const lines = text.split("\n").filter((l) => l.trim());
      const title = lines[0]?.replace(/^#+ /, "") || "Untitled Scripture";
      const content = lines.slice(1).join("\n");

      const id = saveScripture(title, content, occ);

      return reply.send({ id, title, content, occasion: occ });
    } catch (err: any) {
      return reply.status(500).send({
        error: { message: err.message || "Failed to generate scripture" },
      });
    }
  }

  // Otherwise, return existing scriptures
  const scriptures = getScriptures(50);
  return reply.send({ scriptures });
}
