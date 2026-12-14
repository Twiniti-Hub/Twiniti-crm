import assert from "node:assert/strict";
import test from "node:test";
import { assertDevelopmentE2eBaseUrl } from "../../tests/e2e/productionGuard";

test("CI base URL guard accepts Development and rejects production", () => {
  assert.throws(() => assertDevelopmentE2eBaseUrl("https://loop.twiniti.ai"), /production host/);
  assert.doesNotThrow(() => assertDevelopmentE2eBaseUrl("https://loop-dev.twiniti.ai"));
  assert.doesNotThrow(() =>
    assertDevelopmentE2eBaseUrl("https://twiniti-crm-dev-us.onrender.com")
  );
});