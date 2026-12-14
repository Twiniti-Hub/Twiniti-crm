import { z } from "zod";

export const regionCodeSchema = z.enum(["eu", "uk", "us"]);
export type RegionCode = z.infer<typeof regionCodeSchema>;

export const countryCodeOptions = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS", "BT", "BV", "BW", "BY", "BZ",
  "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ",
  "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE", "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR",
  "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY",
  "HK", "HM", "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY",
  "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ",
  "NA", "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY",
  "QA", "RE", "RO", "RS", "RU", "RW", "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS", "ST", "SV", "SX", "SY", "SZ",
  "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI", "VN", "VU",
  "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW"
] as const;

const COUNTRY_CODE_SET = new Set<string>(countryCodeOptions);

export const countryCodeSchema = z.string().trim().toUpperCase().refine((value) => COUNTRY_CODE_SET.has(value), {
  message: "Country must be a valid two-letter ISO country code"
});

const EU_COUNTRY_CODES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR",
  "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"
]);

export function regionForCountry(countryCode: string): RegionCode {
  const normalized = countryCode.trim().toUpperCase();
  if (normalized === "GB") return "uk";
  if (EU_COUNTRY_CODES.has(normalized)) return "eu";
  return "us";
}

export const propertyValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string())
]);

export const roleSchema = z.enum(["admin", "member"]);

export const workspaceKindSchema = z.enum(["company", "personal"]);
export type WorkspaceKind = z.infer<typeof workspaceKindSchema>;

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(1).max(200),
  countryCode: countryCodeSchema,
  inviteAdminEmail: z.string().trim().email().optional(),
  joinAsAdmin: z.boolean().optional(),
  workspaceKind: workspaceKindSchema.optional().default("company")
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().email(),
  role: roleSchema.default("member")
});

export const updateMemberSchema = z.object({
  role: roleSchema.optional(),
  active: z.boolean().optional()
}).refine((value) => value.role !== undefined || value.active !== undefined, {
  message: "Provide role and/or active"
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16).max(128)
});

export const organizationSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  regionCode: regionCodeSchema.optional(),
  workspaceKind: workspaceKindSchema.optional(),
  createdAt: z.string().optional(),
  memberCount: z.number().int().nonnegative().optional()
});

export const paginationMetaSchema = z.object({
  limit: z.number().int().positive(),
  cursor: z.string().nullable().optional(),
  nextCursor: z.string().nullable().optional(),
  total: z.number().int().nonnegative().optional()
});

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional()
  })
});

export const duplicateEmailConflictSchema = z.object({
  status: z.literal("conflict"),
  reason: z.literal("duplicate_email"),
  existing_contact_id: z.string().min(1),
  next_actions: z.array(z.enum(["update_existing", "create_anyway"])).min(1)
});

export const contactSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email().nullable(),
  phone: z.string().trim().max(80).nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  lifecycleStage: z.string().nullable(),
  properties: z.record(z.string(), propertyValueSchema)
});

const contactInputSchema = z.object({
  email: z.string().email().nullable().optional(),
  phone: z.string().trim().max(80).nullable().optional(),
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  lifecycleStage: z.string().trim().max(80).optional(),
  properties: z.record(z.string(), propertyValueSchema).default({})
});
export const createContactSchema = contactInputSchema.superRefine((value, context) => {
  if (!value.email && !value.phone?.trim() && !value.firstName?.trim() && !value.lastName?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A contact needs a name, email, or phone" });
  }
});

export const updateContactSchema = contactInputSchema.partial().extend({
  version: z.number().int().nonnegative().optional()
});

export const contactSyncProviderSchema = z.enum(["google", "icloud"]);
export const contactSyncConnectionSchema = z.object({
  id: z.string().uuid(),
  provider: contactSyncProviderSchema,
  accountLabel: z.string(),
  status: z.string(),
  selectedScope: z.array(z.string()),
  generation: z.number().int().positive(),
  previewRevision: z.number().int().nonnegative(),
  lastSuccessAt: z.string().datetime().nullable(),
  nextRunAt: z.string().datetime().nullable(),
  lastErrorCode: z.string().nullable(),
  lastErrorMessage: z.string().nullable()
});
export const createIcloudConnectionSchema = z.object({
  account: z.string().trim().email(),
  appSpecificPassword: z.string().trim().min(8).max(128)
});
export const updateContactSyncScopeSchema = z.object({
  selectedScope: z.array(z.string().trim().min(1).max(500)).max(100)
});
export const disconnectContactSyncSchema = z.object({
  mode: z.enum(["retain", "archive_eligible"]).default("retain"),
  generation: z.number().int().positive()
});

/** Free-form contact note captured in the CRM UI (stored as a timeline event). */
export const createContactNoteSchema = z.object({
  body: z.string().trim().min(1).max(8000)
});

export const upsertContactSchema = contactInputSchema.extend({
  id: z.string().uuid().optional()
}).superRefine((value, context) => {
  if (!value.email && !value.phone?.trim() && !value.firstName?.trim() && !value.lastName?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A contact needs a name, email, or phone" });
  }
});

