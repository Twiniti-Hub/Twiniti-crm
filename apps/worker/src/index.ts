import { licenseJobHandlers } from "./license-jobs.js";
import { runBillingResyncSweep } from "./billing-resync-sweep.js";
import { regionsDueForBillingResync } from "./billing-resync-schedule.js";
import { enqueueDueContactSyncs, processContactSyncJob } from "./contact-sync.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { loadEnv, regionalDatabaseUrls } from "@twiniti/config";
import {
  resolvePollDelayMs,
  resolveWorkerPollingConfig,
  resolveWorkerRuntimeEnvironment
} from "./pollingConfig.js";
import { webVisitorIncomingPayloadSchema, webVisitorSettingsSchema, type RegionCode } from "@twiniti/contracts";
import {
  createLicenseApiClient,
  isWorkspaceEntitled,
  type AgentProvisionInput,
  type AgentRevokeInput,
  type ProvisionOrganizationInput,
  type SubscriptionStateInput
} from "@twiniti/license-api";
import {
  buildEmailTrackingAddress,
  campaignApprovals,
  campaignRecipients,
  campaigns,
  claimJobs,
  completeJob,
  emailEvents,
  emailActivities,
  emailTrackingAddresses,
  emailSends,
  enqueueJob,
  getContactById,
  getOrganizationBilling,
  getDefaultOrganizationResendDomain,
  getOrganizationResendDomainByName,
  adoptUnmatchedReceivedEmailActivity,
  findContactByExternalRecordId,
  resolveContactsForReceivedEmail,
  getDb,
  getPool,
  withServiceRls,
  scopedDb,
  HUBSPOT_CORE_CONTACT_FIELDS,
  importJobs,
  importRows,
  isEmailSuppressed,
  crmUsers,
  parseTrackingAddressFromValues,
  parseEmailAddresses,
  getEmailHeader,
  parseMessageReferences,
  buildReceivedEmailDedupeKey,
  extractEmailBodyText,
  listPropertyDefinitions,
  mapHubspotContactRow,
  organizations,
  reconcileContactCompanyAssociations,
  resolveContactCompanyAssociation,
  stripContactCompanyProperties,
  upsertCompanyByName,
  upsertContactByEmail,
  upsertContactIdentity,
  updateContact,
  upsertExternalRecordId,
  upsertPropertyDefinitionFromHubspot,
  webhookEvents,
  webVisitorIntegrations,
  processWebVisitorProfile,
  workflowEnrollments,
  workflowRuns,
  workflows,
  writeAudit
} from "@twiniti/db";
import { decryptResendSecret, getReceivedEmail, personalizeForContact, sendEmail } from "@twiniti/email";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
loadDotenv({ path: path.join(rootDir, ".env") });

const env = loadEnv({
  ...process.env,
  DEPLOYMENT_ENV: process.env.DEPLOYMENT_ENV ?? (process.env.NODE_ENV === "production" ? "production" : "development"),
  DATABASE_URL: process.env.DATABASE_URL ?? ""
});

const regionalDatabaseEntries = Object.entries(regionalDatabaseUrls(env)) as Array<[RegionCode, string]>;
type RegionalDatabase = { region: RegionCode; db: ReturnType<typeof scopedDb> };
let regionalDatabases: RegionalDatabase[] | null = null;
let activeRegion: RegionCode = regionalDatabaseEntries[0]?.[0] ?? "us";
let db!: ReturnType<typeof scopedDb>;

function getRegionalDatabases(): RegionalDatabase[] {
  if (!regionalDatabases) {
    regionalDatabases = regionalDatabaseEntries.map(([region, url]) => {
      const pool = getPool(url);
      pool.on("error", (error: Error) => {
        console.error(`[worker] database pool error (${region}):`, error);
      });
      return {
        region,
        db: scopedDb(getDb(url))
      };
    });
    activeRegion = regionalDatabases[0]?.region ?? "us";
    db = regionalDatabases[0]?.db ?? scopedDb(getDb());
  }
  return regionalDatabases;
}

const licenseApi = createLicenseApiClient(env);
const workerRuntimeEnv = resolveWorkerRuntimeEnvironment({
  appEnv: process.env.APP_ENV,
  deploymentEnv: process.env.DEPLOYMENT_ENV ?? env.DEPLOYMENT_ENV
});
const BILLING_RESYNC_SWEEP_INTERVAL_MS = 7 * 60_000;
const lastBillingResyncSweepAtByRegion: Partial<Record<RegionCode, number>> = {};
const billingResyncSweepRunningByRegion = new Set<RegionCode>();

const workerPolling = resolveWorkerPollingConfig({
  deploymentEnv: workerRuntimeEnv,
  jobsPollEnabled: process.env.JOBS_POLL_ENABLED,
  workerPollingEnabled: process.env.WORKER_POLLING_ENABLED,
  workerPollIntervalMs: process.env.WORKER_POLL_INTERVAL_MS
});
const CHECKPOINT_EVERY = 25;

type ContactImportStats = {
  imported?: number;
  updated?: number;
  failed?: number;
  unmapped?: number;
  cursor?: number;
  total?: number;
  chunkCount?: number;
  completedChunks?: number;
};

type CompanyImportStats = {
  imported?: number;
  updated?: number;
  failed?: number;
  cursor?: number;
  total?: number;
  chunkCount?: number;
  completedChunks?: number;
};

function mergeContactImportStats(
  base: ContactImportStats,
  delta: ContactImportStats
): Required<ContactImportStats> {
  const imported = Number(base.imported ?? 0) + Number(delta.imported ?? 0);
  const updated = Number(base.updated ?? 0) + Number(delta.updated ?? 0);
  const failed = Number(base.failed ?? 0) + Number(delta.failed ?? 0);
  const unmapped = Number(base.unmapped ?? 0) + Number(delta.unmapped ?? 0);
  const completedChunks = Number(base.completedChunks ?? 0) + Number(delta.completedChunks ?? 0);
  const total = Number(delta.total ?? base.total ?? imported + updated + failed);
  return {
    imported,
    updated,
    failed,
    unmapped,
    cursor: imported + updated + failed,
    total,
    chunkCount: Number(delta.chunkCount ?? base.chunkCount ?? 1),
    completedChunks
  };
}

