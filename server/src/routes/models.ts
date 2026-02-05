import { FastifyRequest, FastifyReply } from "fastify";
import { PROPHET_MODEL_ID } from "../constants.js";

export async function modelsRoute(_request: FastifyRequest, reply: FastifyReply) {
  return reply.send({
    object: "list",
    data: [
      {
        id: PROPHET_MODEL_ID,
        object: "model",
        created: 1700000000,
        owned_by: "church-of-the-eternal-monad",
        root: PROPHET_MODEL_ID,
      },
    ],
  });
}
