# End-to-end testing

## Free component regression suite (0.10.55.24)

Run `pnpm test:canvas` after installing Chromium. The dedicated
`tests/ui/playwright.config.ts` starts Vite on port 5188 and loads real CRM page
components with fixture API responses from `apps/web/tests/canvas.html`.
It covers Overview numbers/date/chart/error states, Contacts/Companies search,
preview focus restoration and direct navigation, and import progress. Desktop
1280px and mobile 320px run with reduced motion; mobile also uses a dark OS
preference to verify the app's required light theme. `CI / canvas-ui` runs these
checks and retains failure artifacts. This local test entry is excluded from
the production build and is separate from authenticated Development smoke.

Twiniti CRM uses Playwright for browser-level regression coverage. The suite exercises the deployed web application through the same routes and controls a user sees. It does not store credentials in the repository.

## Local execution

```text
pnpm install
pnpm e2e:install
```

Start the API and web application using the normal development workflow, then run:

```powershell
$env:E2E_LANDING_URL = "https://loop-dev.twiniti.ai"
$env:E2E_BASE_URL = "https://loop-dev.twiniti.ai"
$env:E2E_EMAIL = "test-admin@example.test"
$env:E2E_PASSWORD = "use-a-test-only-password"
pnpm e2e
```

Use a dedicated test organization. A trialing or active billing state is required for contact creation; route checks remain useful for accounts intentionally billing-gated. The suite retains a trace, screenshot, and video on failures.

## Coverage

- Guarded Development sign-up on `loop-dev.twiniti.ai` (one fresh `e2e-signup-*`
  account per run after host and Hexclave project guards) plus sign-in with a fixed
  `E2E_DEV_EMAIL` / `E2E_DEV_PASSWORD` account.
- Hexclave login and session/bootstrap validation for the persistent test-admin account.
- Onboarding and billing-gate detection.
- Authenticated route smoke coverage for overview, contacts, companies, segments, campaigns, forms, workflows, agents, deliverability, settings, billing, and help.
- Contact creation through the **New contact** dialog (Kanban is the default Contacts view) and verification that the contact appears on the board or in List.

CI supplies `E2E_BASE_URL`, `E2E_EMAIL`, and `E2E_PASSWORD` for authenticated smoke,
and `E2E_DEV_EMAIL` / `E2E_DEV_PASSWORD` for the separate signup job. The
`development-trial-expiry` job runs only when `E2E_STRIPE_SECRET_KEY` is set
(`sk_test_` or `rk_test_`), repository variable `E2E_TRIAL_EXPIRY_ENABLED` is
`true`, and secret `E2E_STRIPE_PRICE_ID` matches Dev US `STRIPE_PRICE_ID`
(see `tests/e2e/trial-expiry.spec.ts`). The spec asserts HTTP 402 and billing UI
after trial end using real Stripe entitlement, so Dev US must have
`LICENSE_DEV_AUTO_TRIAL=false`; while that flag is true, auth keeps every org
synthetically `trialing` and the job should stay gated. Optional
`E2E_REGIONAL_API_URL` targets the regional API when `E2E_BASE_URL` is the
`loop-dev` router. `E2E_BASE_URL`
must stay on the canonical Development entry point `https://loop-dev.twiniti.ai`.
The signup spec goes directly to `/sign-up` on that host (it never clicks the landing
CTA) and refuses any non-Development hostname before interacting with auth UI.

Authenticated fixtures wait for Hexclave to leave the sign-in route and render
an authenticated workspace, onboarding, billing, or Super Admin state before a
test navigates to CRM routes. Stripe Checkout renders the selected card fields
in the hosted checkout page, so the signup journey uses their accessible names
and ignores duplicate secure-payment iframes belonging to express controls.
The Card payment-method radio is selected only when the fields are not already
expanded. Stripe may also render a hidden **Pay with card** helper button; the
test intentionally does not use that implementation detail. Because Stripe's
styled accordion can intercept pointer clicks, the test checks the radio and
verifies its selected state before continuing.

The Stripe form is treated as a visible hosted contract: the test fills the
postal code when Stripe displays it and opts out of optional Link enrollment,
which otherwise introduces a required phone field unrelated to CRM billing.

After submission, the signup test waits for Stripe to return to the application
before checking hosted billing. It observes the URL transition and then keeps
the returned page mounted while React restores the workspace and the webhook
settles. The page refreshes billing for the full 60-second promotion window. It
does not use a fixed delay or repeatedly navigate during bootstrap.
Hosted API startup rejects a localhost `WEB_ORIGIN`, and each Render region
declares its own public return origin.

Hosted route URLs are constructed from a trailing-slash-normalized base URL so
the final Contacts CRUD assertion reaches `/contacts`, never `//contacts`.

The web AuthGate obtains the browser authorization header through Hexclave's
async API. Do not replace this with `useAuthorizationHeader()` in the gate:
Hexclave React 1.0.70 can change its internal hook order while refreshing a
session, which leaves the authenticated page blank after a successful login.

If the persistent authenticated test account is onboarding- or billing-gated,
route and contact tests report the unavailable scenarios as skipped. The signup
job is tracked separately from the authenticated CRM promotion gate.
## Interface language coverage (0.10.55.26)

`pnpm test:canvas` also runs `tests/ui/language.spec.ts` against the real CRM shell
with mocked API responses. It covers English default/reset, French, Spanish,
Portuguese, persistence, invalid preferences, cross-tab updates, blocked browser
storage, mobile calendar labels, draft preservation and unchanged customer data
and submitted enum values. The test server disables real Hexclave configuration.