function mergeCompanyImportStats(
  base: CompanyImportStats,
  delta: CompanyImportStats
): Required<CompanyImportStats> {
  const imported = Number(base.imported ?? 0) + Number(delta.imported ?? 0);
  const updated = Number(base.updated ?? 0) + Number(delta.updated ?? 0);
  const failed = Number(base.failed ?? 0) + Number(delta.failed ?? 0);
  const completedChunks = Number(base.completedChunks ?? 0) + Number(delta.completedChunks ?? 0);
  const total = Number(delta.total ?? base.total ?? imported + updated + failed);
  return {
    imported,
    updated,
    failed,
    cursor: imported + updated + failed,
    total,
    chunkCount: Number(delta.chunkCount ?? base.chunkCount ?? 1),
    completedChunks
  };
}

function pickString(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function mapCompanyImportRow(row: Record<string, unknown>): {
  name: string;
  industry: string | null;
  properties: Record<string, unknown>;
} | { error: string } {
  const name = pickString(row, ["Company name", "company_name", "company", "name"]);
  if (!name) return { error: "missing company name" };
  const industry = pickString(row, ["Industry", "industry"]);
  const propertyMap: Record<string, string[]> = {
    company_owner: ["Company owner", "company_owner"],
    create_date: ["Create Date", "create_date"],
    phone_number: ["Phone Number", "phone_number", "phone"],
    last_activity_date: ["Last Activity Date", "last_activity_date"],
    city: ["City", "city"],
    country_region: ["Country/Region", "country_region", "country"]
  };
  const properties: Record<string, unknown> = {};
  for (const [key, aliases] of Object.entries(propertyMap)) {
    const value = pickString(row, aliases);
    if (value) properties[key] = value;
  }
  return { name, industry, properties };
}

async function processCampaignSend(payload: { campaignId: string; organizationId: string; approvalId?: string }) {
  if (!env.RESEND_CREDENTIAL_ENCRYPTION_KEY) throw new Error("Resend credential encryption is not configured");
  const resendConfig = await getDefaultOrganizationResendDomain(db, payload.organizationId);
  if (!resendConfig) throw new Error("Organization Resend default domain is not configured");
  const resendApiKey = decryptResendSecret(resendConfig.apiKeyCiphertext, env.RESEND_CREDENTIAL_ENCRYPTION_KEY);
  const resendFrom = resendConfig.fromName ? `${resendConfig.fromName} <${resendConfig.fromEmail}>` : resendConfig.fromEmail;
  const [campaign] = await db.select().from(campaigns).where(and(
    eq(campaigns.id, payload.campaignId),
    eq(campaigns.organizationId, payload.organizationId)
  )).limit(1);
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.status !== "sending") throw new Error("Campaign is not in sending state");
  if (!payload.approvalId) throw new Error("Campaign send requires approval id");
  const [approval] = await db.select().from(campaignApprovals).where(and(
    eq(campaignApprovals.id, payload.approvalId),
    eq(campaignApprovals.campaignId, campaign.id),
    eq(campaignApprovals.organizationId, campaign.organizationId),
    eq(campaignApprovals.status, "approved"),
    sql`${campaignApprovals.expiresAt} > NOW()`
  )).limit(1);
  if (!approval) throw new Error("Campaign send requires valid approval");
  if (approval.contentHash !== campaign.contentHash) throw new Error("Campaign content changed after approval");
  if ((approval.recipientCount ?? 0) <= 0) throw new Error("Campaign has no recipients");
  const recipients = await db.select().from(campaignRecipients).where(and(
    eq(campaignRecipients.campaignId, campaign.id),
    eq(campaignRecipients.organizationId, campaign.organizationId),
    eq(campaignRecipients.status, "pending")
  ));
  if (!recipients.length) throw new Error("Campaign has no pending recipients");
  let failedCount = 0;

  for (const recipient of recipients) {
    if (await isEmailSuppressed(db, campaign.organizationId, recipient.emailNormalized)) {
      await db.update(campaignRecipients).set({ status: "suppressed" }).where(and(
        eq(campaignRecipients.id, recipient.id),
        eq(campaignRecipients.organizationId, campaign.organizationId)
      ));
      continue;
    }

    const contact = recipient.contactId
      ? await getContactById(db, campaign.organizationId, recipient.contactId)
      : null;

    const html = personalizeForContact(campaign.htmlBody ?? "", {
      email: recipient.emailNormalized,
      firstName: contact?.firstName ?? null,
      lastName: contact?.lastName ?? null,
      properties: (contact?.properties ?? {}) as Record<string, unknown>
    });

    let resendId: string | null = null;
    let recipientFailed = false;
    let recipientError: string | null = null;
    try {
      const result = await sendEmail({
        apiKey: resendApiKey,
        from: resendFrom,
        to: recipient.emailNormalized,
        subject: campaign.subject ?? campaign.name,
        html,
        idempotencyKey: recipient.idempotencyKey
      });
      resendId = result.data.id;
    } catch (error) {
      recipientFailed = true;
      recipientError = error instanceof Error ? error.message : "Resend send failed";
    }

    await db.update(campaignRecipients).set({
      status: recipientFailed ? "failed" : "sent",
      resendId,
      error: recipientError
    }).where(and(
      eq(campaignRecipients.id, recipient.id),
      eq(campaignRecipients.organizationId, campaign.organizationId)
    ));

    await db.insert(emailSends).values({
      organizationId: campaign.organizationId,
      campaignId: campaign.id,
      contactId: recipient.contactId,
      toEmail: recipient.emailNormalized,
      status: recipientFailed ? "failed" : "sent",
      resendId,
      idempotencyKey: recipient.idempotencyKey
    });
    if (recipientFailed) failedCount += 1;
    await db.insert(emailActivities).values({
      organizationId: campaign.organizationId,
      contactId: recipient.contactId,
      direction: "outbound",
      activityType: recipientFailed ? "failed" : "sent",
      providerEmailId: resendId,
      fromEmail: resendFrom,
      toEmails: [recipient.emailNormalized],
      subject: campaign.subject ?? campaign.name,
      dedupeKey: `campaign:${recipient.idempotencyKey}:sent`,
      occurredAt: new Date(),
      metadata: { campaignId: campaign.id }
    }).onConflictDoNothing();
  }

  await db.update(campaigns).set({
    status: failedCount ? "partial" : "sent",
    sentAt: new Date(),
    updatedAt: new Date()
  }).where(and(
    eq(campaigns.id, campaign.id),
    eq(campaigns.organizationId, campaign.organizationId)
  ));
  await writeAudit(db, {
    organizationId: campaign.organizationId,
    actorType: "system",
    actorId: "worker",
    action: "campaign.sent",
    entityType: "campaign",
    entityId: campaign.id,
    metadata: { recipients: recipients.length }
  });
}

