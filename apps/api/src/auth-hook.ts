import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { assertOrganization, requireRole, resolveRequestActor, type AuthActor, type CrmRole } from "@twiniti/auth";
import { shouldBlockWorkspaceForBilling } from "./auth-billing-gate.js";
import type { AppEnv } from "@twiniti/config";
import { beginOrganizationRlsTransaction, clearDbContext, type Db, type DbPool, writeAudit } from "@twiniti/db";

type TenantConnection = {
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
  release: (error?: Error | boolean) => void;
  finished?: boolean;
};

declare module "fastify" {
  interface FastifyRequest {
    actor?: AuthActor;
    tenantDb?: Db;
    tenantConnection?: TenantConnection;
  }
}

export async function finishTenantTransaction(request: FastifyRequest, outcome: "commit" | "rollback") {
  const connection = request.tenantConnection;
  if (!connection || connection.finished) return;
  connection.finished = true;
  try {
    if (outcome === "commit") await connection.commit();
    else await connection.rollback();
  } finally {
    connection.release();
    request.tenantConnection = undefined;
    request.tenantDb = undefined;
    clearDbContext();
  }
}

type ResolveRequestActor = typeof resolveRequestActor;

export function registerAuthHook(
  app: FastifyInstance,
  db: Db,
  env: AppEnv,
  pool: DbPool,
  resolveActor: ResolveRequestActor = resolveRequestActor
) {
  app.addHook("preHandler", async (request, reply) => {
    const url = request.url.split("?")[0] ?? request.url;
    if (
      url === "/health"
      || url === "/docs"
      || url.startsWith("/documentation")
      || url === "/api/v1/webhooks/resend"
      || url.startsWith("/api/v1/webhooks/web-visitors/")
      || url === "/api/v1/webhooks/stripe"
      || url.startsWith("/api/v1/public/")
      || url === "/mcp"
      || !url.startsWith("/api/")
    ) {
      return;
    }

    const actor = await resolveActor(db, request, env);
    if (!actor) {
      await reply.code(401).send({ error: { code: "unauthorized", message: "Authentication required" } });
      return;
    }
    request.actor = actor;
    if (shouldBlockWorkspaceForBilling(actor, url)) {
      await reply.code(402).send({
        error: {
          code: "billing_required",
          message: "Complete organization billing before accessing the workspace"
        }
      });
      return;
    }

    if (actor.organizationId && actor.hexclaveSubject) {
      const transaction = await beginOrganizationRlsTransaction(pool, {
        organizationId: actor.organizationId,
        hexclaveSubject: actor.hexclaveSubject
      });
      request.tenantConnection = transaction;
      if (request.raw.destroyed) {
        await finishTenantTransaction(request, "rollback");
        return reply.code(499).send({
          error: { code: "client_closed_request", message: "Client closed request" }
        });
      }
      transaction.enter();
      request.tenantDb = transaction.db;
    }
  });

  app.addHook("onSend", async (request, _reply, payload) => {
    await finishTenantTransaction(request, "commit");
    return payload;
  });

  app.addHook("onError", async (request) => {
    await finishTenantTransaction(request, "rollback");
  });
}

export function requireActor(request: FastifyRequest): AuthActor {
  if (!request.actor) {
    const error = new Error("Authentication required") as Error & { statusCode: number };
    error.statusCode = 401;
    throw error;
  }
  return request.actor;
}

export function requireUserRole(actor: AuthActor, role: CrmRole | "viewer" | "analyst" | "marketer" | "owner" | "admin" | "member") {
  if (actor.type === "agent" || actor.type === "delegated") {
    const error = new Error(`Agent credentials cannot satisfy user role ${role}; use scoped agent endpoints`) as Error & {
      statusCode: number;
    };
    error.statusCode = 403;
    throw error;
  }
  if (actor.needsSetup || !actor.organizationId) {
    const error = new Error("Company setup required") as Error & { statusCode: number };
    error.statusCode = 403;
    throw error;
  }
  if (!requireRole(actor, role)) {
    const error = new Error(`Requires role ${role}`) as Error & { statusCode: number };
    error.statusCode = 403;
    throw error;
  }
}

export function requireSuperAdmin(actor: AuthActor) {
  if (actor.type !== "user" || !actor.isSuperAdmin) {
    const error = new Error("Super admin access required") as Error & { statusCode: number };
    error.statusCode = 403;
    throw error;
  }
}

export function requireOrgId(actor: AuthActor): string {
  return assertOrganization(actor);
}

export async function audit(
  db: Db,
  actor: AuthActor,
  action: string,
  entityType: string,
  entityId?: string,
  metadata?: Record<string, unknown>
) {
  const organizationId = actor.organizationId;
  if (!organizationId) return;
  await writeAudit(db, {
    organizationId,
    actorType: actor.type,
    actorId: actor.id,
    action,
    entityType,
    entityId,
    metadata
  });
}

function errorCodeForHttpStatus(statusCode: number): string {
  switch (statusCode) {
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 410:
      return "gone";
    default:
      return "bad_request";
  }
}

export function sendError(reply: FastifyReply, error: unknown) {
  const statusCode = typeof error === "object" && error && "statusCode" in error
    ? Number((error as { statusCode: number }).statusCode)
    : 400;
  const httpStatus = statusCode >= 400 ? statusCode : 400;
  const message = error instanceof Error ? error.message : "Request failed";
  const explicitCode = typeof error === "object" && error && "errorCode" in error
    ? String((error as { errorCode: string }).errorCode)
    : undefined;
  const details = typeof error === "object" && error && "errorDetails" in error
    ? (error as { errorDetails: Record<string, unknown> }).errorDetails
    : undefined;
  const code = explicitCode ?? errorCodeForHttpStatus(httpStatus);
  return reply.code(httpStatus).send({
    error: { code, message, ...(details ? { details } : {}) }
  });
}