export const contactSearchSchema = z.object({
  query: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  page: z.coerce.number().int().min(1).default(1),
  cursor: z.string().optional()
});

export const segmentSearchSchema = z.object({
  query: z.string().trim().max(160).optional(),
  limit: z.number().int().positive().max(100).default(100)
});

export const segmentIdSchema = z.object({
  id: z.string().uuid()
});

export const companySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  domain: z.string().nullable(),
  industry: z.string().nullable(),
  lifecycleStage: z.string().nullable(),
  properties: z.record(z.string(), propertyValueSchema)
});

export const createCompanySchema = z.object({
  name: z.string().trim().min(1).max(200),
  domain: z.string().trim().max(255).optional(),
  industry: z.string().trim().max(120).optional(),
  lifecycleStage: z.string().trim().max(80).optional(),
  properties: z.record(z.string(), propertyValueSchema).default({})
});

export const updateCompanySchema = createCompanySchema.partial().extend({
  version: z.number().int().nonnegative().optional()
});

export const boardPresentationSchema = z.enum(["board", "list"]);
export const boardVisibilitySchema = z.enum(["private", "shared"]);
export const boardObjectTypeSchema = z.enum(["contact", "company"]);

export const boardLaneSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  value: z.string().trim().max(80).nullable(),
  kind: z.enum(["unassigned", "value", "other"])
});

export const boardSortSchema = z.object({
  field: z.string().trim().min(1).max(80).default("updated_at"),
  direction: z.enum(["asc", "desc"]).default("desc")
});

export const boardConfigSchema = z.object({
  groupingField: z.string().trim().min(1).max(120).default("lifecycle_stage"),
  lanes: z.array(boardLaneSchema).min(1).max(12),
  cardFields: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  sort: boardSortSchema.default({ field: "updated_at", direction: "desc" }),
  filters: z.record(z.string(), z.unknown()).default({})
});

/** Persisted saved-view UUIDs, or synthetic system default board ids. */
export const boardViewIdSchema = z.union([
  z.string().uuid(),
  z.literal("system-contact-board"),
  z.literal("system-company-board")
]);

export const boardViewSchema = z.object({
  id: boardViewIdSchema,
  name: z.string(),
  objectType: boardObjectTypeSchema,
  presentation: boardPresentationSchema,
  visibility: boardVisibilitySchema,
  boardConfig: boardConfigSchema,
  filterAst: z.record(z.string(), z.unknown()).default({}),
  columns: z.array(z.unknown()).default([]),
  createdBy: z.string(),
  version: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
  systemDefault: z.boolean().optional()
});

export const createBoardViewSchema = z.object({
  name: z.string().trim().min(1).max(160),
  objectType: boardObjectTypeSchema,
  presentation: boardPresentationSchema.default("board"),
  visibility: boardVisibilitySchema.default("private"),
  boardConfig: boardConfigSchema,
  filterAst: z.record(z.string(), z.unknown()).default({}),
  columns: z.array(z.unknown()).default([])
});

export const updateBoardViewSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  visibility: boardVisibilitySchema.optional(),
  boardConfig: boardConfigSchema.optional(),
  filterAst: z.record(z.string(), z.unknown()).optional(),
  columns: z.array(z.unknown()).optional(),
  version: z.number().int().nonnegative().optional()
});

export const boardPreferenceSchema = z.object({
  objectType: boardObjectTypeSchema,
  presentation: boardPresentationSchema.default("board"),
  // System default preference is stored as null (DB column is uuid).
  viewId: z.string().uuid().nullable()
});

export const boardCardsQuerySchema = z.object({
  objectType: boardObjectTypeSchema,
  viewId: boardViewIdSchema.optional(),
  laneId: z.string().trim().min(1).max(80),
  query: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().optional()
});

export const boardCountsQuerySchema = z.object({
  objectType: boardObjectTypeSchema,
  viewId: boardViewIdSchema.optional(),
  query: z.string().trim().max(200).optional()
});

export const boardMoveSchema = z.object({
  objectType: boardObjectTypeSchema,
  recordId: z.string().uuid(),
  laneId: z.string().trim().min(1).max(80),
  version: z.number().int().nonnegative(),
  viewId: boardViewIdSchema.optional()
});

export const contactBoardCardSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  primaryCompany: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
  lifecycleStage: z.string().nullable(),
  updatedAt: z.string(),
  version: z.number().int().nonnegative(),
  fields: z.record(z.string(), z.unknown()).default({})
});

export const companyBoardCardSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  domain: z.string().nullable(),
  industry: z.string().nullable(),
  contactCount: z.number().int().nonnegative(),
  lifecycleStage: z.string().nullable(),
  updatedAt: z.string(),
  version: z.number().int().nonnegative(),
  fields: z.record(z.string(), z.unknown()).default({})
});

export const companySearchSchema = z.object({
  query: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  page: z.coerce.number().int().min(1).default(1),
  cursor: z.string().optional()
});

export const propertyDataTypeSchema = z.enum([
  "string",
  "number",
  "boolean",
  "date",
  "enum",
  "multi_enum",
  "json"
]);