async function processHubspotPropertiesImport(payload: {
  importJobId: string;
  objectType?: string;
  properties?: Array<Record<string, unknown>>;
  cursor?: number;
}) {
  const [job] = await db.select().from(importJobs).where(eq(importJobs.id, payload.importJobId)).limit(1);
  if (!job) throw new Error("Import job not found");
  const objectType = payload.objectType ?? "contact";
  const properties = payload.properties ?? [];
  const start = Math.max(0, Number(payload.cursor ?? (job.stats as { cursor?: number })?.cursor ?? 0));

  await db.update(importJobs).set({ status: "running" }).where(eq(importJobs.id, job.id));

  let created = Number((job.stats as { created?: number })?.created ?? 0);
  let updated = Number((job.stats as { updated?: number })?.updated ?? 0);
  let failed = Number((job.stats as { failed?: number })?.failed ?? 0);
  let cursor = start;

  for (let i = start; i < properties.length; i += 1) {
    const raw = properties[i] ?? {};
    const name = typeof raw.name === "string" ? raw.name : "";
    try {
      if (!name) {
        failed += 1;
        await db.insert(importRows).values({
          organizationId: job.organizationId,
          importJobId: job.id,
          objectType: "property_definition",
          externalId: `row-${i}`,
          status: "failed",
          payload: raw,
          error: "missing name"
        });
      } else {
        const result = await upsertPropertyDefinitionFromHubspot(db, job.organizationId, objectType, {
          name,
          label: typeof raw.label === "string" ? raw.label : undefined,
          type: typeof raw.type === "string" ? raw.type : undefined,
          fieldType: typeof raw.fieldType === "string" ? raw.fieldType : undefined,
          groupName: typeof raw.groupName === "string" ? raw.groupName : undefined,
          options: Array.isArray(raw.options) ? raw.options : [],
          hidden: Boolean(raw.hidden)
        });
        if (result.created) created += 1;
        else updated += 1;
        await db.insert(importRows).values({
          organizationId: job.organizationId,
          importJobId: job.id,
          objectType: "property_definition",
          externalId: name,
          status: result.created ? "imported" : "updated",
          payload: { ...raw, internalId: result.row.id }
        });
      }
    } catch (error) {
      failed += 1;
      await db.insert(importRows).values({
        organizationId: job.organizationId,
        importJobId: job.id,
        objectType: "property_definition",
        externalId: name || `row-${i}`,
        status: "failed",
        payload: raw,
        error: error instanceof Error ? error.message : "import failed"
      });
    }

    cursor = i + 1;
    if (cursor % CHECKPOINT_EVERY === 0 || cursor === properties.length) {
      await db.update(importJobs).set({
        stats: { created, updated, failed, cursor, total: properties.length }
      }).where(eq(importJobs.id, job.id));
    }
  }

  await db.update(importJobs).set({
    status: "completed",
    stats: { created, updated, failed, cursor, total: properties.length },
    completedAt: new Date()
  }).where(eq(importJobs.id, job.id));
}

