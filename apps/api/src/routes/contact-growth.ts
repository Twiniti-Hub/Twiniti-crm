import type { FastifyInstance } from "fastify";
import { and, count, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { contacts, type Db } from "@twiniti/db";
import { assertScope } from "@twiniti/auth";
import { z } from "zod";
import { requireActor, requireOrgId, sendError } from "../auth-hook.js";

const DAY_MS = 86_400_000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Use a valid calendar date");
export const contactGrowthRangeSchema = z.object({ start: date, end: date }).refine(({ start, end }) => {
  const days = (Date.parse(end) - Date.parse(start)) / DAY_MS;
  return days >= 0 && days < 366;
}, "Select an ordered range of at most 366 days");

export function fillContactGrowthDays(start: string, end: string, rows: { day: string; contacts: number }[]) {
  const byDay = new Map(rows.map((row) => [row.day, Number(row.contacts)]));
  const days = [];
  for (let time = Date.parse(start); time <= Date.parse(end); time += DAY_MS) {
    const day = new Date(time).toISOString().slice(0, 10);
    days.push({ day, contacts: byDay.get(day) ?? 0 });
  }
  return days;
}

/** Daily creation counts for currently active contacts, scoped to the actor's workspace. */
export async function registerContactGrowthRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/v1/reports/contact-growth", async (request, reply) => {
    try {
      const actor = requireActor(request);
      if (actor.type === "agent") assertScope(actor, "reports:read");
      const organizationId = requireOrgId(actor);
      const { start, end } = contactGrowthRangeSchema.parse(request.query);
      const day = sql<string>`to_char(${contacts.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
      const rows = await db.select({ day, contacts: count() }).from(contacts).where(and(
        eq(contacts.organizationId, organizationId),
        isNull(contacts.archivedAt),
        isNull(contacts.mergedIntoContactId),
        gte(contacts.createdAt, new Date(`${start}T00:00:00.000Z`)),
        lt(contacts.createdAt, new Date(Date.parse(end) + DAY_MS)),
      )).groupBy(day).orderBy(day);
      return { data: fillContactGrowthDays(start, end, rows), meta: {
        start, end, timezone: "UTC", definition: "Currently active contacts by their Loop creation date; excludes archived and merged contacts.",
      } };
    } catch (error) { return sendError(reply, error); }
  });
}
