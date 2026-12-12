import assert from "node:assert/strict";
import test from "node:test";
import {
  assertObservedHexclaveEvidence,
  resolveDevelopmentHexclaveProjectWithRetry,
  type HexclavePageObservation
} from "./devHexclaveProject";
import { loadProductionBoundaries, resolveDevelopmentHexclaveProjectFromClientBundle } from "./productionGuard";

const boundaries = loadProductionBoundaries();
const devProjectId = boundaries.hexclaveDevelopmentProjectIds[0];

test("resolveDevelopmentHexclaveProjectWithRetry returns bundle evidence without Playwright clock", async () => {
  const bundle = `window.__HEXCLAVE__="${devProjectId}";`;
  let polls = 0;
  const projectId = await resolveDevelopmentHexclaveProjectWithRetry(
    () => ({ projectIds: [], clientBundles: [] }),
    async () => {
      polls += 1;
      return polls >= 2 ? resolveDevelopmentHexclaveProjectFromClientBundle(bundle, boundaries) : null;
    },
    { timeoutMs: 5_000, sleep: async () => undefined }
  );
  assert.equal(projectId, devProjectId);
  assert.equal(polls >= 2, true);
});

test("assertObservedHexclaveEvidence accepts captured network project ids", () => {
  const observation: HexclavePageObservation = { projectIds: [devProjectId], clientBundles: [] };
  assert.equal(assertObservedHexclaveEvidence(observation), devProjectId);
});