async function processHubspotImport(payload: {
  importJobId: string;
  contacts?: Array<Record<string, unknown>>;
  cursor?: number;
  offset?: number;
  total?: number;
  chunkIndex?: number;
  chunkCount?: number;
}) {
  const [job] = await db.select().from(importJobs).where(eq(importJobs.id, payload.importJobId)).limit(1);
  if (!job) throw new Error("Import job not found");
  const contactsPayload = payload.contacts ?? [];
  const start = Math.max(0, Number(payload.cursor ?? 0));
  const existingStats = (job.stats ?? {}) as ContactImportStats;
  const total = Number(payload.total ?? existingStats.total ?? contactsPayload.length);
  const chunkCount = Number(payload.chunkCount ?? existingStats.chunkCount ?? 1);

  await db.update(importJobs).set({ status: "running" }).where(eq(importJobs.id, job.id));

  const definitions = await listPropertyDefinitions(db, job.organizationId, { objectType: "contact" });
  const definedNames = new Set(definitions.map((d) => d.internalName));
  for (const core of HUBSPOT_CORE_CONTACT_FIELDS) definedNames.add(core);

  let imported = 0;
  let updated = 0;
  let failed = 0;
  let unmapped = 0;
  let cursor = start;

  for (let i = start; i < contactsPayload.length; i += 1) {
    const row = contactsPayload[i] ?? {};
    try {
      const mapped = mapHubspotContactRow(row, definedNames);
      if ("error" in mapped) {
        failed += 1;
        await db.insert(importRows).values({
          organizationId: job.organizationId,
          importJobId: job.id,
          objectType: "contact",
          externalId: String(row.id ?? `row-${i}`),
          status: "failed",
          payload: row,
          error: mapped.error
        });
      } else {
        unmapped += mapped.unmappedKeys.length;
        const externalContact = mapped.externalId
          ? await findContactByExternalRecordId(db, {
              organizationId: job.organizationId,
              provider: "hubspot",
              objectType: "contact",
              externalId: mapped.externalId
            })
          : null;
        const result = await (externalContact
          ? (() => {
              const currentProperties = (externalContact.properties ?? {}) as Record<string, unknown>;
              const cleaned = stripContactCompanyProperties({
                ...currentProperties,
                ...mapped.properties
              });
              return updateContact(db, job.organizationId, externalContact.id, {
                email: mapped.email,
                phone: mapped.phone,
                firstName: mapped.firstName,
                lastName: mapped.lastName,
                lifecycleStage: mapped.lifecycleStage,
                properties: cleaned.properties,
                change: { actorType: "worker", actorId: job.id, source: job.provider === "csv" ? "csv.import" : "hubspot.import" }
              }).then((updated) => {
                if (!updated || updated.conflict) throw new Error("Failed to update imported contact");
                return { row: updated.row, created: false as const };
              });
            })()
          : upsertContactByEmail(db, {
              organizationId: job.organizationId,
              email: mapped.email,
              phone: mapped.phone,
              firstName: mapped.firstName,
              lastName: mapped.lastName,
              lifecycleStage: mapped.lifecycleStage,
              properties: stripContactCompanyProperties(mapped.properties).properties,
              change: { actorType: "worker", actorId: job.id, source: job.provider === "csv" ? "csv.import" : "hubspot.import" }
            }));
        if (result.created) imported += 1;
        else updated += 1;

        await resolveContactCompanyAssociation(db, {
          organizationId: job.organizationId,
          contactId: result.row.id,
          companyName: mapped.companyName,
          contactEmail: result.row.email,
          contactProperties: (result.row.properties ?? {}) as Record<string, unknown>
        });

        if (mapped.externalId) {
          await upsertExternalRecordId(db, {
            organizationId: job.organizationId,
            provider: "hubspot",
            objectType: "contact",
            externalId: mapped.externalId,
            internalId: result.row.id,
            rawPayload: row
          });
        }
        for (const [identityType, value] of Object.entries(mapped.identities)) {
          if (!value) continue;
          await upsertContactIdentity(db, {
            organizationId: job.organizationId,
            contactId: result.row.id,
            identityType,
            provider: identityType,
            value,
            source: job.provider === "csv" ? "csv.import" : "hubspot.import"
          });
        }

        await db.insert(importRows).values({
          organizationId: job.organizationId,
          importJobId: job.id,
          objectType: "contact",
          externalId: mapped.externalId ?? mapped.email,
          status: result.created ? "imported" : "updated",
          payload: { ...row, internalId: result.row.id, unmappedKeys: mapped.unmappedKeys }
        });
      }
    } catch (error) {
      failed += 1;
      await db.insert(importRows).values({
        organizationId: job.organizationId,
        importJobId: job.id,
        objectType: "contact",
        externalId: String(row.id ?? row.email ?? `row-${i}`),
        status: "failed",
        payload: row,
        error: error instanceof Error ? error.message : "import failed"
      });
    }

    cursor = i + 1;
    if (cursor % CHECKPOINT_EVERY === 0 || cursor === contactsPayload.length) {
      const merged = mergeContactImportStats(existingStats, {
        imported,
        updated,
        failed,
        unmapped,
        total,
        chunkCount
      });
      await db.update(importJobs).set({
        stats: {
          ...existingStats,
          ...merged
        }
      }).where(eq(importJobs.id, job.id));
    }
  }

  const merged = mergeContactImportStats(existingStats, {
    imported,
    updated,
    failed,
    unmapped,
    total,
    chunkCount,
    completedChunks: 1
  });
  const isComplete = merged.completedChunks >= merged.chunkCount;
  await db.update(importJobs).set({
    status: isComplete ? "completed" : "running",
    stats: {
      ...existingStats,
      ...merged
    },
    completedAt: isComplete ? new Date() : null
  }).where(eq(importJobs.id, job.id));
}

async function processCompanyImport(payload: {
  importJobId: string;
  companies?: Array<Record<string, unknown>>;
  cursor?: number;
  total?: number;
  chunkCount?: number;
}) {
  const [job] = await db.select().from(importJobs).where(eq(importJobs.id, payload.importJobId)).limit(1);
  if (!job) throw new Error("Import job not found");
  const companiesPayload = payload.companies ?? [];
  const start = Math.max(0, Number(payload.cursor ?? 0));
  const existingStats = (job.stats ?? {}) as CompanyImportStats;
  const total = Number(payload.total ?? existingStats.total ?? companiesPayload.length);
  const chunkCount = Number(payload.chunkCount ?? existingStats.chunkCount ?? 1);

  await db.update(importJobs).set({ status: "running" }).where(eq(importJobs.id, job.id));

  let imported = 0;
  let updated = 0;
  let failed = 0;
  let cursor = start;

  for (let i = start; i < companiesPayload.length; i += 1) {
    const row = companiesPayload[i] ?? {};
    try {
      const mapped = mapCompanyImportRow(row);
      if ("error" in mapped) {
        failed += 1;
        await db.insert(importRows).values({
          organizationId: job.organizationId,
          importJobId: job.id,
          objectType: "company",
          externalId: String(row["Company name"] ?? row.name ?? `row-${i}`),
          status: "failed",
          payload: row,
          error: mapped.error
        });
      } else {
        const result = await upsertCompanyByName(db, {
          organizationId: job.organizationId,
          name: mapped.name,
          industry: mapped.industry,
          properties: mapped.properties
        });
        if (result.created) imported += 1;
        else updated += 1;
        await db.insert(importRows).values({
          organizationId: job.organizationId,
          importJobId: job.id,
          objectType: "company",
          externalId: mapped.name,
          status: result.created ? "imported" : "updated",
          payload: { ...row, internalId: result.row.id }
        });
      }
    } catch (error) {
      failed += 1;
      await db.insert(importRows).values({
        organizationId: job.organizationId,
        importJobId: job.id,
        objectType: "company",
        externalId: String(row["Company name"] ?? row.name ?? `row-${i}`),
        status: "failed",
        payload: row,
        error: error instanceof Error ? error.message : "import failed"
      });
    }

    cursor = i + 1;
    if (cursor % CHECKPOINT_EVERY === 0 || cursor === companiesPayload.length) {
      const merged = mergeCompanyImportStats(existingStats, {
        imported,
        updated,
        failed,
        total,
        chunkCount
      });
      await db.update(importJobs).set({
        stats: {
          ...existingStats,
          ...merged
        }
      }).where(eq(importJobs.id, job.id));
    }
  }

  const merged = mergeCompanyImportStats(existingStats, {
    imported,
    updated,
    failed,
    total,
    chunkCount,
    completedChunks: 1
  });
  const isComplete = merged.completedChunks >= merged.chunkCount;
  await db.update(importJobs).set({
    status: isComplete ? "completed" : "running",
    stats: {
      ...existingStats,
      ...merged
    },
    completedAt: isComplete ? new Date() : null
  }).where(eq(importJobs.id, job.id));
}

