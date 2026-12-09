import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppEnv } from "@twiniti/config";
import { findAgentByCredentialHash, type Db } from "@twiniti/db";

const lookupBodySchema = z.object({
  credentialHash: z.string().regex(/^[a-f0-9]{64}$/i)
});

function digestInternalSecret(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function internalSecretMatches(headerValue: string | undefined, expected: string): boolean {
  if (!headerValue || !expected) return false;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  const provided = match?.[1]?.trim();
  if (!provided) return false;
  return timingSafeEqual(digestInternalSecret(provided), digestInternalSecret(expected));
}

export async function isActiveAgentCredentialHash(db: Db, credentialHash: string): Promise<boolean> {
  const agent = await findAgentByCredentialHash(db, credentialHash.toLowerCase());
  return Boolean(agent);
}

export type McpGatewayInternalDeps = {
  lookupActive?: (credentialHash: string) => Promise<boolean>;
};

export function registerMcpGatewayInternalRoutes(
  app: FastifyInstance,
  db: Db,
  env: AppEnv,
  deps: McpGatewayInternalDeps = {}
) {
  const lookupActive = deps.lookupActive ?? ((credentialHash: string) => isActiveAgentCredentialHash(db, credentialHash));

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

    if (!(await lookupActive(parsed.data.credentialHash))) {
      return reply.code(404).send();
    }
    return reply.code(204).send();
  });
}