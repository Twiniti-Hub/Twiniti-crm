import { spawnSync } from "node:child_process";
import {
  assertDevelopmentE2eBaseUrl,
  developmentCrmHealthLooksReady,
  resolveDevelopmentCrmHealthUrl
} from "../../tests/e2e/productionGuard";

const rawBase = process.env.E2E_BASE_URL;
assertDevelopmentE2eBaseUrl(rawBase);
const baseUrl = rawBase!.replace(/\/$/, "");
const crmHealthUrl = resolveDevelopmentCrmHealthUrl(baseUrl);
const signInUrl = `${baseUrl}/sign-in`;

const attempts = Number(process.env.E2E_CRM_HEALTH_ATTEMPTS ?? "48");
const sleepSeconds = Number(process.env.E2E_CRM_HEALTH_SLEEP_SECONDS ?? "5");
const curlMaxSeconds = Number(process.env.E2E_CRM_HEALTH_CURL_MAX_SECONDS ?? "90");

function curlGet(url: string): { ok: boolean; body: string; status: number } {
  const result = spawnSync(
    "curl",
    ["-fsS", "--max-time", String(curlMaxSeconds), url],
    { encoding: "utf8" }
  );
  if (result.status !== 0) {
    return { ok: false, body: result.stderr || result.stdout || "", status: result.status ?? 1 };
  }
  return { ok: true, body: result.stdout, status: 0 };
}

function sleep(seconds: number) {
  spawnSync("sleep", [String(seconds)]);
}

let crmReady = false;
for (let i = 1; i <= attempts; i += 1) {
  const { ok, body } = curlGet(crmHealthUrl);
  if (ok && developmentCrmHealthLooksReady(body)) {
    console.log(`Development CRM health ok (${crmHealthUrl})`);
    crmReady = true;
    break;
  }
  console.log(`waiting for CRM health (${i}/${attempts})`);
  sleep(sleepSeconds);
}

if (!crmReady) {
  console.error(`::error::Development CRM health did not become ready at ${crmHealthUrl}`);
  process.exit(1);
}

const signIn = curlGet(signInUrl);
if (!signIn.ok || !/<html/i.test(signIn.body)) {
  console.error(`::error::Development sign-in surface did not become ready at ${signInUrl}`);
  process.exit(1);
}
console.log(`Development sign-in ok (${signInUrl})`);