import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { hashAgentCredential } from "./agent-credential-hash.js";

function loopHashCredential(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

describe("hashAgentCredential", () => {
  it("matches Loop hashCredential on a fixed vector", () => {
    const token = "twiniti_agent_deadbeefdeadbeefdeadbeef";
    assert.equal(hashAgentCredential(token), loopHashCredential(token));
    assert.equal(
      hashAgentCredential(token),
      "b9030f0406276232ab438a87d59ae3c7a0a0106f2307e6c180900bb032f3da3b"
    );
  });
});