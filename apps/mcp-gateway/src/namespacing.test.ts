import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namespacedToolName, parseNamespacedToolName } from "./namespacing.js";

describe("namespacing", () => {
  it("round-trips backend prefixes", () => {
    assert.equal(namespacedToolName("loop", "search_contacts"), "loop.search_contacts");
    assert.deepEqual(parseNamespacedToolName("loop.search_contacts", ["loop", "nt"]), {
      backendId: "loop",
      toolName: "search_contacts"
    });
  });

  it("rejects unknown backends", () => {
    assert.throws(() => parseNamespacedToolName("chronos.list_bills", ["loop"]), /not enabled/);
  });
});