export const propertyDefinitionSchema = z.object({
  id: z.string().uuid(),
  objectType: z.enum(["contact", "company"]),
  internalName: z.string(),
  label: z.string(),
  dataType: propertyDataTypeSchema,
  fieldGroup: z.string().nullable().optional(),
  options: z.array(z.unknown()).default([]),
  required: z.boolean().default(false),
  searchable: z.boolean().default(false),
  archived: z.boolean().default(false)
});

export const createPropertyDefinitionSchema = z.object({
  objectType: z.enum(["contact", "company"]),
  internalName: z.string().trim().min(1).max(150).regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().trim().min(1).max(200),
  dataType: propertyDataTypeSchema,
  fieldGroup: z.string().trim().max(100).optional(),
  options: z.array(z.unknown()).default([]),
  required: z.boolean().default(false),
  searchable: z.boolean().default(false)
});

export const updatePropertyDefinitionSchema = createPropertyDefinitionSchema.partial().omit({
  objectType: true,
  internalName: true
});

export const agentScopeSchema = z.enum([
  "contacts:read",
  "contacts:create",
  "contacts:update",
  "segments:read",
  "lists:read",
  "forms:read",
  "templates:read",
  "campaigns:read",
  "campaigns:create",
  "campaigns:preview",
  "campaigns:request_approval",
  "campaigns:send",
  "workflows:read",
  "reports:read",
  "email_events:read",
  "email_events:write"
]);

const agentScopesSchema = z.array(agentScopeSchema).min(1).max(30);

export type AgentScope = z.infer<typeof agentScopeSchema>;

export const workerStatusSchema = z.enum(["draft", "active", "paused", "retired"]);
export const workerAutonomyLevelSchema = z.enum(["observe", "recommend", "draft", "bounded_execute"]);
export const workerRoleSchema = z.string().trim().min(1).max(80);
export const workerBudgetSchema = z.object({
  maxRuns: z.number().int().nonnegative().optional(),
  maxModelCalls: z.number().int().nonnegative().optional(),
  maxCostCents: z.number().int().nonnegative().optional()
}).strict();

export const createDigitalWorkerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  description: z.string().trim().max(2000).default(""),
  role: workerRoleSchema,
  ownerUserId: z.string().uuid().nullable().optional(),
  agentIdentityId: z.string().uuid().nullable().optional(),
  autonomyLevel: workerAutonomyLevelSchema.default("observe"),
  featureKey: z.string().trim().max(120).nullable().optional(),
  defaultBudget: workerBudgetSchema.default({})
});

export const updateDigitalWorkerSchema = createDigitalWorkerSchema.partial().extend({
  status: workerStatusSchema.optional(),
  version: z.number().int().positive()
});

export const digitalWorkerSchema = createDigitalWorkerSchema.extend({
  id: z.string().uuid(),
  status: workerStatusSchema,
  version: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});

export type DigitalWorker = z.infer<typeof digitalWorkerSchema>;
export type CreateDigitalWorker = z.infer<typeof createDigitalWorkerSchema>;
export type UpdateDigitalWorker = z.infer<typeof updateDigitalWorkerSchema>;

export const missionStatusSchema = z.enum(["draft", "active", "completed", "cancelled", "failed"]);
export const runStatusSchema = z.enum(["queued", "planning", "running", "awaiting_approval", "succeeded", "failed", "cancelled", "expired"]);
export const runStepStatusSchema = z.enum(["pending", "running", "succeeded", "failed", "skipped", "awaiting_approval", "cancelled"]);
export const runStepTypeSchema = z.enum(["plan", "model", "tool", "decision", "approval", "handoff", "completion"]);

export const createWorkerMissionSchema = z.object({
  workerId: z.string().uuid(),
  goal: z.string().trim().min(1).max(4000),
  input: z.record(z.string(), z.unknown()).default({}),
  successCriteria: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  priority: z.number().int().min(0).max(1000).default(100),
  budget: workerBudgetSchema.default({}),
  dueAt: z.string().datetime().nullable().optional()
});

export const workerMissionSchema = createWorkerMissionSchema.extend({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  status: missionStatusSchema,
  requestedBy: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
});

export const workerRunStepSchema = z.object({
  sequence: z.number().int().nonnegative(),
  type: runStepTypeSchema,
  status: runStepStatusSchema,
  idempotencyKey: z.string().min(1).max(255),
  input: z.record(z.string(), z.unknown()),
  output: z.record(z.string(), z.unknown())
});

export const workerRunSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  missionId: z.string().uuid(),
  attempt: z.number().int().positive(),
  trigger: z.string().min(1).max(80),
  inputHash: z.string().min(1).max(128),
  status: runStatusSchema,
  currentStep: z.number().int().nonnegative(),
  steps: z.array(workerRunStepSchema),
  createdAt: z.string().datetime()
});

export type CreateWorkerMission = z.infer<typeof createWorkerMissionSchema>;
export type WorkerMission = z.infer<typeof workerMissionSchema>;
export type WorkerRun = z.infer<typeof workerRunSchema>;

