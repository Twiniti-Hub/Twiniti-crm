import { randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import type { RegionCode } from "@twiniti/contracts";
import type {
  McpOauthStore,
  OauthCodeRow,
  OauthGrantRow,
  OauthMembership,
  OauthRefreshTokenRow
} from "../mcp-oauth-store.js";

export const ISSUER = "https://mcp.twiniti.test";

export async function createSigner() {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const keyResolver: JWTVerifyGetKey = async () => publicKey;
  const sign = (claims: Record<string, unknown>, options: { audience: string; issuer?: string; expiresIn?: string }) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience)
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? "2m")
      .sign(privateKey);
  return { keyResolver, sign, jwk: await exportJWK(publicKey) };
}

export type MemoryStore = McpOauthStore & {
  grants: Map<string, OauthGrantRow>;
  codes: Map<string, OauthCodeRow>;
  refreshTokens: Map<string, OauthRefreshTokenRow>;
  memberships: OauthMembership[];
  billingStatus: string | null;
  organizationResidencyRegion: RegionCode;
};

export function createMemoryStore(): MemoryStore {
  const grants = new Map<string, OauthGrantRow>();
  const codes = new Map<string, OauthCodeRow>();
  const refreshTokens = new Map<string, OauthRefreshTokenRow>();
  const store: MemoryStore = {
    grants,
    codes,
    refreshTokens,
    memberships: [],
    billingStatus: "active",
    organizationResidencyRegion: "us",
    async insertGrant(input) {
      const row = {
        id: randomUUID(),
        organizationId: input.organizationId,
        hexclaveSubject: input.hexclaveSubject,
        clientId: input.clientId,
        clientName: input.clientName ?? null,
        redirectUris: input.redirectUris,
        scopes: input.scopes,
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date()
      } satisfies OauthGrantRow;
      grants.set(row.id, row);
      return row;
    },
    async getGrant(id) {
      return grants.get(id) ?? null;
    },
    async listGrants(subject, organizationId) {
      return [...grants.values()].filter((grant) =>
        grant.hexclaveSubject === subject
        && !grant.revokedAt
        && (!organizationId || grant.organizationId === organizationId));
    },
    async revokeGrant(id) {
      const grant = grants.get(id);
      if (grant) grants.set(id, { ...grant, revokedAt: new Date() });
      for (const [tokenId, token] of refreshTokens) {
        if (token.grantId === id && !token.revokedAt) refreshTokens.set(tokenId, { ...token, revokedAt: new Date() });
      }
    },
    async insertCode(input) {
      const row = {
        id: randomUUID(),
        grantId: input.grantId,
        codeHash: input.codeHash,
        codeChallenge: input.codeChallenge,
        codeChallengeMethod: "S256",
        redirectUri: input.redirectUri,
        resource: input.resource,
        scopes: input.scopes,
        expiresAt: input.expiresAt,
        consumedAt: null,
        createdAt: new Date()
      } satisfies OauthCodeRow;
      codes.set(row.codeHash, row);
      return row;
    },
    async consumeCode(codeHash, now) {
      const row = codes.get(codeHash);
      if (!row || row.consumedAt || row.expiresAt <= now) return null;
      const consumed = { ...row, consumedAt: now };
      codes.set(codeHash, consumed);
      return consumed;
    },
    async insertRefreshToken(input) {
      const row = {
        id: randomUUID(),
        grantId: input.grantId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        absoluteExpiresAt: input.absoluteExpiresAt,
        rotatedFromId: input.rotatedFromId ?? null,
        revokedAt: null,
        createdAt: new Date()
      } satisfies OauthRefreshTokenRow;
      refreshTokens.set(row.tokenHash, row);
      return row;
    },
    async findRefreshToken(hash) {
      return refreshTokens.get(hash) ?? null;
    },
    async revokeRefreshToken(id) {
      for (const [hash, token] of refreshTokens) {
        if (token.id !== id) continue;
        if (token.revokedAt) return false;
        refreshTokens.set(hash, { ...token, revokedAt: new Date() });
        return true;
      }
      return false;
    },
    async findActiveMembership(subject, organizationId) {
      void subject;
      return store.memberships.find((member) => member.organizationId === organizationId) ?? null;
    },
    async getBillingStatus() {
      return store.billingStatus;
    },
    async getOrganizationResidencyRegion() {
      return store.organizationResidencyRegion;
    }
  };
  return store;
}

export const ORG_ID = "6f1f4f0e-3f0f-4f4e-8a3a-0a1b2c3d4e5f";
export const SUBJECT = "subject-1";

export function memberOf(role: string): OauthMembership {
  return { id: "membership-1", organizationId: ORG_ID, role, email: "u@example.com", displayName: "U" };
}
