import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import Fastify, { type FastifyInstance } from "fastify";
import { finishTenantTransaction } from "../auth-hook.js";

class FakePoolClient {
  checkedOut = true;
  queries: string[] = [];
  errorHandlers = new Set<(error: Error) => void>();

  constructor(private readonly pool: FakePool) {}

  on(event: string, handler: (error: Error) => void) {
    if (event === "error") this.errorHandlers.add(handler);
  }

  removeListener(event: string, handler: (error: Error) => void) {
    if (event === "error") this.errorHandlers.delete(handler);
  }

  async query(sql: string) {
    this.queries.push(sql);
  }

  release(error?: Error | boolean) {
    this.pool.releaseClient(this, error);
  }
}

class FakePool {
  checkedOut = 0;

  async connect() {
    const client = new FakePoolClient(this);
    await new Promise((resolve) => setTimeout(resolve, 40));
    this.checkedOut += 1;
    client.checkedOut = true;
    return client;
  }

  releaseClient(client: FakePoolClient, error?: Error | boolean) {
    if (!client.checkedOut) return;
    client.checkedOut = false;
    this.checkedOut -= 1;
    void error;
  }
}

function registerLeakyTenantHooks(app: FastifyInstance, pool: FakePool) {
  app.addHook("preHandler", async (request) => {
    const client = await pool.connect();
    await client.query("BEGIN");
    const transaction = {
      db: {} as never,
      enter: () => undefined,
      commit: async () => { await client.query("COMMIT"); },
      rollback: async () => { await client.query("ROLLBACK"); },
      release: (error?: Error | boolean) => { client.release(error); }
    };
    request.tenantConnection = transaction;
    if (request.raw.destroyed) {
      await finishTenantTransaction(request, "rollback");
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

test("finishTenantTransaction releases pool clients for aborted and error responses", async () => {
  const pool = new FakePool();
  const app = Fastify({ logger: false });
  registerLeakyTenantHooks(app, pool);
  app.get("/api/v1/me", async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { ok: true };
  });
  app.get("/api/v1/boom", async () => {
    throw new Error("boom");
  });
  await app.listen({ port: 0 });
  const port = (app.server.address() as { port: number }).port;
  try {
    await Promise.all([
      ...Array.from({ length: 6 }, () => hit(port, "/api/v1/me", 20)),
      ...Array.from({ length: 6 }, () => hit(port, "/api/v1/me", 150)),
      ...Array.from({ length: 3 }, () => hit(port, "/api/v1/me")),
      ...Array.from({ length: 2 }, () => hit(port, "/api/v1/boom"))
    ]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    assert.equal(pool.checkedOut, 0);
  } finally {
    await app.close();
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