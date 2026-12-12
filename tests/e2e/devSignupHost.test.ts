import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertDevSignupHostname, devSignUpUrl, resolveDevAppHostname } from "./devSignupHost";

const e2eDir = path.dirname(fileURLToPath(import.meta.url));
const signupSpecPath = path.join(e2eDir, "signup.spec.ts");

test("assertDevSignupHostname rejects production loop.twiniti.ai", () => {
  assert.throws(
    () => assertDevSignupHostname("loop.twiniti.ai"),
    /production/
  );
});

test("assertDevSignupHostname accepts the configured Development host", () => {
  const previous = process.env.E2E_BASE_URL;
  process.env.E2E_BASE_URL = "https://loop-dev.twiniti.ai";
  try {
    assert.equal(resolveDevAppHostname(), "loop-dev.twiniti.ai");
    assert.doesNotThrow(() => assertDevSignupHostname("loop-dev.twiniti.ai"));
    assert.throws(
      () => assertDevSignupHostname("loop.twiniti.ai"),
      /production/
    );
    assert.equal(devSignUpUrl(), "https://loop-dev.twiniti.ai/sign-up");
  } finally {
    if (previous === undefined) {
      delete process.env.E2E_BASE_URL;
    } else {
      process.env.E2E_BASE_URL = previous;
    }
  }
});

test("signup.spec stays on Development with guards before account creation", () => {
  const source = fs.readFileSync(signupSpecPath, "utf8");
  assert.doesNotMatch(source, /Start free/i);
  assert.match(source, /assertDevelopmentE2eBaseUrl/);
  assert.match(source, /assertDevSignupHostname/);
  assert.match(source, /assertPageUsesDevelopmentHexclaveProject/);
  assert.match(source, /e2e-signup-/);
  assert.match(source, /Create account/i);
  assert.match(source, /devSignUpUrl/);
  assert.match(source, /E2E_DEV_EMAIL/);
  assert.match(source, /describe\.configure\(\{\s*retries:\s*0\s*\}\)/);
  assert.doesNotMatch(source, /no generated accounts/);
});