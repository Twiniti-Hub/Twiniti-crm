import {
  isProductionDeniedHostname,
  normalizeHostname,
  productionGuardViolationForUrl
} from "./productionGuard";

export function resolveDevAppHostname(): string {
  const base = process.env.E2E_BASE_URL?.trim() || "https://loop-dev.twiniti.ai";
  return new URL(base).hostname;
}

export function assertDevSignupHostname(hostname: string): void {
  if (isProductionDeniedHostname(hostname)) {
    throw new Error(
      `E2E signup refused: ${hostname} is a production host — configure E2E_BASE_URL to loop-dev`
    );
  }
  const expected = resolveDevAppHostname();
  if (normalizeHostname(hostname) !== normalizeHostname(expected)) {
    throw new Error(`E2E signup refused: expected host ${expected}, got ${hostname}`);
  }
}

export function devSignUpUrl(): string {
  const base = process.env.E2E_BASE_URL?.trim() || "https://loop-dev.twiniti.ai";
  const signUp = new URL("/sign-up", base.endsWith("/") ? base : `${base}/`);
  const violation = productionGuardViolationForUrl(signUp.toString());
  if (violation) {
    throw new Error(violation);
  }
  return signUp.toString();
}