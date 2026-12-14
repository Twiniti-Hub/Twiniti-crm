# Changelog

## [Unreleased]

- TWI-1137: harden the Development promotion E2E gate by warming regional CRM `/health` and the sign-in surface (not router-only readiness), bounding curl timeouts for Render cold starts, waiting for workspace CRM nav links after `/me` (not sign-out alone), routing board smoke through direct `/contacts` and `/companies` loads, and using a single promotion smoke test so CI retries do not repeat Hexclave sign-in. No database or package-version change.

- TWI-1128: add `@twiniti/mcp-gateway`, a Streamable HTTP façade that aggregates Loop and Needful Things MCP tools behind one endpoint with namespaced tools (`loop.*`, `nt.*`), per-backend credential headers, and regional URL selection. Includes integration tests, architecture documentation, and a Development Render service stub. No database or package-version change.

- Revision 0.10.55.26 (TWI-1124): add a top-right interface-language selector with English by default and French, Spanish and Portuguese labels across the signed-in CRM. Persist the browser preference, update labels without losing form drafts, and localize shared calendar/chart controls and accessibility labels. Preserve customer content, custom properties, CSV headers, API values, public pages and authentication flows. Add multilingual browser coverage and code, agent and user documentation. No database or package-version change.

- Revision 0.10.55.25 (TWI-1122): address PR #202 review findings: keep a keyboard-focusable date after month navigation and clear stale list errors after a successful reload or record creation. Add browser regressions for both paths and normalize Contacts/Companies source text to UTF-8. No database or package-version change.

- Revision 0.10.55.24 (TWI-1122): integrate eight free AI Canvas Andromeda Legacy components: Overview statistic tiles and a date-filtered contact-growth chart, Contacts/Companies search and data tables with record preview drawers and empty states, and CSV import progress. Add a workspace-scoped UTC growth endpoint with a 366-day limit, keyboard/mobile checks, reduced-motion handling and application-only theme integration. Add code, agent and user documentation. No database migration or live configuration change; package version remains 0.10.55.

- Revision 0.10.55.23 (TWI-1115, TWI-1114, TWI-974): the Web Visitors module uses the admin-entered provider script ID again (Loop no longer generates one; `wv_`/`wvi_` values are rejected) and the install check confirms the provider serves the script. Additive migration 0029 clears self-generated or webhook-token script IDs; apply before the API/web rollout. The router treats a sleeping regional cell's 429 as unavailable during workspace discovery. On loop.twiniti.ai, public pages (/, /pricing, /sign-up, /sign-in) stay indexable while every other app-shell path is noindex. User-facing labels say "Web Visitors module". Package version remains 0.10.55.

- Revision 0.10.55.22 (TWI-1111): make the Development signup E2E honor mandatory server-side email verification. The public test now validates account creation, the addressed verification gate, resend/continue controls, and sign-out without bypassing Hexclave or claiming inbox redemption. Verified-account billing tests and operator smoke checks continue to cover onboarding and the cardless Stripe trial. Update billing and agent guidance; no database, runtime, or package-version change.

- Revision 0.10.55.21 (TWI-1111): align the Development signup promotion gate with the supported onboarding and cardless-trial flow. The E2E now provisions the saved company workspace from `/onboarding`, confirms Stripe offers the seven-day trial without card fields, completes Checkout, and verifies trialing/active CRM access. Update billing operator, agent, and test documentation. No database, runtime, or package-version change.

- Revision 0.10.55.20 (TWI-1111): repair the Web Visitors module setup flow by generating a separate public installation key automatically, keeping the webhook credential private, and allowing administrators to rotate each independently. Installation code is generated without manual key entry. Additive migration 0028 backfills missing installation keys for existing integrations; apply it before the API/web rollout. Update API tests, the landing-page setup guidance, the signup E2E selector, and architecture, agent, and user documentation. Package version remains 0.10.55.

- Revision 0.10.55.19 (TWI-1109): harden the Regional database migration GitHub Action with canonical Production-branch enforcement, exact operator confirmation, required backup/PITR evidence, protected-environment approval, and complete migration receipts containing the manifest checksums and schema-verification outcome. Preserve the existing US → EU → UK stop-on-first-failure runner; no migration is executed by this change and the package version remains 0.10.55.