async function processResendWebhook(payload: { webhookEventId: string; organizationId?: string | null; receivingDomain?: string }) {
  const [event] = await db.select().from(webhookEvents).where(eq(webhookEvents.id, payload.webhookEventId)).limit(1);
  if (!event) return;
  const body = event.payload as Record<string, unknown>;
  const data = (body.data ?? body) as Record<string, unknown>;
  const eventType = event.eventType ?? (typeof body.type === "string" ? body.type : "unknown");
  const emailId = typeof data.email_id === "string" ? data.email_id : null;

  if (eventType === "email.received") {
    await processReceivedEmail(body, data, event, emailId, payload.receivingDomain);
    return;
  }

  const [relatedSend] = emailId
    ? await db.select().from(emailSends).where(eq(emailSends.resendId, emailId)).limit(1)
    : [];
  const organizationId = event.organizationId ?? payload.organizationId ?? relatedSend?.organizationId ?? null;
  if (organizationId) {
    const dedupeKey = String(body.id ?? data.email_id ?? event.id);
    try {
      await db.insert(emailEvents).values({
        organizationId,
        resendId: emailId,
        eventType,
        email: parseEmailAddresses(data.to)[0] ?? null,
        payload: body,
        dedupeKey
      });
    } catch {
      // duplicate webhook events are ignored
    }

    const activityContactId = relatedSend?.contactId ?? null;
    let linkedContactId = activityContactId;
    if (!linkedContactId && emailId) {
      const [relatedActivity] = await db.select({ contactId: emailActivities.contactId }).from(emailActivities).where(and(
        eq(emailActivities.organizationId, organizationId),
        eq(emailActivities.providerEmailId, emailId),
        isNotNull(emailActivities.contactId)
      )).limit(1);
      linkedContactId = relatedActivity?.contactId ?? null;
    }

    if (linkedContactId && emailId) {
      await db.insert(emailActivities).values({
        organizationId,
        contactId: linkedContactId,
        direction: "outbound",
        activityType: eventType.replace(/^email\./, ""),
        providerEmailId: emailId,
        toEmails: relatedSend ? [relatedSend.toEmail] : parseEmailAddresses(data.to),
        dedupeKey: `provider:${emailId}:${eventType}`,
        occurredAt: typeof data.created_at === "string" ? new Date(data.created_at) : new Date(),
        metadata: { webhookEventId: event.id }
      }).onConflictDoNothing();
    }
  }
  await db.update(webhookEvents).set({
    organizationId: organizationId ?? null,
    processedAt: new Date()
  }).where(eq(webhookEvents.id, event.id));
}

async function processWebVisitorWebhook(payload: { webhookEventId: string; organizationId: string; integrationId: string }) {
  const [event] = await db.select().from(webhookEvents).where(and(
    eq(webhookEvents.id, payload.webhookEventId),
    eq(webhookEvents.organizationId, payload.organizationId),
    eq(webhookEvents.provider, "web_visitors")
  )).limit(1);
  if (!event || event.processedAt) return;
  const [integration] = await db.select().from(webVisitorIntegrations).where(and(
    eq(webVisitorIntegrations.id, payload.integrationId),
    eq(webVisitorIntegrations.organizationId, payload.organizationId)
  )).limit(1);
  if (!integration) throw new Error("Web Visitors module integration not found");
  const profile = webVisitorIncomingPayloadSchema.parse(event.payload);
  const settings = webVisitorSettingsSchema.parse(integration.settings ?? {});
  await processWebVisitorProfile(db, {
    organizationId: payload.organizationId,
    integrationId: integration.id,
    profile,
    settings
  });
  await db.update(webhookEvents).set({ processedAt: new Date() }).where(eq(webhookEvents.id, event.id));
}

