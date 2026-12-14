import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { McpOAuthScope } from "@twiniti/contracts";
import type { Db } from "./client.js";
import { mcpOauthCodes, mcpOauthGrants, mcpOauthRefreshTokens } from "./schema.js";

export function hashOpaqueToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function scopesFromJson(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export async function insertMcpOauthGrant(
  db: Db,
  input: {
    organizationId: string;
    hexclaveSubject: string;
    clientId: string;
    clientName?: string | null;
    redirectUris: string[];
    scopes: McpOAuthScope[];
  }
) {
  const [row] = await db
    .insert(mcpOauthGrants)
    .values({
      organizationId: input.organizationId,
      hexclaveSubject: input.hexclaveSubject,
      clientId: input.clientId,
      clientName: input.clientName ?? null,
      redirectUris: input.redirectUris,
      scopes: input.scopes,
      updatedAt: new Date()
    })
    .returning();
  return row;
}

export async function getMcpOauthGrantById(db: Db, grantId: string) {
  const rows = await db.select().from(mcpOauthGrants).where(eq(mcpOauthGrants.id, grantId)).limit(1);
  return rows[0] ?? null;
}

export async function listMcpOauthGrantsForSubject(db: Db, hexclaveSubject: string, organizationId?: string) {
  const clauses = [eq(mcpOauthGrants.hexclaveSubject, hexclaveSubject), isNull(mcpOauthGrants.revokedAt)];
  if (organizationId) clauses.push(eq(mcpOauthGrants.organizationId, organizationId));
  return db.select().from(mcpOauthGrants).where(and(...clauses));
}

export async function revokeMcpOauthGrant(db: Db, grantId: string) {
  const now = new Date();
  await db
    .update(mcpOauthGrants)
    .set({ revokedAt: now, updatedAt: now })
    .where(eq(mcpOauthGrants.id, grantId));
  await db
    .update(mcpOauthRefreshTokens)
    .set({ revokedAt: now })
    .where(and(eq(mcpOauthRefreshTokens.grantId, grantId), isNull(mcpOauthRefreshTokens.revokedAt)));
}

export async function insertMcpOauthCode(
  db: Db,
  input: {
    grantId: string;
    codeHash: string;
    codeChallenge: string;
    redirectUri: string;
    resource: string;
    scopes: McpOAuthScope[];
    expiresAt: Date;
  }
) {
  const [row] = await db.insert(mcpOauthCodes).values(input).returning();
  return row;
}

/** Single-use: the conditional update lets exactly one concurrent caller win. */
export async function consumeMcpOauthCode(db: Db, codeHash: string, now = new Date()) {
  const rows = await db
    .update(mcpOauthCodes)
    .set({ consumedAt: now })
    .where(and(
      eq(mcpOauthCodes.codeHash, codeHash),
      isNull(mcpOauthCodes.consumedAt),
      gt(mcpOauthCodes.expiresAt, now)
    ))
    .returning();
  return rows[0] ?? null;
}

export async function insertMcpOauthRefreshToken(
  db: Db,
  input: {
    grantId: string;
    tokenHash: string;
    expiresAt: Date;
    absoluteExpiresAt: Date;
    rotatedFromId?: string | null;
  }
) {
  const [row] = await db.insert(mcpOauthRefreshTokens).values(input).returning();
  return row;
}

export async function findMcpOauthRefreshToken(db: Db, tokenHash: string) {
  const rows = await db
    .select()
    .from(mcpOauthRefreshTokens)
    .where(eq(mcpOauthRefreshTokens.tokenHash, tokenHash))
    .limit(1);
  return rows[0] ?? null;
}

/** Returns false when the token was already revoked, so rotation has exactly one winner. */
export async function revokeMcpOauthRefreshToken(db: Db, tokenId: string): Promise<boolean> {
  const rows = await db
    .update(mcpOauthRefreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(mcpOauthRefreshTokens.id, tokenId), isNull(mcpOauthRefreshTokens.revokedAt)))
    .returning({ id: mcpOauthRefreshTokens.id });
  return rows.length > 0;
}

export function timingSafeHashMatch(provided: string, expectedHex: string): boolean {
  try {
    const a = Buffer.from(hashOpaqueToken(provided), "hex");
    const b = Buffer.from(expectedHex, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}