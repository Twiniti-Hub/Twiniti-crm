import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")) as {
  scripts: { start: string; build: string };
};

test("production start serves prebuilt server bundle instead of tsx", () => {
  assert.match(manifest.scripts.start, /^node dist\/server\.mjs$/);
  assert.match(manifest.scripts.build, /build-server\.mjs/);
});