export const runCredentialAudienceSchema = z.string().trim().min(1).max(160);
export const runCredentialSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  workerId: z.string().uuid(),
  audience: runCredentialAudienceSchema,
  scopes: z.array(z.string().min(1)).max(100),
  allowedTools: z.array(z.string().min(1)).max(100),
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable()
});
export const externalToolMetadataSchema = z.object({
  name: z.string().trim().min(1).max(120),
  version: z.string().trim().min(1).max(40),
  adapter: z.enum(["internal", "mcp", "https"]),
  declaredScopes: z.array(z.string().min(1)).max(100).default([]),
  sideEffectClass: z.enum(["none", "internal_write", "external"]).default("none"),
  metadata: z.record(z.string(), z.unknown()).default({})
});
export const toolTrustDecisionSchema = z.object({
  trusted: z.boolean(),
  reasonCodes: z.array(z.string().min(1)).max(20),
  allowedScopes: z.array(z.string().min(1)).max(100),
  allowSideEffects: z.literal(false)
});
export type RunCredential = z.infer<typeof runCredentialSchema>;
export type ExternalToolMetadata = z.infer<typeof externalToolMetadataSchema>;
export type ToolTrustDecision = z.infer<typeof toolTrustDecisionSchema>;

export const riskTierSchema = z.enum(["read", "internal_write", "external", "restricted"]);
export const policyEffectSchema = z.enum(["allow", "deny", "require_approval"]);
export const actionProposalStatusSchema = z.enum(["proposed", "approved", "rejected", "expired", "executed", "cancelled"]);
export const approvalDecisionSchema = z.enum(["approved", "rejected"]);

export const policyDecisionSchema = z.object({
  effect: policyEffectSchema,
  reasonCodes: z.array(z.string().min(1)).max(20),
  riskTier: riskTierSchema,
  constraints: z.record(z.string(), z.unknown()),
  policyVersion: z.string().min(1),
  entitlementDecisionRef: z.string().optional(),
  expiresAt: z.string().datetime()
});

export const createActionProposalSchema = z.object({
  runId: z.string().uuid().nullable().optional(),
  stepId: z.string().uuid().nullable().optional(),
  actionType: z.string().trim().min(1).max(120),
  target: z.record(z.string(), z.unknown()).default({}),
  payload: z.record(z.string(), z.unknown()).default({}),
  riskTier: riskTierSchema,
  rationale: z.string().trim().max(4000).default(""),
  evidence: z.array(z.string().min(1)).max(100).default([]),
  policyDecision: policyDecisionSchema,
  expiresAt: z.string().datetime()
});

export const decideActionProposalSchema = z.object({
  decision: approvalDecisionSchema,
  rationale: z.string().trim().max(2000).default(""),
  proposalHash: z.string().min(1).max(128)
});

export type PolicyDecision = z.infer<typeof policyDecisionSchema>;
export type CreateActionProposal = z.infer<typeof createActionProposalSchema>;
export type DecideActionProposal = z.infer<typeof decideActionProposalSchema>;

export const aiEntitlementDecisionSchema = z.enum(["allow", "deny", "retry"]);
export const modelRequestSchema = z.object({
  profile: z.string().min(1).max(120),
  input: z.record(z.string(), z.unknown()),
  outputSchema: z.record(z.string(), z.unknown()),
  maxOutputTokens: z.number().int().positive().max(100_000).default(4096),
  timeoutMs: z.number().int().positive().max(120_000).default(30_000),
  idempotencyKey: z.string().min(1).max(255)
});

export const modelUsageSchema = z.object({
  providerAlias: z.string().min(1),
  model: z.string().min(1),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedCostCents: z.number().int().nonnegative()
});

export type ModelRequest = z.input<typeof modelRequestSchema>;
export type ParsedModelRequest = z.output<typeof modelRequestSchema>;
export type ModelUsage = z.infer<typeof modelUsageSchema>;

export const workerMemorySchema = z.object({
  id: z.string().uuid(),
  workerId: z.string().uuid(),
  subjectType: z.string().max(40).nullable(),
  subjectId: z.string().uuid().nullable(),
  memoryType: z.string().min(1).max(80),
  content: z.record(z.string(), z.unknown()),
  provenance: z.array(z.string().min(1)).max(100),
  confidence: z.number().int().min(0).max(100),
  sensitivity: z.enum(["normal", "sensitive", "restricted"]),
  validFrom: z.string().datetime(),
  expiresAt: z.string().datetime().nullable()
});

export const createWorkerMemorySchema = workerMemorySchema.omit({ id: true, validFrom: true }).extend({
  workerId: z.string().uuid(),
  validFrom: z.string().datetime().optional()
});

export const workerEvaluationSchema = z.object({
  id: z.string().uuid(),
  workerId: z.string().uuid(),
  runId: z.string().uuid().nullable(),
  fixtureKey: z.string().min(1).max(160),
  rubricVersion: z.string().min(1).max(80),
  evaluatorType: z.enum(["deterministic", "human", "model"]),
  scores: z.record(z.string(), z.number().min(0).max(1)),
  findings: z.array(z.string().min(1)).max(100),
  passed: z.boolean()
});