async function processReceivedEmail(
  body: Record<string, unknown>,
  data: Record<string, unknown>,
  event: typeof webhookEvents.$inferSelect,
  emailId: string | null,
  receivingDomain?: string
) {
  if (!emailId) {
    await db.update(webhookEvents).set({ processedAt: new Date() }).where(eq(webhookEvents.id, event.id));
    return;
  }

  if (!event.organizationId || !env.RESEND_CREDENTIAL_ENCRYPTION_KEY) throw new Error("Organization Resend configuration is required for received email processing");
  const normalizedReceivingDomain = receivingDomain?.trim().toLowerCase();
  const resendConfig = normalizedReceivingDomain
    ? await getOrganizationResendDomainByName(db, event.organizationId, normalizedReceivingDomain)
    : await getDefaultOrganizationResendDomain(db, event.organizationId);
  if (!resendConfig) throw new Error("Organization Resend domain is not configured for received email processing");
  const receivedResult = await getReceivedEmail({ apiKey: decryptResendSecret(resendConfig.apiKeyCiphertext, env.RESEND_CREDENTIAL_ENCRYPTION_KEY), emailId });
  if (receivedResult.error) throw new Error(`Unable to retrieve received email ${emailId}`);
  // Retry the job if Resend returned an unparseable body — do not permanently store empty shells.
  if (!receivedResult.data) throw new Error(`Unable to parse received email ${emailId}`);
  const message = { ...data, ...receivedResult.data } as Record<string, unknown>;
  const addressValues = [
    message.to,
    message.bcc,
    message.received_for,
    getEmailHeader(message.headers, "to", "delivered-to", "bcc")
  ];
  const trackingAddressMatch = parseTrackingAddressFromValues(addressValues);
  if (!trackingAddressMatch || trackingAddressMatch.domain !== resendConfig.domain) {
    await db.update(webhookEvents).set({ processedAt: new Date() }).where(eq(webhookEvents.id, event.id));
    return;
  }

  const [trackingAddress] = await db.select().from(emailTrackingAddresses).where(and(
    eq(emailTrackingAddresses.token, trackingAddressMatch.token),
    eq(emailTrackingAddresses.organizationId, event.organizationId),
    eq(emailTrackingAddresses.active, true)
  )).limit(1);
  if (!trackingAddress) {
    await db.update(webhookEvents).set({ processedAt: new Date() }).where(eq(webhookEvents.id, event.id));
    return;
  }

  const fromEmail = parseEmailAddresses(message.from)[0] ?? null;
  const trackingEmail = buildEmailTrackingAddress(resendConfig.domain, trackingAddressMatch.token);
  const toEmails = parseEmailAddresses(message.to).filter((email) => email !== trackingEmail);
  const ccEmails = parseEmailAddresses(message.cc);
  const bccEmails = parseEmailAddresses(message.bcc);
  const participantEmails = [...new Set([
    ...toEmails,
    ...ccEmails,
    ...parseEmailAddresses(getEmailHeader(message.headers, "to", "cc"))
  ])];
  const inReplyTo = getEmailHeader(message.headers, "in-reply-to") ?? (typeof message.in_reply_to === "string" ? message.in_reply_to : null);
  const references = parseMessageReferences(getEmailHeader(message.headers, "references") ?? message.references);
  const { classification, contactsByEmail, contactsToRecord } = await resolveContactsForReceivedEmail(
    db,
    trackingAddress.organizationId,
    {
      participantEmails,
      fromEmail,
      trackingEmail,
      inReplyTo,
      references,
      rawTo: message.to,
      rawCc: message.cc,
      change: { actorType: "system", actorId: "worker", source: "bcc.received" }
    }
  );
  const messageId = typeof message.message_id === "string" ? message.message_id : getEmailHeader(message.headers, "message-id");
  const subjectFromField = typeof message.subject === "string" ? message.subject.trim() : "";
  const subjectFromHeader = getEmailHeader(message.headers, "subject")?.trim() ?? "";
  const subject = subjectFromField || subjectFromHeader || null;
  const bodyHtml = typeof message.html === "string" && message.html.trim() ? message.html : null;
  const bodyText = extractEmailBodyText({
    text: typeof message.text === "string" ? message.text : null,
    html: bodyHtml
  });
  const occurredAt = typeof message.created_at === "string" ? new Date(message.created_at) : new Date(event.createdAt);
  for (const contact of contactsToRecord) {
    const metadata = {
      webhookEventId: event.id,
      matchedContact: Boolean(contact),
      candidateEmails: [...contactsByEmail.keys()]
    };
    const dedupeKey = buildReceivedEmailDedupeKey({
      providerEmailId: emailId,
      messageId,
      contactId: contact?.id ?? null
    });
    if (contact?.id) {
      const adopted = await adoptUnmatchedReceivedEmailActivity(db, trackingAddress.organizationId, {
        providerEmailId: emailId,
        messageId,
        contactId: contact.id
      });
      if (adopted) continue;
    }
    const [inserted] = await db.insert(emailActivities).values({
      organizationId: trackingAddress.organizationId,
      contactId: contact?.id ?? null,
      trackingAddressId: trackingAddress.id,
      direction: classification.direction,
      activityType: classification.activityType,
      providerEmailId: emailId,
      fromEmail,
      toEmails,
      ccEmails,
      bccEmails,
      subject,
      messageId,
      inReplyTo,
      threadKey: inReplyTo ?? references[0] ?? messageId ?? emailId,
      bodyText,
      bodyHtml,
      metadata,
      dedupeKey,
      occurredAt
    }).onConflictDoNothing().returning();

    // Same message retried after an empty-body write: backfill content, never replace a different email.
    if (!inserted && (bodyText || bodyHtml)) {
      const [existing] = await db.select().from(emailActivities).where(and(
        eq(emailActivities.organizationId, trackingAddress.organizationId),
        eq(emailActivities.dedupeKey, dedupeKey)
      )).limit(1);
      if (existing && !existing.bodyText && !existing.bodyHtml) {
        await db.update(emailActivities).set({
          bodyText,
          bodyHtml,
          subject: subject ?? existing.subject,
          messageId: messageId ?? existing.messageId,
          metadata
        }).where(eq(emailActivities.id, existing.id));
      }
    }
  }

  await db.insert(emailEvents).values({
    organizationId: trackingAddress.organizationId,
    resendId: emailId,
    eventType: "email.received",
    email: fromEmail,
    payload: body,
    dedupeKey: String(body.id ?? `${emailId}:${event.id}`)
  }).onConflictDoNothing();
  await db.update(webhookEvents).set({
    organizationId: trackingAddress.organizationId,
    processedAt: new Date()
  }).where(eq(webhookEvents.id, event.id));
}

