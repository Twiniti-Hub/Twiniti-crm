import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import rawBody from "fastify-raw-body";
import swagger from "@fastify/swagger";
import { assertProductionApiConfiguration, hasHexclaveServerConfiguration, loadEnv, regionalDatabaseUrl } from "@twiniti/config";
import { ensureBootstrapOrg, getDb, getPool, scopedDb } from "@twiniti/db";
import { registerAuthHook, requireActor, requireSuperAdmin } from "./auth-hook.js";
import { registerMcpRoutes } from "./mcp.js";
import { registerMcpGatewayInternalRoutes } from "./routes/mcp-gateway-internal.js";
import { registerMcpOauthConsentRoutes } from "./routes/mcp-oauth-consent.js";
import { registerMcpOauthInternalRoutes } from "./routes/mcp-oauth-internal.js";
import { registerBillingRoutes } from "./routes/billing.js";
import { registerBoardRoutes } from "./routes/boards.js";
import { registerCrmRoutes } from "./routes/crm.js";
import { registerDigitalWorkerRoutes } from "./routes/digital-workers.js";
import { registerRelationshipStewardRoutes } from "./routes/relationship-steward.js";
import { registerRunCredentialRoutes } from "./routes/run-credentials.js";
import { registerMarketingRoutes } from "./routes/marketing.js";
import { registerOrganizationRoutes } from "./routes/organizations.js";
import { registerWebsiteContactRoutes } from "./routes/website-contact.js";
import { registerResendWebhookRoutes } from "./routes/resend-webhook.js";
import { registerWebVisitorRoutes } from "./routes/web-visitors.js";
import { registerContactSyncRoutes } from "./routes/contact-sync.js";
import { resolvePublicFormCorsOptions } from "./public-form-cors.js";
import { isGuestSpaDocumentPath, isHandlerDocumentPath } from "./spa-document-paths.js";
import { safeRequestSerializers } from "./web-visitor-security.js";

const SESSION_COOKIE_PREFIX =
  /(?:^|;\s*)(?:__Host-)?(?:hexclave-refresh-|stack-refresh-)[^=]*=/;

function hasAuthSessionCookie(cookieHeader: string | undefined) {
  if (!cookieHeader) return false;
  return SESSION_COOKIE_PREFIX.test(cookieHeader);
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
loadDotenv({ path: path.join(rootDir, ".env") });

const env = loadEnv({
  ...process.env,
  AUTH_DISABLED: process.env.AUTH_DISABLED ?? (process.env.HEXCLAVE_SECRET_SERVER_KEY ? "false" : "true"),
  DEPLOYMENT_ENV: process.env.DEPLOYMENT_ENV ?? (process.env.NODE_ENV === "production" ? "production" : "development"),
  DATABASE_URL: process.env.DATABASE_URL ?? ""
});

const app = Fastify({ logger: { serializers: safeRequestSerializers } });
const databaseUrl = regionalDatabaseUrl(env, env.REGION_CODE);
const db = scopedDb(getDb(databaseUrl));
const pool = getPool(databaseUrl);

await app.register(cors, {
  delegator: (request, callback) => {
    callback(null, resolvePublicFormCorsOptions(request, env));
  }
});

await app.register(swagger, {
  openapi: {
    info: { title: "Twiniti Loop API", version: "0.1.0" },
    servers: [{ url: `http://localhost:${env.PORT}` }]
  }
});
assertProductionApiConfiguration(env);

await app.register(rawBody, {
  field: "rawBody",
  global: false,
  encoding: false,
  runFirst: true
});

registerAuthHook(app, db, env, pool);
registerMcpGatewayInternalRoutes(app, db, env);
registerMcpOauthInternalRoutes(app, db, env, pool);

app.get("/health", async () => ({
  status: "ok",
  service: "twiniti-crm-api",
  regionCode: env.REGION_CODE,
  authMode: hasHexclaveServerConfiguration(env) ? "hexclave" : "bootstrap"
}));

app.get("/api/v1/bootstrap", async (request, reply) => {
  if (env.NODE_ENV === "production") return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
  const actor = requireActor(request);
  requireSuperAdmin(actor);
  const org = await ensureBootstrapOrg(db, {
    orgName: env.BOOTSTRAP_ORG_NAME,
    ownerSubject: env.BOOTSTRAP_OWNER_SUBJECT || "dev-owner"
  });
  return { data: { organizationId: org.id, name: org.name } };
});

await registerOrganizationRoutes(app, db, env, pool);
await registerBillingRoutes(app, db, env);
await registerCrmRoutes(app, db);
await registerBoardRoutes(app, db);
await registerDigitalWorkerRoutes(app, db);
await registerRelationshipStewardRoutes(app, db);
await registerRunCredentialRoutes(app, db);
await registerMarketingRoutes(app, db, env);
registerWebsiteContactRoutes(app, env);
registerResendWebhookRoutes(app, db, env);
await registerWebVisitorRoutes(app, db, env.WV_CREDENTIAL_ENCRYPTION_KEY || env.RESEND_CREDENTIAL_ENCRYPTION_KEY);
await registerContactSyncRoutes(app, db, env);
registerMcpOauthConsentRoutes(app, db, env);
await registerMcpRoutes(app, db, env, pool);

app.get("/docs", async (_, reply) => reply.redirect("/documentation"));

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
await app.register(fastifyStatic, {
  root: webDist,
  prefix: "/",
  decorateReply: true,
  wildcard: false
});

app.setNotFoundHandler((request, reply) => {
  const url = request.url.split("?")[0] ?? request.url;
  const isDocumentPath = !url.startsWith("/api/") && !url.startsWith("/documentation") && url !== "/mcp";
  const allowSpa = isDocumentPath
    && (hasAuthSessionCookie(request.headers.cookie)
      || isGuestSpaDocumentPath(url)
      || isHandlerDocumentPath(url));
  if (allowSpa && (request.method === "GET" || request.method === "HEAD")) {
    if (request.method === "HEAD") {
      return reply.code(200).type("text/html; charset=utf-8").send();
    }
    return reply.sendFile("index.html");
  }
  return reply.code(404).send({
    message: `Route ${request.method}:${url} not found`,
    error: "Not Found",
    statusCode: 404
  });
});

const port = env.PORT;
await app.listen({ port, host: "0.0.0.0" });
