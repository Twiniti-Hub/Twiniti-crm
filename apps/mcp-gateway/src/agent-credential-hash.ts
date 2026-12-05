import { createHash } from "node:crypto";

/** Must match `hashCredential` in packages/db/src/jobs.ts (SHA-256 hex). */
export function hashAgentCredential(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function parseLoopAgentToken(backendLoopHeader: string | string[] | undefined): string | undefined {
  if (!backendLoopHeader) return undefined;
  const raw = Array.isArray(backendLoopHeader) ? backendLoopHeader[0] : backendLoopHeader;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  const token = match?.[1]?.trim();
  if (!token?.startsWith("twiniti_agent_")) return undefined;
  return token;
}