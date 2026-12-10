import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDevelopmentE2eBaseUrl,
  developmentCrmHealthLooksReady,
  isDevelopmentAllowedHostname,
  isProductionDeniedHostname,
  loadProductionBoundaries,
  productionGuardViolationForUrl,
  referencesProductionHexclaveProject,
  resolveDevelopmentCrmHealthUrl
} from "./productionGuard";

const boundaries = loadProductionBoundaries();
const sampleProdHexclaveUrl = `https://api.hexclave.com/v1/projects/${boundaries.hexclaveProductionProjectId}abcdef/sign-up`;

test("production boundaries include the Loop Production Hexclave project marker", () => {
  assert.match(boundaries.hexclaveProductionProjectId, /^bba8d98e/i);
});

test("isProductionDeniedHostname rejects canonical and regional production hosts", () => {
  for (const host of [
    "loop.twiniti.ai",
    "mcp.loop.twiniti.ai",
    "twiniti-crm-prod-us.onrender.com",
    "twiniti-crm-prod-landing.onrender.com",
    "twiniti-crm-eu.onrender.com",
    "twiniti-crm-uk.onrender.com",
    "loop-mcp.twiniti.ai"
  ]) {
    assert.equal(isProductionDeniedHostname(host, boundaries), true, host);
  }
});

test("isDevelopmentAllowedHostname accepts loop-dev and dev onrender origins", () => {
  for (const host of boundaries.developmentAllowedHostnames) {
    assert.equal(isDevelopmentAllowedHostname(host, boundaries), true, host);
  }
  assert.equal(isDevelopmentAllowedHostname("loop.twiniti.ai", boundaries), false);
});

test("referencesProductionHexclaveProject matches the configured production marker", () => {
  assert.equal(referencesProductionHexclaveProject(sampleProdHexclaveUrl, boundaries), true);
  assert.equal(
    referencesProductionHexclaveProject("https://api.hexclave.com/v1/projects/dev-only-id", boundaries),
    false
  );
});

test("productionGuardViolationForUrl blocks production Loop URLs", () => {
  assert.match(
    productionGuardViolationForUrl("https://loop.twiniti.ai/sign-up") ?? "",
    /blocked URL host loop\.twiniti\.ai/
  );
});

test("assertDevelopmentE2eBaseUrl rejects production and accepts Development", () => {
  assert.throws(
    () => assertDevelopmentE2eBaseUrl("https://loop.twiniti.ai"),
    /production host/
  );
  assert.throws(
    () => assertDevelopmentE2eBaseUrl("https://example.test"),
    /not in the Development allowlist/
  );
  assert.doesNotThrow(() => assertDevelopmentE2eBaseUrl("https://loop-dev.twiniti.ai"));
  assert.doesNotThrow(() => assertDevelopmentE2eBaseUrl("https://twiniti-crm-dev-us.onrender.com"));
});

test("resolveDevelopmentCrmHealthUrl maps canonical loop-dev to Dev US API health", () => {
  assert.equal(
    resolveDevelopmentCrmHealthUrl("https://loop-dev.twiniti.ai"),
    "https://twiniti-crm-dev-us.onrender.com/health"
  );
  assert.equal(
    resolveDevelopmentCrmHealthUrl("https://twiniti-crm-dev-us.onrender.com/app"),
    "https://twiniti-crm-dev-us.onrender.com/health"
  );
});

test("developmentCrmHealthLooksReady accepts CRM API payloads only", () => {
  assert.equal(
    developmentCrmHealthLooksReady(
      JSON.stringify({ status: "ok", service: "twiniti-crm-api", regionCode: "us" })
    ),
    true
  );
  assert.equal(
    developmentCrmHealthLooksReady(JSON.stringify({ ok: true, service: "twiniti-loop-router" })),
    false
  );
});