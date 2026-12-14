import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { Db } from "@twiniti/db";
import { contactGrowthRangeSchema, fillContactGrowthDays, registerContactGrowthRoutes } from "../routes/contact-growth.js";

test("contact growth accepts leap days, rejects invalid/reversed/unbounded ranges, and zero-fills UTC days", () => {
  assert.equal(contactGrowthRangeSchema.safeParse({ start: "2024-02-29", end: "2024-03-01" }).success, true);
  for (const range of [
    { start: "2025-02-29", end: "2025-03-01" }, { start: "2026-03-02", end: "2026-03-01" },
    { start: "2025-01-01", end: "2026-01-02" }, { start: "invalid", end: "2026-03-01" },
  ]) assert.equal(contactGrowthRangeSchema.safeParse(range).success, false);
  assert.deepEqual(fillContactGrowthDays("2024-02-28", "2024-03-01", [{ day: "2024-02-29", contacts: 3 }]), [
    { day: "2024-02-28", contacts: 0 }, { day: "2024-02-29", contacts: 3 }, { day: "2024-03-01", contacts: 0 },
  ]);
});

test("report enforces authentication/scope and constrains SQL to the actor workspace and inclusive UTC date range", async () => {
  let actor: unknown;
  let filter: SQL | undefined;
  let calls = 0;
  const db = { select: () => { calls++; return { from: () => ({ where: (where: SQL) => {
    filter = where;
    return { groupBy: () => ({ orderBy: async () => [{ day: "2026-03-08", contacts: 2 }] }) };
  } }) }; } } as unknown as Db;
  const app = Fastify();
  app.addHook("onRequest", async (request) => { request.actor = actor as typeof request.actor; });
  await registerContactGrowthRoutes(app, db);
  const url = "/api/v1/reports/contact-growth?start=2026-03-08&end=2026-03-09&organizationId=other-org";
  try {
    assert.equal((await app.inject(url)).statusCode, 401);
    actor = { type: "agent", id: "agent", organizationId: "own-org", scopes: [] };
    assert.equal((await app.inject(url)).statusCode, 403);
    assert.equal(calls, 0);
    actor = { type: "user", id: "user", organizationId: "own-org", role: "member" };
    assert.equal((await app.inject("/api/v1/reports/contact-growth?start=2026-02-30&end=2026-03-01")).statusCode, 400);
    assert.equal(calls, 0);
    const response = await app.inject(url);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().data, [{ day: "2026-03-08", contacts: 2 }, { day: "2026-03-09", contacts: 0 }]);
    const query = new PgDialect().sqlToQuery(filter!);
    assert.ok(query.params.includes("own-org"));
    assert.ok(!query.params.includes("other-org"));
    assert.match(query.sql, /"archived_at" is null/);
    assert.match(query.sql, /"merged_into_contact_id" is null/);
    assert.deepEqual(query.params.slice(-2), ["2026-03-08T00:00:00.000Z", "2026-03-10T00:00:00.000Z"]);
  } finally { await app.close(); }
});