export const replayRequestSchema = z.object({
  runId: z.string().uuid(),
  mode: z.enum(["replay", "simulate"]).default("simulate"),
  allowSideEffects: z.literal(false).default(false)
});

export type WorkerMemory = z.infer<typeof workerMemorySchema>;
export type CreateWorkerMemory = z.infer<typeof createWorkerMemorySchema>;
export type WorkerEvaluation = z.infer<typeof workerEvaluationSchema>;
export type ReplayRequest = z.infer<typeof replayRequestSchema>;

export const relationshipHealthSchema = z.enum(["strong", "stable", "watch", "at_risk", "unknown"]);
export const relationshipPrioritySchema = z.enum(["standard", "important", "strategic"]);
export const relationshipSignalSeveritySchema = z.enum(["low", "medium", "high"]);
export const relationshipProfileSchema = z.object({
  id: z.string().uuid(),
  contactId: z.string().uuid().nullable(),
  companyId: z.string().uuid().nullable(),
  priority: relationshipPrioritySchema,
  summary: z.string(),
  health: relationshipHealthSchema,
  healthReasons: z.array(z.record(z.string(), z.unknown())),
  nextActionSummary: z.string().nullable(),
  generatedAt: z.string().datetime().nullable(),
  expiresAt: z.string().datetime().nullable(),
  version: z.number().int().positive()
});

export const relationshipSignalSchema = z.object({
  id: z.string().uuid(),
  profileId: z.string().uuid(),
  signalType: z.string().min(1),
  severity: relationshipSignalSeveritySchema,
  title: z.string().min(1),
  explanation: z.string(),
  evidenceRefs: z.array(z.string()),
  confidence: z.number().int().min(0).max(100),
  status: z.enum(["open", "deferred", "dismissed", "actioned", "expired"]),
  detectedAt: z.string().datetime()
});

export type RelationshipProfile = z.infer<typeof relationshipProfileSchema>;
export type RelationshipSignal = z.infer<typeof relationshipSignalSchema>;

export const agentIdentitySchema = z.object({
  name: z.string().trim().min(1).max(100),
  purpose: z.string().trim().min(1).max(500),
  scopes: agentScopesSchema,
  expiresAt: z.string().datetime().nullable()
});

export const createAgentIdentitySchema = z.object({
  name: z.string().trim().min(1).max(100),
  purpose: z.string().trim().min(1).max(500),
  scopes: agentScopesSchema,
  expiresAt: z.string().datetime().nullable().optional(),
  rateLimitPerMinute: z.number().int().positive().max(10_000).optional()
});

export const updateAgentIdentitySchema = z.object({
  scopes: agentScopesSchema
});

export const agentIdentityResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  purpose: z.string(),
  scopes: z.array(z.string()),
  expiresAt: z.string().datetime().nullable(),
  rateLimitPerMinute: z.number().int().positive(),
  revokedAt: z.string().datetime().nullable().optional(),
  lastUsedAt: z.string().datetime().nullable().optional(),
  createdAt: z.string().datetime(),
  credential: z.string().optional()
});

export type FilterAst =
  | { op: "and" | "or"; children: FilterAst[] }
  | {
      op: "eq" | "neq" | "contains" | "gt" | "lt" | "is_null" | "not_null";
      field: string;
      value?: string | number | boolean | null;
    };

export const filterAstSchema: z.ZodType<FilterAst> = z.lazy(() =>
  z.union([
    z.object({
      op: z.enum(["and", "or"]),
      children: z.array(filterAstSchema).min(1)
    }),
    z.object({
      op: z.enum(["eq", "neq", "contains", "gt", "lt", "is_null", "not_null"]),
      field: z.string().min(1),
      value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional()
    })
  ])
);

export const createSegmentSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).optional(),
  filterAst: filterAstSchema
});

export const updateSegmentSchema = createSegmentSchema.partial();

export const segmentSchema = createSegmentSchema.extend({
  id: z.string().uuid(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional()
});

export const createListSchema = z.object({
  name: z.string().trim().min(1).max(160),
  listType: z.enum(["static", "dynamic"]).default("static"),
  description: z.string().trim().max(2000).optional()
});

export const updateListSchema = createListSchema.partial();

export const listSchema = createListSchema.extend({
  id: z.string().uuid(),
  createdAt: z.string().datetime().optional()
});

export const formFieldSchema = z.object({
  name: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(["text", "email", "textarea", "select", "checkbox", "hidden"]),
  required: z.boolean().default(false),
  options: z.array(z.string()).optional()
});

export const createFormSchema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: z.string().trim().min(1).max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  fields: z.array(formFieldSchema).default([]),
  settings: z.record(z.string(), z.unknown()).default({}),
  published: z.boolean().default(false)
});

export const updateFormSchema = createFormSchema.partial();

export const formSchema = createFormSchema.extend({
  id: z.string().uuid(),
  createdAt: z.string().datetime().optional()
});

export const formSubmissionSchema = z.object({
  formId: z.string().uuid(),
  payload: z.record(z.string(), z.unknown()),
  contactId: z.string().uuid().optional()
});

