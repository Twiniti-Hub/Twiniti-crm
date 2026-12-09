import assert from "node:assert/strict";
import test from "node:test";
import { resolveSignUpUrl } from "./signupUrl";

test("resolveSignUpUrl defaults to production sign-up", () => {
  assert.equal(resolveSignUpUrl(), "https://loop.twiniti.ai/sign-up");
  assert.equal(resolveSignUpUrl(""), "https://loop.twiniti.ai/sign-up");
  assert.equal(resolveSignUpUrl("   "), "https://loop.twiniti.ai/sign-up");
  assert.equal(resolveSignUpUrl(undefined), "https://loop.twiniti.ai/sign-up");
});

test("resolveSignUpUrl uses the configured build-time URL for Development landing", () => {
  assert.equal(
    resolveSignUpUrl("https://loop-dev.twiniti.ai/sign-up"),
    "https://loop-dev.twiniti.ai/sign-up"
  );
});