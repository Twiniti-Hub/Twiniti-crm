import type { McpOAuthScope, RegionCode } from "@twiniti/contracts";
import {
  consumeMcpOauthCode,
  findMcpOauthRefreshToken,
  getMcpOauthGrantById,
  getOrganizationBilling,
  insertMcpOauthCode,
  insertMcpOauthGrant,
  insertMcpOauthRefreshToken,
  listMcpOauthGrantsForSubject,
  listMembershipsForSubject,
  organizations,
  revokeMcpOauthGrant,
  revokeMcpOauthRefreshToken,
  type Db
} from "@twiniti/db";
import { effectiveOrganizationBillingStatus } from "@twiniti/license-api";
import { eq } from "drizzle-orm";

export type OauthGrantRow = NonNullable<Awaited<ReturnType<typeof getMcpOauthGrantById>>>;
export type OauthCodeRow = NonNullable<Awaited<ReturnType<typeof consumeMcpOauthCode>>>;
export type OauthRefreshTokenRow = NonNullable<Awaited<ReturnType<typeof findMcpOauthRefreshToken>>>;

export type OauthMembership = {
  id: string;
  organizationId: string;
  role: string;
  email: string | null;
  displayName: string | null;
};

/** Persistence seam for the MCP OAuth routes; the default implementation is backed by the regional database. */
export type McpOauthStore = {
  insertGrant(input: {
    organizationId: string;
    hexclaveSubject: string;
    clientId: string;
    clientName?: string | null;
    redirectUris: string[];
    scopes: McpOAuthScope[];
  }): Promise<OauthGrantRow>;
  getGrant(grantId: string): Promise<OauthGrantRow | null>;
  listGrants(hexclaveSubject: string, organizationId?: string): Promise<OauthGrantRow[]>;
  revokeGrant(grantId: string): Promise<void>;
  insertCode(input: {
    grantId: string;
    codeHash: string;
    codeChallenge: string;
    redirectUri: string;
    resource: string;
    scopes: McpOAuthScope[];
    expiresAt: Date;
  }): Promise<unknown>;
  consumeCode(codeHash: string, now: Date): Promise<OauthCodeRow | null>;
  insertRefreshToken(input: {
    grantId: string;
    tokenHash: string;
    expiresAt: Date;
    absoluteExpiresAt: Date;
    rotatedFromId?: string | null;
  }): Promise<unknown>;
  findRefreshToken(tokenHash: string): Promise<OauthRefreshTokenRow | null>;
  revokeRefreshToken(tokenId: string): Promise<boolean>;
  findActiveMembership(hexclaveSubject: string, organizationId: string): Promise<OauthMembership | null>;
  getBillingStatus(organizationId: string): Promise<string | null>;
  getOrganizationResidencyRegion(organizationId: string): Promise<RegionCode | null>;
};

export function createMcpOauthStore(db: Db): McpOauthStore {
  return {
    insertGrant: (input) => insertMcpOauthGrant(db, input),
    getGrant: (grantId) => getMcpOauthGrantById(db, grantId),
    listGrants: (subject, organizationId) => listMcpOauthGrantsForSubject(db, subject, organizationId),
    revokeGrant: (grantId) => revokeMcpOauthGrant(db, grantId),
    insertCode: (input) => insertMcpOauthCode(db, input),
    consumeCode: (codeHash, now) => consumeMcpOauthCode(db, codeHash, now),
    insertRefreshToken: (input) => insertMcpOauthRefreshToken(db, input),
    findRefreshToken: (tokenHash) => findMcpOauthRefreshToken(db, tokenHash),
    revokeRefreshToken: (tokenId) => revokeMcpOauthRefreshToken(db, tokenId),
    async findActiveMembership(subject, organizationId) {
      const memberships = await listMembershipsForSubject(db, subject);
      const match = memberships.find((row) => row.organizationId === organizationId && row.active);
      return match
        ? {
            id: match.id,
            organizationId: match.organizationId,
            role: match.role,
            email: match.email ?? null,
            displayName: match.displayName ?? null
          }
        : null;
    },
    async getBillingStatus(organizationId) {
      const billing = await getOrganizationBilling(db, organizationId);
      return effectiveOrganizationBillingStatus(billing) ?? null;
    },
    async getOrganizationResidencyRegion(organizationId) {
      const rows = await db
        .select({ residencyRegion: organizations.residencyRegion })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      const region = rows[0]?.residencyRegion;
      return region === "us" || region === "eu" || region === "uk" ? region : null;
    }
  };
}
