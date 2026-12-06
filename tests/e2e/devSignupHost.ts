const PRODUCTION_APP_HOST = "loop.twiniti.ai";

export function resolveDevAppHostname(): string {
  const base = process.env.E2E_BASE_URL?.trim() || "https://loop-dev.twiniti.ai";
  return new URL(base).hostname;
}

export function assertDevSignupHostname(hostname: string): void {
  if (hostname === PRODUCTION_APP_HOST) {
    throw new Error(
      `E2E signup refused: ${PRODUCTION_APP_HOST} is production — configure E2E_BASE_URL to loop-dev`
    );
  }
  const expected = resolveDevAppHostname();
  if (hostname !== expected) {
    throw new Error(`E2E signup refused: expected host ${expected}, got ${hostname}`);
  }
}

export function devSignUpUrl(): string {
  const base = process.env.E2E_BASE_URL?.trim() || "https://loop-dev.twiniti.ai";
  return new URL("/sign-up", base.endsWith("/") ? base : `${base}/`).toString();
}