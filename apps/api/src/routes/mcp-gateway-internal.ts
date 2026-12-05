import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppEnv } from "@twiniti/config";
import { findAgentByCredentialHash, type Db } from "@twiniti/db";

const lookupBodySchema = z.object({
  credentialHash: z.string().regex(/^[a-f0-9]{64}$/i)
});

function internalSecretMatches(headerValue: string | undefined, expected: string): boolean {
  if (!headerValue || !expected) return false;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  const provided = match?.[1]?.trim();
  if (!provided || provided.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

export function registerMcpGatewayInternalRoutes(app: FastifyInstance, db: Db, env: AppEnv) {
  app.post("/internal/mcp-gateway/agent-credential-lookup", async (request, reply) => {
    if (!env.MCP_GATEWAY_INTERNAL_SECRET) {
      return reply.code(404).send();
    }
    if (!internalSecretMatches(request.headers.authorization, env.MCP_GATEWAY_INTERNAL_SECRET)) {
      return reply.code(401).send();
    }

    const parsed = lookupBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send();
    }

    const agent = await findAgentByCredentialHash(db, parsed.data.credentialHash.toLowerCase());
    if (!agent) {
      return reply.code(404).send();
    }
    return reply.code(204).send();
  });
}