export const campaignStatusSchema = z.enum([
  "draft",
  "pending_approval",
  "approved",
  "scheduled",
  "sending",
  "sent",
  "cancelled",
  "failed"
]);

export const createCampaignSchema = z.object({
  name: z.string().trim().min(1).max(200),
  templateId: z.string().uuid().optional(),
  segmentId: z.string().uuid().optional(),
  listId: z.string().uuid().optional(),
  subject: z.string().trim().max(300).optional(),
  htmlBody: z.string().optional(),
  scheduledAt: z.string().datetime().optional()
});

export const updateCampaignSchema = createCampaignSchema.partial().extend({
  status: campaignStatusSchema.optional()
});

export const campaignSchema = createCampaignSchema.extend({
  id: z.string().uuid(),
  status: campaignStatusSchema,
  contentHash: z.string().nullable().optional(),
  recipientCount: z.number().int().nonnegative().optional(),
  createdByType: z.enum(["user", "agent", "system"]).optional(),
  createdById: z.string().optional(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional()
});

export const requestCampaignApprovalSchema = z.object({
  campaignId: z.string().uuid(),
  expiresAt: z.string().datetime().optional()
});

export const decideCampaignApprovalSchema = z.object({
  approvalId: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(2000).optional()
});

export const campaignApprovalSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  status: z.enum(["pending", "approved", "rejected", "expired"]),
  recipientCount: z.number().int().nonnegative(),
  contentHash: z.string(),
  requestedBy: z.string(),
  approvedBy: z.string().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  decidedAt: z.string().datetime().nullable().optional(),
  createdAt: z.string().datetime().optional()
});

export const workflowTriggerTypeSchema = z.enum([
  "form_submission",
  "contact_created",
  "property_changed",
  "segment_enter",
  "manual",
  "event"
]);

export const workflowStatusSchema = z.enum(["draft", "active", "paused", "archived"]);

export const createWorkflowSchema = z.object({
  name: z.string().trim().min(1).max(160),
  triggerType: workflowTriggerTypeSchema,
  definition: z.record(z.string(), z.unknown()).default({}),
  status: workflowStatusSchema.default("draft")
});

export const updateWorkflowSchema = createWorkflowSchema.partial();

