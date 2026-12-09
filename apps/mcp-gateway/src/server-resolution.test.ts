import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

describe("MCP gateway request context resolution", () => {
  it("resolves region once per /mcp request so unavailable outcomes are not downgraded", () => {
    const serverSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "mcp-route.ts"), "utf8");
    assert.equal((serverSource.match(/await buildRequestContext\(/g) ?? []).length, 1);
  });
});