async function processWorkflowStep(payload: {
  organizationId: string;
  enrollmentId?: string;
  workflowId?: string;
  contactId?: string;
  stepIndex?: number;
  formId?: string;
}) {
  if (!payload.workflowId || !payload.enrollmentId) {
    if (payload.formId && payload.contactId) {
      const contact = await getContactById(db, payload.organizationId, payload.contactId);
      if (!contact) return;
      const matches = await db.select().from(workflows).where(and(
        eq(workflows.organizationId, payload.organizationId),
        eq(workflows.triggerType, "form_submission"),
        eq(workflows.status, "active")
      ));
      for (const workflow of matches) {
        const definition = workflow.definition as { formId?: string };
        if (definition.formId && definition.formId !== payload.formId) continue;
        const [enrollment] = await db.insert(workflowEnrollments).values({
          organizationId: workflow.organizationId,
          workflowId: workflow.id,
          contactId: payload.contactId,
          status: "active"
        }).returning();
        await enqueueJob(db, {
          organizationId: workflow.organizationId,
          kind: "workflow.run_step",
          payload: {
            enrollmentId: enrollment.id,
            workflowId: workflow.id,
            contactId: payload.contactId,
            stepIndex: 0
          }
        });
      }
    }
    return;
  }

  const [workflow] = await db.select().from(workflows).where(and(
    eq(workflows.id, payload.workflowId),
    eq(workflows.organizationId, payload.organizationId)
  )).limit(1);
  if (!workflow) return;
  const definition = workflow.definition as {
    steps?: Array<{ type: string; campaignId?: string; field?: string; value?: unknown }>;
  };
  const stepIndex = payload.stepIndex ?? 0;
  const step = definition.steps?.[stepIndex];

  if (step?.type === "condition" && step.field && payload.contactId) {
    const contact = await getContactById(db, workflow.organizationId, payload.contactId);
    const props = (contact?.properties ?? {}) as Record<string, unknown>;
    const field = String(step.field);
    const actual = field.startsWith("properties.")
      ? props[field.slice("properties.".length)]
      : field === "lifecycle_stage" || field === "lifecyclestage"
        ? contact?.lifecycleStage
        : null;
    const matched = actual === step.value;
    await db.insert(workflowRuns).values({
      organizationId: workflow.organizationId,
      enrollmentId: payload.enrollmentId,
      stepIndex,
      status: matched ? "completed" : "skipped",
      result: { step, actual, matched }
    });
    if (!matched) {
      await db.update(workflowEnrollments).set({
        status: "completed",
        updatedAt: new Date()
      }).where(and(
        eq(workflowEnrollments.id, payload.enrollmentId),
        eq(workflowEnrollments.organizationId, workflow.organizationId)
      ));
      return;
    }
  } else {
    await db.insert(workflowRuns).values({
      organizationId: workflow.organizationId,
      enrollmentId: payload.enrollmentId,
      stepIndex,
      status: "completed",
      result: { step: step ?? null }
    });
  }

  await db.update(workflowEnrollments).set({
    currentStep: stepIndex + 1,
    status: step ? "active" : "completed",
    updatedAt: new Date()
  }).where(and(
    eq(workflowEnrollments.id, payload.enrollmentId),
    eq(workflowEnrollments.organizationId, workflow.organizationId)
  ));

  if (step?.type === "send_campaign" && step.campaignId) {
    throw new Error("Workflow send_campaign steps must use the approved campaign send API path");
  }
}

async function processContactCompanyReconciliation(payload: { organizationId: string }) {
  return reconcileContactCompanyAssociations(db, {
    organizationId: payload.organizationId
  });
}

async function processLicenseAgentProvision(payload: AgentProvisionInput & { idempotencyKey: string }) {
  await licenseApi.provisionAgent(payload, payload.idempotencyKey);
}

async function processLicenseAgentRevoke(payload: AgentRevokeInput & { idempotencyKey: string }) {
  await licenseApi.revokeAgent(payload, payload.idempotencyKey);
}

async function assertWorkerLicense(organizationId: string) {
  const billing = await getOrganizationBilling(db, organizationId);
  if (!isWorkspaceEntitled(billing)) {
    throw new Error("Organization billing is not active");
  }
  if (!licenseApi.configured) return;

  const [principal] = await db.select({
    id: crmUsers.id,
    email: crmUsers.email,
    hexclaveSubject: crmUsers.hexclaveSubject,
    role: crmUsers.role
  }).from(crmUsers).where(and(
    eq(crmUsers.organizationId, organizationId),
    eq(crmUsers.active, true)
  )).orderBy(sql`case when ${crmUsers.role} = 'admin' then 0 else 1 end`, crmUsers.createdAt).limit(1);

  const check = await licenseApi.checkUserLicense({
    externalOrganizationId: organizationId,
    externalUserId: principal?.id ?? null,
    userSubject: principal?.hexclaveSubject ?? null,
    email: principal?.email ?? null,
    productCode: env.LICENSE_API_PRODUCT_CODE,
    source: "twiniti-crm"
  });
  if (check.decision === "allow") return;

  // Passive ingest (webhooks) has no logged-in user. If License_API cannot resolve a
  // principal but the org is already provisioned and previously allowed, do not
  // drop inbound email permanently.
  const provisioned = billing.licenseProvisioningStatus === "provisioned" && Boolean(billing.licenseId);
  const locallyAllowed = billing.licenseDecision === "allow" || billing.licenseStatus === "active";
  if (
    provisioned
    && locallyAllowed
    && (check.reasonCode === "LICENSE_OR_USER_NOT_FOUND" || check.decision === "retry")
  ) {
    return;
  }
  throw new Error(`License_API denied worker action: ${check.reasonCode}`);
}

