import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppEnv } from "@twiniti/config";
import { regionalAppBaseUrl } from "./regional-app-url.js";

test("regionalAppBaseUrl resolves cross-region bases from explicit env vars", () => {
  const env = {
    REGION_CODE: "us",
    REGIONAL_APP_URL: "https://api-us.example",
    REGIONAL_APP_URL_EU: "https://api-eu.example"
  } as AppEnv;
  assert.equal(regionalAppBaseUrl(env, "eu"), "https://api-eu.example");
  assert.equal(regionalAppBaseUrl(env, "us"), "https://api-us.example");
});