export const workflowSchema = createWorkflowSchema.extend({
  id: z.string().uuid(),
  version: z.number().int().positive().optional(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional()
});

export const ingestEventSchema = z.object({
  eventType: z.string().trim().min(1).max(120),
  source: z.string().trim().min(1).max(80),
  occurredAt: z.string().datetime().optional(),
  contactId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  email: z.string().email().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  dedupeKey: z.string().trim().max(255).optional(),
  privacyClass: z.enum(["standard", "sensitive", "restricted"]).optional()
});

/** Agent/MCP input for logging a Microsoft Graph outbound email on a contact timeline. */
export const logOutboundEmailSchema = z.object({
  email: z.string().email(),
  subject: z.string().trim().max(500).optional(),
  mailbox: z.string().trim().max(320).optional(),
  occurredAt: z.string().datetime().optional(),
  internetMessageId: z.string().trim().max(255).optional(),
  pack: z.string().trim().max(120).optional(),
  batch: z.string().trim().max(120).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const createImportJobSchema = z.object({
  provider: z.enum(["hubspot", "csv", "manual"]).default("hubspot"),
  mode: z.enum(["api", "csv", "package"]).default("api"),
  options: z.record(z.string(), z.unknown()).default({})
});

/** HubSpot Properties API–like shape for one-time definition import. */
export const hubspotPropertyDefinitionImportSchema = z.object({
  name: z.string().trim().min(1).max(150),
  label: z.string().trim().min(1).max(200).optional(),
  type: z.string().trim().optional(),
  fieldType: z.string().trim().optional(),
  groupName: z.string().trim().max(100).optional(),
  options: z
    .array(
      z.object({
        label: z.string().optional(),
        value: z.union([z.string(), z.number(), z.boolean()]).optional(),
        displayOrder: z.number().optional(),
        hidden: z.boolean().optional()
      }).passthrough()
    )
    .optional()
    .default([]),
  hidden: z.boolean().optional(),
  hasUniqueValue: z.boolean().optional()
}).passthrough();

export const hubspotPropertyDefinitionsImportBodySchema = z.object({
  objectType: z.enum(["contact", "company"]).default("contact"),
  properties: z.array(hubspotPropertyDefinitionImportSchema).min(1).max(5_000)
});

export const hubspotContactsImportBodySchema = z.object({
  contacts: z.array(z.record(z.string(), z.unknown())).min(1).max(50_000),
  headers: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
  cursor: z.number().int().nonnegative().optional()
});

export const csvContactsImportBodySchema = z.object({
  contacts: z.array(z.record(z.string(), z.unknown())).min(1).max(50_000),
  headers: z.array(z.string().trim().min(1).max(200)).min(1).max(500),
  cursor: z.number().int().nonnegative().optional()
});

export const csvCompaniesImportBodySchema = z.object({
  companies: z.array(z.record(z.string(), z.unknown())).min(1).max(50_000),
  headers: z.array(z.string().trim().min(1).max(200)).min(1).max(500),
  cursor: z.number().int().nonnegative().optional()
});

export const importJobSchema = createImportJobSchema.extend({
  id: z.string().uuid(),
  status: z.enum(["queued", "running", "completed", "failed", "cancelled"]),
  stats: z.record(z.string(), z.unknown()).default({}),
  error: z.string().nullable().optional(),
  createdAt: z.string().datetime().optional(),
  completedAt: z.string().datetime().nullable().optional()
});

export const agentToolNameSchema = z.enum([
  "search_contacts",
  "get_contact",
  "create_contact",
  "upsert_contact",
  "update_contact",
  "get_contact_timeline",
  "list_segments",
  "get_segment",
  "search_companies",
  "get_company",
  "create_company",
  "update_company",
  "get_segment",
  "estimate_segment_size",
  "create_campaign_draft",
  "preview_campaign",
  "validate_campaign",
  "request_campaign_approval",
  "send_approved_campaign",
  "get_campaign_status",
  "get_email_events",
  "log_outbound_email"
]);

export const webVisitorProfileTypeSchema = z.enum(["person", "company"]);
/**
 * The provider-issued script ID from the provider's install snippet. Format check only:
 * Loop's own webhook tokens (wv_) and retired self-generated keys (wvi_) are never valid.
 */
export const webVisitorScriptIdSchema = z.string().trim()
  .regex(/^[A-Za-z0-9]+$/, "Paste the script ID from your Web Visitors provider's install snippet (letters and numbers only).")
  .refine((value) => !/^wvi?_/i.test(value), "That is a Loop credential, not the provider's script ID.");
/** Stored settings: an invalid legacy script ID reads as missing instead of failing the integration. */
export const webVisitorSettingsSchema = z.object({
  createContacts: z.boolean().default(false),
  createCompanies: z.boolean().default(true),
  publicKey: webVisitorScriptIdSchema.nullable().optional().catch(null)
}).strict();
export const webVisitorIncomingPayloadSchema = z.object({
  visitorId: z.string().trim().max(255).nullable().optional(),
  firstName: z.string().trim().max(100).nullable().optional(),
  lastName: z.string().trim().max(100).nullable().optional(),
  businessEmail: z.string().trim().email().max(320).nullable().optional(),
  professionalProfileUrl: z.string().trim().url().max(2048).nullable().optional(),
  companyName: z.string().trim().max(200).nullable().optional(),
  companyWebsite: z.string().trim().max(2048).nullable().optional(),
  title: z.string().trim().max(160).nullable().optional(),
  industry: z.string().trim().max(120).nullable().optional(),
  employeeCount: z.union([z.string().max(80), z.number()]).nullable().optional(),
  estimatedRevenue: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  postalCode: z.string().trim().max(40).nullable().optional(),
  seenAt: z.string().datetime({ offset: true }),
  timePrecision: z.enum(["timestamp", "date"]).default("timestamp"),
  referrer: z.string().url().max(2048).nullable().optional(),
  capturedUrl: z.string().url().max(2048),
  tags: z.array(z.string().trim().max(100)).max(50).default([]),
  repeatVisit: z.boolean().default(false),
  profileType: webVisitorProfileTypeSchema
}).strict().superRefine((value, context) => {
  if (value.profileType === "person" && !value.businessEmail && !value.professionalProfileUrl) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Person profiles require a business email or professional profile URL" });
  }
  if (value.profileType === "company" && !value.companyWebsite) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Company profiles require a company website" });
  }
  if (new Date(value.seenAt).getTime() > Date.now() + 300_000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "seenAt may not be more than five minutes in the future" });
  }
});
export const webVisitorSupplierPayloadSchema = z.object({
  "LinkedIn URL": z.string().max(2048).nullable().optional(),
  "First Name": z.string().max(100).nullable().optional(),
  "Last Name": z.string().max(100).nullable().optional(),
  "Title": z.string().max(160).nullable().optional(),
  "Company Name": z.string().max(200).nullable().optional(),
  "Business Email": z.string().max(320).nullable().optional(),
  "Website": z.string().max(2048).nullable().optional(),
  "Industry": z.string().max(120).nullable().optional(),
  "Employee Count": z.union([z.string().max(80), z.number()]).nullable().optional(),
  "Estimate Revenue": z.string().max(120).nullable().optional(),
  "City": z.string().max(120).nullable().optional(),
  "State": z.string().max(120).nullable().optional(),
  "Zipcode": z.string().max(40),
  "Seen At": z.string().max(80),
  "Referrer": z.string().max(2048).nullable().optional(),
  "Captured URL": z.string().max(2048),
  "Tags": z.string().max(5000).nullable().optional(),
  is_repeat_visit: z.boolean().optional(),
  is_repeat_visitor: z.boolean().optional(),
  customer_id: z.string().max(255).optional()
}).strict();
export const updateWebVisitorIntegrationSchema = z.object({
  enabled: z.boolean(),
  settings: webVisitorSettingsSchema.extend({ publicKey: webVisitorScriptIdSchema.nullable().optional() }).optional()
}).strict();
export const validateWebVisitorInstallationSchema = z.object({
  url: z.string().trim().url().max(2048).refine((value) => {
    try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
  }, "Website URL must use HTTP or HTTPS")
}).strict();
export const reviewWebVisitorResolutionSchema = z.object({
  action: z.enum(["attach", "reject"]),
  contactId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(1).max(1000)
}).strict();