- Revision 0.10.55.18 (TWI-1107): reconcile Production tip `3b56fb2` into Development ancestry before the next policy-compliant promotion. This is a history-only merge that preserves Development changes for TWI-1095 and TWI-1097; it does not change application behavior, dependencies, database schema, configuration, or package version.

- Revision 0.10.55.17 (TWI-1087): add personal-workspace inbound Google Contacts and iCloud CardDAV preview/import with encrypted credentials, durable regional refresh jobs, stable source mappings, conflict staging, disconnect fencing, and personal Settings controls. Additive migration 0027 makes contact email nullable and adds forced-RLS sync tables; apply it before enabling API/worker/web. Contacts without email are excluded from campaign delivery. Add provider setup, rollback, agent, and user documentation. Package version remains 0.10.55.

- Revision 0.10.55.16 (TWI-1080): scope the Precision Stark Google Font request to mounted application and authentication surfaces so the React landing route remains unchanged. No migration; package version remains 0.10.55.

- Revision 0.10.55.15 (TWI-1080, TWI-1070/1073/1074): apply Precision Stark light tokens, typography, navigation, actions, authentication forms and WV installation styling to the application only. Preserve both landing implementations and public pricing. No additional migration; package version remains 0.10.55.

- Revision 0.10.55.14 (TWI-1079): simplify Web Visitors module setup to saved webhook, read-only website key, automatic code and repeatable validation. Org Admin provisions the website key in organization settings. Encrypted webhook retrieval survives reload and rotation; legacy hash-only URLs require explicit rotation. Additive migration 0026; apply before API deployment. Package version remains 0.10.55.

- Revision 0.10.55.13 (TWI-1069): keep installation instructions and re-testing visible regardless of saved configuration; load the Web Visitors module independently of email/invitations. Repair hostname transport and bodyless responses, recognize the generated installation snippet, redact webhook credentials from application logs, bound per-IP throttling, and reconcile prior contact/company summaries during atomic reassignment. Serialize ingestion and review per organization. No migration; package version remains 0.10.55.

- Revision 0.10.55.12 (TWI-1068): add an organization-admin Web Visitors module installation side card with copy-ready loader code, publishing guidance, and a server-side website validation test. Validation is SSRF-safe, bounded, redirect-aware, HTML-only, and checks the saved organization's exact loader URL without executing scripts or creating visitor activity. Update code, AI-agent, and user documentation; no database migration or package-version change.

- Revision 0.10.55.11 (TWI-1067): add organization-level Web Visitors module configuration, one-time webhook tokens, deduplicated queued ingestion, deterministic business-email/professional-profile/company-domain resolution, ambiguity review, and immutable contact/company visit histories with atomic first/last/count summaries. Additive migration 0025 adds integration/mapping tables and visit summary fields. LinkedIn scraping is explicitly prohibited. Update code, AI-agent, and user documentation; package version remains 0.10.55 pending release.

- Revision 0.10.55.10 (TWI-1061): apply the user-verified Hexclave editor fix across all eight production templates: remove Preview components and literal logo tables, retain PreviewVariables, and center Img directly in Section. Preserve the Development verification source from PR #162. Update publishing/agent/user guidance; no DB, runtime or live configuration changes.

- Revision 0.10.55.9 (TWI-1061): add eight production Hexclave email templates, companion theme, exact event-variable manifest and setup/user guidance. Every email uses the existing public Loop logo at top center. Trial copy supports cardless signup. Assets only; no live provider changes, dependencies or database migration. Package version remains 0.10.55.

