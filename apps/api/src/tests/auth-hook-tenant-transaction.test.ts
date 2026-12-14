import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import Fastify from "fastify";
import type { AuthActor } from "@twiniti/auth";
import { loadEnv } from "@twiniti/config";
import { createDbFromConnection, type Db, type DbPool } from "@twiniti/db";
import { finishTenantTransaction, registerAuthHook } from "../auth-hook.js";

const testActor: AuthActor = {
  type: "user",
  id: "user-1",
  organizationId: "org-1",
  hexclaveSubject: "sub-1",
  needsSetup: false,
  isSuperAdmin: false,
  billingStatus: "active"
} as AuthActor;

class FakePoolClient {
  checkedOut = false;
  queries: string[] = [];
  private readonly errorHandlers = new Set<(error: Error) => void>();

  constructor(private readonly pool: FakePool) {}

  on(event: string, handler: (error: Error) => void) {
    if (event === "error") this.errorHandlers.add(handler);
  }

  removeListener(event: string, handler: (error: Error) => void) {
    if (event === "error") this.errorHandlers.delete(handler);
  }

  async query(sql: string) {
    if (sql === "BEGIN") {
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    this.queries.push(sql);
  }

  release(error?: Error | boolean) {
    this.pool.releaseClient(this, error);
  }
}

class FakePool {
  checkedOut = 0;
  releaseCalls = 0;
  lastClient?: FakePoolClient;

  on() {
    return this;
  }

  async connect() {
    const client = new FakePoolClient(this);
    this.lastClient = client;
    client.checkedOut = true;
    this.checkedOut += 1;
    return client;
  }

  releaseClient(client: FakePoolClient, error?: Error | boolean) {
    if (!client.checkedOut) return;
    client.checkedOut = false;
    this.checkedOut -= 1;
    this.releaseCalls += 1;
    void error;
  }
}

const noopDb = createDbFromConnection({
  query: async () => ({ rows: [] })
} as never);

async function hit(port: number, path: string, abortAfterMs?: number) {
  await new Promise<void>((resolve) => {
    const req = http.get({ port, path }, (res) => {
      res.resume();
      res.on("end", resolve);
    });
    req.on("error", () => resolve());
    if (abortAfterMs != null) {
      setTimeout(() => req.destroy(), abortAfterMs);
    }
  });
}

async function readJson(port: number, path: string) {
  return new Promise<{ status: number; body: unknown }>((resolve) => {
    const req = http.get({ port, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({
          status: res.statusCode ?? 0,
          body: text ? JSON.parse(text) : null
        });
      });
    });
    req.on("error", () => resolve({ status: 0, body: null }));
  });
}

async function withAuthHookApp(
  pool: FakePool,
  handler: (request: { tenantDb?: Db }) => Promise<unknown>
) {
  const app = Fastify({ logger: false });
  const env = loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://example.invalid/db",
    AUTH_DISABLED: "true"
  });
  registerAuthHook(app, noopDb, env, pool as unknown as DbPool, async () => testActor);
  app.get("/api/v1/me", async (request) => handler(request));
  app.get("/api/v1/boom", async () => {
    throw new Error("boom");
  });
  await app.listen({ port: 0 });
  const port = (app.server.address() as { port: number }).port;
  return {
    port,
    async close() {
      await app.close();
    }
  };
}

test("registerAuthHook releases fake pool clients after aborts, success, and 5xx", async () => {
  const pool = new FakePool();
  const releaseCallsBefore = pool.releaseCalls;
  const server = await withAuthHookApp(pool, async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { ok: true };
  });
  try {
    await Promise.all([
      ...Array.from({ length: 6 }, () => hit(server.port, "/api/v1/me", 20)),
      ...Array.from({ length: 6 }, () => hit(server.port, "/api/v1/me", 150)),
      ...Array.from({ length: 3 }, () => hit(server.port, "/api/v1/me")),
      ...Array.from({ length: 2 }, () => hit(server.port, "/api/v1/boom"))
    ]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    assert.equal(pool.checkedOut, 0);
    assert.ok(pool.releaseCalls > releaseCallsBefore);
  } finally {
    await server.close();
  }
});

test("registerAuthHook does not run route handler when the client aborts during BEGIN", async () => {
  const pool = new FakePool();
  let handlerCalls = 0;
  const releaseCallsBefore = pool.releaseCalls;
  const server = await withAuthHookApp(pool, async () => {
    handlerCalls += 1;
    return { ok: true };
  });
  try {
    await hit(server.port, "/api/v1/me", 20);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(handlerCalls, 0);
    assert.equal(pool.checkedOut, 0);
    assert.equal(pool.releaseCalls - releaseCallsBefore, 1);
  } finally {
    await server.close();
  }
});

test("registerAuthHook exposes tenant db context to handlers on completed requests", async () => {
  const pool = new FakePool();
  let handlerTenantDb: Db | undefined;
  const server = await withAuthHookApp(pool, async (request) => {
    handlerTenantDb = request.tenantDb;
    return { ok: true };
  });
  try {
    const { status, body } = await readJson(server.port, "/api/v1/me");
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true });
    assert.ok(handlerTenantDb);
    assert.ok(pool.lastClient?.queries.includes("SET LOCAL ROLE twiniti_app"));
    assert.ok(pool.lastClient?.queries.some((sql) => sql.includes("twiniti.organization_id")));
    assert.equal(pool.checkedOut, 0);
  } finally {
    await server.close();
  }
});

test("finishTenantTransaction is idempotent on repeated calls", async () => {
  let releaseCount = 0;
  const request = {
    tenantConnection: {
      finished: false,
      commit: async () => undefined,
      rollback: async () => undefined,
      release: () => {
        releaseCount += 1;
      }
    }
  } as Parameters<typeof finishTenantTransaction>[0];

  await finishTenantTransaction(request, "commit");
  await finishTenantTransaction(request, "commit");
  assert.equal(releaseCount, 1);
  assert.equal(request.tenantConnection, undefined);
});