export type PropertyValue = z.infer<typeof propertyValueSchema>;
export type Role = z.infer<typeof roleSchema>;
export type PaginationMeta = z.infer<typeof paginationMetaSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
export type DuplicateEmailConflict = z.infer<typeof duplicateEmailConflictSchema>;
export type Contact = z.infer<typeof contactSchema>;
export type CreateContact = z.infer<typeof createContactSchema>;
export type UpdateContact = z.infer<typeof updateContactSchema>;
export type CreateContactNote = z.infer<typeof createContactNoteSchema>;
export type UpsertContact = z.infer<typeof upsertContactSchema>;
export type ContactSearch = z.infer<typeof contactSearchSchema>;
export type SegmentSearch = z.infer<typeof segmentSearchSchema>;
export type Company = z.infer<typeof companySchema>;
export type CreateCompany = z.infer<typeof createCompanySchema>;
export type UpdateCompany = z.infer<typeof updateCompanySchema>;
export type CompanySearch = z.infer<typeof companySearchSchema>;
export type BoardView = z.infer<typeof boardViewSchema>;
export type CreateBoardView = z.infer<typeof createBoardViewSchema>;
export type UpdateBoardView = z.infer<typeof updateBoardViewSchema>;
export type BoardPreference = z.infer<typeof boardPreferenceSchema>;
export type BoardCardsQuery = z.infer<typeof boardCardsQuerySchema>;
export type BoardCountsQuery = z.infer<typeof boardCountsQuerySchema>;
export type BoardMove = z.infer<typeof boardMoveSchema>;
export type ContactBoardCard = z.infer<typeof contactBoardCardSchema>;
export type CompanyBoardCard = z.infer<typeof companyBoardCardSchema>;
export type BoardConfig = z.infer<typeof boardConfigSchema>;
export type BoardLane = z.infer<typeof boardLaneSchema>;
export type PropertyDefinition = z.infer<typeof propertyDefinitionSchema>;
export type CreatePropertyDefinition = z.infer<typeof createPropertyDefinitionSchema>;
export type UpdatePropertyDefinition = z.infer<typeof updatePropertyDefinitionSchema>;
export type AgentIdentity = z.infer<typeof agentIdentitySchema>;
export type CreateAgentIdentity = z.infer<typeof createAgentIdentitySchema>;
export type AgentIdentityResponse = z.infer<typeof agentIdentityResponseSchema>;
export type CreateSegment = z.infer<typeof createSegmentSchema>;
export type UpdateSegment = z.infer<typeof updateSegmentSchema>;
export type Segment = z.infer<typeof segmentSchema>;
export type CreateList = z.infer<typeof createListSchema>;
export type UpdateList = z.infer<typeof updateListSchema>;
export type List = z.infer<typeof listSchema>;
export type CreateForm = z.infer<typeof createFormSchema>;
export type UpdateForm = z.infer<typeof updateFormSchema>;
export type Form = z.infer<typeof formSchema>;
export type FormSubmission = z.infer<typeof formSubmissionSchema>;
export type CreateCampaign = z.infer<typeof createCampaignSchema>;
export type UpdateCampaign = z.infer<typeof updateCampaignSchema>;
export type Campaign = z.infer<typeof campaignSchema>;
export type RequestCampaignApproval = z.infer<typeof requestCampaignApprovalSchema>;
export type DecideCampaignApproval = z.infer<typeof decideCampaignApprovalSchema>;
export type CampaignApproval = z.infer<typeof campaignApprovalSchema>;
export type CreateWorkflow = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflow = z.infer<typeof updateWorkflowSchema>;
export type Workflow = z.infer<typeof workflowSchema>;
export type IngestEvent = z.infer<typeof ingestEventSchema>;
export type LogOutboundEmail = z.infer<typeof logOutboundEmailSchema>;
export type CreateImportJob = z.infer<typeof createImportJobSchema>;
export type ImportJob = z.infer<typeof importJobSchema>;
export type HubspotPropertyDefinitionImport = z.infer<typeof hubspotPropertyDefinitionImportSchema>;
export type HubspotPropertyDefinitionsImportBody = z.infer<typeof hubspotPropertyDefinitionsImportBodySchema>;
export type HubspotContactsImportBody = z.infer<typeof hubspotContactsImportBodySchema>;
export type AgentToolName = z.infer<typeof agentToolNameSchema>;
export type WebVisitorProfile = z.infer<typeof webVisitorIncomingPayloadSchema>;
export type WebVisitorSettings = z.infer<typeof webVisitorSettingsSchema>;
export type ValidateWebVisitorInstallation = z.infer<typeof validateWebVisitorInstallationSchema>;

export * from "./mcp-oauth.js";