async function handleJob(kind: string, payload: Record<string, unknown>, organizationId: string | null) {
  switch (kind) {
    case "license.verify":
      if (!organizationId || organizationId !== payload.organizationId) throw new Error("License verification workspace mismatch");
      await licenseJobHandlers(db, env).verify(organizationId, String(payload.userId));
      return;
    case "license.provision":
      await licenseJobHandlers(db, env).provision(payload as ProvisionOrganizationInput, String(payload.idempotencyKey));
      return;
    case "license.subscription.sync":
      await licenseJobHandlers(db, env).sync(payload as SubscriptionStateInput & { idempotencyKey: string });
      return;
    case "license.agent.provision":
      await processLicenseAgentProvision(payload as AgentProvisionInput & { idempotencyKey: string });
      return;
    case "license.agent.revoke":
      await processLicenseAgentRevoke(payload as AgentRevokeInput & { idempotencyKey: string });
      return;
    case "campaign.send":
      if (!organizationId) throw new Error("Campaign jobs require an organization");
      await processCampaignSend({
        ...(payload as { campaignId: string; approvalId?: string }),
        organizationId
      });
      return;
    case "import.hubspot.properties":
      await processHubspotPropertiesImport(payload as {
        importJobId: string;
        objectType?: string;
        properties?: Array<Record<string, unknown>>;
        cursor?: number;
      });
      return;
    case "import.hubspot":
      await processHubspotImport(payload as {
        importJobId: string;
        contacts?: Array<Record<string, unknown>>;
        cursor?: number;
      });
      return;
    case "import.contacts.csv":
      await processHubspotImport(payload as {
        importJobId: string;
        contacts?: Array<Record<string, unknown>>;
        cursor?: number;
      });
      return;
    case "import.companies.csv":
      await processCompanyImport(payload as {
        importJobId: string;
        companies?: Array<Record<string, unknown>>;
        cursor?: number;
        total?: number;
        chunkCount?: number;
      });
      return;
    case "webhook.resend.process":
      await processResendWebhook(payload as { webhookEventId: string; organizationId?: string | null; receivingDomain?: string });
      return;
    case "webhook.web_visitors.process":
      if (!organizationId || organizationId !== payload.organizationId) throw new Error("Web Visitors module webhook workspace mismatch");
      await processWebVisitorWebhook(payload as { webhookEventId: string; organizationId: string; integrationId: string });
      return;
    case "workflow.trigger.form_submit":
    case "workflow.run_step":
      if (!organizationId) throw new Error("Workflow jobs require an organization");
      await processWorkflowStep({
        ...payload,
        organizationId
      } as {
        organizationId: string;
        enrollmentId?: string;
        workflowId?: string;
        contactId?: string;
        stepIndex?: number;
        formId?: string;
      });
      return;
    case "contacts.reconcile_companies":
      await processContactCompanyReconciliation(payload as { organizationId: string });
      return;
    case "contacts.sync":
      if (!organizationId) throw new Error("Contact sync jobs require an organization");
      await processContactSyncJob(
        db,
        env,
        payload as { connectionId: string; runId: string; generation: number },
        organizationId
      );
      return;
    case "noop":
      return;
    default:
      throw new Error(`Unknown job kind: ${kind}`);
  }
}

async function tick(): Promise<boolean> {
  if (ticking) return false;
  ticking = true;
  let hadWork = false;
  try {
    for (const target of getRegionalDatabases()) {
      activeRegion = target.region;
      db = target.db;
      if (env.CONTACT_SYNC_ENABLED) {
        await withServiceRls(db, null, (serviceDb) => enqueueDueContactSyncs(serviceDb));
      }
      const nowMs = Date.now();
      const dueRegions = regionsDueForBillingResync(
        [target.region],
        nowMs,
        lastBillingResyncSweepAtByRegion,
        BILLING_RESYNC_SWEEP_INTERVAL_MS
      );
      if (dueRegions.includes(target.region) && !billingResyncSweepRunningByRegion.has(target.region)) {
        billingResyncSweepRunningByRegion.add(target.region);
        lastBillingResyncSweepAtByRegion[target.region] = nowMs;
        try {
          await withServiceRls(db, null, (serviceDb) => runBillingResyncSweep(serviceDb, env, { region: target.region }));
        } finally {
          billingResyncSweepRunningByRegion.delete(target.region);
        }
      }
      const claimed = await withServiceRls(db, null, (serviceDb) => claimJobs(serviceDb, 5));
      if (claimed.length > 0) hadWork = true;
      for (const job of claimed) {
        try {
          await withServiceRls(db, job.organizationId, async (tenantDb) => {
            if (job.organizationId && !job.kind.startsWith("license.")) {
              await assertWorkerLicense(job.organizationId);
            }
            await handleJob(job.kind, job.payload as Record<string, unknown>, job.organizationId);
            await completeJob(tenantDb, job.id);
          });
        } catch (error) {
          await withServiceRls(db, job.organizationId, (serviceDb) => completeJob(serviceDb, job.id, error instanceof Error ? error.message : "job failed"));
        }
      }
    }
    return hadWork;
  } finally {
    ticking = false;
  }
}

let ticking = false;
async function runPollCycle() {
  let hadWork = false;
  try {
    hadWork = await tick();
  } catch (error) {
    console.error("[worker] poll cycle failed:", error);
  }
  const delayMs = resolvePollDelayMs({ hadWork, intervalMs: workerPolling.intervalMs });
  setTimeout(() => {
    void runPollCycle();
  }, delayMs);
}

const configuredRegions = regionalDatabaseEntries.map(([region]) => region).join(", ");
console.log(
  `[worker] APP_ENV=${process.env.APP_ENV ?? "(unset)"} runtime=${workerRuntimeEnv} regions=${configuredRegions} polling=${workerPolling.enabled ? `busy ${workerPolling.intervalMs}ms, idle >= 60s` : "disabled"}`
);
if (workerPolling.enabled) {
  void runPollCycle();
} else {
  console.log("[worker] JOBS_POLL_ENABLED/WORKER_POLLING_ENABLED=false; no database polling until re-enabled and redeployed");
}