- Revision 0.10.55.8 (TWI-1045, TWI-1051, #159): move human license checks into regional worker jobs, recover provisioning before subscription sync, retain per-membership decisions with bounded 24-hour outage access, and show account/settings verification warnings. Preserve upstream error codes and explicit denials. Additive migration 0024 adds nullable `crm_users.license_verification`; package version remains 0.10.55 pending release. Deployment and live smoke verification remain required.

- Revision 0.10.55.7 (TWI-1044): record the authorized Loop Dev US WEB_ORIGIN override to keep checkout returns on the signup host. Document pending TWI-1041 webhook subscriptions and the conditional TWI-1048 Product ID rollout. Documentation only; no DB or package version changes.

- Revision 0.10.55.6 (TWI-1049, TWI-1050, TWI-1051): recover existing Stripe trials before offering another checkout, block payment retries while confirmation is unresolved, expose an independent logout route and loading-state sign-out controls, and bound regional workspace discovery with retry and missing-KV recovery. No DB migration or live configuration changes. Application package version remains 0.10.55 pending release.

- TWI-1047 (revision 0.10.55.5): select Personal $9/month or Organization $29/month via the corresponding Stripe Price ID, offer both new workspaces seven cardless trial days, replace stale checkout sessions, and keep Billing accessible for adding a payment method. Retire new-session member-discount pricing; prevent repeat workspace trials. No database changes; package version remains 0.10.55 pending release.

- Fix email verification blocking workspace creation and checkout (TWI-1035, revision 0.10.55.4): keep Hexclave callbacks reachable for signed-in users, add verification/resend controls, and retain signup details in the original tab until workspace creation. Server verification requirements remain enforced. No database changes; application package version remains 0.10.55 pending release.

- Begin personal CRM revision 0.10.55.3 (TWI-1026): show relationship-focused navigation in personal workspaces and redirect direct visits to company Growth, workforce, and deliverability pages. API and MCP restrictions remain a subsequent slice.

- End-user personal workspaces (TWI-1020): multi-membership per Hexclave subject, membership-validated workspace switcher, Personal vs Organization signup, personal monthly Stripe Prices with org-member discount, and solo personal Settings (no invites). Migration `0023_crm_users_multi_membership` (additive/expand).
- Allow Super Admins to create personal workspaces (`workspace_kind = personal`) and show a personal-workspace total on the Super Admin commercial dashboard.
- Codify Linear hygiene in AGENTS.md so agents keep CRM issues, PR links, and Production receipts current.
- Document Resend email setup end-to-end (domains, MX receiving, webhook URL and
  signing secret, BCC smoke-test, troubleshooting) and refresh Help / Settings /
  Deliverability copy so workspace admins can complete BCC tracking without
  tribal knowledge.
- Allow the worker to process Resend BCC ingest when License_API returns
  `LICENSE_OR_USER_NOT_FOUND` for jobs without a user principal, if the org is
  already provisioned and locally allowed.
- Distinguish HubSpot imported marketing summaries from real BCC emails on the
  contact timeline, and clarify Resend webhook URL/secret setup when signatures
  fail (401) so BCC activity can land.
- Let users open full BCC-tracked email contents on the contact timeline (HTML
  or text), and keep one activity card per received message by deduping on
  Message-ID instead of collapsing distinct emails.
- Fix Resend inbound email parsing so contact timeline activities keep the
  subject and body, and show emails as expandable cards with a clear Email badge.
- Add free-form contact notes on the contact detail page (no email required) and
  group the field-change audit trail into expandable change sets with Show more
  instead of an endless raw JSON table.
- Fix Development E2E smoke false-pass on the marketing landing page: credential
  sign-in waits for the Hexclave refresh cookie, marks `twiniti_surface=app`,
  and full-navigates to `/overview` so canonical Loop routing always lands in
  the CRM shell; smoke now requires Workspace navigation instead of body text
  that matches marketing copy.
- Deploy the Development Loop router automatically when `apps/router` changes
  (requires `CLOUDFLARE_API_TOKEN`) so signed-in `/` serves the CRM app per #96.
- Fix Loop double sign-in on the canonical hostname: after a successful login,
  `/` is served from the CRM app when a Hexclave session cookie is present, and
  shared `/branding/*` requests no longer flip `twiniti_surface` to landing
  (which caused app `/assets/*` misses). Sign-in completes with a same-origin
  full navigation so the router re-resolves the post-auth destination once.
- Repair the Relationship Steward migration chain so Production creates the
  `twiniti_organization_isolation(uuid)` RLS helper before applying its
  organization policies.
- Keep the generated signup/Stripe E2E journey running and artifacted without
  allowing external Checkout availability to block the authenticated CRM
  promotion gate.
- Fix the post-login Hexclave session bootstrap crash by using the async
  authorization-header API instead of the SDK's reactive token hook, preventing
  a hook-order error from blanking the authenticated CRM shell.
- Align Development E2E coverage with canonical Loop routing: signup now enters
  same-origin `/sign-up` before choosing a workspace country, and existing-user
  smoke uses the current sign-in control.
- Configure the Production Loop router as a separate Cloudflare Worker with a
  Production-only workspace directory and `loop.twiniti.ai/*` route; the
  route is deployed only through the approved Production promotion.
- Route Production EU and UK workspaces to their live regional API origins and
  identify the router environment correctly in its health response.
- Use the canonical `loop.twiniti.ai` browser origin for all Production CRM
  regions and retire unused landing-page regional sign-in configuration.
- Reorganize Loop navigation into Workspace, Growth, Agent workforce, and Workspace administration; clarify agent-facing labels and replace the mobile horizontal menu with a sectional disclosure menu.
- Show the active workspace, region, and role persistently in the sidebar, with a direct Super Admin return path for platform operators.
- Update Help documentation and in-app Help copy for the canonical Loop URL, country-based workspace placement, regional API routing, and the Render landing-site boundary.
- Attach the Development Cloudflare Worker to the `loop-dev.twiniti.ai/*` zone route and validate landing, sign-in, sign-up, and health endpoints through the canonical hostname.
- Route the Development single Loop URL between the marketing landing site, canonical CRM app, and regional APIs; use a surface cookie to keep shared asset paths correct.
- Make Development landing-page authentication links same-origin and move the region choice into CRM onboarding; set regional Render `WEB_ORIGIN` values to the canonical Loop URL.
- Add the DW-7 Relationship Steward foundation: organization-scoped relationship profiles, evidence-backed facts and signals, supervised queue/profile APIs, and a draft-only Attention view.
- Keep autonomous external communication disabled while Relationship Steward rollout and human approval workflows are validated.
- Add the DW-8 run credential foundation: audience-bound, expiring and revocable worker-run credentials plus untrusted external tool metadata assessment with side effects disabled by default.
- Fix Super Admin navigation so CRM menus do not flash before workspace context loads; Super Admins now see a stable workspace-selection console until they explicitly open a workspace.
- Resolve pre-provisioned Super Admin memberships by verified email when the current auth subject is not yet attached, allowing the existing Twiniti workspace membership to load correctly.

## [0.10.55] - 2026-09-10

- Accept Svix-signed Resend webhooks at the regional Loop origin (`POST /`) as well as `/api/v1/webhooks/resend`, so a dashboard endpoint pointed at `https://loop.us.twiniti.ai` can receive events.
- Verify Resend webhooks with the Svix `id.timestamp.body` algorithm and the raw request body; infer the receiving domain from the payload when `?domain=` is omitted.
- Settings copies an absolute webhook URL per domain and warns when the signing secret is missing.

## [0.10.54] - 2026-09-04

- Bump Fastify from 5.10.0 to 5.12.1 in the API and billing gateway to pick up
  the GHSA-w2qp-rph6-63g4 and GHSA-3m5p-2c4r-xxw2 security fixes.
- `Security / scan` skips Twiniti Security SARIF ingest on Dependabot runs,
  which cannot access repository secrets, so required checks can pass without
  hiding Semgrep or Gitleaks enforcement.

## [0.10.53] - 2026-08-21

- Publish `/robots.txt` and `/sitemap.xml` on the Loop landing site so search
  engines and AI crawlers can index `https://loop.twiniti.ai/`.
- Allow named AI crawlers (GPTBot, OAI-SearchBot, Claude-Web, Google-Extended,
  Amazonbot, anthropic-ai, Bytespider, CCBot, Applebot-Extended) in addition to
  the wildcard rule, and serve crawler files as `text/plain` / `application/xml`.

## [0.10.52] - 2026-08-21

- Cloud Agents must open `cursor/*` and `codex/*` PRs as `twiniti-code-bot`
  via `GH_TOKEN="$TWINITI_CODE_BOT_GITHUB_TOKEN" gh`; Cursor `ManagePullRequest`
  is forbidden because it authors PRs as `George-Twiniti`.
- `policy / release-policy` fails agent-branch PRs unless the GitHub author is
  the bot, and `AGENTS.md` records the identity contract.

## [0.10.51] - 2026-08-17

- Billing gateway acknowledges fan-out Stripe events when any regional API accepts them, and logs each destination result (stops Stripe 502 retries caused by cold/unrelated regions).
- Stripe Basil compatibility: read `current_period_end` from subscription items and invoice subscription ids from `parent.subscription_details`; invoice handlers retrieve the live subscription instead of forcing `active`/`past_due`.
- Super Admin can resync an organization from Stripe via `POST /api/v1/super-admin/organizations/:organizationId/billing/resync`.
- Document live vs test Stripe webhook gateway URLs.

## [0.10.50] - 2026-08-14

- Fix Resend domain **Make default** and **Remove** actions in Settings (empty POST body and inline remove confirmation).
- Only send `Content-Type: application/json` when the request has a body so DELETE calls are not rejected with 400.

## [0.10.49] - 2026-08-14

- Settings Resend domains: list, edit, make default, add, and remove connected domains.
- PATCH API for sender identity, API key rotation, and webhook secret updates.
- Webhook URL shown per domain for Resend receiving setup.

## [0.10.48] - 2026-08-14

- Personal BCC email tracking addresses now use each organization's default
  verified Resend domain instead of a platform-wide inbound domain.
- Tracking addresses are created only after an organization connects Resend;
  Settings explains the requirement for admins and members.
- Removed `EMAIL_TRACKING_DOMAIN` platform configuration.

## [0.10.47] - 2026-08-13

- Soft `/api/v1/me` refresh no longer tears down a loaded CRM shell on timeout.
- Slimmed Development E2E smoke to login + Contacts/Companies for a reliable
  promotion gate (full route matrix and contact-create stay out of the gate).

## [0.10.46] - 2026-08-13

- AuthGate loads `/api/v1/me` immediately via cookie session instead of waiting
  forever for a Hexclave bearer header (which left Development E2E stuck on
  “Loading workspace…”).
- Smoke navigates CRM routes through the sidebar when possible and waits for
  Development `/health` before Playwright starts.
- Recorded Production tip ancestry into Development for the promotion
  up-to-date gate (`docs/operations/BRANCH_RECONCILIATION_TWI-335.md`).

## [0.10.45] - 2026-08-13

- AuthGate waits for the Hexclave authorization header before calling `/api/v1/me`,
  so full reloads no longer stick on “Loading workspace…”.
- Development E2E smoke now runs only `crm.spec.ts` (Playwright no longer receives
  a bare `--` that ignored the file filter and also executed signup).

## [0.10.44] - 2026-08-13

- Hardened Development E2E smoke for Kanban: longer timeouts, shell readiness
  waits, and split signup/Stripe into a separate non-promotion job so release
  evidence tracks authenticated CRM coverage.

## [0.10.43] - 2026-08-13

- Updated Development E2E smoke for Kanban-default Contacts/Companies so route
  coverage no longer waits on `networkidle` and created contacts are asserted on
  the board after dialog close.

## [0.10.42] - 2026-08-13

- Fixed Contacts list/company search failing with ambiguous SQL in the
  association exists-subquery (Companies list was unaffected).
- Stopped Contacts Kanban from eagerly loading the property manager; fields load
  only for list columns, create, or Manage fields.

## [0.10.41] - 2026-08-13

- Kept the CRM shell visible while soft-refreshing `/api/v1/me` on route changes
  instead of flashing “Loading workspace…”.
- Split Contacts property loading from list loading and added list busy states for
  Contacts and Companies.
- Fixed Kanban search so aborted reloads clear Loading, contact boards match
  company names, and Clear resets the applied filter.

## [0.10.40] - 2026-08-13

- Stopped Companies/Contacts Kanban from reloading twice when the default system
  board view is selected, aborted stale loads, and batched lane counts /
  company contact counts for faster first paint.

## [0.10.39] - 2026-08-13

- Allowed system default board view ids (`system-contact-board`,
  `system-company-board`) on Kanban counts, cards, and move request validation.

## [0.10.38] - 2026-08-13

- Fixed Companies Kanban lane queries failing when counting associated contacts
  because Drizzle dropped table qualifiers inside the `contactCount` subquery.

## [0.10.37] - 2026-08-13

- Made Kanban the default Contacts and Companies experience, with tables retained at `?view=list`.
- Added company `lifecycle_stage`, board/view preference APIs, cursor-paged lane cards, and versioned board moves that merge a single property when grouping on JSON fields.
- Added `PATCH /api/v1/companies/:id` with optimistic concurrency and property history.
- Moved contact and company creation into accessible dialogs and added pointer/keyboard drag plus Move to… on cards.

## Unreleased

- Added DW-6 supervisor experience foundations: live read endpoints for worker
  directories, runs, action proposals, approvals, and evaluations plus a
  responsive Digital Workers workspace view at `/digital-workers`.
- Added DW-5 foundations for provenance-aware worker memory, deterministic
  evaluation records, fixture scoring, and no-side-effect replay/simulation.
- Added DW-4 AI control-plane primitives: provider-neutral model gateway
  boundary with timeout and fail-closed entitlement behavior, separate AI
  entitlement records, and an idempotent token/cost usage ledger.
- Added DW-3 control-plane primitives for versioned worker tools, risk tiers,
  hash-bound action proposals, policy decisions, approval records, expiry, and
  anti-self-approval checks. Side-effect execution remains intentionally gated.
- Added the first durable Digital Worker mission/run/step engine primitives:
  organization-scoped mission, run, and step records, explicit lifecycle
  contracts, idempotency keys, lease heartbeats, and transactional run-job
  enqueueing. Tool execution and approval transitions remain future milestones.
- Added the first Digital Worker registry foundation: versioned worker
  instructions and policy sets, model profiles, worker tool grants,
  organization-scoped worker records with RLS, and observe-only typed worker
  contracts. Run orchestration and side-effect execution remain gated for the
  later milestones in the build plan.
- Added implementation plans for the Digital Workers control plane and its
  first supervised Relationship Steward worker, including phased delivery,
  security, billing, resilience, evaluation, rollout, and coding-agent work
  packets. This documentation-only change does not alter product version
  `0.10.55`.
- Added repository-enforced development-first promotion, required PR evidence,
  CODEOWNERS coverage, and production-source validation.
- Added migration manifest/checksum validation, regional schema preflight and
  postflight checks, protected migration execution, and migration receipts.
- Reconciled all six regional migration ledgers to 13 canonical entries and
  added an idempotent repair for the missing Production UK Resend verification
  column.
- Added consent-gated Microsoft Clarity instrumentation to the landing site
  and CRM application.

## [0.10.36] - 2026-08-12

- Aligned the Drizzle migration ledger sequence with its highest recorded ID
  before applying migrations, repairing legacy reconciliation metadata that
  caused duplicate primary keys on the next migration receipt.
- Preserved first-run database initialization by applying the sequence repair
  only when the Drizzle migration ledger already exists.

## [0.10.34] - 2026-08-12

- Restored the Windows command shell only for `pnpm.cmd` regional migration
  calls while keeping direct Node and Linux execution shell-free.

## [0.10.33] - 2026-08-12

- Replaced Drizzle Kit's opaque migration subprocess with the application
  migrator so protected regional runs preserve actionable PostgreSQL errors.
- Disabled unnecessary shell invocation in the regional runner, including the
  Windows path-splitting failure observed during local validation.
- Preserved the documented root `.env` loading behavior for local migrations.

## [0.10.32] - 2026-08-12

- Added a forward-only RLS enforcement migration so databases with the legacy
  billing migration ledger cannot skip tenant-isolation policies.
- Allowed protected regional migrations to resume a partially completed
  rollout while rejecting divergent ledgers and same-level schema drift.
- Preserved all CRM navigation links in a horizontally scrollable mobile
  navigation bar.

## [0.10.31] - 2026-08-12

- Recorded the protected release approval chain for TWI-187 so the final
  Development push, CODEOWNER approval, and merge are performed by distinct
  policy-compliant identities before Production promotion.

## [0.10.30] - 2026-08-12

- Normalized the hosted CRM base URL before opening Contacts in signup E2E and
  expanded the test budget to include the full billing-settlement window.

## [0.10.29] - 2026-08-12

- Kept the returned CRM page mounted while waiting for billing settlement so
  hosted E2E no longer resets application bootstrap with repeated navigation.
- Extended the mounted billing page's Stripe-confirmation refresh window to
  cover the full 60-second promotion gate.

## [0.10.28] - 2026-08-12

- Completed Stripe's visible postal-code requirement and disabled optional
  Link enrollment in hosted checkout E2E before submitting the trial.

## [0.10.27] - 2026-08-12

- Replaced the Stripe post-submit timer with an explicit return transition and
  hosted billing polling so CI waits for checkout and webhook settlement.
- Bound each regional Render API to its public browser origin and made hosted
  startup fail closed when Stripe callbacks would resolve to localhost.

## [0.10.26] - 2026-08-12

- Made Stripe Card selection use verified radio-check semantics when Checkout's
  styled accordion intercepts pointer clicks on the underlying input.

## [0.10.25] - 2026-08-12

- Updated hosted Stripe Checkout E2E to select the visible Card payment-method
  radio when card fields are collapsed, avoiding Stripe's hidden helper button.

## [0.10.24] - 2026-08-12

- Hardened the Gitleaks security-gate installer with HTTP retries and upstream
  checksum verification after repeated release-asset transport failures.

## [0.10.23] - 2026-08-12

- Made hosted Stripe Checkout E2E handle both collapsed and already-expanded
  card payment states, including delayed UI rendering, without weakening the
  required signup journey.

## [0.10.22] - 2026-08-12

- Made authenticated route/contact smoke tests report a setup-gated persistent
  test account as skipped instead of waiting for controls that cannot render.
- Updated hosted Stripe Checkout automation to address card fields by their
  accessible names while ignoring duplicate express-payment iframes.

## [0.10.21] - 2026-08-12

- Hardened the protected Development E2E promotion gate to wait for Hexclave
  authentication to settle before authenticated navigation begins.
- Updated the Stripe Checkout journey to open the current card-payment form
  before filling its secure payment fields.

## [0.10.20] - 2026-08-12

- Reconciled the legacy Production branch ancestry into Development through the
  protected pull-request workflow without changing application behavior or
  copying environment-specific Development configuration into Production.
- Documented the branch-divergence cause, conflict resolution, verification
  gates, promotion sequence, and rollback boundary for TWI-187.

## [0.10.19] - 2026-08-12

- Replaced the visible Twiniti application mark with the supplied Loop logo
  across the CRM, compact sidebar, landing site, footer, and favicon.
- Retained automatic light/dark logo selection and documented Loop as the sole
  visible product lockup.

## [0.10.18] - 2026-08-11

- Added the supplied Loop light- and dark-mode logo lockups alongside the
  existing Twiniti application mark, with automatic theme selection and a
  compact mobile sidebar treatment.
- Clarified the required bot-push and CODEOWNER-approval identity separation
  for protected pull requests.

## [0.10.17] - 2026-08-06

- Separated landing-page and regional CRM URLs in E2E configuration.
- Corrected development landing links to point to development regional applications.

## [0.10.16] - 2026-08-06

- Added Playwright end-to-end coverage for login, workspace gates, authenticated CRM routes, and contact creation.
- Added scheduled and manual GitHub Actions execution with protected environment credentials and failure artifacts.
- Added the global Stripe billing gateway service and regional webhook forwarding contract.
- Added repeatable automated new-user signup coverage with generated test identities per run.

## [0.10.14] - 2026-08-06

- Fixed checkout recovery so expired Stripe sessions are replaced with a fresh secure checkout session.

## [0.10.13] - 2026-08-05

- Added organization-scoped Resend domains with encrypted per-domain credentials and default-domain selection.
- Removed global Resend delivery fallback; email sends now fail closed without an active verified organization domain.

## [0.10.12] - 2026-08-05

- Added a global Super Admin commercial-health dashboard across US, UK, and EU data stores.
- Added organization, user, agent, company, contact, trial, paid, license, and attention KPIs with billing/trial filtering.
- Added organization-level trial conversion and License_API synchronization visibility.
- Added pooled/request-scoped tenant RLS infrastructure and worker service contexts.
- Added fail-closed PostgreSQL row-level security policies for organization-scoped tables.
- Added `withOrganizationRls` to establish an organization and authenticated-member context for a transaction.

Twiniti CRM is currently pre-1.0. Versions use the `0.10.x` series while the product, deployment model, commercial rules, and agent contracts continue to mature. This history was reconstructed from the repository's Git commits and release work through 2026-08-05.

## [0.10.11] - 2026-08-05

- Applied and documented the regional production billing-trial migration after missing `organization_billing` columns caused authenticated `/api/v1/me` and report requests to return HTTP 500.
- Added production troubleshooting guidance for pending billing displays, schema drift, and the non-blocking browser `unload` permissions-policy warning.

## [0.10.10] - 2026-08-05

- Gated CRM access on confirmed Stripe billing and License_API allow decisions.
- Added seven-day and three-month trial classification, Stripe trial metadata, and trial-to-active conversion tracking.
- Added bounded post-Checkout confirmation polling and billing recovery messaging.

## [0.10.9] - 2026-08-05

- Fixed the production Hexclave project mismatch that caused valid browser sessions to receive API 401 responses.
- Added fail-closed startup validation requiring matching browser/server project IDs and a valid server auth configuration.

## [0.10.8] - 2026-08-05

- Added non-blocking Hexclave authorization headers to browser API requests so production custom domains do not depend on cookie delivery alone.
- Enforced License_API-backed `TCRM_AGENT_ACCESS` decisions with idempotent agent provision/revoke jobs.
- Persisted agent license decisions while keeping scopes controlled by Loop and avoiding a concurrency entitlement.

## [0.10.7] - 2026-08-04

- Added managed agent scope selection and organization-scoped updates for existing agents.
- Added a copy-ready regional MCP agent connection guide with credentials, scopes, requests, and troubleshooting.
- Added the in-app Help menu, `/help` page, and first end-user workflow guides.
- Added an explicit Super Admin workspace selector with regional context persistence and server-side validation.
- Allowed Super Admin workspaces to bypass the client billing redirect in line with the API policy.
- Replaced the hand-rolled MCP JSON-RPC handler with the official stateless Streamable HTTP transport and contract tests.

## [0.10.6] - 2026-08-03 to 2026-08-04

- Added regional landing-page sign-in and sign-up choices for US, EU, and UK Loop sites.
- Fixed the public Loop sign-in build configuration and documented required Vite-safe Hexclave variables.
- Added consent-aware GA4 page-view tracking for the landing page and CRM application.
- Aligned analytics configuration with the supplied Google tag and supported the existing local `Google_Analytics` variable alias.
- Added a static landing service per environment, supplied Twiniti logos, and refined product messaging.

## [0.10.5] - 2026-08-03

- Added immutable country-to-region assignment for EU, UK, and US workspaces.
- Added residency fields, regional migration synchronization, onboarding country selection, and region metadata in health, identity, and organization responses.
- Added explicit Development/Production database selection and three regional API services plus a multi-region worker per Render environment.
- Corrected deployment readiness checks to use `DEPLOYMENT_ENV` and aligned production Render configuration.
- Added recurring Twiniti Security scanning workflow updates.

## [0.10.4] - 2026-07-31 to 2026-08-02

- Added tenant-safe self-serve billing and MCP license lookup.
- Added Stripe trials and customer-entered promotion codes, commercial licensing integration, expired-subscription recovery state, and CRM License API deployment configuration.
- Fixed billing checkout request handling, forgot-password routing, and direct sign-out.
- Loaded the repository root environment for database migrations and remediated dependency vulnerabilities.

## [0.10.3] - 2026-07-27

- Added contact-field archive and delete flows.
- Improved contact UI and development authentication bootstrapping.
- Hardened customer import job processing, including timeout handling.

## [0.10.2] - 2026-07-24 to 2026-07-25

- Added contact email activity, identity tracking, and field history.
- Simplified contacts to a single CSV import flow.
- Added company imports, import history, company browsing, CRM list pagination, and filtering.
- Canonicalized contact-to-company matching during imports.

## [0.10.1] - 2026-07-23

- Added the Twiniti Loop CRM foundation and schema-driven HubSpot contact-property import UI.
- Added Hexclave landing-gate authentication, same-origin sign-in, sign-out, SPA client-route serving, and publishable client-key support.
- Added the initial agent-native CRM foundation, Render deployment configuration, and React app serving.
- Updated Drizzle ORM and established the open-source application foundation.

## [0.10.0] - 2026-07-23

- Established the initial Twiniti CRM repository and application baseline.

## Versioning notes

- `0.10.x` denotes active pre-1.0 development; it is not a promise of API stability or production feature completeness.
- Patch releases record focused fixes and security/deployment corrections; minor `0.10.x` increments group coherent product milestones.
- `1.0.0` remains reserved for a later release decision after the core product, contracts, operations, and documentation are sufficiently stable.
# Unreleased

- Confirmed production landing redirects for US, EU, and UK application sign-in/signup entry points.
- Added a seven-day trial days-remaining indicator to the authenticated billing page.
- Removed the legacy `VITE_APP_URL` landing override that could send US auth links to Render's `onrender.com` host.
## Unreleased

- Added the Development Cloudflare Worker router scaffold for single-URL, region-aware CRM routing.
- Persist the resolved workspace context after authentication so same-origin requests can be routed to the correct region.
- Refresh live License API decisions in the SuperAdmin organization dashboard so provisioned organizations no longer remain `pending · unknown` after provisioning.
