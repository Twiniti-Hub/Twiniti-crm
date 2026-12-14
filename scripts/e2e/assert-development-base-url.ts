import { assertDevelopmentE2eBaseUrl } from "../../tests/e2e/productionGuard";

assertDevelopmentE2eBaseUrl(process.env.E2E_BASE_URL);